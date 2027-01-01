"""Provisional P2 candidate API schemas (FR-201/FR-202/FR-203 foundations).

No response model in this module carries a numeric KPI or valuation result:
HELD codes and unmet gates resolve to blocked statuses with reasons.
"""
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal, Optional
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from fwi.application.copilot_contract import Refusal

from fwi.api.schemas_demo import Mass, Text
from fwi.api.schemas_finance import Nominal

ShortCode = Annotated[str, Field(min_length=1, max_length=16, pattern=r'\S')]


class KpiEntryOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    kpi_code: str
    formula_version: str
    description: str
    design_status: str
    data_readiness_gate: str
    source_doc_revision: str
    effective_at: date
    change_reason: Optional[str]
    recorded_at: datetime


class KpiPreviewOutput(BaseModel):
    """Deliberately value-free: a preview either explains why it is blocked or is absent."""
    kpi_code: str
    formula_version: str
    design_status: str
    status: str
    reason: str
    note: str


class CostReferenceInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    organization_id: UUID
    site_id: UUID
    scope_type: str
    scope_ref: UUID
    currency: Annotated[str, Field(min_length=3, max_length=3, pattern=r'^[A-Z]{3}$')]
    amount: Optional[Annotated[Nominal, Field(ge=0)]] = None  # missing price stays absent; never inferred as Rp0
    unit_basis: Annotated[str, Field(min_length=1, max_length=60, pattern=r'\S')]
    price_source: Text
    price_date: Optional[date] = None
    method_version: Annotated[str, Field(min_length=1, max_length=60, pattern=r'\S')]
    recorded_at: Optional[AwareDatetime] = None  # ignored; server sets recorded_at


class CostReferenceOutput(BaseModel):
    cost_reference_id: UUID
    organization_id: UUID
    site_id: UUID
    scope_type: str
    scope_ref: UUID
    currency: str
    amount: Optional[Decimal]
    unit_basis: str
    price_source: str
    price_date: Optional[date]
    method_version: str
    recorded_at: datetime
    price_availability: str
    note: str


class ValuationBlockedOutput(BaseModel):
    status: str
    reason: str
    method_version: str
    price_availability: str
    note: str


class RecommendationOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    recommendation_id: UUID
    organization_id: UUID
    site_id: UUID
    rule_code: str
    rule_version: str
    target_type: str
    target_ref: UUID
    detected_issue: str
    coverage: str
    recommended_action: str
    state: str
    ack_reason: Optional[str]
    ack_actor: Optional[UUID]
    ack_at: Optional[datetime]
    recorded_at: datetime


class RecommendationAckInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    state: Literal['acknowledged', 'dismissed']
    reason: Annotated[str, Field(min_length=1, max_length=300, pattern=r'\S')]


class RuleDisableInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    site_id: UUID
    disabled: bool


class RuleView(BaseModel):
    rule_code: str
    description: str
    disabled: bool


class InsufficientView(BaseModel):
    rule_code: str
    target_type: str
    target_ref: UUID
    reason: str
    state: str


class EvaluateView(BaseModel):
    site_id: UUID
    rule_version: str
    alerts: list[RecommendationOutput]
    insufficient: list[InsufficientView]
    note: str


# Grounded context (T3 Stage 2B-S1): strict, read-only envelope. Fields are an explicit
# allowlist, so acknowledgement actor/time, organization and any other stored column
# cannot leak through RecommendationOutput-style serialization.
class GroundedCitationOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    type: Literal['p2_recommendation']
    id: UUID
    rule_version: str


class GroundedFieldsOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    recommendation_id: UUID
    site_id: UUID
    rule_code: Optional[str]
    rule_version: Optional[str]
    detected_issue: Optional[str]
    coverage: Optional[str]
    recommended_action: Optional[str]
    target_type: Optional[str]
    target_ref: Optional[UUID]
    recorded_at: Optional[datetime]
    state: Optional[str]


class GroundedEvidenceOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    citation: GroundedCitationOutput
    fields: GroundedFieldsOutput
    stored_text_is_data: Literal[True]


class GroundedInferenceOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    status: Literal['provider_not_configured']
    generated_answer: None = None


class GroundedTargetOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    target_type: Optional[str]
    target_ref: Optional[UUID]
    dereferenced: Literal[False]


class GroundedContextOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    status: Literal['grounded_context_only', 'insufficient_evidence']
    inference: GroundedInferenceOutput
    evidence: list[GroundedEvidenceOutput]
    target_reference: Optional[GroundedTargetOutput]
    limitations: list[str]
    reason: Optional[str]


# T3 Copilot (deterministic local baseline). Request fields are an allowlist: provider, timeout, reader,
# quantity facts and evidence identities are never client input.
_QUESTION_CONTROL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]')


class CopilotRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    site_id: UUID
    question: str = Field(min_length=1, max_length=500)

    @field_validator('question')
    @classmethod
    def _plain_question(cls, value):
        if not value.strip() or _QUESTION_CONTROL.search(value):
            raise ValueError('question must be non-empty plain text')
        return value


class CopilotReferenceOutput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    fact_id: str
    claim_type: str
    kind: Literal['text', 'enum', 'pointer', 'quantity']
    field: str
    span: Optional[str] = None


class CopilotInferenceOutput(BaseModel):
    """Truthful provenance: no external inference exists; unrestricted prose is always null."""
    model_config = ConfigDict(extra='forbid')
    mode: Literal['deterministic_local', 'none', 'unrecognized_provider']  # the last is never produced by default config
    provider: Optional[str]
    external_provider_status: Literal['provider_not_configured']
    generated_answer: None = None
    invocation_count: int = Field(ge=0, le=1)


class CopilotResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')
    status: Literal['answered', 'refused']
    refusal: Optional[Refusal]
    message: str
    recommendation_id: Optional[UUID]
    rule_version: Optional[str]
    snapshot_id: Optional[str]
    evidence: list[CopilotReferenceOutput]
    limitations: list[str]
    inference: CopilotInferenceOutput
