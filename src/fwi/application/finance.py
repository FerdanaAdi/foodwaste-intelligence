"""Nominal source assertions only. No sum, recognition, valuation, allocation or stock write."""
from datetime import datetime,timezone
from decimal import Decimal
from uuid import uuid4
import hashlib,json
from sqlalchemy import select,text
from fwi.application import p1,security,service_plans
from fwi.infrastructure.database.models import WriteIntent
from fwi.infrastructure.database.models_p1 import P1Lot,P1ProductionBatch,P1BatchIO
from fwi.infrastructure.database.models_procurement import ProcurementOrder as Order,ProcurementLine as Line,ProcurementReceiptLine as ReceiptLine,ProcurementReceiptLot as ReceiptLot
from fwi.infrastructure.database.models_execution import Execution,ExecutionInput
from fwi.infrastructure.database.models_finance import FinanceAuthority as Authority,FinanceFact as Fact,FinanceEntry as Entry,FinanceBinding as Binding,FinanceOperation as Operation
NOTE='Separate source nominal facts only. Categories and cumulative revisions are never summed; no accounting recognition, valuation, allocation, cost per portion/waste or stock change.'

def view(record):
    out={}
    for col in record.__table__.columns:
        v=getattr(record,col.name)
        out[col.name]=(format(v,'f') if isinstance(v,Decimal) else v.astimezone(timezone.utc).isoformat() if isinstance(v,datetime)
            else v if v is None or isinstance(v,(str,int,bool,dict)) else str(v))
    return out

def permit(access,site,action):
    if access is None:raise security.Denied(401)
    security.permit(access,site,'costref.read' if action=='read' else 'costref.create',conceal=True)
    required={'read',action} if action in ('record','review') else {'read'}
    grants=set(access.session.scalars(select(Authority.action).where(Authority.site_id==site,
        Authority.principal_id==access.principal.principal_id).with_for_update()))
    if not required<=grants:raise security.Denied(403)

def lock(session,key):
    value=int.from_bytes(hashlib.sha256(key.encode()).digest()[:8],'big',signed=True)
    session.execute(text('SELECT pg_advisory_xact_lock(:key)'),{'key':value})

def resolve(session,kind,identifier,site,org):
    """Only immutable relationship IDs; never infer amounts/allocations from operational quantities."""
    if kind=='order_line':
        found=session.execute(select(Line,Order).join(Order,Order.order_id==Line.order_id).where(
            Line.line_id==identifier,Order.site_id==site,Order.organization_id==org)).one_or_none()
        if found is None:raise p1.NotFound('Finance target not found in site')
        line,order=found
        return dict(root_ref='order_line:'+str(identifier),order_id=str(order.order_id),order_line_id=str(identifier),
            operation_date=order.operation_date.isoformat(),original_unit=line.original_unit,mass_basis=line.mass_basis)
    if kind=='receipt_line':
        line=session.get(ReceiptLine,identifier)
        if line is None:raise p1.NotFound('Finance receipt line not found')
        data=resolve(session,'order_line',line.line_id,site,org)
        from fwi.infrastructure.database.models_p1 import P1Receipt
        receipt=session.scalar(select(P1Receipt).where(P1Receipt.receipt_id==line.receipt_id,P1Receipt.site_id==site,P1Receipt.organization_id==org))
        if receipt is None:raise p1.NotFound('Finance receipt not found in site')
        return {**data,'receipt_line_id':str(identifier),'receipt_id':str(line.receipt_id),'receipt_unit':line.original_unit}
    if kind=='lot':
        lot=session.scalar(select(P1Lot).where(P1Lot.lot_id==identifier,P1Lot.site_id==site,P1Lot.organization_id==org))
        if lot is None:raise p1.NotFound('Finance lot not found in site')
        link=session.scalar(select(ReceiptLot).where(ReceiptLot.lot_id==identifier))
        data=resolve(session,'receipt_line',link.receipt_line_id,site,org) if link else {'root_ref':'lot:'+str(identifier)}
        return {**data,'lot_id':str(identifier),'lot_unit':lot.original_unit,'lot_mass_basis':lot.mass_basis}
    if kind=='input':
        found=session.execute(select(P1BatchIO,ExecutionInput,Execution,P1ProductionBatch).join(ExecutionInput,
            ExecutionInput.io_id==P1BatchIO.io_id).join(Execution,Execution.execution_id==ExecutionInput.execution_id)
            .join(P1ProductionBatch,P1ProductionBatch.batch_id==Execution.batch_id).where(P1BatchIO.io_id==identifier,
                P1BatchIO.batch_id==Execution.batch_id,P1BatchIO.io_kind=='input',Execution.site_id==site,
                Execution.organization_id==org,P1ProductionBatch.site_id==site,P1ProductionBatch.organization_id==org)).one_or_none()
        if found is None or found[0].source_lot_id is None:raise p1.NotFound('Authoritative production input not found')
        io,link,run,batch=found;data=resolve(session,'lot',io.source_lot_id,site,org)
        return {**data,'io_id':str(identifier),'batch_id':str(batch.batch_id),'execution_id':str(run.execution_id),'plan_id':str(run.plan_id)}
    raise ValueError('Unsupported finance binding')

def legacy_scope(session,kind,identifier,site,org):
    # Global item vocabulary has no site ownership field: fail closed, never fabricate ownership.
    model={'lot':P1Lot,'batch':P1ProductionBatch}.get(kind)
    if model is None:raise ValueError('Item/global ownership cannot be proven; use a scoped lot/batch reference')
    pk=model.lot_id if kind=='lot' else model.batch_id
    target=session.scalar(select(model).where(pk==identifier,model.site_id==site,model.organization_id==org))
    if target is None:raise p1.NotFound('Cost reference target not found in site')
    return target

def snapshot(session,identifier,site):
    rows=session.execute(select(Fact,Entry,Binding).outerjoin(Entry,Entry.fact_id==Fact.fact_id)
        .outerjoin(Binding,Binding.fact_id==Fact.fact_id).where(Fact.fact_id==identifier,Fact.site_id==site)
        .order_by(Entry.revision,Binding.binding_id)).all()
    if not rows:raise p1.NotFound('Finance fact not found')
    entries={str(e.entry_id):view(e) for _,e,_ in rows if e is not None}
    bindings={str(b.binding_id):view(b) for _,_,b in rows if b is not None}
    history=sorted(entries.values(),key=lambda e:e['revision']);nominal=[e for e in history if e['kind']=='nominal'][-1]
    last=history[-1]
    return {**view(rows[0][0]),'revision':last['revision'],'amount':nominal['amount'],'quantity':nominal['quantity'],
        'current_nominal_revision':nominal['revision'],'occurred_at':nominal['occurred_at'],'occurred_offset':nominal['occurred_offset'],
        'review_status':'review_recorded' if last['kind']=='review' else 'not_reviewed',
        'history':history,'bindings':list(bindings.values()),'note':NOTE}

def command(factory,action,values,identifier=None,access=None,intent=None):
    if access is None:raise security.Denied(401)
    with p1.unit(factory,access) as session:
        site=values['site_id'];actor=access.principal.principal_id
        permit(access,site,'review' if action=='review' else 'record')
        p1._require_site(session,values['organization_id'],site,access)
        security.consume_intent(access,intent,'p1',site)
        fingerprint=service_plans._fingerprint({**values,'action':action,'fact_id':identifier})
        lock(session,'finance-op:'+str(site)+':'+values['business_operation_ref'])
        old=session.scalar(select(Operation).where(Operation.site_id==site,Operation.business_operation_ref==values['business_operation_ref']))
        if old:
            if old.action!=action or old.payload_sha256!=fingerprint:raise security.Denied(409)
            security.complete_intent(access,old.operation_id,None);return {**old.result,'deduplicated':True}
        if action=='create':
            # One source charge/category may be traced many times, but recorded nominally once.
            lock(session,'finance-create:'+str(site))
            source_hash=hashlib.sha256(json.dumps([values['source_document_ref'],values['source_line_ref']],ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
            found=session.scalar(select(Fact.fact_id).where(Fact.site_id==site,(
                (Fact.fact_ref==values['fact_ref'])|((Fact.category==values['category'])&((Fact.cost_origin_ref==values['cost_origin_ref'])|(Fact.source_identity_sha256==source_hash))))))
            if found:raise security.Denied(409)
            fact=Fact(**{k:values[k] for k in ['organization_id','site_id','fact_ref','cost_origin_ref','category','source_document_ref','source_line_ref','currency','original_unit','mass_basis','provenance']},
                source_identity_sha256=source_hash,actor_principal_id=actor,recorded_at=security.now())
            session.add(fact);session.flush();revision=1;kind='nominal'
            security.security_audit(session,actor,Fact.__tablename__,fact.fact_id,'created',values['provenance'])
        else:
            fact=session.scalar(select(Fact).where(Fact.fact_id==identifier,Fact.site_id==site,
                Fact.organization_id==values['organization_id']).with_for_update())
            if fact is None:raise p1.NotFound('Finance fact not found')
            previous=snapshot(session,fact.fact_id,site)
            if values['expected_revision']!=previous['revision']:raise security.Denied(409)
            revision=previous['revision']+1;kind={'revise':'nominal','bind':'binding','review':'review'}.get(action)
            if kind is None:raise ValueError('Unsupported finance operation')
            if action=='review' and actor in {fact.actor_principal_id,*[__import__('uuid').UUID(e['actor_principal_id']) for e in previous['history'] if e['kind']!='review']}:
                raise security.Denied(403)
        instant=values.get('occurred_at',security.now());offset=instant.strftime('%z');offset=offset[:3]+':'+offset[3:]
        entry=Entry(fact_id=fact.fact_id,revision=revision,kind=kind,amount=values.get('amount') if kind=='nominal' else None,
            quantity=values.get('quantity') if kind=='nominal' else None,reviewed_revision=values['expected_revision'] if action=='review' else None,
            reason=values.get('reason','Original source nominal'),occurred_at=instant,occurred_offset=offset,
            actor_principal_id=actor,provenance=values['provenance'],recorded_at=security.now())
        session.add(entry);session.flush()
        requested=values.get('bindings',[])
        roots=set(session.scalars(select(Binding.root_ref).where(Binding.fact_id==fact.fact_id)))
        for target in sorted(requested,key=lambda t:(t['target_type'],str(t['target_id']))):
            context=resolve(session,target['target_type'],target['target_id'],site,values['organization_id']);roots.add(context['root_ref'])
            if len(roots)>1:raise ValueError('Unrelated cost origins require separate source facts; no invented allocation')
            existing=session.scalar(select(Binding.binding_id).where(Binding.fact_id==fact.fact_id,
                Binding.target_type==target['target_type'],Binding.target_id==target['target_id']))
            if existing:raise security.Denied(409)
            field={'order_line':'order_line_id','receipt_line':'receipt_line_id','lot':'lot_id','input':'io_id'}[target['target_type']]
            binding=Binding(fact_id=fact.fact_id,entry_id=entry.entry_id,**target,**{field:target['target_id']},root_ref=context['root_ref'],context=context)
            session.add(binding);session.flush();security.security_audit(session,actor,Binding.__tablename__,binding.binding_id,'bound',values['provenance'])
        security.security_audit(session,actor,Entry.__tablename__,entry.entry_id,kind,values['provenance'])
        operation=uuid4();result={'operation_id':str(operation),'deduplicated':False,'fact':snapshot(session,fact.fact_id,site)}
        session.add(Operation(operation_id=operation,site_id=site,business_operation_ref=values['business_operation_ref'],action=action,
            payload_sha256=fingerprint,actor_principal_id=actor,result=result,recorded_at=security.now()))
        security.complete_intent(access,operation,None);return result

def read(factory,identifier,site_id,access=None,intent=None):
    permit(access,site_id,'read');return snapshot(access.session,identifier,site_id)

def lookup(factory,site_id,business_operation_ref,intent_id,access=None,intent=None):
    permit(access,site_id,'read')
    row=access.session.execute(select(Operation).join(WriteIntent,WriteIntent.result_id==Operation.operation_id).where(
        Operation.site_id==site_id,Operation.business_operation_ref==business_operation_ref,WriteIntent.intent_id==intent_id,
        WriteIntent.principal_id==access.principal.principal_id,WriteIntent.site_id==site_id,WriteIntent.kind=='p1',WriteIntent.state=='committed')).scalar_one_or_none()
    if row is None:raise p1.NotFound('Committed finance operation not found')
    return {'operation_id':str(row.operation_id),'intent_id':str(intent_id),'historical_result':row.result,
        'note':'Commit confirmed only. GET fact for latest snapshot; no POST replay.'}
