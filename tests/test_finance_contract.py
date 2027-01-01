"""Strict finance input schemas; no DB substitute or accounting calculation."""
import pytest
from pydantic import ValidationError
from fwi.api.schemas_p2 import CostReferenceInput
from fwi.api.schemas_finance import Create

@pytest.mark.parametrize('amount',[True,1.2])
def test_legacy_price_rejects_boolean_and_float(amount):
    v=dict(organization_id='11111111-1111-4111-8111-111111111111',site_id='22222222-2222-4222-8222-222222222222',
        scope_type='lot',scope_ref='33333333-3333-4333-8333-333333333333',currency='IDR',amount=amount,
        unit_basis='kg_raw',price_source='Synthetic',method_version='source-only')
    with pytest.raises(ValidationError):CostReferenceInput.model_validate(v)

@pytest.mark.parametrize('field,value',[('category','RECOGNIZED'),('amount',True),('amount',1.2),('quantity',-1),('currency','idr')])
def test_new_nominal_schema_rejects_unapproved_or_inexact_input(field,value):
    v=dict(organization_id='11111111-1111-4111-8111-111111111111',site_id='22222222-2222-4222-8222-222222222222',
        business_operation_ref='SYN-op',provenance='Synthetic',fact_ref='SYN-fact',cost_origin_ref='SYN-source',category='ACTUAL',
        source_document_ref='SYN-document',source_line_ref='line1',currency='IDR',amount='1',occurred_at='2026-12-03T00:00:00Z')
    v[field]=value
    with pytest.raises(ValidationError):Create.model_validate(v)

def test_record_only_grant_cannot_expose_finance_snapshot(monkeypatch):
    from types import SimpleNamespace
    from uuid import UUID
    from fwi.application import finance,security
    actor=UUID('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    class Session:
        def scalars(self,*a,**kw):return ['record']
    access=SimpleNamespace(session=Session(),principal=SimpleNamespace(principal_id=actor))
    monkeypatch.setattr(security,'permit',lambda *a,**kw:None)
    with pytest.raises(security.Denied) as denied:finance.permit(access,UUID('22222222-2222-4222-8222-222222222222'),'record')
    assert denied.value.status==403
