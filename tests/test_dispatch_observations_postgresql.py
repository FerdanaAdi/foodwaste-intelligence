"""Dispatch-scoped staged facts/final lock, synthetic UUID PostgreSQL only."""
from uuid import UUID,uuid4
from decimal import Decimal
import pytest
from sqlalchemy import select,func,text
from auth_support import login_client
from p1_support import p1_post,register_p1_intent
from test_demo_postgresql import database  # noqa:F401
from test_p1_stock_concurrency_postgresql import stock_database,clients_and_lot
from test_service_plans_postgresql import plan_client,command,ORG,SITE_A,SITE_B_ID
from test_execution_postgresql import setup,ok,change,read,inputs,BASE,AT,SOURCE,counts
from fwi.infrastructure.database.models import AuditEvent,WriteIntent,WasteEvent
from fwi.infrastructure.database.models_p1 import P1InventoryMovement
from fwi.infrastructure.database.models_execution import ExecutionDispatch,ExecutionOperation

def dispatch(client,run,ref="dispatch",quantity=8):
    return ok(change(client,run,"dispatches",command(ref,expected_revision=run["revision"],
        recipient_ref="SYN-EXTERNAL-SCHOOL",dispatched_portions=quantity,occurred_at=AT)))["execution"]

def staged_command(ref,revision,**extra):
    return command(ref,recipient_ref="SYN-EXTERNAL-SCHOOL",expected_dispatch_revision=revision,**extra)

def post(client,run,dispatch_id,action,body):
    return p1_post(client,BASE+"/"+run["execution_id"]+"/dispatches/"+dispatch_id+"/"+action,body,SITE_A)

def test_distribution_then_serving_then_leftover_then_final(stock_database):
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu)
        run=ok(change(client,run,"inputs",inputs(run,lots[:1],quantity="1")))["execution"]
        run=dispatch(client,run);identifier=run["dispatches"][0]["dispatch_id"]
        before=counts(stock_database)
        saved=ok(post(client,run,identifier,"observations",staged_command("observe4",0,served_portions=4,occurred_at=AT)))
        run=saved["execution"]
        assert run["served_portions"]==4 and run["dispatched_portions"]==8
        run=ok(post(client,run,identifier,"observations",staged_command("observe8",1,served_portions=8,occurred_at=AT)))["execution"]
        event=ok(client.post("/demo/v0.1/events",json=dict(organization_id=ORG,site_id=SITE_A,
            event_type="actual_loss_discard",occurred_at=AT)))["event_id"]
        run=ok(post(client,run,identifier,"observations",staged_command("observe-event",2,leftover_event_id=event,occurred_at=AT)))["execution"]
        item=run["dispatches"][0]
        assert item["served_portions"]==8 and item["original_served_portions"] is None
        assert len(item["observations"])==3 and item["leftover_event_ids"]==[event]
        assert run["distinct_leftover_event_count"]==1 and run["reportable_mass"] is None
        final_body=staged_command("final",3)
        final=ok(post(client,run,identifier,"finalize",final_body));run=final["execution"]
        assert run["dispatches"][0]["finalized_at"] is not None
        stable=counts(stock_database)
        assert ok(post(client,run,identifier,"finalize",final_body),200)["deduplicated"]
        assert counts(stock_database)==stable
        assert post(client,run,identifier,"observations",staged_command("late",4,served_portions=9,occurred_at=AT)).status_code==409
        assert counts(stock_database)==stable
        assert len(run["inputs"])==1 and counts(stock_database)[5]==before[5]
        assert read(client,run).json()==run

def tallies(factory):
    from fwi.infrastructure.database.models_execution import DispatchObservation
    with factory() as session:
        return counts(factory)+[session.scalar(select(func.count()).select_from(DispatchObservation))]

def item(run,identifier):
    return next(d for d in run["dispatches"] if d["dispatch_id"]==identifier)

@pytest.mark.parametrize("served",[None,0])
def test_final_is_per_dispatch_and_missing_stays_missing(stock_database,served):
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu);run=dispatch(client,run)
        first=run["dispatches"][0]["dispatch_id"]
        revision=0
        if served is not None:
            run=ok(post(client,run,first,"observations",staged_command("zero",0,served_portions=served,occurred_at=AT)))["execution"]
            revision=1
        run=ok(post(client,run,first,"finalize",staged_command("final",revision)))["execution"]
        assert item(run,first)["served_portions"]==served
        assert item(run,first)["served_recording_status"]==("missing" if served is None else "observed")
        assert item(run,first)["leftover_recording_status"]=="not_recorded"
        run=dispatch(client,run,ref="second-dispatch")
        second=next(d["dispatch_id"] for d in run["dispatches"] if d["dispatch_id"]!=first)
        run=ok(post(client,run,second,"observations",staged_command("second-observation",0,served_portions=2,occurred_at=AT)))["execution"]
        assert item(run,first)["status"]=="finalized" and item(run,second)["status"]=="open"
        assert counts(stock_database)[5]==0 and run["reportable_mass"] is None

def test_unknown_get_replay_path_binding_and_event_dedup(stock_database):
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu);run=dispatch(client,run)
        first=run["dispatches"][0]["dispatch_id"];run=dispatch(client,run,ref="second")
        second=next(d["dispatch_id"] for d in run["dispatches"] if d["dispatch_id"]!=first)
        event=ok(client.post("/demo/v0.1/events",json=dict(organization_id=ORG,site_id=SITE_A,event_type="actual_loss_discard",occurred_at=AT)))["event_id"]
        body=staged_command("observe",0,served_portions=0,leftover_event_id=event,occurred_at=AT)
        intent=register_p1_intent(client,SITE_A);url=BASE+"/"+run["execution_id"]+"/dispatches/"+first+"/observations"
        receipt=ok(client.post(url,json=body,headers={"X-FWI-Intent":intent}));run=receipt["execution"];before=tallies(stock_database)
        query=dict(site_id=SITE_A,batch_id=run["batch_id"],business_operation_ref="observe",intent_id=intent)
        recovered=ok(client.get(BASE+"/lookup",params=query),200)
        assert recovered["operation_id"]==receipt["operation_id"] and tallies(stock_database)==before
        assert ok(post(client,run,first,"observations",body),200)["operation_id"]==receipt["operation_id"]
        assert post(client,run,second,"observations",body).status_code==409  # Path included in fingerprint.
        assert post(client,run,first,"observations",{**body,"served_portions":1}).status_code==409
        run=ok(post(client,run,first,"observations",staged_command("repeat-source",1,leftover_event_id=event,occurred_at=AT)))["execution"]
        assert run["dispatched_portions"]==16 and item(run,first)["served_portions"]==0
        assert item(run,first)["leftover_event_ids"]==[event] and run["distinct_leftover_event_count"]==1
        query["intent_id"]=str(UUID(int=0));before=tallies(stock_database)
        assert client.get(BASE+"/lookup",params=query).status_code==404 and tallies(stock_database)==before
        with stock_database() as session:
            from fwi.infrastructure.database.models_execution import DispatchObservation
            for record in session.scalars(select(DispatchObservation)):
                assert session.scalar(select(func.count()).select_from(AuditEvent).where(
                    AuditEvent.entity_type=="p1_dispatch_observations",AuditEvent.entity_id==record.observation_id))==1

@pytest.mark.parametrize("fault",["empty","lower","recipient","event","day","extra","stale"])
def test_observation_rejection_keeps_all_history(stock_database,fault):
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu);run=dispatch(client,run)
        identifier=run["dispatches"][0]["dispatch_id"]
        run=ok(post(client,run,identifier,"observations",staged_command("initial",0,served_portions=4,occurred_at=AT)))["execution"]
        body=staged_command("invalid",1,served_portions=5,occurred_at=AT)
        if fault=="empty":body["served_portions"]=None
        if fault=="lower":body["served_portions"]=3
        if fault=="recipient":body["recipient_ref"]="DIFFERENT"
        if fault=="event":body["leftover_event_id"]=str(uuid4())
        if fault=="day":body["operation_date"]="2026-12-04"
        if fault=="extra":body["dispatch_id"]=identifier
        if fault=="stale":body["expected_dispatch_revision"]=0
        before=tallies(stock_database)
        response=post(client,run,identifier,"observations",body)
        assert response.status_code=={"empty":422,"lower":409,"recipient":404,"event":404,"day":404,"extra":422,"stale":409}[fault],response.text
        assert tallies(stock_database)==before and read(client,run).json()==run

@pytest.mark.parametrize("action",["observe","finalize"])
def test_atomic_observation_or_finalize_rollback(stock_database,monkeypatch,action):
    from sqlalchemy.exc import SQLAlchemyError
    from fwi.application import execution
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu);run=dispatch(client,run);identifier=run["dispatches"][0]["dispatch_id"]
        before=tallies(stock_database);original=execution._record
        def fail(*a,**k):
            original(*a,**k)
            raise SQLAlchemyError("Synthetic staged observation journal rollback")
        monkeypatch.setattr(execution,"_record",fail)
        body=staged_command("rollback",0,**(dict(served_portions=4,occurred_at=AT) if action=="observe" else {}))
        intent=register_p1_intent(client,SITE_A)
        response=client.post(BASE+"/"+run["execution_id"]+"/dispatches/"+identifier+
            ("/observations" if action=="observe" else "/finalize"),json=body,headers={"X-FWI-Intent":intent})
        assert response.status_code==503 and tallies(stock_database)==before and read(client,run).json()==run
        with stock_database() as session:assert session.get(WriteIntent,UUID(intent)).state=="registered"

def test_site_reader_and_revocation_fail_closed(stock_database):
    from fwi.infrastructure.database.models import Principal,Membership
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu);run=dispatch(client,run);identifier=run["dispatches"][0]["dispatch_id"]
        body=staged_command("unauthorized",0,served_portions=4,occurred_at=AT);before=tallies(stock_database)
        login_client(client,"site_a_reader")
        url=BASE+"/"+run["execution_id"]+"/dispatches/"+identifier+"/observations"
        assert client.post(url,json=body,headers={"X-FWI-Intent":str(uuid4())}).status_code==403
        login_client(client,"site_b_writer")
        assert client.post(url,json=body,headers={"X-FWI-Intent":str(uuid4())}).status_code==404
        login_client(client)
        with stock_database() as session,session.begin():
            principal=session.scalar(select(Principal).where(Principal.username=="site_a_writer"))
            member=session.scalar(select(Membership).where(Membership.principal_id==principal.principal_id,Membership.site_id==UUID(SITE_A)))
            member.active=False
        assert client.post(url,json=body,headers={"X-FWI-Intent":str(uuid4())}).status_code==404
        assert tallies(stock_database)==before

@pytest.mark.parametrize("mode",["observe-first","finalize-first","replay-final","other-dispatch","rollback-observe","rollback-final"])
def test_concurrent_staging_and_per_dispatch_final_lock(stock_database,monkeypatch,mode):
    import threading,time
    from contextlib import contextmanager
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy.exc import SQLAlchemyError
    from fwi.application import execution,p1
    with clients_and_lot(stock_database,second_writer=True) as (first,second,lot_id):
        run,_,_=setup(first,lot_ids=[lot_id]);run=dispatch(first,run)
        first_id=run["dispatches"][0]["dispatch_id"];second_id=first_id
        if mode=="other-dispatch":
            run=dispatch(first,run,ref="other")
            second_id=next(d["dispatch_id"] for d in run["dispatches"] if d["dispatch_id"]!=first_id)
        first_action="observe" if mode in ("observe-first","rollback-observe","other-dispatch") else "finalize"
        second_action="finalize" if first_action=="observe" else "observe"
        if mode=="replay-final":second_action="finalize"
        if mode=="other-dispatch":second_action="observe"
        one_body=staged_command("one",0,**(dict(served_portions=4,occurred_at=AT) if first_action=="observe" else {}))
        two_body=one_body if mode=="replay-final" else staged_command("two",0,**(dict(served_portions=5,occurred_at=AT) if second_action=="observe" else {}))
        def url(identifier,action):return BASE+"/"+run["execution_id"]+"/dispatches/"+identifier+("/observations" if action=="observe" else "/finalize")
        entered=threading.Event();release=threading.Event();ready=threading.Event();pids={}
        original_unit=p1.unit;original_record=execution._record
        @contextmanager
        def traced(factory,access):
            with original_unit(factory,access) as session:
                name=access.principal.username;pids[name]=session.scalar(text("SELECT pg_backend_pid()"))
                if name=="site_a_reader":ready.set()
                yield session
        def held(*a,**k):
            result=original_record(*a,**k)
            if not entered.is_set():
                entered.set();assert release.wait(12)
                if mode.startswith("rollback"):raise SQLAlchemyError("Synthetic concurrent first-stage rollback")
            return result
        monkeypatch.setattr(p1,"unit",traced);monkeypatch.setattr(execution,"_record",held)
        intents=[register_p1_intent(first,SITE_A),register_p1_intent(second,SITE_A)]
        before=tallies(stock_database)
        with ThreadPoolExecutor(max_workers=2) as pool:
            one=pool.submit(first.post,url(first_id,first_action),json=one_body,headers={"X-FWI-Intent":intents[0]})
            try:
                assert entered.wait(5)
                two=pool.submit(second.post,url(second_id,second_action),json=two_body,headers={"X-FWI-Intent":intents[1]})
                assert ready.wait(5)
                blocked=False;deadline=time.monotonic()+3
                with stock_database.kw["bind"].connect() as monitor:
                    while time.monotonic()<deadline:
                        blocked=bool(monitor.scalar(text("SELECT :a=ANY(pg_blocking_pids(:b))"),
                            {"a":pids["site_a_writer"],"b":pids["site_a_reader"]}))
                        if blocked:break
                assert blocked,"Exact PostgreSQL first->second lock edge required"
            finally:release.set()
            responses=[one.result(timeout=15),two.result(timeout=15)]
        expected=[503,201] if mode.startswith("rollback") else [201,200] if mode=="replay-final" else [201,201] if mode=="other-dispatch" else [201,409]
        assert [r.status_code for r in responses]==expected,[r.text for r in responses]
        current=read(first,run).json()
        assert counts(stock_database)[5]==before[5]  # Observation/finalization never moves stock.
        finalized=first_action=="finalize" and not mode.startswith("rollback") or mode=="rollback-observe"
        assert (item(current,first_id)["finalized_at"] is not None)==finalized
        if mode=="other-dispatch":assert item(current,second_id)["served_portions"]==5
        with stock_database() as session:
            from fwi.infrastructure.database.models_execution import DispatchObservation
            records=session.scalars(select(DispatchObservation)).all()
            expected_records=2 if mode=="other-dispatch" else 0 if finalized else 1
            assert len(records)==expected_records
            assert session.get(WriteIntent,UUID(intents[0])).state==("registered" if mode.startswith("rollback") else "committed")
        print("DISPATCH_STAGE_CONCURRENCY",mode,expected,"exact_edge=True")

def test_observation_downgrade_guard_static():
    import ast
    from pathlib import Path
    tree=ast.parse(Path("migrations/versions/obs_0012_dispatch_observations.py").read_text())
    down=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="downgrade")
    assert len(down.body)==1 and isinstance(down.body[0],ast.Raise)

def test_reader_sees_consistent_observation_and_finalization_snapshot(stock_database):
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import event
    from sqlalchemy.engine import Engine
    with clients_and_lot(stock_database,second_writer=True) as (first,second,lot_id):
        run,_,_=setup(first,lot_ids=[lot_id]);run=dispatch(first,run);identifier=run["dispatches"][0]["dispatch_id"]
        old=read(first,run).json()
        barrier=threading.Barrier(2);release=threading.Event();captured=threading.Event()
        def pause(connection,cursor,sql,params,context,many):
            if "FROM p1_executions" in sql and "JOIN p1_dispatch_observations" in sql and sql.lstrip().startswith("SELECT") and not captured.is_set():
                captured.set();barrier.wait(5);assert release.wait(10)
        event.listen(Engine,"after_cursor_execute",pause)
        try:
            with ThreadPoolExecutor(max_workers=1) as pool:
                pending=pool.submit(read,first,run)
                try:
                    barrier.wait(5)
                    changed=ok(post(second,run,identifier,"observations",staged_command("observe",0,served_portions=4,occurred_at=AT)))["execution"]
                    latest=ok(post(second,changed,identifier,"finalize",staged_command("final",1)))["execution"]
                finally:release.set()
                response=pending.result(timeout=12)
        finally:
            release.set();event.remove(Engine,"after_cursor_execute",pause)
        assert response.status_code==200 and response.json() in [old,latest]
        assert read(first,run).json()==latest
        print("DISPATCH_OBSERVATION_SNAPSHOT consistent=True")
