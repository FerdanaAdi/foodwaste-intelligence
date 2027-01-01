"""Site-scoped procurement; one data snapshot and one authoritative lot ledger."""
from decimal import Decimal
from uuid import uuid4
from fwi.domain.decimal_arithmetic import exact_sum, exact_difference
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from fwi.application import p1, security, service_plans
from fwi.infrastructure.database.models import WriteIntent
from fwi.infrastructure.database.models_p1 import P1Receipt, P1Lot
from fwi.infrastructure.database.models_service_plans import ServicePlan, ServiceAllocation
from fwi.infrastructure.database.models_procurement import (
    ProcurementOrder as Order, ProcurementLine as Line, ProcurementAllocation as Allocation,
    ProcurementReceiptLine as Received, ProcurementReceiptLot as LotLink, ProcurementOperation as Operation)

def _q(value):
    return str(value) if value is not None else None

def _query():
    # All observation collections are deduplicated by PK below, never summed across joined rows.
    return (select(Order, Line, Allocation, ServicePlan, ServiceAllocation, Received, LotLink, P1Lot, P1Receipt.received_at, P1Receipt.source_ref)
        .select_from(Order).outerjoin(Line, Line.order_id == Order.order_id)
        .outerjoin(Allocation, Allocation.line_id == Line.line_id)
        .outerjoin(ServicePlan, (ServicePlan.plan_id == Allocation.plan_id) &
                   (ServicePlan.site_id == Order.site_id) & (ServicePlan.organization_id == Order.organization_id))
        .outerjoin(ServiceAllocation, ServiceAllocation.plan_id == ServicePlan.plan_id)
        .outerjoin(Received, Received.line_id == Line.line_id)
        .outerjoin(P1Receipt, P1Receipt.receipt_id == Received.receipt_id)
        .outerjoin(LotLink, LotLink.receipt_line_id == Received.receipt_line_id)
        .outerjoin(P1Lot, (P1Lot.lot_id == LotLink.lot_id) & (P1Lot.site_id == Order.site_id) &
                   (P1Lot.organization_id == Order.organization_id)))

def _view(rows):
    if not rows:
        raise p1.NotFound("order not found in context")
    order = rows[0][0]
    result = dict(order_id=str(order.order_id), organization_id=str(order.organization_id),
        site_id=str(order.site_id), operation_date=order.operation_date.isoformat(),
        order_ref=order.order_ref, supplier_ref=order.supplier_ref, status=order.status,
        revision=order.revision, provenance=order.provenance, source_status=order.source_status,
        recorded_at=order.recorded_at.isoformat(), lines=[])
    grouped = {}
    for _, line, allocation, plan, recipient, receipt, link, lot, received_at, receipt_ref, *_ in rows:
        if line is None:
            continue
        group = grouped.setdefault(line.line_id, [line, {}, {}, {}, {}])
        if allocation is not None:
            context = group[1].setdefault(allocation.allocation_id, dict(
                allocation_id=str(allocation.allocation_id), plan_id=str(allocation.plan_id),
                plan_revision=allocation.plan_revision, quantity=_q(allocation.quantity),
                provenance=allocation.provenance, context_verified=plan is not None,
                current_revision=plan.revision if plan else None,
                revision_matches=plan is not None and plan.revision == allocation.plan_revision,
                operation_date=plan.operation_date.isoformat() if plan else None,
                service_ref=plan.service_ref if plan else None, menu_id=str(plan.menu_id) if plan else None,
                recipient_refs=[]))
            if recipient is not None and recipient.recipient_ref not in context["recipient_refs"]:
                context["recipient_refs"].append(recipient.recipient_ref)
        if receipt is not None:
            group[2][receipt.receipt_line_id] = receipt
            group[4][receipt.receipt_line_id] = (received_at, receipt_ref)
        if lot is not None:
            group[3][lot.lot_id] = dict(lot_id=str(lot.lot_id), receipt_id=str(lot.receipt_id),
                item_code=lot.item_code, item_version=lot.item_version, quantity=_q(lot.quantity), original_unit=lot.original_unit,
                mass_basis=lot.mass_basis)
    for key in sorted(grouped, key=str):
        line, contexts, receipts, lots, receipt_sources = grouped[key]
        observations = list(receipts.values())
        complete = bool(observations) and all(x.received_quantity is not None for x in observations)
        known = exact_sum(x.received_quantity for x in observations if x.received_quantity is not None)
        received = known if complete else None
        ordered = line.ordered_quantity
        variance = exact_difference(received, ordered) if received is not None and ordered is not None else None
        state = ("missing_ordered" if ordered is None else "no_receipt_record" if not observations
                 else "missing_received" if received is None else "over" if variance > 0
                 else "under" if variance < 0 else "matched")
        result["lines"].append(dict(line_id=str(line.line_id), line_ref=line.line_ref, item_code=line.item_code, item_version=line.item_version,
            original_unit=line.original_unit, mass_basis=line.mass_basis, provenance=line.provenance,
            ordered_quantity=_q(ordered), received_quantity=_q(received), known_received_quantity=_q(known) if any(x.received_quantity is not None for x in observations) else None,
            remaining_quantity=_q(max(variance.copy_negate(), Decimal(0))) if variance is not None else None,
            variance_quantity=_q(variance), reconciliation_status=state,
            stock_comparison="same_unit_basis" if line.original_unit == "kg" else "no_conversion",
            allocations=[{**contexts[k],"recipient_refs":sorted(contexts[k]["recipient_refs"])} for k in sorted(contexts, key=str)],
            receipts=[dict(receipt_line_id=str(x.receipt_line_id), receipt_id=str(x.receipt_id),
                received_at=receipt_sources[x.receipt_line_id][0].isoformat(), receipt_ref=receipt_sources[x.receipt_line_id][1],
                received_quantity=_q(x.received_quantity), original_unit=x.original_unit,
                provenance=x.provenance, source_status=x.source_status)
                for x in sorted(observations,key=lambda x:str(x.receipt_line_id))],
            lots=[lots[k] for k in sorted(lots,key=str)]))
    return result

def _read(session, order_id):
    return _view(session.execute(_query().where(Order.order_id == order_id)).all())

def _context(session, access, values, intent):
    if access is None:
        raise security.Denied(401)
    security.permit(access, values["site_id"], "receipt.create", conceal=True)
    p1._require_site(session, values["organization_id"], values["site_id"], access)
    security.consume_intent(access, intent, "p1", values["site_id"])

def _locked(session, order_id, values):
    order = session.scalar(select(Order).where(Order.order_id == order_id,
        Order.site_id == values["site_id"], Order.organization_id == values["organization_id"],
        Order.operation_date == values["operation_date"]).with_for_update().execution_options(populate_existing=True))
    if order is None:
        raise p1.NotFound("order not found in context")
    # Deterministic parent -> sorted lines -> sorted referenced plans lock order.
    session.scalars(select(Line).where(Line.order_id == order_id).order_by(Line.line_id)
                    .with_for_update().execution_options(populate_existing=True)).all()
    return order

def _replay(session, access, order, action, subject, values):
    operation = session.scalar(select(Operation).where(Operation.order_id == order.order_id,
        Operation.action == action, Operation.subject_ref == subject,
        Operation.business_operation_ref == values["business_operation_ref"]))
    if operation is None:
        return None
    if operation.payload_sha256 != service_plans._fingerprint(values):
        raise security.Denied(409)
    security.complete_intent(access, operation.operation_id, None)
    return {**operation.result, "deduplicated": True}

def _record(session, access, order, action, subject, values, before):
    session.flush()
    identifier = uuid4()
    result = dict(operation_id=str(identifier), deduplicated=False, order=_read(session, order.order_id))
    session.add(Operation(operation_id=identifier, order_id=order.order_id, action=action, subject_ref=subject,
        business_operation_ref=values["business_operation_ref"], payload_sha256=service_plans._fingerprint(values),
        actor_principal_id=access.principal.principal_id, provenance=values["provenance"],
        before=before, result=result, recorded_at=service_plans._now()))
    security.security_audit(session, access.principal.principal_id, Order.__tablename__, order.order_id,
                            action, values["provenance"])
    security.complete_intent(access, identifier, None)
    return result

def _revision(order, values, state):
    if order.revision != values["expected_revision"] or order.status != state:
        raise security.Denied(409)

def _allocation_bound(quantity, allocations):
    known = exact_sum(a["quantity"] for a in allocations if a["quantity"] is not None)
    if quantity is not None and known > quantity:
        raise ValueError("known material allocation exceeds order line")

def _validate_line(values):
    _allocation_bound(values["ordered_quantity"], values["allocations"])
    if values["mass_basis"] is not None:
        p1._validate_basis(values["mass_basis"])
    if values["original_unit"] == "kg" and values["mass_basis"] is None:
        raise ValueError("kg requires explicit mass basis")

def _contexts(session, order, allocations):
    ids = [x["plan_id"] for x in allocations]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate plan allocation")
    plans = {p.plan_id:p for p in session.scalars(select(ServicePlan).where(
        ServicePlan.plan_id.in_(ids), ServicePlan.site_id == order.site_id,
        ServicePlan.organization_id == order.organization_id, ServicePlan.operation_date == order.operation_date
    ).order_by(ServicePlan.plan_id).with_for_update(read=True).execution_options(populate_existing=True))}
    for allocation in allocations:
        plan = plans.get(allocation["plan_id"])
        if plan is None:
            raise p1.NotFound("plan not found in context")
        if plan.revision != allocation["plan_revision"]:
            raise security.Denied(409)
    return plans

def create_order(factory, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        identifier = uuid4()
        created = session.scalar(insert(Order).values(order_id=identifier,
            **{k:values[k] for k in ("organization_id","site_id","operation_date","order_ref","supplier_ref","provenance","source_status")},
            status="draft", revision=1, recorded_at=service_plans._now()).on_conflict_do_nothing(
                constraint="proc_order_identity").returning(Order.order_id))
        order = session.scalar(select(Order).where(Order.organization_id == values["organization_id"],
            Order.site_id == values["site_id"], Order.order_ref == values["order_ref"]).with_for_update())
        replay = _replay(session, access, order, "create", "", values)
        if replay:
            return replay
        if created is None:
            raise security.Denied(409)
        refs = [x["line_ref"] for x in values["lines"]]
        if len(set(refs)) != len(refs):
            raise ValueError("duplicate line reference")
        # Lock the union of all plan refs before inserting any allocation.
        all_contexts = {x["plan_id"]:x for line in values["lines"] for x in line["allocations"]}
        _contexts(session, order, list(all_contexts.values()))
        for item in values["lines"]:
            _validate_line(item)
            _contexts(session, order, item["allocations"])
            line = Line(order_id=order.order_id, **{k:item[k] for k in
                ("line_ref","item_code","item_version","original_unit","mass_basis","ordered_quantity","provenance")})
            session.add(line); session.flush()
            for context in item["allocations"]:
                session.add(Allocation(line_id=line.line_id, **context))
        return _record(session, access, order, "create", "", values, None)

def change_line(factory, order_id, line_id, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        order = _locked(session, order_id, values)
        line = session.get(Line, line_id)
        if line is None or line.order_id != order.order_id:
            raise p1.NotFound("line not found in context")
        replay = _replay(session, access, order, "line", line.line_ref, values)
        if replay:
            return replay
        _revision(order, values, "draft")
        before = _read(session, order_id)
        _allocation_bound(values["ordered_quantity"], values["allocations"])
        _contexts(session, order, values["allocations"])
        old = {a.plan_id:a for a in session.scalars(select(Allocation).where(Allocation.line_id == line_id))}
        # Context removal needs an explicit historical policy, never silently delete rows.
        if not set(old).issubset({a["plan_id"] for a in values["allocations"]}):
            raise ValueError("existing context cannot be removed")
        line.ordered_quantity = values["ordered_quantity"]
        for context in values["allocations"]:
            allocation = old.get(context["plan_id"])
            if allocation is None:
                session.add(Allocation(line_id=line_id, **context))
            else:
                allocation.quantity = context["quantity"]; allocation.plan_revision = context["plan_revision"]
                allocation.provenance = context["provenance"]
        order.revision += 1
        return _record(session, access, order, "line", line.line_ref, values, before)

def transition(factory, order_id, action, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        order = _locked(session, order_id, values)
        replay = _replay(session, access, order, action, "", values)
        if replay:
            return replay
        _revision(order, values, "draft")
        before = _read(session, order_id)
        if action == "finalize":
            if not before["lines"]:
                raise ValueError("finalization requires lines and complete plan allocations")
            all_contexts = []
            for line in before["lines"]:
                allocations = session.scalars(select(Allocation).where(Allocation.line_id == line["line_id"])).all()
                if line["ordered_quantity"] is None or not allocations or any(a.quantity is None for a in allocations):
                    raise ValueError("finalization requires complete quantities and allocations")
                if exact_sum(a.quantity for a in allocations) != Decimal(line["ordered_quantity"]):
                    raise ValueError("plan material allocations must equal ordered quantity")
                all_contexts.extend(dict(plan_id=a.plan_id,plan_revision=a.plan_revision) for a in allocations)
            plans = _contexts(session, order, list({a["plan_id"]:a for a in all_contexts}.values()))
            if any(plans[a["plan_id"]].revision != a["plan_revision"] for a in all_contexts):
                raise security.Denied(409)
            order.status = "finalized"
        elif action == "cancel":
            order.status = "cancelled"
        else:
            raise ValueError("unsupported transition")
        order.revision += 1
        return _record(session, access, order, action, "", values, before)

def receive(factory, order_id, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        security.permit(access, values["site_id"], "lot.create", conceal=True)
        order = _locked(session, order_id, values)
        replay = _replay(session, access, order, "receive", values["receipt_ref"], values)
        if replay:
            return replay
        _revision(order, values, "finalized")
        before = _read(session, order_id)
        ids = [x["line_id"] for x in values["lines"]]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate received line")
        lot_refs = [lot["lot_ref"] for item in values["lines"] for lot in item["lots"]]
        if len(set(lot_refs)) != len(lot_refs):
            raise ValueError("duplicate physical lot reference")
        receipt = P1Receipt(organization_id=order.organization_id, site_id=order.site_id,
            source_ref=values["receipt_ref"], received_at=values["received_at"],
            note=values["provenance"][:500], recorded_at=service_plans._now())
        session.add(receipt);session.flush()
        p1.audit(session, receipt, access.principal.principal_id, entity_id=receipt.receipt_id)
        pending_lots = []
        for item in sorted(values["lines"],key=lambda x:str(x["line_id"])):
            line = session.get(Line, item["line_id"])
            if line is None or line.order_id != order.order_id:
                raise p1.NotFound("line not found in context")
            if item["original_unit"] != line.original_unit:
                raise ValueError("received unit must equal original order unit; no conversion")
            for lot in item["lots"]:
                p1._validate_unit(lot["original_unit"]);p1._validate_basis(lot["mass_basis"])
                if line.mass_basis is not None and lot["mass_basis"] != line.mass_basis:
                    raise ValueError("lot mass basis differs from order")
            if line.original_unit == "kg" and item["received_quantity"] is not None:
                if exact_sum(x["quantity"] for x in item["lots"]) != item["received_quantity"]:
                    raise ValueError("kg receipt must reconcile with explicitly measured lot quantities")
            received = Received(line_id=line.line_id, receipt_id=receipt.receipt_id,
                **{k:item[k] for k in ("received_quantity","original_unit","provenance","source_status")})
            session.add(received);session.flush()
            for observed in item["lots"]:
                pending_lots.append((received.receipt_line_id, line, observed))
        # New stock identities also have a global deterministic insertion order across order locks.
        for receipt_line_id, line, observed in sorted(pending_lots, key=lambda row:row[2]["lot_ref"]):
            lot = P1Lot(receipt_id=receipt.receipt_id, organization_id=order.organization_id,
                site_id=order.site_id, item_code=line.item_code, item_version=line.item_version,
                **observed, recorded_at=service_plans._now())
            session.add(lot);session.flush()
            p1.add_audit(session, entity_type=P1Lot.__tablename__, entity_id=lot.lot_id,
                         action="created", actor=access.principal.principal_id)
            session.add(LotLink(receipt_line_id=receipt_line_id,lot_id=lot.lot_id))
        order.revision += 1
        return _record(session, access, order, "receive", values["receipt_ref"], values, before)

def read_order(factory, order_id, site_id, operation_date, access=None, intent=None):
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory, access) as session:
        security.permit(access, site_id, "receipt.read", conceal=True)
        return _view(session.execute(_query().where(Order.order_id == order_id,
            Order.site_id == site_id,Order.operation_date == operation_date)).all())

def lookup(factory, site_id, order_ref, business_operation_ref, intent_id, action="create", subject_ref="", access=None, intent=None):
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory, access) as session:
        security.permit(access, site_id, "receipt.read", conceal=True)
        query = (_query().add_columns(Operation.operation_id).join(Operation,Operation.order_id == Order.order_id)
            .join(WriteIntent,WriteIntent.result_id == Operation.operation_id).where(
                Order.site_id == site_id,Order.order_ref == order_ref,
                Operation.action == action,Operation.subject_ref == subject_ref,
                Operation.business_operation_ref == business_operation_ref,
                WriteIntent.intent_id == intent_id,WriteIntent.principal_id == access.principal.principal_id,
                WriteIntent.site_id == site_id,WriteIntent.kind == "p1",WriteIntent.state == "committed"))
        rows = session.execute(query).all()
        if not rows:
            raise p1.NotFound("order not found in context")
        return dict(intent_id=str(intent_id),operation_id=str(rows[0][-1]),action=action,subject_ref=subject_ref,
                    business_operation_ref=business_operation_ref,order=_view(rows))


def add_line(factory, order_id, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        order = _locked(session, order_id, values)
        replay = _replay(session, access, order, "add_line", values["line_ref"], values)
        if replay:
            return replay
        _revision(order, values, "draft")
        before = _read(session, order_id)
        _validate_line(values)
        _contexts(session, order, values["allocations"])
        line = Line(order_id=order_id, **{k:values[k] for k in
            ("line_ref","item_code","item_version","original_unit","mass_basis","ordered_quantity","provenance")})
        session.add(line);session.flush()
        for allocation in values["allocations"]:
            session.add(Allocation(line_id=line.line_id, **allocation))
        order.revision += 1
        return _record(session, access, order, "add_line", values["line_ref"], values, before)
