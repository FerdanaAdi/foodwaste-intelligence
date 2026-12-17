"""Typed contracts for the provider-independent Copilot core (FWI-T3-COPILOT-CORE-01).

The provider never writes prose. It returns closed, typed claims that each name one fact of a
server-built evidence snapshot. The server owns every identity, value, unit, mass basis,
indicator, provenance and observation status, and renders the visible text itself.
Structural verification here is not proof that a statement is scientifically or semantically
true. Quantity facts are fixture-only in this slice: the grounded context exposes no measurements,
and nothing here establishes production authorization for a quantity. Provider inputs are not
anonymous (question, stored text and pointers can hold indirect identifiers); a privacy review is
required before any live-provider decision.
"""
import hashlib
import json
import re
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Annotated, Literal, Optional, Union
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from fwi.domain.measurements import (
    PROVISIONAL_MASS_BASES, PROVISIONAL_OBSERVATION_STATUSES, PROVISIONAL_UNITS)

HELD_INDICATORS = frozenset({'OP-08', 'FI-02', 'NI-03'})
MAX_QUESTION_CHARS = 500
MAX_CLAIMS = 8
MIN_QUOTE_CHARS = 12
MAX_QUOTE_CHARS = 300
DEFAULT_TIMEOUT_SECONDS = 10.0
MAX_TIMEOUT_SECONDS = 30.0
CANCEL_GRACE_SECONDS = 0.25
FACT_ID = r'^[A-Z][1-9][0-9]?$'


class Refusal(str, Enum):
    """The complete, closed refusal vocabulary. Each code has one trigger in copilot_inference."""
    INSUFFICIENT_EVIDENCE = 'insufficient_evidence'
    PROVIDER_NOT_CONFIGURED = 'provider_not_configured'
    INELIGIBLE_EVIDENCE = 'ineligible_evidence'
    QUESTION_INVALID = 'question_invalid'
    PROVIDER_TIMEOUT = 'provider_timeout'
    PROVIDER_CANCELLED = 'provider_cancelled'
    PROVIDER_ERROR = 'provider_error'
    OUTPUT_INVALID = 'output_invalid'
    SNAPSHOT_MISMATCH = 'snapshot_mismatch'
    UNKNOWN_FACT = 'unknown_fact'
    CLAIM_UNSUPPORTED = 'claim_unsupported'
    CITATION_INVALID = 'citation_invalid'
    QUANTITY_MISMATCH = 'quantity_mismatch'
    HELD_INDICATOR = 'held_indicator'
    INVOCATION_LIMIT = 'invocation_limit'


# Fixed Indonesian text. Refusals never echo provider output or stored text.
REFUSAL_TEXT = {
    Refusal.INSUFFICIENT_EVIDENCE: 'Bukti tidak cukup untuk rekomendasi ini; tidak ada kesimpulan.',
    Refusal.PROVIDER_NOT_CONFIGURED: 'Penyedia model belum dikonfigurasi; tidak ada jawaban yang dihasilkan.',
    Refusal.INELIGIBLE_EVIDENCE: 'Bukti tidak memenuhi syarat identitas dan otorisasi; tidak diproses.',
    Refusal.QUESTION_INVALID: 'Pertanyaan tidak valid; tidak diproses.',
    Refusal.PROVIDER_TIMEOUT: 'Penyedia model melewati batas waktu; hasil apa pun ditolak.',
    Refusal.PROVIDER_CANCELLED: 'Pemrosesan penyedia model dibatalkan; hasil apa pun ditolak.',
    Refusal.PROVIDER_ERROR: 'Penyedia model gagal; tidak ada percobaan ulang otomatis.',
    Refusal.OUTPUT_INVALID: 'Keluaran penyedia tidak sesuai kontrak terstruktur; ditolak.',
    Refusal.SNAPSHOT_MISMATCH: 'Keluaran penyedia tidak merujuk snapshot bukti ini; ditolak.',
    Refusal.UNKNOWN_FACT: 'Keluaran merujuk fakta yang tidak ada dalam bukti; ditolak.',
    Refusal.CLAIM_UNSUPPORTED: 'Jenis klaim tidak sesuai dengan fakta yang dirujuk; ditolak.',
    Refusal.CITATION_INVALID: 'Kutipan teks tercatat tidak cocok dengan teks tersimpan; ditolak.',
    Refusal.QUANTITY_MISMATCH: 'Klaim kuantitas tidak sesuai status faktanya; ditolak.',
    Refusal.HELD_INDICATOR: 'Indikator berstatus HELD tidak boleh dikutip; ditolak.',
    Refusal.INVOCATION_LIMIT: 'Batas satu pemanggilan penyedia terlampaui; ditolak.',
}


class _Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', frozen=True, strict=True)


class TextFact(_Strict):
    kind: Literal['text'] = 'text'
    fact_id: str = Field(pattern=FACT_ID)
    field: Literal['detected_issue', 'recommended_action']
    text: str = Field(min_length=1, max_length=2000)  # untrusted stored text, handled as data


class EnumFact(_Strict):
    kind: Literal['enum'] = 'enum'
    fact_id: str = Field(pattern=FACT_ID)
    field: Literal['rule_code', 'rule_version', 'coverage', 'state', 'recorded_at']
    value: Optional[str] = Field(max_length=200)  # None means not recorded, never zero


class PointerFact(_Strict):
    kind: Literal['pointer'] = 'pointer'
    fact_id: str = Field(pattern=FACT_ID)
    target_type: Optional[str] = Field(max_length=40)
    target_ref: Optional[str] = Field(max_length=64)  # a pointer only; never dereferenced


QUANTITY_STATUSES = ('value', 'verified_zero', 'missing', 'not_applicable', 'not_computable')
_DECIMAL = re.compile(r'^\d+(\.\d+)?$')
# Which existing observation statuses may accompany each quantity status. No new vocabulary: a value
# needs 'observed', a verified zero needs 'measured_zero', and a measured zero is never 'missing'.
# Not-computable may follow observed inputs; the other value-less states carry no observation of a value.
ALLOWED_OBSERVATION = {
    'value': frozenset({'observed'}),
    'verified_zero': frozenset({'measured_zero'}),
    'missing': frozenset({'missing', 'not_measured'}),
    'not_applicable': frozenset({'missing', 'not_measured'}),
    'not_computable': frozenset({'missing', 'not_measured', 'observed'}),
}


class QuantityFact(_Strict):
    """A server-owned quantity. Fixture-only in this slice; no production source exists yet."""
    kind: Literal['quantity'] = 'quantity'
    fact_id: str = Field(pattern=FACT_ID)
    indicator: str = Field(pattern=r'^[A-Za-z0-9_.-]{1,40}$')
    status: Literal['value', 'verified_zero', 'missing', 'not_applicable', 'not_computable']
    value: Optional[str] = Field(default=None, max_length=32)
    unit: Optional[str] = Field(default=None, max_length=24)
    mass_basis: Optional[str] = Field(default=None, max_length=40)
    provenance: str = Field(min_length=1, max_length=120)
    observation_status: str = Field(max_length=40)
    source_ref: str = Field(min_length=1, max_length=64)

    @field_validator('observation_status')
    @classmethod
    def _known_observation_status(cls, value):
        if value not in PROVISIONAL_OBSERVATION_STATUSES:
            raise ValueError('unsupported observation_status')
        return value

    @model_validator(mode='after')
    def _binding(self):
        if self.observation_status not in ALLOWED_OBSERVATION[self.status]:
            raise ValueError('observation_status contradicts the quantity status')
        bound = (self.value, self.unit, self.mass_basis)
        if self.status in ('missing', 'not_applicable', 'not_computable'):
            if any(item is not None for item in bound):
                raise ValueError('a value, unit or mass basis must not accompany a missing quantity')
            return self
        if any(item is None for item in bound):
            raise ValueError('value, unit and mass basis are bound together')
        if not _DECIMAL.match(self.value):
            raise ValueError('value must be a plain non-negative decimal string')
        if self.unit not in PROVISIONAL_UNITS or self.mass_basis not in PROVISIONAL_MASS_BASES:
            raise ValueError('unit and mass basis must use the provisional vocabulary')
        try:
            number = Decimal(self.value)
        except InvalidOperation as exc:
            raise ValueError('value is not a decimal') from exc
        if self.status == 'verified_zero':
            if number != 0 or self.observation_status != 'measured_zero':
                raise ValueError('verified_zero needs a numeric zero and a measured_zero observation')
        elif number == 0 or self.observation_status in ('measured_zero', 'missing', 'not_measured'):
            raise ValueError('a zero must be verified_zero; missing observations carry no value')
        return self


Fact = Annotated[Union[TextFact, EnumFact, PointerFact, QuantityFact], Field(discriminator='kind')]


class EvidenceSnapshot(_Strict):
    """Frozen, server-built evidence for exactly one authorized site and recommendation."""
    snapshot_id: str
    site_id: str
    recommendation_id: str
    rule_version: str
    facts: tuple[Fact, ...]          # shown to the provider
    held: tuple[QuantityFact, ...]   # held-indicator facts: never shown, any claim on them refuses
    limitations: tuple[str, ...]

    @staticmethod
    def digest(site_id, recommendation_id, rule_version, facts, held):
        body = json.dumps({'s': site_id, 'r': recommendation_id, 'v': rule_version,
                           'f': [f.model_dump() for f in facts], 'h': [f.model_dump() for f in held]},
                          sort_keys=True, separators=(',', ':'))
        return 'S-' + hashlib.sha256(body.encode('utf-8')).hexdigest()[:20]


class ProviderRequest(_Strict):
    """The only thing a provider receives: opaque fact ids and fact data of one snapshot.
    No site or recommendation id, no tool list, no handle to storage."""
    snapshot_id: str
    question: str
    facts: tuple[Fact, ...]
    allowed_claim_types: tuple[str, ...]
    max_claims: int


class StateClaim(_Strict):
    claim_type: Literal['state_statement']
    fact_id: str = Field(pattern=FACT_ID)


class CoverageClaim(_Strict):
    claim_type: Literal['coverage_statement']
    fact_id: str = Field(pattern=FACT_ID)


class RuleClaim(_Strict):
    claim_type: Literal['rule_statement']
    fact_id: str = Field(pattern=FACT_ID)


class PointerClaim(_Strict):
    claim_type: Literal['target_pointer_statement']
    fact_id: str = Field(pattern=FACT_ID)


class QuoteClaim(_Strict):
    claim_type: Literal['stored_text_quote']
    fact_id: str = Field(pattern=FACT_ID)
    span: str = Field(min_length=1, max_length=MAX_QUOTE_CHARS)


class QuantityClaim(_Strict):
    claim_type: Literal['quantity_statement']
    fact_id: str = Field(pattern=FACT_ID)


class NotAvailableClaim(_Strict):
    claim_type: Literal['not_available_statement']
    fact_id: str = Field(pattern=FACT_ID)


Claim = Annotated[Union[StateClaim, CoverageClaim, RuleClaim, PointerClaim, QuoteClaim,
                        QuantityClaim, NotAvailableClaim], Field(discriminator='claim_type')]
CLAIM_TYPES = ('state_statement', 'coverage_statement', 'rule_statement', 'target_pointer_statement',
               'stored_text_quote', 'quantity_statement', 'not_available_statement')


class ProviderResult(_Strict):
    snapshot_id: str
    claims: list[Claim] = Field(min_length=1, max_length=MAX_CLAIMS)


class Reference(_Strict):
    """A verified pointer from a rendered line to the snapshot fact that supports it."""
    fact_id: str
    claim_type: str
    kind: Literal['text', 'enum', 'pointer', 'quantity']
    field: str                        # field name, indicator code, or 'target_reference'
    span: Optional[str] = None        # verbatim stored-text quote (data, never an instruction)


class CopilotAnswer(_Strict):
    """Result of one inference request. Never persisted in this slice."""
    status: Literal['answered', 'refused']
    refusal: Optional[Refusal]
    message: str                      # deterministic Indonesian text
    claims: tuple[Claim, ...]         # verified claims only (empty when refused)
    snapshot_id: Optional[str]
    invocation_count: int             # actual provider invocations: 0 or 1 (a blocked attempt is not counted)
    generated_answer: None = None     # the unrestricted-prose field stays null by design
    recommendation_id: Optional[str] = None
    rule_version: Optional[str] = None
    references: tuple[Reference, ...] = ()
    limitations: tuple[str, ...] = ()
    provider_name: Optional[str] = None
