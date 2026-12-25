"""Synthetic nominal source facts. No test asserts an accounting or valuation result."""
import json
from uuid import UUID,uuid4
from contextlib import contextmanager
import pytest
from sqlalchemy import select,func,text
from sqlalchemy.exc import SQLAlchemyError,IntegrityError
from auth_support import TestClient,login_client
from p1_support import p1_post,register_p1_intent
from test_demo_postgresql import database
from test_p1_stock_concurrency_postgresql import stock_database
from test_service_plans_postgresql import ORG,SITE_A,SITE_B_ID
from fwi.api.app import create_app
from fwi.infrastructure.database.models import Principal,Membership,AuditEvent,WriteIntent
from fwi.infrastructure.database.models_p1 import P1InventoryMovement,P2CostReference
from fwi.infrastructure.database.models_finance import FinanceAuthority,FinanceFact,FinanceEntry,FinanceBinding,FinanceOperation
BASE='/p2/v0.1/finance'
AT='2026-12-03T09:00:00+08:00'

def grant(factory,user='site_a_writer',actions=('read','record'),writer=False):
    with factory() as s,s.begin():
        principal=s.scalar(select(Principal).where(Principal.username==user));identifier=principal.principal_id
        if writer:
            s.scalar(select(Membership).where(Membership.principal_id==identifier,Membership.site_id==UUID(SITE_A))).role='writer'
        for action in actions:s.add(FinanceAuthority(principal_id=identifier,site_id=UUID(SITE_A),action=action))
    return identifier

@contextmanager
def client_for(factory,user='site_a_writer'):
    app=create_app()
    try:
        with TestClient(app) as c:
            if user!='site_a_writer':login_client(c,user)
            yield c
    finally:app.state.session_factory.kw['bind'].dispose()

def body(ref,**extra):
    return json.loads(json.dumps(dict(organization_id=ORG,site_id=SITE_A,business_operation_ref=ref,
        provenance='Synthetic source assertion, not financial recognition',**extra),default=str))
def fact(ref='create',**extra):
    data=dict(fact_ref='SYN-fact',cost_origin_ref='SYN-charge',category='ACTUAL',source_document_ref='SYN-invoice',
        source_line_ref='line1',currency='IDR',amount='10',quantity=None,original_unit=None,mass_basis=None,occurred_at=AT)
    data.update(extra);return body(ref,**data)
def post(c,path,v,status=201):
    result=p1_post(c,BASE+path,v,v['site_id']);assert result.status_code==status,result.text;return result.json()
def read(c,identifier):return c.get(BASE+'/facts/'+identifier,params={'site_id':SITE_A})
def counts(factory):
    with factory() as s:return [s.scalar(select(func.count()).select_from(m)) for m in (FinanceFact,FinanceEntry,FinanceBinding,FinanceOperation,P1InventoryMovement)]

@pytest.mark.parametrize('amount',[None,'0','-1.25','1e28','1e-28','10000000000000000000000000001.0000000000000000000001'])
def test_exact_nullable_signed_nominal_no_zero_inference_or_sum(stock_database,amount):
    from decimal import Decimal
    grant(stock_database)
    with client_for(stock_database) as c:
        data=fact(amount=amount);saved=post(c,'/facts',data);f=saved['fact']
        assert f['amount']==(format(Decimal(amount),'f') if amount is not None else None)
        assert f['quantity'] is None and f['original_unit'] is None and f['occurred_offset']=='+08:00'
        assert read(c,f['fact_id']).json()==f
        before=counts(stock_database);assert post(c,'/facts',data,200)['deduplicated'];assert counts(stock_database)==before
        assert not any(k in f for k in ('total','valuation','cost_per_portion','waste_cost'))
        with stock_database() as s:
            for cls,key in [(FinanceFact,'fact_id'),(FinanceEntry,'entry_id')]:
                record=s.scalar(select(cls));audit=s.scalar(select(AuditEvent).where(AuditEvent.entity_type==cls.__tablename__,AuditEvent.entity_id==getattr(record,key)))
                assert audit is not None and audit.actor_principal_id==record.actor_principal_id

@pytest.mark.parametrize('category',['ACTUAL','ESTIMATE','BUDGET','COMMITMENT','PAYMENT'])
def test_category_never_replaces_or_totals_other_category(stock_database,category):
    grant(stock_database)
    with client_for(stock_database) as c:
        one=post(c,'/facts',fact('one',category=category))['fact']
        other='PAYMENT' if category!='PAYMENT' else 'ACTUAL'
        two=post(c,'/facts',fact('two',fact_ref='SYN-other',category=other,amount='20'))['fact']
        assert one['fact_id']!=two['fact_id'] and read(c,one['fact_id']).json()['amount']=='10'
        assert counts(stock_database)[:2]==[2,2]

@pytest.mark.parametrize('change',[
    {'category':'RECOGNIZED'},{'amount':True},{'amount':1.2},{'amount':'NaN'},{'amount':'Infinity'},
    {'quantity':'-1'},{'quantity':1.2},{'currency':'idr'},{'occurred_at':'2026-12-03T09:00:00'},{'valuation':'100'}])
def test_invalid_inputs_and_unapproved_valuation_are_rejected(stock_database,change):
    grant(stock_database)
    with client_for(stock_database) as c:
        before=counts(stock_database);v=fact(**change)
        assert p1_post(c,BASE+'/facts',v,SITE_A).status_code==422;assert counts(stock_database)==before

def test_revisions_replace_snapshot_only_and_independent_review(stock_database):
    grant(stock_database)
    with client_for(stock_database) as c:
        f=post(c,'/facts',fact())['fact'];identifier=f['fact_id']
        v=body('revise',expected_revision=1,amount='20',quantity='0',occurred_at=AT,reason='Synthetic corrected source snapshot')
        f=post(c,'/facts/'+identifier+'/revisions',v)['fact']
        assert f['amount']=='20' and f['quantity']=='0' and len(f['history'])==2 and f['current_nominal_revision']==2
        assert p1_post(c,BASE+'/facts/'+identifier+'/revisions',{**v,'business_operation_ref':'stale'},SITE_A).status_code==409
        grant(stock_database,actions=('review',))
        review=body('review',expected_revision=2,reason='Synthetic documentary review, not financial approval')
        assert p1_post(c,BASE+'/facts/'+identifier+'/reviews',review,SITE_A).status_code==403
        grant(stock_database,'site_a_reader',('read','review'),writer=True)
        with client_for(stock_database,'site_a_reader') as reviewer:
            reviewed=post(reviewer,'/facts/'+identifier+'/reviews',review)['fact'];assert reviewed['review_status']=='review_recorded'
        v.update(expected_revision=3,business_operation_ref='missing-revision',amount=None,quantity=None)
        latest=post(c,'/facts/'+identifier+'/revisions',v)['fact']
        assert latest['amount'] is None and latest['review_status']=='not_reviewed' and len(latest['history'])==4
        for cls in [FinanceFact,FinanceEntry,FinanceBinding,FinanceOperation]:
            if cls is FinanceBinding:continue
            with pytest.raises(IntegrityError):
                with stock_database() as s,s.begin():s.execute(text('UPDATE '+cls.__tablename__+' SET '+list(cls.__table__.primary_key.columns)[0].name+'='+list(cls.__table__.primary_key.columns)[0].name))

def test_document_and_origin_duplicate_charge_blocked_not_duplicated_on_receipt(stock_database):
    grant(stock_database)
    with client_for(stock_database) as c:
        f=post(c,'/facts',fact())['fact'];before=counts(stock_database)
        for v in [fact('dup-origin',fact_ref='other',source_document_ref='changed-doc'),fact('dup-document',fact_ref='other',cost_origin_ref='changed-origin')]:
            assert p1_post(c,BASE+'/facts',v,SITE_A).status_code==409
        assert counts(stock_database)==before
        distinct=fact('distinct',fact_ref='other',cost_origin_ref='another-charge',source_line_ref='line2')
        assert post(c,'/facts',distinct)['fact']['fact_id']!=f['fact_id']

def test_scope_roles_revoke_and_get_only_unknown(stock_database):
    with client_for(stock_database) as c:
        assert p1_post(c,BASE+'/facts',fact(),SITE_A).status_code==403
        principal=grant(stock_database);intent=register_p1_intent(c,SITE_A)
        response=c.post(BASE+'/facts',json=fact(),headers={'X-FWI-Intent':intent});assert response.status_code==201;saved=response.json();f=saved['fact'];before=counts(stock_database)
        query={'site_id':SITE_A,'business_operation_ref':'create','intent_id':intent}
        recovery=c.get(BASE+'/lookup',params=query);assert recovery.status_code==200 and recovery.json()['historical_result']==saved;assert counts(stock_database)==before
        with client_for(stock_database,'site_b_writer') as other:
            assert other.get(BASE+'/facts/'+f['fact_id'],params={'site_id':SITE_A}).status_code==404
        grant(stock_database,'site_a_reader',('read',))
        with client_for(stock_database,'site_a_reader') as reader:
            assert read(reader,f['fact_id']).status_code==200
            assert reader.get(BASE+'/lookup',params=query).status_code==404
            assert reader.post(BASE+'/facts',json=fact()).status_code==403
        with stock_database() as s,s.begin():s.delete(s.get(FinanceAuthority,(principal,UUID(SITE_A),'record')))
        assert p1_post(c,BASE+'/facts',fact('denied',fact_ref='new'),SITE_A).status_code==403
        with stock_database() as s,s.begin():s.scalar(select(Membership).where(Membership.principal_id==principal,Membership.site_id==UUID(SITE_A))).active=False
        assert read(c,f['fact_id']).status_code==404

def test_audit_failure_atomic_rollback(stock_database,monkeypatch):
    from fwi.application import security
    grant(stock_database)
    with client_for(stock_database) as c:
        intent=register_p1_intent(c,SITE_A);before=counts(stock_database)
        def fail(*a,**k):raise SQLAlchemyError('Synthetic finance audit failure')
        monkeypatch.setattr(security,'security_audit',fail)
        assert c.post(BASE+'/facts',json=fact(),headers={'X-FWI-Intent':intent}).status_code==503
        assert counts(stock_database)==before
        with stock_database() as s:assert s.get(WriteIntent,UUID(intent)).state=='registered'

def test_partial_receipt_lot_input_binding_no_second_charge_or_stock_change(stock_database):
    from test_service_plans_postgresql import plan_client
    from test_procurement_postgresql import make,finalize,receipt
    from test_execution_postgresql import setup,ok,change,inputs
    grant(stock_database)
    with plan_client(stock_database) as (c,menu):
        created,plan=make(c,menu);order=finalize(c,created['order']);line=order['lines'][0]['line_id']
        f=post(c,'/facts',fact(bindings=[{'target_type':'order_line','target_id':line}],original_unit='kg',mass_basis='raw',quantity='10'))['fact']
        order=receipt(c,order,quantity='4').json()['order'];lot=order['lines'][0]['lots'][0]['lot_id']
        with stock_database() as s:received=s.scalar(select(__import__('fwi.infrastructure.database.models_procurement',fromlist=['ProcurementReceiptLine']).ProcurementReceiptLine.receipt_line_id))
        f=post(c,'/facts/'+f['fact_id']+'/bindings',body('receive-binding',expected_revision=1,reason='Link partial receipt, no new amount',bindings=[{'target_type':'receipt_line','target_id':received},{'target_type':'lot','target_id':lot}]))['fact']
        # Use the existing procurement plan; do not replay the create-plan helper or relax 201.
        recipe=ok(p1_post(c,'/p1/v0.1/recipes',dict(organization_id=ORG,site_id=SITE_A,menu_id=menu,recipe_code='SYN-finance-recipe',version_no=1,lines=[dict(line_no=1,item_code='SYN-RICE',quantity='1',original_unit='kg',mass_basis='raw')]),SITE_A))
        batch=ok(p1_post(c,'/p1/v0.1/batches',dict(organization_id=ORG,site_id=SITE_A,recipe_id=recipe['recipe_id'],operation_date='2026-12-03',mass_basis='cooked',original_unit='kg'),SITE_A))
        from test_service_plans_postgresql import command
        run=ok(p1_post(c,'/p1/v0.1/executions',command('finance-execution',batch_id=batch['batch_id'],plan_id=plan['plan_id'],plan_revision=plan['revision']),SITE_A))['execution']
        run=ok(change(c,run,'inputs',inputs(run,[lot],quantity='1')))['execution'];io=run['inputs'][0]['io_id'];stock=counts(stock_database)[-1]
        final=post(c,'/facts/'+f['fact_id']+'/bindings',body('input-binding',expected_revision=2,reason='Trace input without costing it again',bindings=[{'target_type':'input','target_id':io}]))['fact']
        assert final['amount']=='10' and len(final['history'])==3 and len(final['bindings'])==4
        assert counts(stock_database)[:3]==[1,3,4] and counts(stock_database)[-1]==stock
        assert read(c,f['fact_id']).json()==final
        assert len({b['root_ref'] for b in final['bindings']})==1
        assert p1_post(c,BASE+'/facts',fact('duplicate-input',fact_ref='duplicate',bindings=[{'target_type':'input','target_id':io}]),SITE_A).status_code==409
        assert c.post(BASE+'/facts/'+f['fact_id']+'/valuation').status_code==404

@pytest.mark.parametrize('kind',['order_line','receipt_line','lot','input'])
def test_unknown_target_binding_rejected_without_partial_fact(stock_database,kind):
    grant(stock_database)
    with client_for(stock_database) as c:
        before=counts(stock_database)
        assert p1_post(c,BASE+'/facts',fact(bindings=[{'target_type':kind,'target_id':str(uuid4())}]),SITE_A).status_code==404
        assert counts(stock_database)==before

@pytest.mark.parametrize('mode',['replay','stale','rollback','distinct'])
def test_concurrent_nominal_operations_are_atomic_and_not_double_counted(stock_database,monkeypatch,mode):
    import threading,time
    from concurrent.futures import ThreadPoolExecutor
    from fwi.application import finance,security
    grant(stock_database);grant(stock_database,'site_a_reader',('read','record'),writer=True)
    with client_for(stock_database) as first,client_for(stock_database,'site_a_reader') as second:
        f=post(first,'/facts',fact())['fact'];before=counts(stock_database)
        v=body('revise-one',expected_revision=1,amount='20',quantity=None,occurred_at=AT,reason='Synthetic snapshot')
        other=v if mode in ('replay','rollback') else {**v,'business_operation_ref':'other-revision'}
        path='/facts/'+f['fact_id']+'/revisions'
        if mode=='distinct':
            path='/facts';v=fact('one-new',fact_ref='one-new',cost_origin_ref='one-new',source_line_ref='line2');other=fact('two-new',fact_ref='two-new',cost_origin_ref='two-new',source_line_ref='line3')
        intents=[register_p1_intent(first,SITE_A),register_p1_intent(second,SITE_A)]
        entered=threading.Event();release=threading.Event();ready=threading.Event();pids={}
        original_lock=finance.lock;original_complete=security.complete_intent
        def lock(s,key):
            if entered.is_set() and key.startswith('finance-op:'):
                pids['second']=s.scalar(text('SELECT pg_backend_pid()'));ready.set()
            return original_lock(s,key)
        def finish(*a,**kw):
            result=original_complete(*a,**kw)
            if not entered.is_set():
                pids['first']=a[0].session.scalar(text('SELECT pg_backend_pid()'));entered.set();assert release.wait(12)
                if mode=='rollback':raise SQLAlchemyError('Synthetic first finance transaction rollback')
            return result
        monkeypatch.setattr(finance,'lock',lock);monkeypatch.setattr(security,'complete_intent',finish)
        with ThreadPoolExecutor(max_workers=2) as pool:
            one=pool.submit(first.post,BASE+path,json=v,headers={'X-FWI-Intent':intents[0]})
            try:
                assert entered.wait(5)
                two=pool.submit(second.post,BASE+path,json=other,headers={'X-FWI-Intent':intents[1]})
                assert ready.wait(5);deadline=time.monotonic()+3;edge=False
                with stock_database.kw['bind'].connect() as con:
                    while time.monotonic()<deadline:
                        edge=bool(con.scalar(text('SELECT :first=ANY(pg_blocking_pids(:second))'),pids))
                        if edge:break
                assert edge,'Actual PostgreSQL serialization edge required'
            finally:release.set()
            results=[one.result(timeout=15),two.result(timeout=15)]
        assert sorted(r.status_code for r in results)=={'replay':[200,201],'stale':[201,409],'rollback':[201,503],'distinct':[201,201]}[mode]
        after=counts(stock_database);n=2 if mode=='distinct' else 1
        assert after[1]==before[1]+n and after[3]==before[3]+n and after[-1]==before[-1]
        if mode!='distinct':
            current=read(first,f['fact_id']).json();assert current['revision']==2 and current['amount']=='20' and len(current['history'])==2
        with stock_database() as s:
            entries=s.scalars(select(FinanceEntry)).all()
            for entry in entries:assert s.scalar(select(AuditEvent).where(AuditEvent.entity_type==FinanceEntry.__tablename__,AuditEvent.entity_id==entry.entry_id)) is not None
        print('FINANCE_CONCURRENCY',mode,'real_lock_edge=True',sorted(r.status_code for r in results))

def test_legacy_reference_explicit_role_real_target_uuid_audit_and_blocked_valuation(stock_database):
    from test_p1_postgresql import receipt_payload,lot_payload
    with client_for(stock_database) as c:
        receipt=p1_post(c,'/p1/v0.1/receipts',receipt_payload(),SITE_A);assert receipt.status_code==201
        lot=p1_post(c,'/p1/v0.1/receipts/'+receipt.json()['receipt_id']+'/lots',lot_payload(),SITE_A);assert lot.status_code==201
        v=dict(organization_id=ORG,site_id=SITE_A,scope_type='lot',scope_ref=lot.json()['lot_id'],currency='IDR',amount=None,unit_basis='kg_raw',price_source='SYN-legacy-source',method_version='source-only')
        assert p1_post(c,'/p2/v0.1/cost-references',v,SITE_A).status_code==403
        grant(stock_database);result=p1_post(c,'/p2/v0.1/cost-references',v,SITE_A);assert result.status_code==201
        record=result.json();assert c.get('/p2/v0.1/cost-references/'+record['cost_reference_id']+'/valuation').json()['status']=='blocked'
        with stock_database() as s:
            assert s.scalar(select(AuditEvent).where(AuditEvent.entity_type=='p2_cost_references',AuditEvent.entity_id==UUID(record['cost_reference_id']))) is not None
        assert p1_post(c,'/p2/v0.1/cost-references',{**v,'scope_ref':str(uuid4())},SITE_A).status_code==404
        assert p1_post(c,'/p2/v0.1/cost-references',{**v,'scope_type':'item'},SITE_A).status_code==422

def test_source_document_unicode_and_category_currency_immutable(stock_database):
    grant(stock_database)
    with client_for(stock_database) as c:
        doc='Synthetic-'+chr(0x1f35a)*900
        f=post(c,'/facts',fact(source_document_ref=doc))['fact'];assert f['source_document_ref']==doc
        before=counts(stock_database)
        assert p1_post(c,BASE+'/facts',fact('dup',fact_ref='another',cost_origin_ref='another',source_document_ref=doc),SITE_A).status_code==409
        v=body('bad-revision',expected_revision=1,amount='2',quantity=None,occurred_at=AT,reason='Synthetic',currency='USD')
        assert p1_post(c,BASE+'/facts/'+f['fact_id']+'/revisions',v,SITE_A).status_code==422
        assert counts(stock_database)==before

def test_actual_foreign_targets_and_unrelated_roots_fail_closed(stock_database):
    from test_p1_postgresql import receipt_payload,lot_payload
    grant(stock_database)
    with client_for(stock_database,'site_b_writer') as foreign:
        receipt=p1_post(foreign,'/p1/v0.1/receipts',receipt_payload(site_id=SITE_B_ID),SITE_B_ID);assert receipt.status_code==201
        lot=p1_post(foreign,'/p1/v0.1/receipts/'+receipt.json()['receipt_id']+'/lots',lot_payload(),SITE_B_ID);assert lot.status_code==201;foreign_lot=lot.json()['lot_id']
    with client_for(stock_database) as c:
        before=counts(stock_database)
        assert p1_post(c,BASE+'/facts',fact(bindings=[{'target_type':'lot','target_id':foreign_lot}]),SITE_A).status_code==404
        legacy=dict(organization_id=ORG,site_id=SITE_A,scope_type='lot',scope_ref=foreign_lot,currency='IDR',amount='1',unit_basis='kg_raw',price_source='SYN',method_version='source-only')
        assert p1_post(c,'/p2/v0.1/cost-references',legacy,SITE_A).status_code==404;assert counts(stock_database)==before
        receipt=p1_post(c,'/p1/v0.1/receipts',receipt_payload(),SITE_A);assert receipt.status_code==201
        lots=[]
        for i in range(2):
            lot=p1_post(c,'/p1/v0.1/receipts/'+receipt.json()['receipt_id']+'/lots',lot_payload('SYN-'+str(i)),SITE_A);assert lot.status_code==201;lots.append(lot.json()['lot_id'])
        before=counts(stock_database)
        assert p1_post(c,BASE+'/facts',fact(bindings=[{'target_type':'lot','target_id':x} for x in lots]),SITE_A).status_code==422
        assert counts(stock_database)==before

def test_review_read_grant_required_and_revoked_record_grant_denied(stock_database):
    grant(stock_database)
    with client_for(stock_database) as c:
        f=post(c,'/facts',fact())['fact']
        actor=grant(stock_database,'site_a_reader',('review',),writer=True)
        with client_for(stock_database,'site_a_reader') as reviewer:
            v=body('review',expected_revision=1,reason='Synthetic')
            assert p1_post(reviewer,BASE+'/facts/'+f['fact_id']+'/reviews',v,SITE_A).status_code==403
            grant(stock_database,'site_a_reader',('read',))
            result=post(reviewer,'/facts/'+f['fact_id']+'/reviews',v)['fact'];assert result['revision']==2
            with stock_database() as s,s.begin():s.delete(s.get(FinanceAuthority,(actor,UUID(SITE_A),'review')))
            v.update(expected_revision=2,business_operation_ref='denied-review')
            assert p1_post(reviewer,BASE+'/facts/'+f['fact_id']+'/reviews',v,SITE_A).status_code==403

def test_record_without_read_never_returns_prior_history_or_changes_fact(stock_database):
    grant(stock_database)
    with client_for(stock_database) as first:
        f=post(first,'/facts',fact())['fact'];grant(stock_database,'site_a_reader',('record',),writer=True)
        with client_for(stock_database,'site_a_reader') as clerk:
            assert read(clerk,f['fact_id']).status_code==403
            before=counts(stock_database);v=body('clerk-update',expected_revision=1,amount='12',quantity=None,occurred_at=AT,reason='Synthetic')
            denied=p1_post(clerk,BASE+'/facts/'+f['fact_id']+'/revisions',v,SITE_A)
            assert denied.status_code==403 and 'history' not in denied.json();assert counts(stock_database)==before
            grant(stock_database,'site_a_reader',('read',))
            saved=post(clerk,'/facts/'+f['fact_id']+'/revisions',v)['fact'];assert saved['revision']==2 and saved['amount']=='12'
