"""Synthetic-only CCP API regressions; no food-safety threshold is prescribed."""
from uuid import UUID,uuid4
from contextlib import contextmanager
from decimal import Decimal
import pytest
import json
from sqlalchemy import select,func,text
from sqlalchemy.exc import IntegrityError
from auth_support import TestClient,login_client
from p1_support import p1_post,register_p1_intent
from test_demo_postgresql import database
from test_p1_stock_concurrency_postgresql import stock_database
from test_service_plans_postgresql import command,ORG,SITE_A,SITE_B_ID
from fwi.api.app import create_app
from fwi.infrastructure.database.models import Principal,Membership,AuditEvent,WriteIntent
from fwi.infrastructure.database.models_ccp import CCPAuthority,CCPSop,CCPObservation,CCPEntry,CCPOperation
from fwi.infrastructure.database.models_p1 import P1InventoryMovement
BASE='/p1/v0.1/ccp'
AT='2026-12-03T09:00:00+08:00'

@contextmanager
def client_for(factory,user='site_a_writer'):
    app=create_app()
    try:
        with TestClient(app) as client:
            if user!='site_a_writer':login_client(client,user)
            yield client
    finally:app.state.session_factory.kw['bind'].dispose()

def body(ref,**extra):
    v=command(ref,**extra)
    if 'operation_date' not in extra:v.pop('operation_date')
    return json.loads(json.dumps(v,default=str))

def observation(ref='obs-create',**extra):
    return body(ref,observation_ref='SYN-observation',operation_date='2026-12-03',service_ref='lunch',stage='cooking',
        original_unit='SYN-degC',value='0',observed_at=AT,**extra)

def sop(ref='sop-create',**extra):
    values=dict(sop_ref='SYN-procedure',version=1,source_ref='Synthetic validation fixture, not an approved real SOP',
        stage='cooking',service_ref='lunch',original_unit='SYN-degC',effective_from='2026-12-01',
        effective_until='2026-12-31',lower_limit='-1',upper_limit='1')
    values.update(extra);return body(ref,**values)

def post(client,path,values,status=201):
    result=p1_post(client,BASE+path,values,values['site_id']);assert result.status_code==status,result.text;return result.json()

def grant(factory,user='site_a_reader',actions=('approve_sop','verify')):
    with factory() as session,session.begin():
        principal=session.scalar(select(Principal).where(Principal.username==user))
        identifier=principal.principal_id
        # Explicit second-writer fixture only inside this owned UUID schema; no app role changes.
        membership=session.scalar(select(Membership).where(Membership.principal_id==identifier,Membership.site_id==UUID(SITE_A)))
        membership.role='writer'
        for action in actions:session.add(CCPAuthority(principal_id=identifier,site_id=UUID(SITE_A),action=action))
    return identifier

def valid_sop(factory,writer):
    identifier=post(writer,'/sops',sop())['record']['sop_version_id'];grant(factory)
    with client_for(factory,'site_a_reader') as reviewer:
        post(reviewer,'/sops/'+identifier+'/approval',body('approval',expected_revision=1,validation_evidence='Synthetic independent SOP check only'))
    return identifier

def tally(factory):
    with factory() as s:return [s.scalar(select(func.count()).select_from(m)) for m in (CCPSop,CCPObservation,CCPEntry,CCPOperation,AuditEvent,P1InventoryMovement)]

@pytest.mark.parametrize('value',[None,'0','-1.25','1e28','1e-28','10000000000000000000000000001.00000000000000000001'])
def test_missing_zero_exact_temperature_no_invented_safety(stock_database,value):
    with client_for(stock_database) as c:
        data=observation();data['value']=value
        data.update(instrument_ref='SYN-probe',calibration_ref='SYN-certificate',calibrated_at='2026-12-01T00:00:00Z',calibration_valid_until='2027-01-01T00:00:00Z')
        before=tally(stock_database);saved=post(c,'/observations',data);record=saved['record']
        assert record['value']==(format(Decimal(value),'f') if value is not None else None)
        assert record['observed_offset']=='+08:00' and record['assessment_status']=='needs_validation'
        assert record['actor_principal_id'] and record['instrument_ref']=='SYN-probe'
        assert c.get(BASE+'/observations/'+record['observation_id'],params={'site_id':SITE_A}).json()==record
        assert post(c,'/observations',data,200)['deduplicated'];assert tally(stock_database)==[before[0],before[1]+1,before[2],before[3]+1,before[4]+1,before[5]]
        with stock_database() as s:
            audit=s.scalar(select(AuditEvent).where(AuditEvent.entity_type=='p1_ccp_observations'))
            assert str(audit.entity_id)==record['observation_id']

@pytest.mark.parametrize('stage',['receiving','storage','preparation','cooking','holding','distribution','consumption'])
def test_all_stages_are_observations_not_automatic_ccps(stock_database,stage):
    with client_for(stock_database) as c:
        v=observation();v['stage']=stage
        assert post(c,'/observations',v)['record']['stage']==stage

@pytest.mark.parametrize('field,value',[('value',1.2),('value',True),('value','NaN'),('value','Infinity'),('observed_at','2026-12-03T09:00:00'),('observed_at','2026-12-04T09:00:00+08:00'),('food_safety_status','SAFE'),('assessment_status','PASS'),('actor_principal_id',str(uuid4()))])
def test_invalid_or_false_safe_input_never_persists(stock_database,field,value):
    with client_for(stock_database) as c:
        v=observation();v[field]=value;before=tally(stock_database)
        assert p1_post(c,BASE+'/observations',v,SITE_A).status_code==422
        assert tally(stock_database)==before

def test_sop_approval_explicit_authority_separation_and_immutable_history(stock_database):
    with client_for(stock_database) as c:
        first=post(c,'/sops',sop())['record'];identifier=first['sop_version_id']
        approval=body('approval',expected_revision=1,validation_evidence='Synthetic authority evidence')
        assert p1_post(c,BASE+'/sops/'+identifier+'/approval',approval,SITE_A).status_code==403
        grant(stock_database,'site_a_writer',('approve_sop',))
        assert p1_post(c,BASE+'/sops/'+identifier+'/approval',approval,SITE_A).status_code==403
        before=post(c,'/observations',observation(sop_version_id=identifier))['record']
        assert before['assessment_status']=='needs_validation'
        grant(stock_database)
        with client_for(stock_database,'site_a_reader') as reviewer:post(reviewer,'/sops/'+identifier+'/approval',approval)
        assert c.get(BASE+'/observations/'+before['observation_id'],params={'site_id':SITE_A}).json()==before
        second=post(c,'/sops',sop('sop-v2',version=2,upper_limit='100'))['record']
        assert second['sop_version_id']!=identifier
        fresh=observation('new-observe',sop_version_id=identifier);fresh.update(observation_ref='SYN-second',value='2')
        observed=post(c,'/observations',fresh)['record'];assert observed['assessment_status']=='outside_validated_limits'
        assert observed['sop_version_id']==identifier
        for model,pk in [(CCPSop,'sop_version_id'),(CCPObservation,'observation_id'),(CCPEntry,'entry_id'),(CCPOperation,'operation_id')]:
            with pytest.raises(IntegrityError):
                with stock_database() as s,s.begin():s.execute(text('UPDATE '+model.__tablename__+' SET '+pk+'='+pk))
        assert c.patch(BASE+'/sops/'+identifier,json={'upper_limit':'200'}).status_code==405

def test_invalid_sop_and_scope_mismatch_fail_closed(stock_database):
    with client_for(stock_database) as c:
        identifier=post(c,'/sops',sop(validation_status='invalid'))['record']['sop_version_id'];grant(stock_database)
        with client_for(stock_database,'site_a_reader') as reviewer:
            assert p1_post(reviewer,BASE+'/sops/'+identifier+'/approval',body('approve-invalid',expected_revision=1,validation_evidence='Synthetic check'),SITE_A).status_code==422
        v=observation(sop_version_id=identifier)
        assert post(c,'/observations',v)['record']['assessment_status']=='needs_validation'
        v.update(observation_ref='unit-mismatch',original_unit='SYN-degF',business_operation_ref='unit-mismatch')
        assert p1_post(c,BASE+'/observations',v,SITE_A).status_code==422

def test_deviation_correction_verification_chain_revision_and_no_mass_or_stock(stock_database):
    with client_for(stock_database) as c:
        sop_id=valid_sop(stock_database,c);v=observation(sop_version_id=sop_id);v['value']='2'
        obs=post(c,'/observations',v)['record'];identifier=obs['observation_id']
        before=tally(stock_database)
        event=lambda ref,rev,parent=None:body(ref,expected_revision=rev,parent_entry_id=parent,detail='Synthetic documented action; not food release',occurred_at=AT)
        deviation=post(c,'/observations/'+identifier+'/deviations',event('deviation',1))['record']
        assert p1_post(c,BASE+'/observations/'+identifier+'/corrections',event('stale',1,deviation['entry_id']),SITE_A).status_code==409
        correction=post(c,'/observations/'+identifier+'/corrections',event('correction',2,deviation['entry_id']))['record']
        grant(stock_database,'site_a_writer',('verify',))
        assert p1_post(c,BASE+'/observations/'+identifier+'/verifications',event('self-verify',3,correction['entry_id']),SITE_A).status_code==403
        with client_for(stock_database,'site_a_reader') as reviewer:
            post(reviewer,'/observations/'+identifier+'/verifications',event('verification',3,correction['entry_id']))
        current=c.get(BASE+'/observations/'+identifier,params={'site_id':SITE_A}).json()
        assert current['revision']==4 and [e['kind'] for e in current['history']]==['deviation','correction','verification']
        assert current['value']=='2' and current['assessment_status']=='outside_validated_limits'
        assert tally(stock_database)[-1]==before[-1]

def test_no_deviation_without_validated_sop_and_observed_outside_fact(stock_database):
    with client_for(stock_database) as c:
        obs=post(c,'/observations',observation())['record']
        assert p1_post(c,BASE+'/observations/'+obs['observation_id']+'/deviations',body('deviation',expected_revision=1,detail='Synthetic',occurred_at=AT),SITE_A).status_code==422

def test_lookup_committed_intent_actor_site_and_conflicting_payload(stock_database):
    with client_for(stock_database) as c:
        v=observation();intent=register_p1_intent(c,SITE_A)
        response=c.post(BASE+'/observations',json=v,headers={'X-FWI-Intent':intent});assert response.status_code==201
        saved=response.json();before=tally(stock_database)
        query={'site_id':SITE_A,'business_operation_ref':v['business_operation_ref'],'intent_id':intent}
        recovery=c.get(BASE+'/lookup',params=query);assert recovery.status_code==200
        assert recovery.json()['historical_result']==saved and recovery.json()['operation_id']==saved['operation_id']
        assert tally(stock_database)==before
        v['value']='1';assert p1_post(c,BASE+'/observations',v,SITE_A).status_code==409;assert tally(stock_database)==before
        query['site_id']=SITE_B_ID;assert c.get(BASE+'/lookup',params=query).status_code==404
        with client_for(stock_database,'site_a_reader') as reader:
            query['site_id']=SITE_A;assert reader.get(BASE+'/lookup',params=query).status_code==404
            assert reader.get(BASE+'/observations/'+saved['record']['observation_id'],params={'site_id':SITE_A}).status_code==200
            assert reader.post(BASE+'/observations',json=v).status_code==403

def test_cross_site_reference_and_revoke(stock_database):
    with client_for(stock_database) as c:
        v=observation(lot_id=uuid4());assert p1_post(c,BASE+'/observations',v,SITE_A).status_code==404
        saved=post(c,'/observations',observation())['record']
        with client_for(stock_database,'site_b_writer') as foreign:
            assert foreign.get(BASE+'/observations/'+saved['observation_id'],params={'site_id':SITE_A}).status_code==404
        with stock_database() as s,s.begin():
            actor=s.scalar(select(Principal).where(Principal.username=='site_a_writer'))
            member=s.scalar(select(Membership).where(Membership.principal_id==actor.principal_id,Membership.site_id==UUID(SITE_A)))
            member.active=False
        assert c.get(BASE+'/observations/'+saved['observation_id'],params={'site_id':SITE_A}).status_code==404

def test_audit_failure_rolls_back_observation_operation_and_intent(stock_database,monkeypatch):
    from fwi.application import security
    from sqlalchemy.exc import SQLAlchemyError
    with client_for(stock_database) as c:
        before=tally(stock_database);intent=register_p1_intent(c,SITE_A)
        def fail(*a,**k):raise SQLAlchemyError('synthetic audit rollback')
        monkeypatch.setattr(security,'security_audit',fail)
        assert c.post(BASE+'/observations',json=observation(),headers={'X-FWI-Intent':intent}).status_code==503
        assert tally(stock_database)==before
        with stock_database() as s:assert s.get(WriteIntent,UUID(intent)).state=='registered'

@pytest.mark.parametrize('mode',['replay','rollback','different'])
def test_concurrent_business_operation_serialization_and_rollback(stock_database,monkeypatch,mode):
    import threading,time
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy.exc import SQLAlchemyError
    from fwi.application import ccp,security
    grant(stock_database,'site_a_reader',())
    with client_for(stock_database) as first,client_for(stock_database,'site_a_reader') as second:
        before=tally(stock_database)
        intents=[register_p1_intent(first,SITE_A),register_p1_intent(second,SITE_A)]
        entered=threading.Event();release=threading.Event();waiting=threading.Event();pids={}
        original_complete=security.complete_intent;original_lock=ccp._lock
        def lock(session,scope):
            if entered.is_set() and scope.startswith('ccp-operation:'):
                pids['second']=session.scalar(text('SELECT pg_backend_pid()'));waiting.set()
            return original_lock(session,scope)
        def finish(*a,**kw):
            result=original_complete(*a,**kw)
            if not entered.is_set():
                pids['first']=a[0].session.scalar(text('SELECT pg_backend_pid()'));entered.set()
                assert release.wait(12)
                if mode=='rollback':raise SQLAlchemyError('Synthetic first transaction rollback')
            return result
        monkeypatch.setattr(ccp,'_lock',lock);monkeypatch.setattr(security,'complete_intent',finish)
        v=observation();other={**v,'observation_ref':'SYN-different','business_operation_ref':'different'} if mode=='different' else v
        with ThreadPoolExecutor(max_workers=2) as pool:
            one=pool.submit(first.post,BASE+'/observations',json=v,headers={'X-FWI-Intent':intents[0]})
            try:
                assert entered.wait(5)
                two=pool.submit(second.post,BASE+'/observations',json=other,headers={'X-FWI-Intent':intents[1]})
                assert waiting.wait(5)
                if mode!='different':
                    edge=False;deadline=time.monotonic()+3
                    with stock_database.kw['bind'].connect() as con:
                        while time.monotonic()<deadline:
                            edge=bool(con.scalar(text('SELECT :first=ANY(pg_blocking_pids(:second))'),pids))
                            if edge:break
                    assert edge,'Actual PostgreSQL operation lock edge required'
            finally:release.set()
            responses=[one.result(timeout=15),two.result(timeout=15)]
        assert sorted(x.status_code for x in responses)==({'replay':[200,201],'rollback':[201,503],'different':[201,201]}[mode])
        counts=tally(stock_database);n=2 if mode=='different' else 1
        assert counts[1]==counts[3]==n and counts[4]==before[4]+n and counts[-1]==before[-1]
        with stock_database() as session:
            for op in session.scalars(select(CCPOperation)):
                audit=session.scalar(select(AuditEvent).where(AuditEvent.entity_id==UUID(op.result['record']['observation_id'])))
                assert audit is not None and audit.actor_principal_id==op.actor_principal_id
        print('CCP_CONCURRENCY',mode,'single_fact_and_audit',n,'verified')

def test_context_links_existing_execution_lot_dispatch_and_no_second_deduction(stock_database):
    from test_execution_postgresql import setup,ok,change,inputs
    from test_service_plans_postgresql import plan_client
    from test_dispatch_observations_postgresql import dispatch
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu)
        run=ok(change(client,run,'inputs',inputs(run,lots[:1],quantity='1')))['execution']
        run=dispatch(client,run);d=run['dispatches'][0]['dispatch_id'];before=tally(stock_database)
        v=observation(batch_id=UUID(run['batch_id']),dispatch_id=UUID(d),lot_id=UUID(lots[0]))
        saved=post(client,'/observations',v)['record']
        assert saved['batch_id']==run['batch_id'] and saved['dispatch_id']==d and saved['lot_id']==lots[0]
        assert tally(stock_database)[-1]==before[-1]
        for name,value in [('service_ref','breakfast'),('operation_date','2026-12-04'),('lot_id',lots[1])]:
            bad={**v,'business_operation_ref':'bad-'+name,'observation_ref':'bad-'+name,name:value}
            assert p1_post(client,BASE+'/observations',bad,SITE_A).status_code in (404,422)

def test_authority_revocation_blocks_approval_even_for_writer(stock_database):
    with client_for(stock_database) as writer:
        identifier=post(writer,'/sops',sop())['record']['sop_version_id'];principal=grant(stock_database)
        with client_for(stock_database,'site_a_reader') as reviewer:
            with stock_database() as session,session.begin():
                session.delete(session.get(CCPAuthority,(principal,UUID(SITE_A),'approve_sop')))
            assert p1_post(reviewer,BASE+'/sops/'+identifier+'/approval',body('approval',expected_revision=1,validation_evidence='Synthetic'),SITE_A).status_code==403

def test_sop_unknown_lookup_stale_versions_and_no_approval_of_empty_bounds(stock_database):
    with client_for(stock_database) as c:
        identifier=post(c,'/sops',sop(lower_limit=None,upper_limit=None))['record']['sop_version_id']
        grant(stock_database)
        with client_for(stock_database,'site_a_reader') as reviewer:
            assert p1_post(reviewer,BASE+'/sops/'+identifier+'/approval',body('approval',expected_revision=1,validation_evidence='Synthetic'),SITE_A).status_code==422
        assert p1_post(c,BASE+'/sops',sop('stale-version'),SITE_A).status_code==409
        assert p1_post(c,BASE+'/sops',sop('jump-version',version=3),SITE_A).status_code==409
        assert c.get(BASE+'/sops/'+identifier,params={'site_id':SITE_B_ID}).status_code==404
        assert c.get(BASE+'/lookup',params={'site_id':SITE_A,'business_operation_ref':'sop-create','intent_id':str(uuid4())}).status_code==404

@pytest.mark.parametrize('sop_status,value,expected',[('validated',None,'missing'),('validated','0','within_validated_limits'),('invalid','0','needs_validation')])
def test_sop_status_pinned_and_missing_never_zero(stock_database,sop_status,value,expected):
    with client_for(stock_database) as c:
        identifier=valid_sop(stock_database,c) if sop_status=='validated' else post(c,'/sops',sop(validation_status='invalid'))['record']['sop_version_id']
        v=observation(sop_version_id=identifier);v['value']=value
        assert post(c,'/observations',v)['record']['assessment_status']==expected

@pytest.mark.parametrize('same_ref',[False,True])
def test_concurrent_deviation_revision_has_one_entry_and_one_atomic_audit(stock_database,monkeypatch,same_ref):
    import threading,time
    from concurrent.futures import ThreadPoolExecutor
    from contextlib import contextmanager
    from fwi.application import p1,security
    with client_for(stock_database) as first:
        sop_id=valid_sop(stock_database,first);v=observation(sop_version_id=sop_id);v['value']='2'
        identifier=post(first,'/observations',v)['record']['observation_id']
        with client_for(stock_database,'site_a_reader') as second:
            entered=threading.Event();release=threading.Event();ready=threading.Event();pids={}
            original_unit=p1.unit;original_complete=security.complete_intent
            @contextmanager
            def traced(factory,access):
                with original_unit(factory,access) as session:
                    if entered.is_set():pids['second']=session.scalar(text('SELECT pg_backend_pid()'));ready.set()
                    yield session
            def finish(*a,**kw):
                result=original_complete(*a,**kw)
                if not entered.is_set():
                    pids['first']=a[0].session.scalar(text('SELECT pg_backend_pid()'));entered.set();assert release.wait(12)
                return result
            monkeypatch.setattr(p1,'unit',traced);monkeypatch.setattr(security,'complete_intent',finish)
            intents=[register_p1_intent(first,SITE_A),register_p1_intent(second,SITE_A)]
            before=tally(stock_database);v=body('deviation',expected_revision=1,detail='Synthetic deviation',occurred_at=AT)
            other=v if same_ref else {**v,'business_operation_ref':'second-deviation'}
            with ThreadPoolExecutor(max_workers=2) as pool:
                one=pool.submit(first.post,BASE+'/observations/'+identifier+'/deviations',json=v,headers={'X-FWI-Intent':intents[0]})
                try:
                    assert entered.wait(5)
                    two=pool.submit(second.post,BASE+'/observations/'+identifier+'/deviations',json=other,headers={'X-FWI-Intent':intents[1]})
                    assert ready.wait(5);edge=False;deadline=time.monotonic()+3
                    with stock_database.kw['bind'].connect() as connection:
                        while time.monotonic()<deadline:
                            edge=bool(connection.scalar(text('SELECT :first=ANY(pg_blocking_pids(:second))'),pids))
                            if edge:break
                    assert edge
                finally:release.set()
                statuses=sorted([one.result(timeout=15).status_code,two.result(timeout=15).status_code])
            assert statuses==([200,201] if same_ref else [201,409])
            after=tally(stock_database);assert after[2]==before[2]+1 and after[3]==before[3]+1 and after[4]==before[4]+1
            state=first.get(BASE+'/observations/'+identifier,params={'site_id':SITE_A}).json()
            assert state['revision']==2 and len(state['history'])==1 and state['value']=='2'
