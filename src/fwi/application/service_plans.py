"""Atomic site/day/service/menu plans; recipes are components, never extra recipient portions."""
from datetime import datetime, timezone
import hashlib
import json
from uuid import uuid4
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from fwi.application import p1, security
from fwi.infrastructure.database.models_p1 import P1Menu
from fwi.infrastructure.database.models_service_plans import ServicePlan, ServiceAllocation, ServicePlanOperation


def _now():
    return datetime.now(timezone.utc)


def _fingerprint(values):
    return hashlib.sha256(json.dumps(values, sort_keys=True, default=str, separators=(",", ":")).encode()).hexdigest()


def _context(session, access, values, intent):
    if access is None:
        raise security.Denied(401)
    security.permit(access, values["site_id"], "service.create", conceal=True)
    p1._require_site(session, values["organization_id"], values["site_id"], access)
    security.consume_intent(access, intent, "p1", values["site_id"])


def _locked(session, plan_id, values):
    plan = session.scalar(select(ServicePlan).where(
        ServicePlan.plan_id == plan_id, ServicePlan.site_id == values["site_id"],
        ServicePlan.organization_id == values["organization_id"],
        ServicePlan.operation_date == values["operation_date"]).with_for_update())
    if plan is None:
        raise p1.NotFound("service plan not found in context")
    return plan


def _allocations(session, plan):
    return session.scalars(select(ServiceAllocation).where(
        ServiceAllocation.plan_id == plan.plan_id).order_by(ServiceAllocation.recipient_ref)).all()


def _view(session, plan, *, rows=None):
    if rows is None:
        rows = _allocations(session, plan)
    complete = bool(rows) and all(r.allocated_portions is not None for r in rows)
    return dict(plan_id=str(plan.plan_id), organization_id=str(plan.organization_id),
                site_id=str(plan.site_id), operation_date=plan.operation_date.isoformat(),
                service_ref=plan.service_ref, menu_id=str(plan.menu_id), total_portions=plan.total_portions,
                status=plan.status, revision=plan.revision, provenance=plan.provenance,
                recorded_at=plan.recorded_at.astimezone(timezone.utc).isoformat(),
                finalized_at=plan.finalized_at.astimezone(timezone.utc).isoformat() if plan.finalized_at else None,
                allocated_portions=sum(r.allocated_portions for r in rows) if complete else None,
                missing_allocations=sum(r.allocated_portions is None for r in rows),
                allocations=[dict(allocation_id=str(r.allocation_id), recipient_ref=r.recipient_ref,
                                  allocated_portions=r.allocated_portions, provenance=r.provenance,
                                  recorded_at=r.recorded_at.astimezone(timezone.utc).isoformat()) for r in rows])


def _replay(session, access, plan, action, subject, values):
    operation = session.scalar(select(ServicePlanOperation).where(
        ServicePlanOperation.plan_id == plan.plan_id, ServicePlanOperation.action == action,
        ServicePlanOperation.subject_ref == subject,
        ServicePlanOperation.business_operation_ref == values["business_operation_ref"]))
    if operation is None:
        return None
    if operation.payload_sha256 != _fingerprint(values):
        raise security.Denied(409)
    security.complete_intent(access, operation.operation_id, None)
    # A replay returns the original operation snapshot, not a newly applied change.
    return {**operation.result, "deduplicated": True}


def _record(session, access, plan, action, subject, values, before):
    identifier = uuid4()
    result = dict(operation_id=str(identifier), deduplicated=False, plan=_view(session, plan))
    operation = ServicePlanOperation(
        operation_id=identifier, plan_id=plan.plan_id, action=action, subject_ref=subject,
        business_operation_ref=values["business_operation_ref"], payload_sha256=_fingerprint(values),
        actor_principal_id=access.principal.principal_id, provenance=values["provenance"],
        before=before, result=result, recorded_at=_now())
    session.add(operation)
    security.security_audit(session, access.principal.principal_id, ServicePlan.__tablename__,
                            plan.plan_id, action, values["provenance"])
    security.complete_intent(access, identifier, None)
    return result


def _draft(plan, values):
    if plan.status != "draft" or plan.revision != values["expected_revision"]:
        raise security.Denied(409)


def _within_total(session, plan):
    known = sum(r.allocated_portions for r in _allocations(session, plan)
                if r.allocated_portions is not None)
    if plan.total_portions is not None and known > plan.total_portions:
        raise ValueError("allocated portions exceed planned total")


def create_plan(factory, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        menu = session.get(P1Menu, values["menu_id"])
        if menu is None or menu.site_id != values["site_id"] or menu.organization_id != values["organization_id"]:
            raise p1.NotFound("menu not found in context")
        identifier = uuid4()
        created = session.scalar(insert(ServicePlan).values(
            plan_id=identifier, organization_id=values["organization_id"], site_id=values["site_id"],
            operation_date=values["operation_date"], service_ref=values["service_ref"], menu_id=values["menu_id"],
            total_portions=values["total_portions"], status="draft", revision=1,
            provenance=values["provenance"], recorded_at=_now(), finalized_at=None
        ).on_conflict_do_nothing(constraint="p1_service_plan_identity").returning(ServicePlan.plan_id))
        plan = session.scalar(select(ServicePlan).where(
            ServicePlan.organization_id == values["organization_id"], ServicePlan.site_id == values["site_id"],
            ServicePlan.operation_date == values["operation_date"], ServicePlan.service_ref == values["service_ref"],
            ServicePlan.menu_id == values["menu_id"]).with_for_update())
        replay = _replay(session, access, plan, "create", "", values)
        if replay is not None:
            return replay
        if created is None:
            raise security.Denied(409)
        return _record(session, access, plan, "create", "", values, None)


def set_total(factory, plan_id, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        plan = _locked(session, plan_id, values)
        replay = _replay(session, access, plan, "total", "", values)
        if replay is not None:
            return replay
        _draft(plan, values)
        before = _view(session, plan)
        plan.total_portions = values["total_portions"]
        _within_total(session, plan)
        plan.revision += 1
        return _record(session, access, plan, "total", "", values, before)


def allocate(factory, plan_id, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        plan = _locked(session, plan_id, values)
        subject = values["recipient_ref"]
        replay = _replay(session, access, plan, "allocate", subject, values)
        if replay is not None:
            return replay
        _draft(plan, values)
        before = _view(session, plan)
        record = session.scalar(select(ServiceAllocation).where(
            ServiceAllocation.plan_id == plan.plan_id, ServiceAllocation.recipient_ref == subject))
        if record is None:
            record = ServiceAllocation(plan_id=plan.plan_id, recipient_ref=subject,
                                       allocated_portions=values["allocated_portions"],
                                       provenance=values["provenance"], recorded_at=_now())
            session.add(record)
        else:
            record.allocated_portions = values["allocated_portions"]
            record.provenance = values["provenance"]
            record.recorded_at = _now()
        _within_total(session, plan)
        plan.revision += 1
        return _record(session, access, plan, "allocate", subject, values, before)


def finalize(factory, plan_id, values, access=None, intent=None):
    with p1.unit(factory, access) as session:
        _context(session, access, values, intent)
        plan = _locked(session, plan_id, values)
        replay = _replay(session, access, plan, "finalize", "", values)
        if replay is not None:
            return replay
        _draft(plan, values)
        before = _view(session, plan)
        rows = _allocations(session, plan)
        if plan.total_portions is None or not rows or any(r.allocated_portions is None for r in rows):
            raise ValueError("finalization requires a total and complete recipient allocations")
        if sum(r.allocated_portions for r in rows) != plan.total_portions:
            raise ValueError("final allocations must equal planned total")
        plan.status = "finalized"
        plan.finalized_at = _now()
        plan.revision += 1
        return _record(session, access, plan, "finalize", "", values, before)


def read_plan(factory, plan_id, site_id, operation_date, access=None, intent=None):
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory, access) as session:
        security.permit(access, site_id, "service.read", conceal=True)
        # One statement snapshot: separate SELECTs can mix revisions under READ COMMITTED.
        records = session.execute(select(ServicePlan, ServiceAllocation).outerjoin(
            ServiceAllocation, ServiceAllocation.plan_id == ServicePlan.plan_id).where(
            ServicePlan.plan_id == plan_id, ServicePlan.site_id == site_id,
            ServicePlan.operation_date == operation_date).order_by(
                ServiceAllocation.recipient_ref)).all()
        if not records:
            raise p1.NotFound("service plan not found in context")
        return _view(session, records[0][0],
                     rows=[allocation for _, allocation in records if allocation is not None])


def lookup_create(factory, site_id, operation_date, service_ref, menu_id,
                  business_operation_ref, intent_id, access=None, intent=None):
    """Confirm only the exact committed private intent and stable business identity."""
    from fwi.infrastructure.database.models import WriteIntent
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory, access) as session:
        security.permit(access, site_id, "service.read", conceal=True)
        # Receipt identity and current plan/allocation data share one statement snapshot.
        records = session.execute(select(ServicePlan, ServiceAllocation, ServicePlanOperation.operation_id)
            .join(ServicePlanOperation, ServicePlanOperation.plan_id == ServicePlan.plan_id)
            .join(WriteIntent, WriteIntent.result_id == ServicePlanOperation.operation_id)
            .outerjoin(ServiceAllocation, ServiceAllocation.plan_id == ServicePlan.plan_id)
            .where(ServicePlan.site_id == site_id, ServicePlan.operation_date == operation_date,
                   ServicePlan.service_ref == service_ref, ServicePlan.menu_id == menu_id,
                   ServicePlanOperation.action == "create", ServicePlanOperation.subject_ref == "",
                   ServicePlanOperation.business_operation_ref == business_operation_ref,
                   WriteIntent.intent_id == intent_id, WriteIntent.site_id == site_id,
                   WriteIntent.principal_id == access.principal.principal_id,
                   WriteIntent.kind == "p1", WriteIntent.state == "committed")
            .order_by(ServiceAllocation.recipient_ref)).all()
        if not records:
            raise p1.NotFound("service plan not found in context")
        return dict(intent_id=str(intent_id), operation_id=str(records[0][2]),
                    business_operation_ref=business_operation_ref,
                    plan=_view(session, records[0][0],
                               rows=[row[1] for row in records if row[1] is not None]))


def read_menus(factory, site_id, access=None, intent=None):
    """Persisted operational menus only; no public-reference or fixture fallback."""
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory, access) as session:
        security.permit(access, site_id, "menu.read", conceal=True)
        rows = session.scalars(select(P1Menu).where(P1Menu.site_id == site_id)
                               .order_by(P1Menu.menu_code, P1Menu.menu_id)).all()
        return [dict(menu_id=str(m.menu_id), organization_id=str(m.organization_id),
                     site_id=str(m.site_id), menu_code=m.menu_code, name=m.name,
                     recorded_at=m.recorded_at) for m in rows]
