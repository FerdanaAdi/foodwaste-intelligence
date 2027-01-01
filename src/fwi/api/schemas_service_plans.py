"""Explicit plan context, strictly integer portion counts and stable source operation refs."""
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StringConstraints

Reference = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=120)]
Source = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=1000)]
# Storage capacity bound, not a business quota.
Portions = Annotated[StrictInt, Field(ge=0, le=2147483647)]
Revision = Annotated[StrictInt, Field(ge=1, le=2147483647)]


class OperationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization_id: UUID
    site_id: UUID
    operation_date: date
    business_operation_ref: Reference
    provenance: Source


class PlanInput(OperationInput):
    service_ref: Reference
    menu_id: UUID
    total_portions: Portions | None = None


class TotalInput(OperationInput):
    expected_revision: Revision
    total_portions: Portions | None


class AllocationInput(OperationInput):
    expected_revision: Revision
    recipient_ref: Reference
    allocated_portions: Portions | None


class FinalizeInput(OperationInput):
    expected_revision: Revision


class AllocationOutput(BaseModel):
    allocation_id: UUID
    recipient_ref: str
    allocated_portions: int | None
    provenance: str
    recorded_at: datetime


class PlanOutput(BaseModel):
    plan_id: UUID
    organization_id: UUID
    site_id: UUID
    operation_date: date
    service_ref: str
    menu_id: UUID
    total_portions: int | None
    status: Literal["draft", "finalized"]
    revision: int
    provenance: str
    recorded_at: datetime
    finalized_at: datetime | None
    allocated_portions: int | None
    missing_allocations: int
    allocations: list[AllocationOutput]


class OperationOutput(BaseModel):
    operation_id: UUID
    deduplicated: bool
    plan: PlanOutput


class LookupOutput(BaseModel):
    intent_id: UUID
    operation_id: UUID
    business_operation_ref: str
    plan: PlanOutput
