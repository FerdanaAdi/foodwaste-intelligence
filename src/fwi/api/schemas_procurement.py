"""No inferred conversion or promotion of supplied provenance."""
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, BeforeValidator, AwareDatetime, StringConstraints
from fwi.api.schemas_service_plans import Reference, Source, Revision

def exact_quantity(value):
    if isinstance(value, (bool, float)):
        raise ValueError("Use a decimal string or integer, never a boolean/float")
    return value

Quantity = Annotated[Decimal, BeforeValidator(exact_quantity), Field(ge=0, allow_inf_nan=False)]

class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

class Allocation(StrictModel):
    plan_id: UUID
    plan_revision: Revision
    quantity: Quantity | None = None
    provenance: Source

class Line(StrictModel):
    line_ref: Reference
    item_code: Reference
    item_version: Annotated[str, StringConstraints(strict=True, max_length=40)] | None = None
    original_unit: Reference
    mass_basis: Reference | None = None
    ordered_quantity: Quantity | None = None
    provenance: Source
    allocations: list[Allocation] = Field(default_factory=list, max_length=200)

class Command(StrictModel):
    organization_id: UUID
    site_id: UUID
    operation_date: date
    business_operation_ref: Reference
    provenance: Source

class CreateOrder(Command):
    order_ref: Reference
    supplier_ref: Reference
    source_status: Reference
    lines: list[Line] = Field(default_factory=list, max_length=200)

class RevisionCommand(Command):
    expected_revision: Revision

class ChangeLine(RevisionCommand):
    ordered_quantity: Quantity | None
    allocations: list[Allocation] = Field(max_length=200)

class Lot(StrictModel):
    lot_ref: Reference
    quantity: Quantity
    original_unit: Reference = "kg"
    mass_basis: Reference

class ReceivedLine(StrictModel):
    line_id: UUID
    received_quantity: Quantity | None = None
    original_unit: Reference
    provenance: Source
    source_status: Reference
    lots: list[Lot] = Field(default_factory=list, max_length=200)

class Receive(RevisionCommand):
    receipt_ref: Reference
    received_at: AwareDatetime
    lines: list[ReceivedLine] = Field(min_length=1, max_length=200)


class AddLine(RevisionCommand, Line):
    pass

LookupAction = Literal["create","add_line","line","finalize","cancel","receive"]
Subject = Annotated[str, StringConstraints(strict=True, max_length=120)]
