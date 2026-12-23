"""Synthetic owned UUID PostgreSQL execution contract; no production data."""
from contextlib import contextmanager
from decimal import Decimal
from uuid import UUID,uuid4
import ast
from pathlib import Path
import threading,time
from concurrent.futures import ThreadPoolExecutor
import pytest
from sqlalchemy import select,func,text
from sqlalchemy.exc import SQLAlchemyError
from auth_support import login_client
from p1_support import p1_post,register_p1_intent
from test_demo_postgresql import database  # noqa:F401
from test_p1_stock_concurrency_postgresql import stock_database,clients_and_lot
from test_service_plans_postgresql import plan_client,new_plan,command,ORG,SITE_A,SITE_B_ID,DAY
from test_p1_postgresql import receipt_payload,lot_payload
from fwi.application import execution,p1
from fwi.infrastructure.database.models import WasteEvent,AuditEvent,WriteIntent,Membership,Principal
from fwi.infrastructure.database.models_p1 import P1BatchIO,P1InventoryMovement
from fwi.infrastructure.database.models_execution import Execution,ExecutionInput,ExecutionDispatch,ExecutionOperation
BASE="/p1/v0.1/executions";AT="2026-12-03T07:30:00+08:00";SOURCE="Synthetic Stage3B observation"

def ok(response,status=201):
    assert response.status_code==status,response.text
    return response.json()

def setup(client,menu=None,lot_ids=None,create_execution=True):
    if menu is None:
        menu=ok(p1_post(client,"/p1/v0.1/menus",dict(organization_id=ORG,site_id=SITE_A,menu_code="EXEC-MENU",name="Synthetic"),SITE_A))["menu_id"]
    plan=ok(new_plan(client,menu))["plan"]
    plan=ok(p1_post(client,"/p1/v0.1/service-plans/"+plan["plan_id"]+"/allocations",
        command("allocate",expected_revision=plan["revision"],recipient_ref="SYN-EXTERNAL-SCHOOL",allocated_portions=10),SITE_A))["plan"]
    recipe=ok(p1_post(client,"/p1/v0.1/recipes",dict(organization_id=ORG,site_id=SITE_A,menu_id=menu,
        recipe_code="EXEC-RECIPE",version_no=1,lines=[dict(line_no=1,item_code="RICE",quantity="1",original_unit="kg",mass_basis="raw")]),SITE_A))
    batch=ok(p1_post(client,"/p1/v0.1/batches",dict(organization_id=ORG,site_id=SITE_A,recipe_id=recipe["recipe_id"],
        operation_date=DAY,planned_output=None,original_unit="kg",mass_basis="cooked"),SITE_A))
    body=command("create-execution",batch_id=batch["batch_id"],plan_id=plan["plan_id"],plan_revision=plan["revision"])
    created=ok(p1_post(client,BASE,body,SITE_A)) if create_execution else None
    if lot_ids is None:
        receipt=ok(p1_post(client,"/p1/v0.1/receipts",receipt_payload(source_ref="EXEC-RCV"),SITE_A))
        lot_ids=[ok(p1_post(client,"/p1/v0.1/receipts/"+receipt["receipt_id"]+"/lots",
            {**lot_payload("EXEC-LOT-"+str(i)),"quantity":"10000000000000000000000000001" if i==0 else "10"},SITE_A))["lot_id"] for i in range(2)]
    return created["execution"] if created else None,lot_ids,body

def inputs(run,lots,quantity="1",ref="consume"):
    return command(ref,expected_revision=run["revision"],items=[dict(lot_id=x,quantity=quantity,
        original_unit="kg",mass_basis="raw",occurred_at=AT,provenance=SOURCE) for x in lots])

def change(client,run,action,body):
    return p1_post(client,BASE+"/"+run["execution_id"]+"/"+action,body,SITE_A)

def read(client,run):
    return client.get(BASE+"/"+run["execution_id"],params=dict(site_id=SITE_A,operation_date=DAY))

def counts(factory):
    with factory() as s:
        return [s.scalar(select(func.count()).select_from(t)) for t in
            (Execution,ExecutionInput,ExecutionDispatch,ExecutionOperation,P1BatchIO,P1InventoryMovement,AuditEvent,WasteEvent)]

def test_execution_multilot_partial_portions_dispatch_leftover_and_replay(stock_database):
    with plan_client(stock_database) as (client,menu):
        run,lots,create_body=setup(client,menu)
        before=counts(stock_database);body=inputs(run,lots)
        first=ok(change(client,run,"inputs",body));run=first["execution"]
        assert len(run["inputs"])==2 and run["actual_portions"] is None and run["dispatched_portions"] is None
        assert run["inputs"][0]["original_unit"]=="kg" and run["inputs"][0]["mass_basis"]=="raw"
        assert Decimal(client.get("/p1/v0.1/lots/"+lots[0]).json()["observed_stock"])==Decimal("10000000000000000000000000000")
        after=counts(stock_database)
        assert after[1]==before[1]+2 and after[4]==before[4]+2 and after[5]==before[5]+2
        assert ok(change(client,run,"inputs",body),200)["deduplicated"] and counts(stock_database)==after
        assert ok(p1_post(client,BASE,create_body,SITE_A),200)["deduplicated"]
        run=ok(change(client,run,"portions",command("actual",expected_revision=run["revision"],actual_portions=10)))["execution"]
        event=ok(client.post("/demo/v0.1/events",json=dict(organization_id=ORG,site_id=SITE_A,
            event_type="actual_loss_discard",occurred_at=AT)))["event_id"]
        count_before=counts(stock_database)
        for n in (4,6):
            run=ok(change(client,run,"dispatches",command("dispatch-"+str(n),expected_revision=run["revision"],
                recipient_ref="SYN-EXTERNAL-SCHOOL",dispatched_portions=n,served_portions=None,
                leftover_event_id=event,occurred_at=AT)))["execution"]
        assert run["dispatched_portions"]==10 and run["served_portions"] is None and run["reconciliation_status"]=="matched"
        assert run["distinct_leftover_event_count"]==1 and run["waste_mass"] is None
        assert counts(stock_database)[5]==count_before[5] and counts(stock_database)[7]==count_before[7]
        assert read(client,run).json()==run
        with stock_database() as s:
            links=s.scalars(select(ExecutionInput)).all()
            for link in links:
                io=s.get(P1BatchIO,link.io_id);movement=s.get(P1InventoryMovement,link.movement_id)
                assert io.source_lot_id==movement.lot_id and io.quantity==movement.quantity
                assert s.scalar(select(func.count()).select_from(AuditEvent).where(
                    AuditEvent.entity_type=="p1_inventory_movements",AuditEvent.entity_id==movement.movement_id))==1

@pytest.mark.parametrize("actual,dispatch,state",[(None,None,"missing"),(0,0,"matched"),(10,4,"under"),(10,11,"over")])
def test_portion_missing_zero_and_discrepancy_never_becomes_mass(stock_database,actual,dispatch,state):
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu)
        run=ok(change(client,run,"portions",command("actual",expected_revision=run["revision"],actual_portions=actual)))["execution"]
        run=ok(change(client,run,"dispatches",command("dispatch",expected_revision=run["revision"],
            recipient_ref="SYN-EXTERNAL-SCHOOL",dispatched_portions=dispatch,served_portions=None,occurred_at=AT)))["execution"]
        assert run["actual_portions"]==actual and run["dispatched_portions"]==dispatch
        assert run["reconciliation_status"]==state and run["reportable_mass"] is None

@pytest.mark.parametrize("fault",["insufficient","basis","foreign-lot","audit-rollback"])
def test_input_failure_rolls_back_movement_io_audit_intent(stock_database,monkeypatch,fault):
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu);body=inputs(run,lots)
        if fault=="insufficient":body["items"][1]["quantity"]="11"
        if fault=="basis":body["items"][1]["mass_basis"]="cooked"
        if fault=="foreign-lot":body["items"][1]["lot_id"]=str(uuid4())
        if fault=="audit-rollback":
            original=execution._record
            def fail(*args,**kwargs):
                original(*args,**kwargs)
                raise SQLAlchemyError("Synthetic operation rollback")
            monkeypatch.setattr(execution,"_record",fail)
        before=counts(stock_database);intent=register_p1_intent(client,SITE_A)
        response=client.post(BASE+"/"+run["execution_id"]+"/inputs",json=body,headers={"X-FWI-Intent":intent})
        assert response.status_code=={"insufficient":422,"basis":422,"foreign-lot":404,"audit-rollback":503}[fault],response.text
        assert counts(stock_database)==before and read(client,run).json()==run
        with stock_database() as s:assert s.get(WriteIntent,UUID(intent)).state=="registered"

def test_business_conflict_stale_legacy_guard_and_get_unknown_binding(stock_database):
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu);body=inputs(run,lots[:1]);intent=register_p1_intent(client,SITE_A)
        result=ok(client.post(BASE+"/"+run["execution_id"]+"/inputs",json=body,headers={"X-FWI-Intent":intent}))
        before=counts(stock_database)
        query=dict(site_id=SITE_A,batch_id=run["batch_id"],business_operation_ref="consume",intent_id=intent)
        recovered=ok(client.get(BASE+"/lookup",params=query),200)
        assert recovered["operation_id"]==result["operation_id"] and counts(stock_database)==before
        query["intent_id"]=str(uuid4())
        assert client.get(BASE+"/lookup",params=query).status_code==404 and counts(stock_database)==before
        conflict={**body,"items":[{**body["items"][0],"quantity":"2"}]}
        assert change(client,run,"inputs",conflict).status_code==409
        assert change(client,run,"inputs",inputs(run,lots[:1],ref="new-stale")).status_code==409
        legacy=dict(io_kind="input",quantity="1",original_unit="kg",mass_basis="raw",source_lot_id=lots[0],occurred_at=AT)
        assert p1_post(client,"/p1/v0.1/batches/"+run["batch_id"]+"/io",legacy,SITE_A).status_code==409
        assert counts(stock_database)==before

def test_execution_site_day_reader_revoke_and_recipient_denied(stock_database):
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu);before=counts(stock_database)
        invalid=command("bad-recipient",expected_revision=1,recipient_ref="NOT-A-SITE-OR-ROSTER-ENTRY",
            dispatched_portions=1,occurred_at=AT)
        assert change(client,run,"dispatches",invalid).status_code==404
        wrong=inputs(run,lots);wrong["operation_date"]="2026-12-04"
        assert change(client,run,"inputs",wrong).status_code==404
        login_client(client,"site_a_reader")
        assert read(client,run).status_code==200
        assert client.post(BASE+"/"+run["execution_id"]+"/inputs",json=inputs(run,lots),
            headers={"X-FWI-Intent":str(uuid4())}).status_code==403
        login_client(client,"site_b_writer")
        assert read(client,run).status_code==404
        assert client.get(BASE+"/lookup",params=dict(site_id=SITE_A,batch_id=run["batch_id"],
            business_operation_ref="create-execution",intent_id=str(uuid4()))).status_code==404
        login_client(client)
        with stock_database() as s,s.begin():
            principal=s.scalar(select(Principal).where(Principal.username=="site_a_writer"))
            member=s.scalar(select(Membership).where(Membership.principal_id==principal.principal_id,Membership.site_id==UUID(SITE_A)))
            member.active=False
        assert read(client,run).status_code==404 and counts(stock_database)==before

@pytest.mark.parametrize("mode", ["replay","stale","two-batches-over","two-batches-valid","first-rollback"])
def test_two_principals_concurrent_input_locks_no_double_deduction(stock_database,monkeypatch,mode):
    with clients_and_lot(stock_database,second_writer=True) as (first,second,lot_id):
        run,_,_=setup(first,lot_ids=[lot_id])
        other_run=run
        quantity="4" if mode=="two-batches-valid" else "7"
        if mode.startswith("two-batches") or mode=="first-rollback":
            batch=first.get("/p1/v0.1/batches/"+run["batch_id"]).json()
            second_batch=ok(p1_post(first,"/p1/v0.1/batches",dict(organization_id=ORG,site_id=SITE_A,
                recipe_id=batch["recipe_id"],operation_date=DAY,mass_basis="cooked",original_unit="kg"),SITE_A))
            other_run=ok(p1_post(first,BASE,command("second-execution",batch_id=second_batch["batch_id"],
                plan_id=run["plan_id"],plan_revision=run["plan_revision"]),SITE_A))["execution"]
        body=inputs(run,[lot_id],quantity=quantity)
        other=body if mode=="replay" else inputs(other_run,[lot_id],quantity=quantity,ref="different")
        entered=threading.Event();release=threading.Event();ready=threading.Event();pids={}
        original_record=execution._record;original_batch=execution._batch
        def traced(s,b,v):
            pid=s.scalar(text("SELECT pg_backend_pid()"))
            if entered.is_set():pids["second"]=pid;ready.set()
            return original_batch(s,b,v)
        def held(*a,**k):
            result=original_record(*a,**k)
            if not entered.is_set():
                entered.set()
                assert release.wait(12)
                if mode=="first-rollback":
                    raise SQLAlchemyError("Synthetic first writer rollback")
            return result
        monkeypatch.setattr(execution,"_batch",traced);monkeypatch.setattr(execution,"_record",held)
        intents=[register_p1_intent(first,SITE_A),register_p1_intent(second,SITE_A)]
        with ThreadPoolExecutor(max_workers=2) as pool:
            one=pool.submit(first.post,BASE+"/"+run["execution_id"]+"/inputs",json=body,headers={"X-FWI-Intent":intents[0]})
            try:
                assert entered.wait(5)
                two=pool.submit(second.post,BASE+"/"+other_run["execution_id"]+"/inputs",json=other,headers={"X-FWI-Intent":intents[1]})
                assert ready.wait(5)
                blocked=False;deadline=time.monotonic()+3
                with stock_database.kw["bind"].connect() as c:
                    while time.monotonic()<deadline:
                        blocked=bool(c.scalar(text("SELECT cardinality(pg_blocking_pids(:p))>0"),{"p":pids["second"]}))
                        if blocked:break
                assert blocked
            finally:release.set()
            statuses=sorted([one.result(timeout=15).status_code,two.result(timeout=15).status_code])
        expected={"replay":[200,201],"stale":[201,409],"two-batches-over":[201,422],
                  "two-batches-valid":[201,201],"first-rollback":[201,503]}[mode]
        assert statuses==expected
        expected_count=2 if mode=="two-batches-valid" else 1
        assert Decimal(first.get("/p1/v0.1/lots/"+lot_id).json()["observed_stock"])==Decimal("2" if expected_count==2 else "3")
        assert counts(stock_database)[1]==expected_count and counts(stock_database)[5]==expected_count
        print("EXECUTION_CONCURRENCY",mode,statuses,"real_lock_edge=True")

def test_execution_downgrade_fails_closed_static():
    tree=ast.parse(Path("migrations/versions/exec_0011_execution.py").read_text())
    down=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="downgrade")
    assert len(down.body)==1 and isinstance(down.body[0],ast.Raise)

def test_execution_snapshot_during_atomic_dispatch(stock_database):
    from sqlalchemy import event
    from sqlalchemy.engine import Engine
    with clients_and_lot(stock_database,second_writer=True) as (first,second,lot_id):
        run,_,_=setup(first,lot_ids=[lot_id]);old=read(first,run).json()
        barrier=threading.Barrier(2);release=threading.Event();captured=threading.Event()
        def pause(connection,cursor,sql,params,context,many):
            if "FROM p1_executions" in sql and sql.lstrip().startswith("SELECT") and "JOIN p1_production_batches" in sql and not captured.is_set():
                captured.set();barrier.wait(5);assert release.wait(10)
        event.listen(Engine,"after_cursor_execute",pause)
        try:
            with ThreadPoolExecutor(max_workers=1) as pool:
                reader=pool.submit(read,first,run)
                try:
                    barrier.wait(5)
                    new=ok(change(second,run,"dispatches",command("dispatch",expected_revision=run["revision"],
                        recipient_ref="SYN-EXTERNAL-SCHOOL",dispatched_portions=4,occurred_at=AT)))["execution"]
                finally:release.set()
                response=reader.result(timeout=12)
        finally:
            release.set();event.remove(Engine,"after_cursor_execute",pause)
        assert response.status_code==200 and response.json() in [old,new]
        assert read(first,run).json()==new
        print("EXECUTION_SNAPSHOT consistent=True")

@pytest.mark.parametrize("value",["0.1234567890123456789012345678901234","10000000000000000000000000000"])
def test_exact_fraction_and_large_stock_roundtrip(stock_database,value):
    from decimal import localcontext
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu)
        saved=ok(change(client,run,"inputs",inputs(run,lots[:1],quantity=value)))["execution"]
        assert Decimal(saved["inputs"][0]["quantity"])==Decimal(value)
        with localcontext() as ctx:
            ctx.prec=200
            expected=Decimal("10000000000000000000000000001")-Decimal(value)
        assert Decimal(client.get("/p1/v0.1/lots/"+lots[0]).json()["observed_stock"])==expected

def test_invalid_portions_and_plan_revision_are_rejected(stock_database):
    with plan_client(stock_database) as (client,menu):
        run,lots,_=setup(client,menu);before=counts(stock_database)
        for n in (-1,1.5,True):
            assert change(client,run,"portions",command("bad",expected_revision=run["revision"],actual_portions=n)).status_code==422
        with stock_database() as session,session.begin():
            from fwi.infrastructure.database.models_service_plans import ServicePlan
            session.get(ServicePlan,UUID(run["plan_id"])).revision+=1
        assert change(client,run,"inputs",inputs(run,lots)).status_code==409
        assert counts(stock_database)==before

@pytest.mark.parametrize("served,expected,state",[(8,0,"matched"),(6,-2,"under"),(9,1,"over"),(None,None,"missing")])
def test_serving_discrepancy_is_not_leftover_mass(stock_database,served,expected,state):
    with plan_client(stock_database) as (client,menu):
        run,_,_=setup(client,menu)
        saved=ok(change(client,run,"dispatches",command("dispatch",expected_revision=run["revision"],
            recipient_ref="SYN-EXTERNAL-SCHOOL",dispatched_portions=8,served_portions=served,occurred_at=AT)))["execution"]
        assert saved["dispatches"][0]["serving_variance_portions"]==expected
        assert saved["dispatches"][0]["serving_reconciliation_status"]==state
        assert "actual_plan_variance_portions" not in saved
        assert saved["waste_mass"] is None and saved["distinct_leftover_event_count"]==0

def test_shared_plan_total_never_becomes_invented_per_batch_allocation():
    from types import SimpleNamespace
    from datetime import date
    plan=SimpleNamespace(revision=2,total_portions=10,menu_id=uuid4(),service_ref="lunch")
    batch=SimpleNamespace(operation_date=date(2026,12,3))
    for _ in range(2):
        run=SimpleNamespace(execution_id=uuid4(),batch_id=uuid4(),plan_id=uuid4(),plan_revision=2,
            organization_id=ORG,site_id=SITE_A,revision=1,actual_portions=5,provenance=SOURCE)
        view=execution._view([(run,batch,plan,None,None,None,None,None)])
        assert view["plan_total_portions_context"]==10 and view["actual_portions"]==5
        assert "actual_plan_variance_portions" not in view
        assert view["dispatch_variance_portions"] is None and view["reportable_mass"] is None

# Migration-dependent API regressions below are intentionally not run by the
# migration-free FIX task. They use only the existing guarded UUID DB fixture.
def legacy_issue_body(batch_id,quantity="3",style="canonical"):
    reference=str(batch_id)
    if style=="hex":reference=UUID(reference).hex.upper()
    if style=="braces":reference="{"+reference.upper()+"}"
    return dict(movement_type="issue_to_batch",direction="out",quantity=quantity,
        target_ref=reference,occurred_at=AT)

def assert_single_deduction(factory,client,lot_id,managed):
    assert Decimal(client.get("/p1/v0.1/lots/"+lot_id).json()["observed_stock"])==Decimal("7")
    with factory() as session:
        movements=session.scalars(select(P1InventoryMovement)).all()
        assert len(movements)==1 and movements[0].quantity==Decimal("3")
        assert session.scalar(select(func.count()).select_from(AuditEvent).where(
            AuditEvent.entity_type=="p1_inventory_movements"))==1
        assert session.scalar(select(func.count()).select_from(P1BatchIO))==int(managed)
        assert session.scalar(select(func.count()).select_from(ExecutionInput))==int(managed)
        assert session.scalar(select(func.count()).select_from(Execution))==int(managed)
        assert session.scalar(select(func.count()).select_from(ExecutionOperation))==(2 if managed else 0)
        if managed:
            link=session.scalar(select(ExecutionInput))
            assert link.movement_id==movements[0].movement_id
            assert session.scalar(select(func.count()).select_from(AuditEvent).where(
                AuditEvent.entity_type=="p1_inventory_movements",
                AuditEvent.entity_id==movements[0].movement_id))==1
            assert session.scalar(select(func.count()).select_from(AuditEvent).where(
                AuditEvent.entity_type=="p1_batch_io",AuditEvent.entity_id==link.io_id))==1

@pytest.mark.parametrize("order",["legacy-first","execution-first"])
@pytest.mark.parametrize("style",["canonical","hex","braces"])
def test_mixed_boundaries_sequential_reject_second_deduction(stock_database,order,style):
    with clients_and_lot(stock_database) as (client,_,lot_id):
        _,_,body=setup(client,lot_ids=[lot_id],create_execution=False)
        url="/p1/v0.1/lots/"+lot_id+"/movements"
        legacy=legacy_issue_body(body["batch_id"],style=style)
        if order=="legacy-first":
            ok(p1_post(client,url,legacy,SITE_A))
            before=counts(stock_database)
            assert p1_post(client,BASE,body,SITE_A).status_code==409
            assert counts(stock_database)==before
            managed=False
        else:
            run=ok(p1_post(client,BASE,body,SITE_A))["execution"]
            ok(change(client,run,"inputs",inputs(run,[lot_id],quantity="3")))
            before=counts(stock_database)
            assert p1_post(client,url,legacy,SITE_A).status_code==409
            assert counts(stock_database)==before
            managed=True
        assert_single_deduction(stock_database,client,lot_id,managed)

@pytest.mark.parametrize("order",["legacy-first","execution-first"])
@pytest.mark.parametrize("rollback",[False,True])
def test_mixed_boundaries_concurrent_common_lock_and_rollback(stock_database,monkeypatch,order,rollback):
    with clients_and_lot(stock_database,second_writer=True) as (first,second,lot_id):
        _,_,body=setup(first,lot_ids=[lot_id],create_execution=False)
        legacy_url="/p1/v0.1/lots/"+lot_id+"/movements"
        legacy=legacy_issue_body(body["batch_id"],style="braces")
        first_url,first_body=(legacy_url,legacy) if order=="legacy-first" else (BASE,body)
        second_url,second_body=(BASE,body) if order=="legacy-first" else (legacy_url,legacy)
        entered=threading.Event();release=threading.Event();ready=threading.Event();pids={}
        original_unit=p1.unit;original_audit=p1.audit;original_record=execution._record
        @contextmanager
        def traced(factory,access):
            with original_unit(factory,access) as session:
                name=access.principal.username
                pids[name]=session.scalar(text("SELECT pg_backend_pid()"))
                if name=="site_a_reader":ready.set()
                yield session
        def hold():
            entered.set()
            assert release.wait(12)
            if rollback:raise SQLAlchemyError("Synthetic mixed-boundary first writer rollback")
        def audit(*args,**kwargs):
            result=original_audit(*args,**kwargs)
            if order=="legacy-first" and isinstance(args[1],P1InventoryMovement) and not entered.is_set():hold()
            return result
        def record(*args,**kwargs):
            result=original_record(*args,**kwargs)
            if order=="execution-first" and not entered.is_set():hold()
            return result
        monkeypatch.setattr(p1,"unit",traced);monkeypatch.setattr(p1,"audit",audit)
        monkeypatch.setattr(execution,"_record",record)
        intents=[register_p1_intent(first,SITE_A),register_p1_intent(second,SITE_A)]
        with ThreadPoolExecutor(max_workers=2) as pool:
            one=pool.submit(first.post,first_url,json=first_body,headers={"X-FWI-Intent":intents[0]})
            try:
                assert entered.wait(5)
                two=pool.submit(second.post,second_url,json=second_body,headers={"X-FWI-Intent":intents[1]})
                assert ready.wait(5)
                blocked=False;deadline=time.monotonic()+3
                with stock_database.kw["bind"].connect() as monitor:
                    while time.monotonic()<deadline:
                        blocked=bool(monitor.scalar(text("SELECT :first=ANY(pg_blocking_pids(:second))"),
                            {"first":pids["site_a_writer"],"second":pids["site_a_reader"]}))
                        if blocked:break
                assert blocked,"Exact first->second PostgreSQL lock edge required"
            finally:release.set()
            responses=[one.result(timeout=15),two.result(timeout=15)]
        assert [r.status_code for r in responses]==([503,201] if rollback else [201,409]),[r.text for r in responses]
        managed=(order=="execution-first") != rollback
        if managed:
            run=(responses[0] if order=="execution-first" else responses[1]).json()["execution"]
            ok(change(first,run,"inputs",inputs(run,[lot_id],quantity="3")))
        assert_single_deduction(stock_database,first,lot_id,managed)
        with stock_database() as session:
            assert session.get(WriteIntent,UUID(intents[0])).state==("registered" if rollback else "committed")
            assert session.get(WriteIntent,UUID(intents[1])).state==("committed" if rollback else "registered")
        print("MIXED_BOUNDARY_LOCK",order,rollback,"exact_edge=True")

def test_other_batch_issue_and_execution_are_distinct_valid_operations(stock_database):
    with clients_and_lot(stock_database) as (client,_,lot_id):
        _,_,body=setup(client,lot_ids=[lot_id],create_execution=False)
        batch=client.get("/p1/v0.1/batches/"+body["batch_id"]).json()
        other=ok(p1_post(client,"/p1/v0.1/batches",dict(organization_id=ORG,site_id=SITE_A,
            recipe_id=batch["recipe_id"],operation_date=DAY,mass_basis="cooked",original_unit="kg"),SITE_A))
        ok(p1_post(client,"/p1/v0.1/lots/"+lot_id+"/movements",legacy_issue_body(other["batch_id"]),SITE_A))
        run=ok(p1_post(client,BASE,body,SITE_A))["execution"]
        ok(change(client,run,"inputs",inputs(run,[lot_id],quantity="2")))
        assert Decimal(client.get("/p1/v0.1/lots/"+lot_id).json()["observed_stock"])==Decimal("5")
        with stock_database() as session:
            moves=session.scalars(select(P1InventoryMovement)).all()
            assert len(moves)==2 and {m.target_ref for m in moves}=={other["batch_id"],body["batch_id"]}
            assert session.scalar(select(func.count()).select_from(ExecutionInput))==1
