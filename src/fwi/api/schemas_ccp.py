"""Recorded observations are never a food-safety release or compliance verdict."""
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID
from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, model_validator
from fwi.api.schemas_service_plans import Reference, Source, Revision
from fwi.api.schemas_procurement import exact_quantity

Stage = Literal['receiving','storage','preparation','cooking','holding','distribution','consumption']
Temperature = Annotated[Decimal, BeforeValidator(exact_quantity), Field(allow_inf_nan=False)]

class Command(BaseModel):
    model_config = ConfigDict(extra='forbid')
    organization_id: UUID
    site_id: UUID
    business_operation_ref: Reference
    provenance: Source

class Sop(Command):
    sop_ref: Reference
    version: Revision
    source_ref: Source
    stage: Stage
    service_ref: Reference
    original_unit: Reference
    effective_from: date
    effective_until: date | None = None
    validation_status: Literal['needs_validation','invalid'] = 'needs_validation'
    lower_limit: Temperature | None = None
    upper_limit: Temperature | None = None
    @model_validator(mode='after')
    def interval(self):
        if self.effective_until is not None and self.effective_until < self.effective_from:
            raise ValueError('Invalid effective period')
        if self.lower_limit is not None and self.upper_limit is not None and self.lower_limit > self.upper_limit:
            raise ValueError('Invalid bounds')
        return self

class Approval(Command):
    expected_revision: Annotated[int, Field(strict=True, ge=1, le=1)]
    validation_evidence: Source

class Observation(Command):
    observation_ref: Reference
    operation_date: date
    service_ref: Reference
    stage: Stage
    value: Temperature | None = None
    original_unit: Reference
    observed_at: AwareDatetime
    instrument_ref: Reference | None = None
    calibration_ref: Source | None = None
    calibrated_at: AwareDatetime | None = None
    calibration_valid_until: AwareDatetime | None = None
    lot_id: UUID | None = None
    batch_id: UUID | None = None
    dispatch_id: UUID | None = None
    sop_version_id: UUID | None = None
    @model_validator(mode='after')
    def dates(self):
        if self.observed_at.date() != self.operation_date:
            raise ValueError('Observation local date differs from operation day')
        if self.calibrated_at and self.calibration_valid_until and self.calibrated_at > self.calibration_valid_until:
            raise ValueError('Invalid calibration period')
        return self

class Event(Command):
    expected_revision: Revision
    parent_entry_id: UUID | None = None
    detail: Source
    occurred_at: AwareDatetime
