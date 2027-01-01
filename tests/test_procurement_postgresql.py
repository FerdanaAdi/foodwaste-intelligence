"""Synthetic PostgreSQL procurement contract; existing owned UUID fixture only."""
from decimal import Decimal
from uuid import UUID, uuid4
import pytest
from sqlalchemy import select, func, text
from sqlalchemy.exc import SQLAlchemyError
from auth_support import TestClient, login_client
from p1_support import p1_post, register_p1_intent
from test_demo_postgresql import database  # noqa:F401
from test_p1_stock_concurrency_postgresql import stock_database  # noqa:F401
from test_service_plans_postgresql import plan_client, new_plan, allocate_to, get_plan, ORG, SITE_A, SITE_B_ID, DAY
from fwi.infrastructure.database.models import WriteIntent, Principal, Membership, WasteEvent, AuditEvent
from fwi.infrastructure.database.models_p1 import P1Receipt, P1Lot, P1InventoryMovement
from fwi.infrastructure.database.models_procurement import ProcurementOrder, ProcurementLine, ProcurementOperation
from fwi.application import procurement, security
BASE="/p1/v0.1/procurement/orders"
SOURCE="Explicit synthetic procurement source"
AT="2026-12-02T23:00:00+08:00"

def cmd(ref,**extra):
    return dict(organization_id=ORG,site_id=SITE_A,operation_date=DAY,
                business_operation_ref=ref,provenance=SOURCE,**extra)

def allocation(plan,quantity="10"):
    return dict(plan_id=plan["plan_id"],plan_revision=plan["revision"],quantity=quantity,provenance=SOURCE)

def make(client,menu,quantity="10",unit="kg",contexts=None,**extra):
    plan=new_plan(client,menu).json()["plan"]
    line=dict(line_ref="L1",item_code="SYN-RICE",original_unit=unit,mass_basis="raw" if unit=="kg" else None,
              ordered_quantity=quantity,provenance=SOURCE,allocations=contexts if contexts is not None else [allocation(plan,quantity)])
    response=p1_post(client,BASE,cmd("create-order",order_ref="SYN-ORDER",supplier_ref="SYN-SUPPLIER-EXTERNAL",
                      source_status="operator_supplied",lines=[line],**extra),SITE_A)
    assert response.status_code==201,response.text
    return response.json(),plan

def act(client,order,action,ref="finalize",**extra):
    return p1_post(client,BASE+"/"+order["order_id"]+"/"+action,
                   cmd(ref,expected_revision=order["revision"],**extra),SITE_A)

def finalize(client,order):
    result=act(client,order,"finalize")
    assert result.status_code==201,result.text
    return result.json()["order"]

def receipt(client,order,quantity="4",ref="R1",lots=None,unit="kg",**extra):
    if lots is None:
        lots=[] if quantity is None or unit!="kg" else [dict(lot_ref=ref+"-LOT",quantity=quantity,original_unit="kg",mass_basis="raw")]
    return act(client,order,"receipts",ref="receive-"+ref,receipt_ref=ref,received_at=AT,
               lines=[dict(line_id=order["lines"][0]["line_id"],received_quantity=quantity,original_unit=unit,
                           provenance=SOURCE,source_status="operator_supplied",lots=lots)],**extra)

def read(client,order,**params):
    return client.get(BASE+"/"+order["order_id"],params={"site_id":SITE_A,"operation_date":DAY,**params})

def counts(factory):
    with factory() as s:
        return tuple(s.scalar(select(func.count()).select_from(m)) for m in
                     (P1Receipt,P1Lot,P1InventoryMovement,ProcurementOperation,WasteEvent,AuditEvent))

def test_partial_multilot_join_does_not_double_count(stock_database):
    with plan_client(stock_database) as (client,menu):
        plan=new_plan(client,menu).json()["plan"]
        allocate_to(client,plan["plan_id"],"A",5,recipient="SYN-A")
        allocate_to(client,plan["plan_id"],"B",5,revision=2,recipient="SYN-B")
        plan=get_plan(client,plan["plan_id"]).json()
        line=dict(line_ref="L1",item_code="SYN-RICE",original_unit="kg",mass_basis="raw",
                  ordered_quantity="10",item_version="synthetic-v1",provenance=SOURCE,allocations=[allocation(plan)])
        created=p1_post(client,BASE,cmd("create-order",order_ref="SYN-ORDER",supplier_ref="external supplier",
                          source_status="reported",lines=[line]),SITE_A)
        assert created.status_code==201,created.text
        order=finalize(client,created.json()["order"])
        before=counts(stock_database)
        lots=[dict(lot_ref="SYN-LOT-"+str(i),quantity="2",original_unit="kg",mass_basis="raw") for i in (1,2)]
        first=receipt(client,order,lots=lots)
        assert first.status_code==201,first.text
        order=first.json()["order"];line=order["lines"][0]
        assert Decimal(line["received_quantity"])==4 and Decimal(line["remaining_quantity"])==6
        assert line["reconciliation_status"]=="under" and len(line["lots"])==2
        from datetime import datetime
        assert datetime.fromisoformat(line["receipts"][0]["received_at"])==datetime.fromisoformat(AT)
        assert line["receipts"][0]["receipt_ref"]=="R1"
        assert all(x["item_version"]=="synthetic-v1" for x in line["lots"])
        assert sorted(line["allocations"][0]["recipient_refs"])==["SYN-A","SYN-B"]
        second=receipt(client,order,"7",ref="R2")
        assert second.status_code==201,second.text
        order=second.json()["order"];line=order["lines"][0]
        assert Decimal(line["received_quantity"])==11 and Decimal(line["variance_quantity"])==1
        assert Decimal(line["remaining_quantity"])==0 and line["reconciliation_status"]=="over"
        assert len(line["receipts"])==2 and len(line["lots"])==3
        after=counts(stock_database)
        assert after[0]-before[0]==2 and after[1]-before[1]==3
        assert after[2]==before[2] and after[4]==before[4]
        assert read(client,order).json()==order
        assert read(client,order).headers["cache-control"]=="no-store"

@pytest.mark.parametrize("quantity",[None,"0"])
def test_missing_zero_draft_finalize_receipt(stock_database,quantity):
    with plan_client(stock_database) as (client,menu):
        created,plan=make(client,menu,quantity)
        order=created["order"];line=order["lines"][0]
        assert line["received_quantity"] is None and line["remaining_quantity"] is None
        assert line["reconciliation_status"]==("missing_ordered" if quantity is None else "no_receipt_record")
        if quantity is None:
            assert act(client,order,"finalize").status_code==422
            changed=act(client,order,"lines/"+line["line_id"],ref="known-zero",ordered_quantity="0",allocations=[allocation(plan,"0")])
            assert changed.status_code==201,changed.text
            order=changed.json()["order"]
        order=finalize(client,order)
        result=receipt(client,order,"0",lots=[])
        assert result.status_code==201,result.text
        row=result.json()["order"]["lines"][0]
        assert Decimal(row["received_quantity"])==0 and row["reconciliation_status"]=="matched"
        assert row["lots"]==[]

def test_received_missing_is_not_zero_even_with_explicit_mass_observation(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu);order=finalize(client,created["order"])
        result=receipt(client,order,None,lots=[])
        assert result.status_code==201,result.text
        row=result.json()["order"]["lines"][0]
        assert row["received_quantity"] is None and row["variance_quantity"] is None
        assert row["known_received_quantity"] is None
        assert row["reconciliation_status"]=="missing_received"

@pytest.mark.parametrize("value",["-1","NaN","Infinity",True,1.25])
def test_invalid_quantities_fail_without_rows(stock_database,value):
    with plan_client(stock_database) as (client,menu):
        plan=new_plan(client,menu).json()["plan"]
        before=counts(stock_database)
        response=p1_post(client,BASE,cmd("bad",order_ref="BAD",supplier_ref="EXTERNAL",source_status="reported",
            lines=[dict(line_ref="L1",item_code="ITEM",original_unit="kg",mass_basis="raw",ordered_quantity=value,
                        provenance=SOURCE,allocations=[allocation(plan)])]),SITE_A)
        assert response.status_code==422,response.text
        assert counts(stock_database)==before

def test_original_units_preserved_no_conversion_and_lots_are_explicit(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu,unit="box");order=finalize(client,created["order"])
        before=counts(stock_database)
        assert receipt(client,order,"3",unit="kg",lots=[]).status_code==422
        assert counts(stock_database)==before
        result=receipt(client,order,"3",unit="box",lots=[dict(lot_ref="EXPLICIT-KG",quantity="2.4",original_unit="kg",mass_basis="raw")])
        assert result.status_code==201,result.text
        row=result.json()["order"]["lines"][0]
        assert row["original_unit"]=="box" and Decimal(row["received_quantity"])==3
        assert Decimal(row["lots"][0]["quantity"])==Decimal("2.4") and row["stock_comparison"]=="no_conversion"

def test_business_dedup_lookup_unknown_and_physical_receipt_identity(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,plan=make(client,menu)
        order=created["order"]
        intents=client.get("/auth/intents").json()
        intent=next(i for i in intents if i["result_id"]==created["operation_id"])
        before=counts(stock_database)
        query=dict(site_id=SITE_A,order_ref="SYN-ORDER",business_operation_ref="create-order",intent_id=intent["intent_id"])
        result=client.get(BASE+"/lookup",params=query)
        assert result.status_code==200,result.text
        assert result.json()["order"]==order and result.json()["operation_id"]==created["operation_id"]
        assert counts(stock_database)==before
        for change in [dict(order_ref="other"),dict(business_operation_ref="other"),dict(intent_id=str(uuid4())),dict(site_id=SITE_B_ID)]:
            assert client.get(BASE+"/lookup",params={**query,**change}).status_code==404
        original=cmd("create-order",order_ref="SYN-ORDER",supplier_ref="SYN-SUPPLIER-EXTERNAL",
                     source_status="operator_supplied",lines=[dict(line_ref="L1",item_code="SYN-RICE",original_unit="kg",mass_basis="raw",
                     ordered_quantity="10",provenance=SOURCE,allocations=[allocation(plan)])])
        replay=p1_post(client,BASE,original,SITE_A)
        assert replay.status_code==200 and replay.json()["deduplicated"] is True
        assert counts(stock_database)==before
        assert p1_post(client,BASE,{**original,"supplier_ref":"different"},SITE_A).status_code==409
        order=finalize(client,order)
        first=receipt(client,order)
        assert first.status_code==201,first.text
        received_intent=next(x for x in client.get("/auth/intents").json() if x["result_id"]==first.json()["operation_id"])
        recovered=client.get(BASE+"/lookup",params=dict(site_id=SITE_A,order_ref="SYN-ORDER",
            business_operation_ref="receive-R1",intent_id=received_intent["intent_id"],action="receive",subject_ref="R1"))
        assert recovered.status_code==200,recovered.text
        assert recovered.json()["order"]==first.json()["order"] and recovered.json()["action"]=="receive"
        before=counts(stock_database)
        again=receipt(client,order)
        assert again.status_code==200 and again.json()["order"]==first.json()["order"]
        assert counts(stock_database)==before
        current=first.json()["order"]
        duplicate=act(client,current,"receipts",ref="new-ref-same-physical",receipt_ref="R1",received_at=AT,
            lines=[dict(line_id=current["lines"][0]["line_id"],received_quantity="4",original_unit="kg",
                        provenance=SOURCE,source_status="operator_supplied",lots=[])])
        assert duplicate.status_code==409
        assert counts(stock_database)==before
        login_client(client,"site_a_reader")
        assert client.get(BASE+"/lookup",params=query).status_code==404

def test_authorization_site_day_context_reader_and_revocation(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu);order=created["order"]
        assert read(client,order,operation_date="2026-12-04").status_code==404
        assert read(client,order,site_id=SITE_B_ID).status_code==404
        login_client(client,"site_b_writer")
        assert read(client,order).status_code==404
        assert client.post(BASE+"/"+order["order_id"]+"/finalize",json=cmd("foreign",expected_revision=1),headers={"X-FWI-Intent":str(uuid4())}).status_code==404
        login_client(client,"site_a_reader")
        assert read(client,order).status_code==200
        assert client.post(BASE+"/"+order["order_id"]+"/finalize",json=cmd("reader",expected_revision=1),
                           headers={"X-FWI-Intent":str(uuid4())}).status_code==403
        login_client(client,"site_a_writer")
        with stock_database() as s,s.begin():
            actor=s.scalar(select(Principal).where(Principal.username=="site_a_writer"))
            member=s.scalar(select(Membership).where(Membership.principal_id==actor.principal_id,Membership.site_id==UUID(SITE_A)))
            member.active=False
        assert read(client,order).status_code==404
        client.cookies.clear()
        assert read(client,order).status_code==401

@pytest.mark.parametrize("change",["day","site","revision"])
def test_invalid_plan_context_fails_atomically(stock_database,change):
    with plan_client(stock_database) as (client,menu):
        plan=new_plan(client,menu).json()["plan"];context=allocation(plan)
        if change=="day":
            from test_service_plans_postgresql import command as pcmd
            foreign=p1_post(client,"/p1/v0.1/service-plans",pcmd("tomorrow",operation_date="2026-12-04",service_ref="tomorrow",menu_id=menu,total_portions=10),SITE_A)
            context=allocation(foreign.json()["plan"])
        if change=="site":context["plan_id"]=str(uuid4())
        if change=="revision":context["plan_revision"]=99
        response=p1_post(client,BASE,cmd("bad-context",order_ref="BAD",supplier_ref="EXTERNAL",source_status="reported",
            lines=[dict(line_ref="L1",item_code="RICE",original_unit="kg",mass_basis="raw",ordered_quantity="10",provenance=SOURCE,allocations=[context])]),SITE_A)
        assert response.status_code==(409 if change=="revision" else 404)
        with stock_database() as s:
            assert s.scalar(select(func.count()).select_from(ProcurementOrder))==0

def test_rollback_receipt_lots_operation_and_intent_together(stock_database,monkeypatch):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu);order=finalize(client,created["order"])
        before=counts(stock_database);original=security.security_audit
        def fail(session,actor,entity_type,entity_id,action,reason):
            original(session,actor,entity_type,entity_id,action,reason)
            if entity_type=="p1_procurement_orders" and action=="receive":
                raise SQLAlchemyError("Synthetic failure after audit flush")
        with monkeypatch.context() as m:
            m.setattr(security,"security_audit",fail)
            assert receipt(client,order).status_code==503
        assert counts(stock_database)==before and read(client,order).json()==order
        with stock_database() as s:
            latest=s.scalar(select(WriteIntent).order_by(WriteIntent.registered_at.desc()))
            assert latest.state=="registered" and latest.result_id is None

def test_stale_revision_unbalanced_allocation_and_cancellation(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,plan=make(client,menu);order=created["order"];line=order["lines"][0]
        changed=act(client,order,"lines/"+line["line_id"],ref="change",ordered_quantity="12",allocations=[allocation(plan,"10")])
        assert changed.status_code==201,changed.text
        assert act(client,order,"finalize").status_code==409
        current=changed.json()["order"]
        assert act(client,current,"finalize").status_code==422
        cancelled=act(client,current,"cancel",ref="cancel")
        assert cancelled.status_code==201
        assert act(client,cancelled.json()["order"],"finalize").status_code==409


@pytest.mark.parametrize("scenario,expected",[
    ("create",[200,201]),("duplicate",[200,201]),("distinct",[201,409]),("rollback",[201,503])])
def test_concurrent_orders_and_receipts_serialize_without_double_stock(stock_database,monkeypatch,scenario,expected):
    import threading,time
    from contextlib import contextmanager
    from concurrent.futures import ThreadPoolExecutor
    from test_p1_stock_concurrency_postgresql import clients_and_lot
    from fwi.application import p1
    with clients_and_lot(stock_database,second_writer=True) as (first,second,_):
        menu=p1_post(first,"/p1/v0.1/menus",dict(organization_id=ORG,site_id=SITE_A,menu_code="SYN-CONCURRENT",name="Synthetic"),SITE_A).json()["menu_id"]
        plan=new_plan(first,menu).json()["plan"]
        body=cmd("create-order",order_ref="CONCURRENT",supplier_ref="EXTERNAL",source_status="reported",
            lines=[dict(line_ref="L1",item_code="RICE",original_unit="kg",mass_basis="raw",ordered_quantity="10",
                        provenance=SOURCE,allocations=[allocation(plan)])])
        url=BASE;other=body
        if scenario!="create":
            created=p1_post(first,BASE,body,SITE_A)
            assert created.status_code==201,created.text
            order=finalize(first,created.json()["order"])
            url=BASE+"/"+order["order_id"]+"/receipts"
            body=cmd("receipt-R1",expected_revision=2,receipt_ref="R1",received_at=AT,
                lines=[dict(line_id=order["lines"][0]["line_id"],received_quantity="4",original_unit="kg",
                    provenance=SOURCE,source_status="reported",lots=[dict(lot_ref="R1-L",quantity="4",original_unit="kg",mass_basis="raw")])])
            other=body if scenario!="distinct" else {**body,"business_operation_ref":"receipt-R2","receipt_ref":"R2",
                "lines":[{**body["lines"][0],"lots":[dict(lot_ref="R2-L",quantity="4",original_unit="kg",mass_basis="raw")]}]}
        intents=[register_p1_intent(c,SITE_A) for c in (first,second)]
        entered,release,ready=threading.Event(),threading.Event(),threading.Event()
        original_record,original_unit=procurement._record,p1.unit
        pids={}
        @contextmanager
        def traced(factory,access):
            with original_unit(factory,access) as session:
                pids[access.principal.username]=session.scalar(text("select pg_backend_pid()"))
                if access.principal.username=="site_a_reader":ready.set()
                yield session
        def hold(*args,**kw):
            result=original_record(*args,**kw)
            if args[1].principal.username=="site_a_writer":
                entered.set()
                assert release.wait(8)
                if scenario=="rollback":raise SQLAlchemyError("Synthetic first writer rollback")
            return result
        with monkeypatch.context() as m:
            m.setattr(p1,"unit",traced);m.setattr(procurement,"_record",hold)
            with ThreadPoolExecutor(max_workers=2) as pool:
                one=pool.submit(first.post,url,json=body,headers={"X-FWI-Intent":intents[0]})
                try:
                    assert entered.wait(4)
                    two=pool.submit(second.post,url,json=other,headers={"X-FWI-Intent":intents[1]})
                    assert ready.wait(4)
                    blocked=False;deadline=time.monotonic()+2
                    with stock_database.kw["bind"].connect() as monitor:
                        while time.monotonic()<deadline:
                            blocked=bool(monitor.scalar(text("SELECT :a = ANY(pg_blocking_pids(:b))"),
                                {"a":pids["site_a_writer"],"b":pids["site_a_reader"]}))
                            if blocked:break
                    assert blocked,"Real PostgreSQL lock edge required"
                finally:release.set()
                results=[one.result(timeout=10),two.result(timeout=10)]
        assert sorted(x.status_code for x in results)==expected,[x.text for x in results]
        with stock_database() as s:
            assert s.scalar(select(func.count()).select_from(ProcurementOrder))==1
            if scenario!="create":
                assert s.scalar(select(func.count()).select_from(P1Lot).where(P1Lot.lot_ref=="R1-L"))==1
        if scenario=="distinct":
            current=read(first,order).json()
            assert first.post(url,json={**other,"expected_revision":current["revision"]},
                headers={"X-FWI-Intent":register_p1_intent(first,SITE_A)}).status_code==201
            assert Decimal(read(first,order).json()["lines"][0]["received_quantity"])==8
        print("PROCUREMENT_CONCURRENCY",scenario,"blocking_edge=True",expected)


@pytest.mark.parametrize("via_lookup",[False,True])
def test_reader_snapshot_is_atomic_during_receiving(stock_database,via_lookup):
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import event
    from sqlalchemy.engine import Engine
    from test_p1_stock_concurrency_postgresql import clients_and_lot
    with clients_and_lot(stock_database,second_writer=True) as (first,second,_):
        menu=p1_post(first,"/p1/v0.1/menus",dict(organization_id=ORG,site_id=SITE_A,menu_code="SNAP",name="Synthetic"),SITE_A).json()["menu_id"]
        created,_=make(first,menu);order=finalize(first,created["order"]);old=read(first,order).json()
        intent=next(x for x in first.get("/auth/intents").json() if x["result_id"]==created["operation_id"])
        query=dict(site_id=SITE_A,order_ref="SYN-ORDER",business_operation_ref="create-order",intent_id=intent["intent_id"])
        barrier,release,captured=threading.Barrier(2),threading.Event(),threading.Event()
        pids=[]
        def pause(connection,cursor,sql,params,context,many):
            if "FROM p1_procurement_orders" in sql and sql.lstrip().startswith("SELECT") and not captured.is_set():
                captured.set();pids.append(cursor.connection.info.backend_pid)
                barrier.wait(5);assert release.wait(10)
        event.listen(Engine,"after_cursor_execute",pause)
        try:
            with ThreadPoolExecutor(max_workers=1) as pool:
                pending=pool.submit(first.get,BASE+"/lookup",params=query) if via_lookup else pool.submit(read,first,order)
                try:
                    barrier.wait(5)
                    received=receipt(second,order)
                    assert received.status_code==201,received.text
                    new=received.json()["order"]
                finally:release.set()
                response=pending.result(timeout=12)
        finally:
            release.set();event.remove(Engine,"after_cursor_execute",pause)
        assert response.status_code==200,response.text
        observed=response.json()["order"] if via_lookup else response.json()
        assert observed in [old,new]
        assert read(first,order).json()==new
        print("PROCUREMENT_SNAPSHOT",via_lookup,"reader_pid",pids[0],"consistent=True")


def test_multi_context_and_mixed_revision_cannot_finalize(stock_database):
    with plan_client(stock_database) as (client,menu):
        plan=new_plan(client,menu).json()["plan"]
        line=lambda ref:dict(line_ref=ref,item_code="RICE",original_unit="kg",mass_basis="raw",
                    ordered_quantity="10",provenance=SOURCE,allocations=[allocation(plan)])
        created=p1_post(client,BASE,cmd("multi",order_ref="MULTI",supplier_ref="EXT",source_status="reported",
                                     lines=[line("L1"),line("L2")]),SITE_A)
        assert created.status_code==201,created.text
        order=created.json()["order"]
        updated=allocate_to(client,plan["plan_id"],"plan-new",10)
        assert updated.status_code==201
        plan=get_plan(client,plan["plan_id"]).json()
        first=order["lines"][0]
        changed=act(client,order,"lines/"+first["line_id"],ref="new-context",ordered_quantity="10",allocations=[allocation(plan)])
        assert changed.status_code==201,changed.text
        assert act(client,changed.json()["order"],"finalize").status_code==409


def test_procurement_downgrade_is_fail_closed_static():
    import ast
    from pathlib import Path
    tree=ast.parse((Path(__file__).parents[1]/"migrations/versions/proc_0010_procurement.py").read_text(encoding="utf-8"))
    down=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="downgrade")
    assert len(down.body)==1 and isinstance(down.body[0],ast.Raise)


def test_empty_draft_can_add_line_then_finalize_with_exact_allocation(stock_database):
    with plan_client(stock_database) as (client,menu):
        plan=new_plan(client,menu).json()["plan"]
        result=p1_post(client,BASE,cmd("empty",order_ref="EMPTY",supplier_ref="EXTERNAL",
                                    source_status="reported",lines=[]),SITE_A)
        assert result.status_code==201,result.text
        order=result.json()["order"]
        assert act(client,order,"finalize").status_code==422
        body=dict(line_ref="L1",item_code="RICE",ordered_quantity="10",original_unit="kg",mass_basis="raw",
                  allocations=[allocation(plan)])
        invalid=act(client,order,"lines",ref="bad-over",**{**body,"ordered_quantity":"9"})
        assert invalid.status_code==422 and read(client,order).json()["lines"]==[]
        added=act(client,order,"lines",ref="add-line",**body)
        assert added.status_code==201,added.text
        assert act(client,order,"lines",ref="add-line",**body).status_code==200
        assert finalize(client,added.json()["order"])["status"]=="finalized"


@pytest.mark.parametrize("fault",["negative","wrong_basis","unbalanced"])
def test_invalid_receipt_rolls_back_all_stock_and_audit(stock_database,fault):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu);order=finalize(client,created["order"])
        before=counts(stock_database)
        lots=[dict(lot_ref="BAD-LOT",quantity="4",original_unit="kg",mass_basis="raw")]
        quantity="-1" if fault=="negative" else "4"
        if fault=="wrong_basis":lots[0]["mass_basis"]="cooked"
        if fault=="unbalanced":lots[0]["quantity"]="3"
        result=receipt(client,order,quantity,lots=lots)
        assert result.status_code==422,result.text
        assert counts(stock_database)==before and read(client,order).json()==order


def test_decimal_quantities_are_exact_without_invented_conversion(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu,quantity="1.250")
        order=finalize(client,created["order"])
        received=receipt(client,order,quantity="0.125")
        assert received.status_code==201,received.text
        line=received.json()["order"]["lines"][0]
        assert Decimal(line["received_quantity"])==Decimal("0.125")
        assert Decimal(line["remaining_quantity"])==Decimal("1.125")
        assert Decimal(line["lots"][0]["quantity"])==Decimal("0.125")


def test_existing_lot_cannot_be_restocked_through_new_receipt(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu);order=finalize(client,created["order"])
        first=receipt(client,order)
        assert first.status_code==201
        current=first.json()["order"];before=counts(stock_database)
        duplicate=receipt(client,current,ref="DIFFERENT-DOC",
            lots=[dict(lot_ref="R1-LOT",quantity="4",original_unit="kg",mass_basis="raw")])
        assert duplicate.status_code==409
        assert counts(stock_database)==before and read(client,current).json()==current


def test_major_audit_targets_each_lot_primary_key_partial_replay_and_isolation(stock_database):
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu);order=finalize(client,created["order"])
        lots=[dict(lot_ref="AUDIT-"+str(i),quantity="2",original_unit="kg",mass_basis="raw") for i in (1,2)]
        first=receipt(client,order,lots=lots)
        assert first.status_code==201,first.text
        first_order=first.json()["order"]
        second=receipt(client,first_order,quantity="6",ref="AUDIT-REST")
        assert second.status_code==201,second.text
        current=second.json()["order"];line=current["lines"][0]
        lot_ids={UUID(x["lot_id"]) for x in line["lots"]}
        receipt_ids={UUID(x["receipt_id"]) for x in line["receipts"]}
        assert len(lot_ids)==3 and len(receipt_ids)==2 and not lot_ids & receipt_ids
        with stock_database() as s:
            lot_audits=s.scalars(select(AuditEvent).where(AuditEvent.entity_type=="p1_lots")).all()
            receipt_audits=s.scalars(select(AuditEvent).where(AuditEvent.entity_type=="p1_receipts")).all()
            actor=s.scalar(select(Principal).where(Principal.username=="site_a_writer"))
            assert {a.entity_id for a in lot_audits}==lot_ids
            assert len(lot_audits)==3 and all(a.actor_principal_id==actor.principal_id for a in lot_audits)
            assert {a.entity_id for a in receipt_audits}==receipt_ids
        before=counts(stock_database)
        replay=receipt(client,first_order,quantity="6",ref="AUDIT-REST")
        assert replay.status_code==200 and counts(stock_database)==before
        login_client(client,"site_b_writer")
        assert read(client,current).status_code==404
        denied=client.post(BASE+"/"+current["order_id"]+"/receipts",json=cmd("foreign",expected_revision=current["revision"],
                               receipt_ref="FOREIGN",received_at=AT,lines=[dict(line_id=line["line_id"],
                               received_quantity="0",original_unit="kg",provenance=SOURCE,source_status="reported",lots=[])]),
                           headers={"X-FWI-Intent":str(uuid4())})
        assert denied.status_code==404 and counts(stock_database)==before


def test_major_decimal_rejects_hidden_one_in_kg_lot_sum(stock_database):
    with plan_client(stock_database) as (client,menu):
        big="10000000000000000000000000000"
        created,_=make(client,menu,quantity=big);order=finalize(client,created["order"])
        before=counts(stock_database)
        result=receipt(client,order,quantity=big,lots=[
            dict(lot_ref="BIG",quantity=big,original_unit="kg",mass_basis="raw"),
            dict(lot_ref="ONE",quantity="1",original_unit="kg",mass_basis="raw")])
        assert result.status_code==422,result.text
        assert counts(stock_database)==before and read(client,order).json()==order


def test_major_decimal_get_subtotal_variance_remaining_and_serialization(stock_database):
    with plan_client(stock_database) as (client,menu):
        big="10000000000000000000000000000";plus_one="10000000000000000000000000001"
        created,_=make(client,menu,quantity=big);order=finalize(client,created["order"])
        first=receipt(client,order,quantity=big)
        assert first.status_code==201,first.text
        second=receipt(client,first.json()["order"],quantity="1",ref="ONE")
        assert second.status_code==201,second.text
        current=second.json()["order"]
        line=current["lines"][0]
        assert Decimal(line["received_quantity"])==Decimal(plus_one)
        assert Decimal(line["known_received_quantity"])==Decimal(plus_one)
        assert Decimal(line["variance_quantity"])==1 and Decimal(line["remaining_quantity"])==0
        assert line["reconciliation_status"]=="over" and read(client,current).json()==current


@pytest.mark.parametrize("value",["10000000000000000000000000001","0.1234567890123456789012345678901234"])
def test_major_decimal_balanced_allocation_finalization_and_stock_roundtrip(stock_database,value):
    from decimal import localcontext
    with plan_client(stock_database) as (client,menu):
        created,_=make(client,menu,quantity=value);order=finalize(client,created["order"])
        saved=receipt(client,order,quantity=value)
        assert saved.status_code==201,saved.text
        current=saved.json()["order"];lot_id=current["lines"][0]["lots"][0]["lot_id"]
        assert Decimal(current["lines"][0]["received_quantity"])==Decimal(value)
        stock=client.get("/p1/v0.1/lots/"+lot_id)
        assert stock.status_code==200,stock.text
        assert Decimal(stock.json()["observed_stock"])==Decimal(value)
        outgoing="1" if Decimal(value)>1 else "0.0000000000000000000000000000000001"
        movement=p1_post(client,"/p1/v0.1/lots/"+lot_id+"/movements",
            dict(movement_type="issue_to_batch",direction="out",quantity=outgoing,
                 target_ref="SYN-EXACT-BATCH",occurred_at=AT),SITE_A)
        assert movement.status_code==201,movement.text
        with localcontext() as ctx:
            ctx.prec=200
            expected=Decimal(value)-Decimal(outgoing)
        assert Decimal(client.get("/p1/v0.1/lots/"+lot_id).json()["observed_stock"])==expected
