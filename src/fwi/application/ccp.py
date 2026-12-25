"""CCP observations and immutable SOP versions. No safety/release decision is inferred."""
from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4
import hashlib
from sqlalchemy import select, text
from fwi.application import p1, security, service_plans
from fwi.infrastructure.database.models import WriteIntent
from fwi.infrastructure.database.models_p1 import P1Lot, P1ProductionBatch, P1BatchIO
from fwi.infrastructure.database.models_service_plans import ServicePlan
from fwi.infrastructure.database.models_execution import Execution, ExecutionDispatch
from fwi.infrastructure.database.models_ccp import CCPAuthority, CCPSop, CCPObservation, CCPEntry, CCPOperation

NOTE='Recorded observation is not a food safety, compliance or release verdict. Critical limits require validated SOP; no stock or cost mutation.'

def _view(record):
    result={}
    for col in record.__table__.columns:
        value=getattr(record,col.name)
        if value is None or isinstance(value,(str,int,bool)):result[col.name]=value
        elif isinstance(value,Decimal):result[col.name]=format(value,'f')
        elif isinstance(value,datetime):result[col.name]=value.astimezone(timezone.utc).isoformat()
        elif hasattr(value,'isoformat'):result[col.name]=value.isoformat()
        else:result[col.name]=str(value)
    return result

def _lock(session,scope):
    # Stable transaction-local serialization, including first-create identities; never session locks.
    identifier=int.from_bytes(hashlib.sha256(scope.encode()).digest()[:8], 'big',signed=True)
    session.execute(text('SELECT pg_advisory_xact_lock(:key)'),{'key':identifier})

def _authority(access,site,action):
    security.permit(access,site,'service.create',conceal=True)
    grant=access.session.scalar(select(CCPAuthority).where(CCPAuthority.site_id==site,
        CCPAuthority.principal_id==access.principal.principal_id,CCPAuthority.action==action).with_for_update())
    if grant is None:raise security.Denied(403)

def _sop(session,identifier,values):
    record=session.scalar(select(CCPSop).where(CCPSop.sop_version_id==identifier,
        CCPSop.site_id==values['site_id'],CCPSop.organization_id==values['organization_id']).with_for_update())
    if record is None:raise p1.NotFound('SOP version not found in site')
    return record

def _approved(session,sop):
    return sop.validation_status=='needs_validation' and session.scalar(select(CCPEntry.entry_id).where(
        CCPEntry.sop_version_id==sop.sop_version_id,CCPEntry.kind=='sop_approval')) is not None

def _references(session,v):
    # References are facts, not permission to move stock. Batch before lot matches execution locking.
    batch=None
    if v.get('dispatch_id'):
        linked=session.execute(select(ExecutionDispatch,Execution,ServicePlan).join(Execution,
            Execution.execution_id==ExecutionDispatch.execution_id).join(ServicePlan,ServicePlan.plan_id==Execution.plan_id)
            .where(ExecutionDispatch.dispatch_id==v['dispatch_id'],Execution.site_id==v['site_id'],
                Execution.organization_id==v['organization_id'])).one_or_none()
        if linked is None or linked[2].operation_date!=v['operation_date'] or linked[2].service_ref!=v['service_ref']:
            raise p1.NotFound('dispatch context not found')
        batch=linked[1].batch_id
        if v.get('batch_id') and v['batch_id']!=batch:raise ValueError('dispatch and batch disagree')
    if v.get('batch_id'):batch=v['batch_id']
    if batch:
        found=session.scalar(select(P1ProductionBatch).where(P1ProductionBatch.batch_id==batch,
            P1ProductionBatch.site_id==v['site_id'],P1ProductionBatch.organization_id==v['organization_id'],
            P1ProductionBatch.operation_date==v['operation_date']).with_for_update(read=True))
        if found is None:raise p1.NotFound('batch context not found')
        context=session.execute(select(Execution,ServicePlan).join(ServicePlan,ServicePlan.plan_id==Execution.plan_id)
            .where(Execution.batch_id==batch,Execution.site_id==v['site_id'],ServicePlan.operation_date==v['operation_date'],
                ServicePlan.service_ref==v['service_ref'])).one_or_none()
        if context is None:raise p1.NotFound('batch service context not found')
    if v.get('lot_id'):
        lot=session.scalar(select(P1Lot).where(P1Lot.lot_id==v['lot_id'],P1Lot.site_id==v['site_id'],
            P1Lot.organization_id==v['organization_id']).with_for_update(read=True))
        if lot is None:raise p1.NotFound('lot context not found')
        if batch and session.scalar(select(P1BatchIO.io_id).where(P1BatchIO.batch_id==batch,
            P1BatchIO.source_lot_id==lot.lot_id,P1BatchIO.io_kind=='input')) is None:
            raise ValueError('Lot not bound as production input; do not infer a relationship')

def _result(session,record):
    if isinstance(record,CCPObservation):
        return read_observation(None,record.observation_id,record.site_id,session=session)
    return {**_view(record),'note':NOTE}

def command(factory,action,values,identifier=None,access=None,intent=None):
    if access is None:raise security.Denied(401)
    with p1.unit(factory,access) as session:
        site=values['site_id'];actor=access.principal.principal_id
        if action in ('approve_sop','verification'):_authority(access,site,'approve_sop' if action=='approve_sop' else 'verify')
        else:security.permit(access,site,'service.create',conceal=True)
        p1._require_site(session,values['organization_id'],site,access)
        security.consume_intent(access,intent,'p1',site)
        bound={**values,'action':action,'target_id':identifier}
        fingerprint=service_plans._fingerprint(bound)
        _lock(session,'ccp-operation:'+str(site)+':'+values['business_operation_ref'])
        previous=session.scalar(select(CCPOperation).where(CCPOperation.site_id==site,
            CCPOperation.business_operation_ref==values['business_operation_ref']))
        if previous:
            if previous.action!=action or previous.payload_sha256!=fingerprint:raise security.Denied(409)
            security.complete_intent(access,previous.operation_id,None)
            return {**previous.result,'deduplicated':True}
        payload={k:v for k,v in values.items() if k not in ('business_operation_ref',)}
        if action=='sop':
            _lock(session,'ccp-sop:'+str(site)+':'+values['sop_ref'])
            latest=session.scalar(select(CCPSop.version).where(CCPSop.site_id==site,CCPSop.sop_ref==values['sop_ref']).order_by(CCPSop.version.desc()).limit(1)) or 0
            if values['version']!=latest+1:raise security.Denied(409)
            record=CCPSop(**payload,actor_principal_id=actor,recorded_at=security.now())
        elif action=='approve_sop':
            sop=_sop(session,identifier,values)
            if sop.actor_principal_id==actor:raise security.Denied(403)
            if sop.validation_status!='needs_validation' or (sop.lower_limit is None and sop.upper_limit is None):
                raise ValueError('SOP must contain explicit source-backed limits before approval')
            if session.scalar(select(CCPEntry.entry_id).where(CCPEntry.sop_version_id==identifier)) is not None:raise security.Denied(409)
            record=CCPEntry(sop_version_id=identifier,kind='sop_approval',revision=1,
                detail=values['validation_evidence'],actor_principal_id=actor,provenance=values['provenance'],
                occurred_at=security.now(),recorded_at=security.now())
        elif action=='observation':
            _lock(session,'ccp-observation:'+str(site)+':'+values['observation_ref'])
            if session.scalar(select(CCPObservation.observation_id).where(CCPObservation.site_id==site,
                CCPObservation.observation_ref==values['observation_ref'])) is not None:raise security.Denied(409)
            assessment='needs_validation'
            if values['sop_version_id']:
                sop=_sop(session,values['sop_version_id'],values)
                if (sop.stage!=values['stage'] or sop.service_ref!=values['service_ref'] or sop.original_unit!=values['original_unit']
                    or values['operation_date']<sop.effective_from or sop.effective_until and values['operation_date']>sop.effective_until):
                    raise ValueError('SOP scope/unit/effective period mismatch; no conversion')
                if _approved(session,sop):
                    value=values['value'];assessment='missing' if value is None else 'outside_validated_limits' if (
                        sop.lower_limit is not None and value<sop.lower_limit or sop.upper_limit is not None and value>sop.upper_limit) else 'within_validated_limits'
            _references(session,values)
            offset=values['observed_at'].strftime('%z');offset=offset[:3]+':'+offset[3:]
            record=CCPObservation(**payload,assessment_status=assessment,observed_offset=offset,
                actor_principal_id=actor,recorded_at=security.now())
        elif action in ('deviation','correction','verification'):
            record=session.scalar(select(CCPObservation).where(CCPObservation.observation_id==identifier,
                CCPObservation.site_id==site,CCPObservation.organization_id==values['organization_id']).with_for_update())
            if record is None:raise p1.NotFound('observation not found')
            # Never reinterpret an older unvalidated observation following a later SOP approval.
            if record.assessment_status in ('needs_validation','missing'):raise ValueError('Validated observed SOP fact required')
            sop=_sop(session,record.sop_version_id,values)
            if not _approved(session,sop):raise ValueError('SOP not validated')
            history=session.scalars(select(CCPEntry).where(CCPEntry.observation_id==identifier).order_by(CCPEntry.revision)).all()
            revision=history[-1].revision if history else 1
            if values['expected_revision']!=revision:raise security.Denied(409)
            parent=next((e for e in history if e.entry_id==values['parent_entry_id']),None)
            if action=='deviation':
                if parent is not None or values['parent_entry_id'] is not None or record.assessment_status!='outside_validated_limits':raise ValueError('Outside-limit fact without parent required')
            elif parent is None or parent.kind!=('deviation' if action=='correction' else 'correction'):
                raise ValueError('Relevant previous deviation/correction required')
            if action=='verification' and actor in (parent.actor_principal_id,record.actor_principal_id):raise security.Denied(403)
            record=CCPEntry(observation_id=identifier,parent_entry_id=values['parent_entry_id'],kind=action,
                revision=revision+1,detail=values['detail'],actor_principal_id=actor,provenance=values['provenance'],
                occurred_at=values['occurred_at'],recorded_at=security.now())
        else:raise ValueError('Unsupported CCP action')
        session.add(record);session.flush()
        primary=list(record.__table__.primary_key.columns)[0].name
        security.security_audit(session,actor,record.__tablename__,getattr(record,primary),action,values['provenance'])
        operation_id=uuid4();result=dict(operation_id=str(operation_id),deduplicated=False,record=_result(session,record))
        session.add(CCPOperation(operation_id=operation_id,site_id=site,business_operation_ref=values['business_operation_ref'],
            action=action,payload_sha256=fingerprint,actor_principal_id=actor,result=result,recorded_at=security.now()))
        security.complete_intent(access,operation_id,None)
        return result

def read_observation(factory,identifier,site_id,access=None,intent=None,session=None):
    if session is None:
        if access is None:raise security.Denied(401)
        security.permit(access,site_id,'service.read',conceal=True)
        session=access.session
    # One SELECT: observation and all ordered entries from a single MVCC snapshot.
    data=session.execute(select(CCPObservation,CCPEntry).outerjoin(CCPEntry,
        CCPEntry.observation_id==CCPObservation.observation_id).where(CCPObservation.observation_id==identifier,
        CCPObservation.site_id==site_id).order_by(CCPEntry.revision)).all()
    if not data:raise p1.NotFound('observation not found')
    history=[_view(row[1]) for row in data if row[1] is not None]
    return {**_view(data[0][0]),'revision':history[-1]['revision'] if history else 1,'history':history,'note':NOTE}

def read_sop(factory,identifier,site_id,access=None,intent=None):
    if access is None:raise security.Denied(401)
    security.permit(access,site_id,'service.read',conceal=True)
    data=access.session.execute(select(CCPSop,CCPEntry).outerjoin(CCPEntry,CCPEntry.sop_version_id==CCPSop.sop_version_id)
        .where(CCPSop.sop_version_id==identifier,CCPSop.site_id==site_id)).one_or_none()
    if data is None:raise p1.NotFound('SOP not found')
    return {**_view(data[0]),'approval':_view(data[1]) if data[1] else None,'note':NOTE}

def lookup(factory,site_id,business_operation_ref,intent_id,access=None,intent=None):
    if access is None:raise security.Denied(401)
    security.permit(access,site_id,'service.read',conceal=True)
    row=access.session.execute(select(CCPOperation).join(WriteIntent,
        WriteIntent.result_id==CCPOperation.operation_id).where(CCPOperation.site_id==site_id,
        CCPOperation.business_operation_ref==business_operation_ref,WriteIntent.intent_id==intent_id,
        WriteIntent.site_id==site_id,WriteIntent.principal_id==access.principal.principal_id,
        WriteIntent.kind=='p1',WriteIntent.state=='committed')).scalar_one_or_none()
    if row is None:raise p1.NotFound('Committed CCP operation not found')
    # Historical result is explicitly labeled, not acknowledged as a fresh entity snapshot.
    return dict(operation_id=str(row.operation_id),intent_id=str(intent_id),historical_result=row.result,
        note='Commit confirmed; read entity GET for latest snapshot. No POST replay.')
