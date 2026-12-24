"""Strict existing quantity/portion contracts; no inferred conversions."""
from uuid import UUID
from typing import Annotated
from pydantic import AwareDatetime, Field
from fwi.api.schemas_procurement import Command, StrictModel, Quantity
from fwi.api.schemas_service_plans import Reference, Source, Revision, Portions

class CreateExecution(Command):
    batch_id: UUID
    plan_id: UUID
    plan_revision: Revision

class RevisionCommand(Command):
    expected_revision: Revision

class InputLine(StrictModel):
    lot_id: UUID
    quantity: Quantity
    original_unit: Reference
    mass_basis: Reference
    occurred_at: AwareDatetime
    provenance: Source

class Inputs(RevisionCommand):
    items: list[InputLine] = Field(min_length=1,max_length=200)

class ActualPortions(RevisionCommand):
    actual_portions: Portions | None

class Dispatch(RevisionCommand):
    recipient_ref: Reference
    dispatched_portions: Portions | None
    served_portions: Portions | None = None
    leftover_event_id: UUID | None = None
    occurred_at: AwareDatetime

class DispatchCommand(Command):
    recipient_ref: Reference
    expected_dispatch_revision: Annotated[int, Field(strict=True,ge=0,le=2147483647)]

class DispatchObservation(DispatchCommand):
    # Explicit cumulative served snapshot, not a delta or a waste-mass observation.
    served_portions: Portions | None = None
    leftover_event_id: UUID | None = None
    occurred_at: AwareDatetime
