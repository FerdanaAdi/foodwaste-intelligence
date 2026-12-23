"""One stock ledger, exact observations and registered-intent business recovery."""
from uuid import uuid4
from sqlalchemy import select
from fwi.application import p1, security, service_plans
from fwi.domain import operations
from fwi.infrastructure.database.models import WriteIntent, WasteEvent
from fwi.infrastructure.database.models_p1 import P1ProductionBatch as Batch, P1Recipe, P1Lot, P1BatchIO as IO, P1InventoryMovement as Movement
from fwi.infrastructure.database.models_service_plans import ServicePlan as Plan, ServiceAllocation
from fwi.infrastructure.database.models_execution import Execution as Run, ExecutionInput as Input, ExecutionDispatch as Dispatch, ExecutionOperation as Operation


def _query():
    return (select(Run,Batch,Plan,Input,IO,Movement,Dispatch,ServiceAllocation)
        .select_from(Run).join(Batch,Batch.batch_id==Run.batch_id)
        .join(Plan,Plan.plan_id==Run.plan_id)
        .outerjoin(Input,Input.execution_id==Run.execution_id)
        .outerjoin(IO,IO.io_id==Input.io_id).outerjoin(Movement,Movement.movement_id==Input.movement_id)
        .outerjoin(Dispatch,Dispatch.execution_id==Run.execution_id)
        .outerjoin(ServiceAllocation,ServiceAllocation.plan_id==Plan.plan_id))


def _view(rows):
    if not rows:
        raise p1.NotFound("execution not found in context")
    run,batch,plan=rows[0][:3]
    inputs={};dispatches={};recipients={}
    def reconciliation(value):
        return "missing" if value is None else "over" if value>0 else "under" if value<0 else "matched"
    for row in rows:
        link,io,movement,dispatch,recipient=row[3:8]
        if link is not None:
            inputs[str(io.io_id)]=dict(io_id=str(io.io_id),movement_id=str(movement.movement_id),
                lot_id=str(io.source_lot_id),quantity=str(io.quantity),original_unit=io.original_unit,
                mass_basis=io.mass_basis,occurred_at=io.occurred_at.isoformat(),provenance=link.provenance)
        if dispatch is not None:
            serving_difference=(dispatch.served_portions-dispatch.dispatched_portions
                if dispatch.served_portions is not None and dispatch.dispatched_portions is not None else None)
            dispatches[str(dispatch.dispatch_id)]=dict(dispatch_id=str(dispatch.dispatch_id),
                serving_variance_portions=serving_difference,serving_reconciliation_status=reconciliation(serving_difference),
                recipient_ref=dispatch.recipient_ref,dispatched_portions=dispatch.dispatched_portions,
                served_portions=dispatch.served_portions,leftover_event_id=str(dispatch.leftover_event_id) if dispatch.leftover_event_id else None,
                provenance=dispatch.provenance,occurred_at=dispatch.occurred_at.isoformat())
        if recipient is not None:
            recipients[recipient.recipient_ref]=dict(recipient_ref=recipient.recipient_ref,
                allocated_portions=recipient.allocated_portions,provenance=recipient.provenance)
    dispatched=[d["dispatched_portions"] for d in dispatches.values()]
    served=[d["served_portions"] for d in dispatches.values()]
    complete=bool(dispatched) and all(v is not None for v in dispatched)
    total=sum(dispatched) if complete else None
    difference=total-run.actual_portions if total is not None and run.actual_portions is not None else None
    return dict(execution_id=str(run.execution_id),batch_id=str(run.batch_id),plan_id=str(run.plan_id),
        plan_revision=run.plan_revision,current_plan_revision=plan.revision,
        organization_id=str(run.organization_id),site_id=str(run.site_id),operation_date=batch.operation_date.isoformat(),
        menu_id=str(plan.menu_id),service_ref=plan.service_ref,revision=run.revision,
        actual_portions=run.actual_portions,plan_total_portions_context=plan.total_portions,
        dispatched_portions=total,
        known_dispatched_portions=sum(v for v in dispatched if v is not None) if any(v is not None for v in dispatched) else None,
        served_portions=sum(served) if served and all(v is not None for v in served) else None,
        dispatch_variance_portions=difference,
        reconciliation_status=reconciliation(difference),
        waste_mass=None,reportable_mass=None,provenance=run.provenance,
        inputs=[inputs[k] for k in sorted(inputs)],dispatches=[dispatches[k] for k in sorted(dispatches)],
        recipients=[recipients[k] for k in sorted(recipients)],
        distinct_leftover_event_count=len({d["leftover_event_id"] for d in dispatches.values() if d["leftover_event_id"]}),
        note="Plan total is shared context, not a batch allocation. Portion differences are not confirmed waste; no yield, mass conversion or effective measurement selected")


def _read(session,identifier):
    return _view(session.execute(_query().where(Run.execution_id==identifier)).all())


def _context(session,access,values,intent):
    if access is None:
        raise security.Denied(401)
    security.permit(access,values["site_id"],"batch.create",conceal=True)
    p1._require_site(session,values["organization_id"],values["site_id"],access)
    security.consume_intent(access,intent,"p1",values["site_id"])


def _batch(session,identifier,values):
    batch=session.scalar(select(Batch).where(Batch.batch_id==identifier,
        Batch.site_id==values["site_id"],Batch.organization_id==values["organization_id"],
        Batch.operation_date==values["operation_date"]).with_for_update().execution_options(populate_existing=True))
    if batch is None:
        raise p1.NotFound("batch not found in context")
    return batch


def _plan(session,run):
    plan=session.scalar(select(Plan).where(Plan.plan_id==run.plan_id,Plan.site_id==run.site_id,
        Plan.organization_id==run.organization_id).with_for_update(read=True).execution_options(populate_existing=True))
    if plan is None:
        raise p1.NotFound("plan not found in context")
    if plan.revision!=run.plan_revision:
        raise security.Denied(409)
    return plan


def _replay(session,access,run,action,values):
    operation=session.scalar(select(Operation).where(Operation.execution_id==run.execution_id,
        Operation.business_operation_ref==values["business_operation_ref"]))
    if operation is None:
        return None
    if operation.action!=action or operation.payload_sha256!=service_plans._fingerprint(values):
        raise security.Denied(409)
    security.complete_intent(access,operation.operation_id,None)
    return {**operation.result,"deduplicated":True}


def _record(session,access,run,action,values,before):
    session.flush()
    identifier=uuid4()
    result=dict(operation_id=str(identifier),deduplicated=False,execution=_read(session,run.execution_id))
    session.add(Operation(operation_id=identifier,execution_id=run.execution_id,action=action,
        business_operation_ref=values["business_operation_ref"],payload_sha256=service_plans._fingerprint(values),
        actor_principal_id=access.principal.principal_id,provenance=values["provenance"],
        before=before,result=result,recorded_at=service_plans._now()))
    security.security_audit(session,access.principal.principal_id,Run.__tablename__,run.execution_id,action,values["provenance"])
    security.complete_intent(access,identifier,None)
    return result


def create(factory,values,access=None,intent=None):
    with p1.unit(factory,access) as session:
        _context(session,access,values,intent)
        batch=_batch(session,values["batch_id"],values)
        run=session.scalar(select(Run).where(Run.batch_id==batch.batch_id).with_for_update())
        if run is not None:
            replay=_replay(session,access,run,"create",values)
            if replay:
                return replay
            raise security.Denied(409)
        # Legacy input observations cannot be retrospectively claimed as stock deductions.
        if session.scalar(select(IO.io_id).where(IO.batch_id==batch.batch_id,IO.io_kind=="input").limit(1)):
            raise security.Denied(409)
        if p1._legacy_batch_issue_exists(session,batch):
            raise security.Denied(409)  # No retroactive adoption of already-issued stock.
        run=Run(batch_id=batch.batch_id,plan_id=values["plan_id"],plan_revision=values["plan_revision"],
            organization_id=batch.organization_id,site_id=batch.site_id,revision=1,actual_portions=None,
            provenance=values["provenance"],recorded_at=service_plans._now())
        plan=_plan(session,run)
        recipe=session.get(P1Recipe,batch.recipe_id)
        if plan.operation_date!=batch.operation_date or recipe is None or recipe.menu_id!=plan.menu_id:
            raise p1.NotFound("plan menu/day differs from batch")
        session.add(run);session.flush()
        return _record(session,access,run,"create",values,None)


def change(factory,identifier,action,values,access=None,intent=None):
    with p1.unit(factory,access) as session:
        _context(session,access,values,intent)
        # Read only the scoped parent pointer, then acquire batch -> execution -> plan -> sorted lot locks.
        batch_id=session.scalar(select(Run.batch_id).where(Run.execution_id==identifier,
            Run.site_id==values["site_id"],Run.organization_id==values["organization_id"]))
        if batch_id is None:
            raise p1.NotFound("execution not found in context")
        batch=_batch(session,batch_id,values)
        run=session.scalar(select(Run).where(Run.execution_id==identifier).with_for_update().execution_options(populate_existing=True))
        if action=="inputs":
            security.permit(access,run.site_id,"movement.create",conceal=True)
        elif action=="dispatch":
            security.permit(access,run.site_id,"delivery.create",conceal=True)
            security.permit(access,run.site_id,"service.create",conceal=True)
        replay=_replay(session,access,run,action,values)
        if replay:
            return replay
        if run.revision!=values["expected_revision"]:
            raise security.Denied(409)
        plan=_plan(session,run)
        before=_read(session,identifier)
        if action=="inputs":
            ids=[x["lot_id"] for x in values["items"]]
            if len(ids)!=len(set(ids)):
                raise ValueError("Duplicate lot in one input operation")
            lots={lot.lot_id:lot for lot in session.scalars(select(P1Lot).where(P1Lot.lot_id.in_(ids),
                P1Lot.site_id==run.site_id,P1Lot.organization_id==run.organization_id)
                .order_by(P1Lot.lot_id).with_for_update().execution_options(populate_existing=True))}
            if len(lots)!=len(ids):
                raise p1.NotFound("lot not found in context")
            for item in sorted(values["items"],key=lambda x:str(x["lot_id"])):
                lot=lots[item["lot_id"]]
                if item["original_unit"]!=lot.original_unit or item["mass_basis"]!=lot.mass_basis:
                    raise ValueError("Input must preserve source lot unit/basis; no conversion")
                movements=session.scalars(select(Movement).where(Movement.lot_id==lot.lot_id)).all()
                if not operations.movement_allowed(operations.observed_stock(lot.quantity,movements),"out",item["quantity"]):
                    raise ValueError("Insufficient observed stock")
                movement=Movement(lot_id=lot.lot_id,organization_id=run.organization_id,site_id=run.site_id,
                    movement_type="issue_to_batch",direction="out",quantity=item["quantity"],
                    target_ref=str(batch.batch_id),occurred_at=item["occurred_at"],recorded_at=service_plans._now())
                io=IO(batch_id=batch.batch_id,source_lot_id=lot.lot_id,io_kind="input",quantity=item["quantity"],
                    original_unit=lot.original_unit,mass_basis=lot.mass_basis,occurred_at=item["occurred_at"],recorded_at=service_plans._now())
                session.add_all([movement,io]);session.flush()
                for record,key in [(movement,movement.movement_id),(io,io.io_id)]:
                    p1.add_audit(session,entity_type=record.__tablename__,entity_id=key,action="created",actor=access.principal.principal_id)
                session.add(Input(execution_id=identifier,io_id=io.io_id,movement_id=movement.movement_id,provenance=item["provenance"]))
        elif action=="portions":
            if run.actual_portions is not None:
                raise security.Denied(409)  # No silent replacement of known actual observation.
            run.actual_portions=values["actual_portions"]
        elif action=="dispatch":
            recipient=session.scalar(select(ServiceAllocation).where(ServiceAllocation.plan_id==plan.plan_id,
                ServiceAllocation.recipient_ref==values["recipient_ref"]))
            if recipient is None:
                raise p1.NotFound("recipient not found in plan")
            if values["leftover_event_id"] is not None:
                event=session.get(WasteEvent,values["leftover_event_id"])
                if event is None or event.site_id!=run.site_id or event.organization_id!=run.organization_id:
                    raise p1.NotFound("leftover event not found in site")
                security.permit(access,run.site_id,"event.read",conceal=True)
            observation=Dispatch(execution_id=identifier,**{k:values[k] for k in (
                "recipient_ref","dispatched_portions","served_portions","leftover_event_id","occurred_at","provenance")},
                recorded_at=service_plans._now())
            session.add(observation);session.flush()
            p1.add_audit(session,entity_type=Dispatch.__tablename__,entity_id=observation.dispatch_id,
                action="created",actor=access.principal.principal_id)
        else:
            raise ValueError("Unsupported execution operation")
        run.revision+=1
        return _record(session,access,run,action,values,before)


def read(factory,identifier,site_id,operation_date,access=None,intent=None):
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory,access) as session:
        security.permit(access,site_id,"batch.read",conceal=True)
        return _view(session.execute(_query().where(Run.execution_id==identifier,Run.site_id==site_id,
            Batch.operation_date==operation_date)).all())


def lookup(factory,site_id,batch_id,business_operation_ref,intent_id,access=None,intent=None):
    if access is None:
        raise security.Denied(401)
    with p1.unit(factory,access) as session:
        security.permit(access,site_id,"batch.read",conceal=True)
        rows=session.execute(_query().add_columns(Operation.operation_id)
            .join(Operation,Operation.execution_id==Run.execution_id)
            .join(WriteIntent,WriteIntent.result_id==Operation.operation_id).where(
                Run.site_id==site_id,Run.batch_id==batch_id,Operation.business_operation_ref==business_operation_ref,
                WriteIntent.intent_id==intent_id,WriteIntent.site_id==site_id,
                WriteIntent.principal_id==access.principal.principal_id,WriteIntent.kind=="p1",WriteIntent.state=="committed")).all()
        if not rows:
            raise p1.NotFound("execution not found in context")
        return dict(intent_id=str(intent_id),operation_id=str(rows[0][-1]),execution=_view(rows))
