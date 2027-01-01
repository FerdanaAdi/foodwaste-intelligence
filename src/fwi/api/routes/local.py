"""LOCAL_OPERATOR-only routes (ADR-005). Mounted by create_app only when FWI_RUNTIME_MODE=local_operator."""
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from fwi.api.routes.auth import authenticated, bind_context, factory
from fwi.application import local_operator, security

router = APIRouter(prefix='/local/v0.1', dependencies=[Depends(authenticated)])

# No '|' (the provenance delimiter) and no control characters in operator-supplied source metadata.
Name = Annotated[str, Field(min_length=1, max_length=120, pattern=r'^[^\x00-\x1f|]*[^\s|][^\x00-\x1f|]*$')]
SourceText = Annotated[str, Field(min_length=1, max_length=200, pattern=r'^[^\x00-\x1f|]*[^\s|][^\x00-\x1f|]*$')]
SourceUrl = Annotated[str, Field(min_length=12, max_length=500, pattern=r'^https://[^\s|<>"]+$')]
StageCode = Annotated[str, Field(min_length=1, max_length=80, pattern=r'^[a-z][a-z0-9_]*$')]
# A non-negative decimal exactly as published, kept as text: no rounding, no unit conversion.
ReportedKg = Annotated[str, Field(min_length=1, max_length=20, pattern=r'^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$')]
MassBasis = Literal['raw', 'after_preparation', 'cooked', 'ready_to_eat', 'as_served', 'other_documented']


class SetupInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    organization_name: Name
    site_name: Name


class PublicRow(BaseModel):
    model_config = ConfigDict(extra='forbid')
    operation_date: date
    event_type: Literal['at_risk_surplus', 'actual_loss_discard']
    stage_code: StageCode | None = None
    mass_basis: MassBasis
    reported_net_kg: ReportedKg | None = None  # None means the source reports no value; never read as zero


class PublicImportInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    source_title: SourceText
    source_publisher: SourceText
    source_url: SourceUrl
    published_on: date | None = None
    retrieved_on: date
    rows: list[PublicRow] = Field(min_length=1, max_length=500)

    @model_validator(mode='after')
    def dates(self):
        today = datetime.now(timezone(timedelta(hours=8))).date()
        if self.retrieved_on > today or (self.published_on and self.published_on > self.retrieved_on):
            raise ValueError('source dates must not be in the future or after retrieval')
        if any(row.operation_date > self.retrieved_on for row in self.rows):
            raise ValueError('a public row cannot describe a date after retrieval')
        return self


def _call(request, use_case, *args, write=False):
    with security.protected(factory(request), request.cookies.get(security.SESSION_COOKIE),
                            request.headers.get('x-csrf-token'), write=write) as access:
        bind_context(request, access)
        try:
            result = use_case(access, *args)
        except security.Denied:
            raise
        except ValueError:
            raise HTTPException(422, 'invalid local operator input') from None
    return result


@router.get('/setup')
def read_setup(request: Request):
    if set(request.query_params):
        raise security.Denied(400)
    return _call(request, local_operator.read_setup)


@router.post('/setup')
def update_setup(body: SetupInput, request: Request):
    return _call(request, local_operator.update_setup, body.organization_name.strip(), body.site_name.strip(),
                 write=True)


@router.post('/public-imports', status_code=201)
def import_public(body: PublicImportInput, request: Request):
    return _call(request, local_operator.import_public, request.headers.get('x-fwi-intent'), body.model_dump(),
                 write=True)


class CloseInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    checked_history: Literal[True]  # the operator confirms the record is not in the history


@router.post('/intents/{intent_id}/close')
def close_unconfirmed(intent_id: UUID, body: CloseInput, request: Request):
    return _call(request, local_operator.close_unconfirmed, intent_id, write=True)
