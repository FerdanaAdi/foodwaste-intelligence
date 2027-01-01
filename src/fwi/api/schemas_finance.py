"""Nominal source facts, never accounting recognition or computed costs."""
from decimal import Decimal
from typing import Annotated,Literal
from uuid import UUID
from pydantic import AwareDatetime,BaseModel,ConfigDict,Field,BeforeValidator
from fwi.api.schemas_service_plans import Reference,Source,Revision
from fwi.api.schemas_procurement import exact_quantity,Quantity
Category=Literal['ACTUAL','ESTIMATE','BUDGET','COMMITMENT','PAYMENT']
Nominal=Annotated[Decimal,BeforeValidator(exact_quantity),Field(allow_inf_nan=False)]
class Binding(BaseModel):
    model_config=ConfigDict(extra='forbid')
    target_type:Literal['order_line','receipt_line','lot','input']
    target_id:UUID
class Command(BaseModel):
    model_config=ConfigDict(extra='forbid')
    organization_id:UUID
    site_id:UUID
    business_operation_ref:Reference
    provenance:Source
class Values(Command):
    amount:Nominal|None=None
    quantity:Quantity|None=None
    occurred_at:AwareDatetime
class Create(Values):
    fact_ref:Reference
    cost_origin_ref:Reference
    category:Category
    source_document_ref:Source
    source_line_ref:Reference
    currency:Annotated[str,Field(strict=True,pattern=r'^[A-Z]{3}$',min_length=3,max_length=3)]
    original_unit:Reference|None=None
    mass_basis:Reference|None=None
    bindings:list[Binding]=Field(default_factory=list,max_length=32)
class Revise(Values):
    expected_revision:Revision
    reason:Source
class Bind(Command):
    expected_revision:Revision
    bindings:list[Binding]=Field(min_length=1,max_length=32)
    reason:Source
class Review(Command):
    expected_revision:Revision
    reason:Source
