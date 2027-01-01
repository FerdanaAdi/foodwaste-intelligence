"""Audit targets are explicit entity PKs, never a parent FK chosen by name order."""
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID, uuid4
import ast
import pytest
from sqlalchemy import select
from fwi.application import p1
from fwi.infrastructure.database import models_p1 as models
from fwi.infrastructure.database.models import AuditEvent
from fwi.api.app import create_app
from auth_support import TestClient, login_client
from p1_support import p1_post
from test_demo_postgresql import database  # noqa: F401
from test_p1_postgresql import ORG, SITE_A, SITE_B_ID, AT, receipt_payload, lot_payload, movement_payload

TARGETS = [
    (models.P1Receipt, 'receipt_id'), (models.P1Lot, 'lot_id'),
    (models.P1InventoryMovement, 'movement_id'), (models.P1Menu, 'menu_id'),
    (models.P1Recipe, 'recipe_id'), (models.P1ProductionBatch, 'batch_id'),
    (models.P1BatchIO, 'io_id'), (models.P1DistributionRun, 'run_id'),
    (models.P1Delivery, 'delivery_id'), (models.P1MealService, 'service_id'),
    (models.P1MaterialFlowLink, 'link_id'), (models.P1Disposition, 'disposition_id'),
]

@pytest.mark.parametrize('model,key', TARGETS, ids=[m.__tablename__ for m,k in TARGETS])
@pytest.mark.parametrize('parents_present', [False, True])
def test_explicit_audit_identity_ignores_parent_foreign_keys(monkeypatch, model, key, parents_present):
    own = uuid4()
    values = {c.name: uuid4() if parents_present else None for c in model.__table__.columns if c.name.endswith('_id')}
    values[key] = own
    record = model(**values)
    captured = []
    monkeypatch.setattr(p1, 'add_audit', lambda session, **kw: captured.append(kw))
    p1.audit(SimpleNamespace(flush=lambda: None), record, entity_id=own)
    assert captured[0]['entity_type'] == model.__tablename__
    assert captured[0]['entity_id'] == own

@pytest.mark.parametrize('provided', [None, 'uuid-as-string', False, uuid4()])
def test_audit_rejects_missing_invalid_or_foreign_target(monkeypatch, provided):
    record = models.P1Lot(lot_id=uuid4(), receipt_id=uuid4())
    captured = []
    monkeypatch.setattr(p1, 'add_audit', lambda session, **kw: captured.append(kw))
    with pytest.raises(ValueError):
        p1.audit(SimpleNamespace(flush=lambda: None), record, entity_id=provided)
    assert captured == []

def test_audit_requires_explicit_target():
    with pytest.raises(TypeError):
        p1.audit(SimpleNamespace(flush=lambda: None), models.P1Lot(lot_id=uuid4()))

def test_all_generic_audit_callers_supply_target_pk():
    root = Path(__file__).resolve().parents[1] / 'src/fwi/application'
    expected = {'create_receipt':'receipt_id','create_lot':'lot_id','add_movement':'movement_id',
        'create_menu':'menu_id','create_recipe':'recipe_id','create_batch':'batch_id',
        'add_batch_io':'io_id','create_run':'run_id','create_delivery':'delivery_id',
        'create_service':'service_id','create_link':'link_id','create_disposition':'disposition_id'}
    found = {}
    for function in ast.parse((root/'p1.py').read_text()).body:
        if isinstance(function, (ast.FunctionDef,ast.AsyncFunctionDef)):
            for call in ast.walk(function):
                if isinstance(call,ast.Call) and isinstance(call.func,ast.Name) and call.func.id=='audit':
                    target=next((kw.value for kw in call.keywords if kw.arg=='entity_id'),None)
                    assert isinstance(target,ast.Attribute), function.name
                    found[function.name]=target.attr
    assert found == expected
    external=[n for n in ast.walk(ast.parse((root/'procurement.py').read_text())) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and isinstance(n.func.value,ast.Name) and n.func.value.id=='p1' and n.func.attr=='audit']
    assert len(external)==1
    assert any(k.arg=='entity_id' and isinstance(k.value,ast.Attribute) and k.value.attr=='receipt_id' for k in external[0].keywords)

@pytest.mark.parametrize('optional_refs', [False,True])
def test_http_created_entities_audit_their_own_persisted_pk(database, optional_refs):
    app=create_app(); targets=[]
    def created(client,path,body,site=SITE_A,key=None,event_id=None):
        r=p1_post(client,path,body,site,event_id=event_id)
        assert r.status_code==201, r.text
        value=r.json()
        if key:targets.append((value[key], key))
        return value
    try:
        with TestClient(app) as c:
            receipt=created(c,'/p1/v0.1/receipts',receipt_payload(),key='receipt_id')
            lot=created(c,'/p1/v0.1/receipts/'+receipt['receipt_id']+'/lots',lot_payload(),key='lot_id')
            movement=created(c,'/p1/v0.1/lots/'+lot['lot_id']+'/movements',movement_payload(quantity='1',kind='transfer'),key='movement_id')
            menu=created(c,'/p1/v0.1/menus',dict(organization_id=ORG,site_id=SITE_A,menu_code='AUDIT-MENU',name='Synthetic audit'),key='menu_id')
            recipe=created(c,'/p1/v0.1/recipes',dict(organization_id=ORG,site_id=SITE_A,recipe_code='AUDIT-RECIPE',version_no=1,menu_id=menu['menu_id'] if optional_refs else None,lines=[dict(item_code='RICE',quantity='1',original_unit='kg',mass_basis='raw')]),key='recipe_id')
            batch=created(c,'/p1/v0.1/batches',dict(organization_id=ORG,site_id=SITE_A,recipe_id=recipe['recipe_id'],operation_date='2026-11-05',planned_output=None,original_unit='kg',mass_basis='cooked'),key='batch_id')
            io=created(c,'/p1/v0.1/batches/'+batch['batch_id']+'/io',dict(io_kind='output_primary',quantity='0',original_unit='kg',mass_basis='cooked',source_lot_id=None,occurred_at=AT),key='io_id')
            run=created(c,'/p1/v0.1/runs',dict(organization_id=ORG,site_id=SITE_A,run_code='AUDIT-RUN'),key='run_id')
            delivery=created(c,'/p1/v0.1/deliveries',dict(organization_id=ORG,site_id=SITE_A,run_id=run['run_id'] if optional_refs else None,from_site_id=SITE_A,to_site_id=SITE_B_ID,dispatch_quantity='1',original_unit='kg',mass_basis='as_served',dispatched_at=AT),key='delivery_id')
            event=c.post('/demo/v0.1/events',json=dict(organization_id=ORG,site_id=SITE_A,event_type='actual_loss_discard',occurred_at=AT)).json()['event_id']
            created(c,'/p1/v0.1/links',dict(source_type='waste_event',source_id=event,target_type='lot',target_id=lot['lot_id'],relation_code='transfer_of',quantity='0',original_unit='kg',mass_basis='raw',occurred_at=AT,note=None),key='link_id')
            created(c,'/p1/v0.1/dispositions',dict(organization_id=ORG,site_id=SITE_A,event_id=event,outcome_type='compost',quantity='0',original_unit='kg',mass_basis='cooked',occurred_at=AT,food_safety_status='not_assessed',handover_ref=None),key='disposition_id',event_id=event)
        with TestClient(app) as b:
            login_client(b,'site_b_writer')
            created(b,'/p1/v0.1/services',dict(organization_id=ORG,site_id=SITE_B_ID,delivery_id=delivery['delivery_id'] if optional_refs else None,served_count=0,served_mass=None,mass_basis=None),site=SITE_B_ID,key='service_id')
        tables={key:model.__tablename__ for model,key in TARGETS}
        with database() as s:
            audits=s.scalars(select(AuditEvent).where(AuditEvent.action=='created')).all()
            missing=[(tables[key],identifier) for identifier,key in targets if sum(a.entity_type==tables[key] and str(a.entity_id)==identifier for a in audits)!=1]
        assert missing==[], 'Audit is not bound to entity PK: '+str(missing)
        assert movement['movement_id'] != movement['lot_id']
        assert lot['lot_id'] != lot['receipt_id']
    finally:
        app.state.session_factory.kw['bind'].dispose()
