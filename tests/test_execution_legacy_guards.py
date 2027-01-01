"""Migration-free domain probes with an explicit session double, NOT PostgreSQL lock proof."""
from contextlib import contextmanager
from datetime import date,datetime,timezone
from decimal import Decimal
from types import SimpleNamespace
from uuid import UUID,uuid4
import pytest
from fwi.application import p1,execution,security
from fwi.domain.operations import observed_stock
from fwi.infrastructure.database.models_p1 import P1ProductionBatch as Batch,P1Lot,P1Recipe,P1InventoryMovement as Movement
from fwi.infrastructure.database.models_execution import Execution

class SessionDouble:
    def __init__(self,managed=False,prior_issue=True,target_style=str):
        self.site=uuid4();self.org=uuid4();self.batch=Batch(batch_id=uuid4(),site_id=self.site,
            organization_id=self.org,recipe_id=uuid4(),operation_date=date(2026,12,3))
        self.batches={self.batch.batch_id:self.batch}
        self.lot=P1Lot(lot_id=uuid4(),organization_id=self.org,site_id=self.site,quantity=Decimal("10"))
        self.runs={}
        if managed:
            self.runs[self.batch.batch_id]=Execution(execution_id=uuid4(),batch_id=self.batch.batch_id)
        self.movements=[]
        if prior_issue:
            self.movements.append(Movement(movement_id=uuid4(),lot_id=self.lot.lot_id,
                organization_id=self.org,site_id=self.site,movement_type="issue_to_batch",direction="out",
                quantity=Decimal("3"),target_ref=target_style(self.batch.batch_id)))
        self.audits=[];self.locks=[];self.plan=SimpleNamespace(operation_date=self.batch.operation_date,menu_id=uuid4())
    def scalar(self,stmt):
        sql=str(stmt);params=stmt.compile().params
        identifier=next((v for k,v in params.items() if k.startswith("batch_id")),self.batch.batch_id)
        if "FROM p1_production_batches" in sql:
            if stmt._for_update_arg is not None:self.locks.append("batch")
            return self.batches.get(identifier)
        if "FROM p1_executions" in sql:
            run=self.runs.get(identifier)
            return run if stmt.column_descriptions[0]["name"]=="Execution" else run.execution_id if run else None
        if "FROM p1_batch_io" in sql:return None
        raise AssertionError(sql)
    def scalars(self,stmt):
        sql=str(stmt)
        if "FROM p1_inventory_movements" in sql:
            values=self.movements
            if stmt.column_descriptions[0]["name"]=="target_ref":
                values=[m.target_ref for m in values if m.movement_type=="issue_to_batch" and m.direction=="out"]
            return SimpleNamespace(all=lambda:values,__iter__=lambda:iter(values))
        raise AssertionError(sql)
    def get(self,model,key):
        if model is P1Lot:return self.lot if key==self.lot.lot_id else None
        if model is Batch:return self.batches.get(key)
        if model is P1Recipe:return SimpleNamespace(menu_id=self.plan.menu_id)
        raise AssertionError(model)
    def refresh(self,record,**kwargs):
        if kwargs.get("with_for_update"):self.locks.append("lot")
    def add(self,record):
        if isinstance(record,Movement):
            record.movement_id=uuid4();self.movements.append(record)
        elif isinstance(record,Execution):
            record.execution_id=uuid4();self.runs[record.batch_id]=record
        else:raise AssertionError(type(record))
    def flush(self):pass
    def balance(self):return observed_stock(self.lot.quantity,self.movements)

@pytest.fixture
def wiring(monkeypatch):
    def connect(session):
        @contextmanager
        def unit(factory,access):yield session
        monkeypatch.setattr(p1,"unit",unit)
        monkeypatch.setattr(execution,"_context",lambda *a:None)
        monkeypatch.setattr(execution,"_plan",lambda *a:session.plan)
        monkeypatch.setattr(execution,"_record",lambda *a:{"created":True})
        def audit_target(db, record, actor=None, event_id=None, *, entity_id):
            assert entity_id == record.movement_id and entity_id != record.lot_id
            session.audits.append(record)
        monkeypatch.setattr(p1,"audit",audit_target)
    return connect

def create(session):
    return execution.create(None,dict(batch_id=session.batch.batch_id,plan_id=uuid4(),plan_revision=1,
        organization_id=session.org,site_id=session.site,operation_date=session.batch.operation_date,
        provenance="Synthetic unit probe"),access=SimpleNamespace())

def issue(session,target=None):
    return p1.add_movement(None,session.lot.lot_id,dict(movement_type="issue_to_batch",direction="out",
        quantity=Decimal("3"),target_ref=target or str(session.batch.batch_id),
        occurred_at=datetime(2026,12,3,tzinfo=timezone.utc)))

@pytest.mark.parametrize("style",[str,lambda v:v.hex.upper(),lambda v:"{"+str(v).upper()+"}"])
def test_prior_legacy_issue_blocks_execution_adoption(wiring,style):
    session=SessionDouble(target_style=style);wiring(session);status=None
    try:create(session)
    except security.Denied as exc:status=exc.status
    assert (status,session.balance(),len(session.movements),len(session.runs),len(session.audits))==(409,Decimal("7"),1,0,0)

@pytest.mark.parametrize("style",[str,lambda v:v.hex.upper(),lambda v:"urn:uuid:"+str(v)])
def test_managed_execution_blocks_legacy_second_deduction(wiring,style):
    session=SessionDouble(managed=True);wiring(session);status=None
    try:issue(session,style(session.batch.batch_id))
    except security.Denied as exc:status=exc.status
    assert (status,session.balance(),len(session.movements),len(session.audits))==(409,Decimal("7"),1,0)

@pytest.mark.parametrize("target",["legacy-unresolved-label",str(uuid4())])
def test_unresolved_legacy_reference_remains_allowed(wiring,target):
    session=SessionDouble(prior_issue=False);wiring(session)
    issue(session,target)
    assert session.balance()==Decimal("7") and len(session.movements)==1 and len(session.audits)==1

def test_unmanaged_known_batch_uses_batch_before_lot_lock(wiring):
    session=SessionDouble(prior_issue=False);wiring(session);issue(session)
    assert session.locks==["batch","lot"] and session.balance()==Decimal("7")

def test_different_known_batch_is_not_blocked_by_another_execution(wiring):
    session=SessionDouble(managed=True);other=uuid4()
    session.batches[other]=Batch(batch_id=other,organization_id=session.org,site_id=session.site)
    wiring(session);issue(session,str(other))
    assert session.balance()==Decimal("4") and len(session.movements)==2

def test_known_foreign_batch_is_rejected_without_touching_stock(wiring):
    session=SessionDouble(prior_issue=False);foreign=uuid4()
    session.batches[foreign]=Batch(batch_id=foreign,organization_id=session.org,site_id=uuid4())
    wiring(session);status=None
    try:issue(session,str(foreign))
    except security.Denied as exc:status=exc.status
    assert status==404 and session.balance()==Decimal("10") and not session.audits

@pytest.mark.parametrize("kind,direction,expected",[("return_from_batch","in","8"),
    ("transfer","out","6"),("stock_correction","out","6")])
def test_distinct_non_issue_operations_remain_allowed(wiring,kind,direction,expected):
    session=SessionDouble(managed=True);wiring(session)
    p1.add_movement(None,session.lot.lot_id,dict(movement_type=kind,direction=direction,
        quantity=Decimal("1"),target_ref=str(session.batch.batch_id),
        occurred_at=datetime(2026,12,3,tzinfo=timezone.utc)))
    assert session.balance()==Decimal(expected) and len(session.movements)==2 and len(session.audits)==1
    assert session.locks==["lot"]

def test_prior_issue_for_another_batch_does_not_block_adoption(wiring):
    session=SessionDouble();session.movements[0].target_ref=str(uuid4())
    original_target=session.movements[0].target_ref
    wiring(session);create(session)
    assert session.batch.batch_id in session.runs and session.balance()==Decimal("7")
    assert session.movements[0].target_ref==original_target and len(session.movements)==1
