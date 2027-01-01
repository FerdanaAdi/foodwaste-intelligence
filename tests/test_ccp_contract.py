"""Pure schema contract: no database substitute for PostgreSQL evidence."""
import pytest
from pydantic import ValidationError
from fwi.api.schemas_ccp import Approval

@pytest.mark.parametrize('revision',[True,1.0,'1',0,2])
def test_approval_revision_must_be_strict_integer_one(revision):
    values=dict(organization_id='11111111-1111-4111-8111-111111111111',
        site_id='22222222-2222-4222-8222-222222222222',business_operation_ref='SYN-approval',
        provenance='Synthetic schema probe',validation_evidence='Synthetic',expected_revision=revision)
    with pytest.raises(ValidationError):Approval.model_validate(values)
