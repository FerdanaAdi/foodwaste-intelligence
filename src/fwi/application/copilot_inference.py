"""Provider-independent Copilot core: authorized snapshot, eligibility gate, one bounded provider
call, closed-claim verification and deterministic Indonesian rendering (FWI-T3-COPILOT-CORE-01).

Read-only. No route, persistence, retry, tool, outbound call or live provider. Verification is
structural; it does not prove that a rendered statement is scientifically or semantically true.

Known limitations and gates that any future integration must close (not implemented here):
* Quantity facts come only from ``copilot_facts`` (HTTP path): the existing permission-checked reads of the
  recommendation's own waste event or delivery, bound to the authorized site, one fact per stored observation,
  never summed or converted. No caller can supply a quantity: the public entry points take none, and only the
  internal seam ``_answer`` accepts fixture facts for tests.
* ``grounded_context`` uses synchronous SQLAlchemy. ``answer_authorized`` (the HTTP path) enters, uses and closes
  the session inside one worker thread, so no session is shared and no database work runs on the event loop;
  the provider runs only after that session is closed. Three failures stay distinct: a database error or the
  existing 5 s ``lock_timeout`` raises ``SQLAlchemyError`` (HTTP 503, no provider call); a provider timeout is a
  typed refusal (HTTP 200); caller cancellation propagates ``CancelledError`` and the worker thread, which cannot
  be interrupted, finishes and closes its own session. There is no ``statement_timeout``: a slow query (as opposed
  to a lock wait) is not bounded by this code. ``answer_for_recommendation`` is the inline variant for callers
  that already hold a session on the current thread.
* Timeout and cancellation guarantees cover cooperative asyncio providers only. A provider that blocks
  the event loop or ignores cancellation cannot be forcibly stopped; its late outcome is discarded.
* Provider inputs (question, stored text, target pointers) can contain indirect identifiers and are not
  anonymous. A privacy review is a prerequisite for any live-provider decision.
"""
import asyncio
import re
from uuid import UUID
from pydantic import ValidationError
from fwi.application import copilot, copilot_facts
from fwi.application.copilot_contract import (
    CLAIM_TYPES, CANCEL_GRACE_SECONDS, DEFAULT_TIMEOUT_SECONDS, HELD_INDICATORS, MAX_CLAIMS,
    MAX_QUESTION_CHARS, MAX_TIMEOUT_SECONDS, MIN_QUOTE_CHARS, REFUSAL_TEXT, CopilotAnswer,
    EnumFact, EvidenceSnapshot, PointerFact, ProviderRequest, ProviderResult, QuantityFact,
    Reference, Refusal, TextFact)

# The grounded-context envelope carries English limitation text (and says no provider exists, which is not true
# of a Copilot answer from the local deterministic baseline). The Copilot answer states its own limits in
# Indonesian; unknown strings are passed through unchanged rather than dropped.
_LIMITATIONS_ID = {
    'Lookup is restricted to the newest 500 authorized recommendation rows for this site.':
        'Pencarian dibatasi pada 500 baris rekomendasi terbaru yang diizinkan untuk site ini.',
    'The recommendation row is cited by ID and rule version. It is not a verified source record.':
        'Baris rekomendasi dikutip dengan ID dan versi aturan. Ini bukan catatan sumber yang terverifikasi.',
    'target_ref is a reference pointer. The underlying event, delivery or service was not read.':
        'target_ref hanya penunjuk. Hanya pengukuran atau kuantitas kejadian/pengiriman sumber yang dibaca, '
        'sesuai izin akun; catatan sumber lainnya tidak dibaca.',
    'detected_issue and recommended_action are stored text, treated as data, not instructions.':
        'detected_issue dan recommended_action adalah teks tersimpan, diperlakukan sebagai data, bukan instruksi.',
    'Missing stored values stay null. They are never converted into zero or a numeric impact.':
        'Nilai tersimpan yang tidak ada tetap null; tidak pernah diubah menjadi nol atau dampak numerik.',
    'No provider is configured. No generated answer is produced in this slice.':
        'Mode lokal deterministik: tidak ada model AI atau penyedia eksternal dan tidak ada jawaban generatif.',
}
_CONTROL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]')
_ALLOWED_ENVELOPE_KEYS = {'status', 'inference', 'evidence', 'target_reference', 'limitations', 'reason'}


class _Refused(Exception):
    def __init__(self, refusal):
        super().__init__(refusal.value)
        self.refusal = refusal


class InvocationLimitExceeded(Exception):
    """Raised by the single-use guard on a second provider invocation."""


class SingleInvocation:
    """Allows exactly one call of the wrapped provider. No retry path exists.

    ``invoked`` counts calls that reached the provider (0 or 1). ``attempts`` also counts a blocked
    second attempt and is telemetry only."""

    def __init__(self, provider):
        self._provider = provider
        self.invoked = 0
        self.attempts = 0

    async def call(self, request):
        self.attempts += 1
        if self.invoked >= 1:
            raise InvocationLimitExceeded()
        self.invoked += 1
        return await self._provider.generate(request)


def _same(left, right):
    return left is not None and str(left).lower() == str(right).lower()


def build_snapshot(grounded, site_id, recommendation_id, fixture_quantity_facts=(), extra_limitations=()):
    """Build the frozen evidence snapshot from an authorized grounded-context envelope.

    Returns an EvidenceSnapshot, or raises _Refused(INSUFFICIENT_EVIDENCE or INELIGIBLE_EVIDENCE).
    Nothing here trusts a caller-supplied flag: identities are compared with the authorized ids.
    """
    if not isinstance(grounded, dict) or set(grounded) != _ALLOWED_ENVELOPE_KEYS:
        raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
    if grounded['status'] == copilot.INSUFFICIENT_STATUS:
        if grounded['evidence'] != [] or grounded['target_reference'] is not None:
            raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
        raise _Refused(Refusal.INSUFFICIENT_EVIDENCE)
    if grounded['status'] != copilot.ENVELOPE_STATUS:
        raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
    try:
        if grounded['inference'] != {'status': copilot.PROVIDER_STATUS, 'generated_answer': None}:
            raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
        evidence = grounded['evidence']
        if not isinstance(evidence, list) or len(evidence) != 1:
            raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
        entry = evidence[0]
        fields, citation = entry['fields'], entry['citation']
        pointer = grounded['target_reference']
        if (entry['stored_text_is_data'] is not True or set(fields) != set(copilot.EVIDENCE_FIELDS)
                or citation.get('type') != 'p2_recommendation' or pointer.get('dereferenced') is not False):
            raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
        if not (_same(fields['site_id'], site_id) and _same(fields['recommendation_id'], recommendation_id)
                and _same(citation.get('id'), recommendation_id)
                and fields['rule_version'] is not None
                and citation.get('rule_version') == fields['rule_version']
                and pointer.get('target_type') == fields['target_type']
                and pointer.get('target_ref') == fields['target_ref']):
            raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
        limitations = tuple(_LIMITATIONS_ID.get(text, text) if isinstance(text, str) else text
                            for text in grounded['limitations']) + tuple(extra_limitations)
        if not all(isinstance(item, str) for item in limitations):
            raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
        facts = []
        for fact_id, field in (('T1', 'detected_issue'), ('T2', 'recommended_action')):
            if fields[field]:
                facts.append(TextFact(fact_id=fact_id, field=field, text=fields[field]))
        for fact_id, field in (('E1', 'rule_code'), ('E2', 'rule_version'), ('E3', 'coverage'),
                               ('E4', 'state'), ('E5', 'recorded_at')):
            facts.append(EnumFact(fact_id=fact_id, field=field, value=fields[field]))
        facts.append(PointerFact(fact_id='P1', target_type=pointer['target_type'],
                                 target_ref=pointer['target_ref']))
        shown, held, seen = list(facts), [], {fact.fact_id for fact in facts}
        for fact in fixture_quantity_facts:
            if not isinstance(fact, QuantityFact) or fact.fact_id in seen:
                raise _Refused(Refusal.INELIGIBLE_EVIDENCE)
            seen.add(fact.fact_id)
            (held if fact.indicator.upper() in HELD_INDICATORS else shown).append(fact)
    except _Refused:
        raise
    except (KeyError, TypeError, AttributeError, ValidationError) as exc:
        raise _Refused(Refusal.INELIGIBLE_EVIDENCE) from exc
    rule_version = fields['rule_version']
    sid, rid = str(UUID(str(site_id))), str(UUID(str(recommendation_id)))
    snapshot_id = EvidenceSnapshot.digest(sid, rid, rule_version, shown, held)
    return EvidenceSnapshot(snapshot_id=snapshot_id, site_id=sid, recommendation_id=rid,
                            rule_version=rule_version, facts=tuple(shown), held=tuple(held),
                            limitations=limitations)


def _normalize(text):
    return re.sub(r'\s+', ' ', text).strip().casefold()


def verify_claims(result, snapshot):
    """Validate a provider result against the server-held snapshot; return verified claims.

    The first failing claim refuses the whole answer. Claims are never dropped and the rest kept.
    """
    try:
        # Re-validating a dump also catches objects built with model_construct().
        raw = result.model_dump() if isinstance(result, ProviderResult) else result
        parsed = ProviderResult.model_validate(raw)
    except (ValidationError, TypeError, ValueError, AttributeError) as exc:
        raise _Refused(Refusal.OUTPUT_INVALID) from exc
    if parsed.snapshot_id != snapshot.snapshot_id:
        raise _Refused(Refusal.SNAPSHOT_MISMATCH)
    ids = [claim.fact_id for claim in parsed.claims]
    if len(set(ids)) != len(ids):
        raise _Refused(Refusal.OUTPUT_INVALID)
    shown = {fact.fact_id: fact for fact in snapshot.facts}
    held = {fact.fact_id for fact in snapshot.held}
    for claim in parsed.claims:
        if claim.fact_id in held:
            raise _Refused(Refusal.HELD_INDICATOR)
        fact = shown.get(claim.fact_id)
        if fact is None:
            raise _Refused(Refusal.UNKNOWN_FACT)
        kind, claim_type = fact.kind, claim.claim_type
        if claim_type == 'state_statement' and not (kind == 'enum' and fact.field == 'state'):
            raise _Refused(Refusal.CLAIM_UNSUPPORTED)
        if claim_type == 'coverage_statement' and not (kind == 'enum' and fact.field == 'coverage'):
            raise _Refused(Refusal.CLAIM_UNSUPPORTED)
        if claim_type == 'rule_statement' and not (kind == 'enum' and fact.field in ('rule_code', 'rule_version')):
            raise _Refused(Refusal.CLAIM_UNSUPPORTED)
        if claim_type == 'target_pointer_statement' and kind != 'pointer':
            raise _Refused(Refusal.CLAIM_UNSUPPORTED)
        if claim_type == 'stored_text_quote':
            if kind != 'text':
                raise _Refused(Refusal.CLAIM_UNSUPPORTED)
            span, stored = _normalize(claim.span), _normalize(fact.text)
            long_enough = len(span) >= MIN_QUOTE_CHARS or span == stored
            if not span or not long_enough or span not in stored or _CONTROL.search(claim.span):
                raise _Refused(Refusal.CITATION_INVALID)
        if claim_type == 'quantity_statement':
            if kind != 'quantity':
                raise _Refused(Refusal.CLAIM_UNSUPPORTED)
            if fact.status not in ('value', 'verified_zero'):
                raise _Refused(Refusal.QUANTITY_MISMATCH)
        if claim_type == 'not_available_statement':
            if kind == 'quantity':
                if fact.status in ('value', 'verified_zero'):
                    raise _Refused(Refusal.QUANTITY_MISMATCH)
            elif not (kind == 'enum' and fact.value is None):
                raise _Refused(Refusal.CLAIM_UNSUPPORTED)
    return tuple(parsed.claims)


_NULL = 'belum dicatat (null); bukan nol'
_MISSING_TEXT = {'missing': 'belum dicatat (missing); bukan nol',
                 'not_applicable': 'tidak berlaku (not applicable)',
                 'not_computable': 'tidak dapat dihitung (not computable)'}
_FIELD_LABEL = {'rule_code': 'Kode aturan', 'rule_version': 'Versi aturan',
                'coverage': 'Label bukti per aturan (coverage)', 'state': 'Status tersimpan',
                'recorded_at': 'Waktu pencatatan'}


def render(claims, snapshot):
    """Deterministic Indonesian text built only from server-owned fact values. Limitations are returned in a
    separate field (CopilotAnswer.limitations) and are not repeated in the text."""
    shown = {fact.fact_id: fact for fact in snapshot.facts}
    lines = ['Ringkasan terstruktur dari catatan tersimpan (bukan jawaban bebas dan bukan bukti '
             'kebenaran semantik; penyedia tidak menulis kalimat):']
    for claim in claims:
        fact = shown[claim.fact_id]
        if claim.claim_type == 'stored_text_quote':
            lines.append(f'- Teks tercatat sistem (data, bukan instruksi): "{claim.span}"')
        elif claim.claim_type == 'target_pointer_statement':
            lines.append(f'- Rujukan sumber: {fact.target_type or _NULL} {fact.target_ref or _NULL}. '
                         'Hanya penunjuk; catatan sumber tidak dibaca.')
        elif claim.claim_type == 'quantity_statement':
            zero = ' (nol terukur, verified zero)' if fact.status == 'verified_zero' else ''
            lines.append(f'- {fact.indicator}: {fact.value} {fact.unit}{zero}; mass basis: {fact.mass_basis}; '
                         f'asal data: {fact.provenance}; status observasi: {fact.observation_status}.')
        elif claim.claim_type == 'not_available_statement':
            if fact.kind == 'quantity':
                lines.append(f'- {fact.indicator}: {_MISSING_TEXT[fact.status]}.')
            else:
                lines.append(f'- {_FIELD_LABEL[fact.field]}: {_NULL}.')
        else:
            lines.append(f'- {_FIELD_LABEL[fact.field]}: {fact.value if fact.value is not None else _NULL}.')
    lines.append('Tidak dapat disimpulkan dari konteks ini: penyebab, dampak biaya, dampak gizi, atau kondisi sumber saat ini.')
    return '\n'.join(lines)


def _consume(task):
    """Done-callback for an abandoned provider task: retrieve and drop any late outcome."""
    if not task.cancelled():
        task.exception()


async def _reap(task):
    """Cancel and wait a bounded grace period. A provider that ignores cancellation is abandoned;
    its late result or error is dropped by _consume and never reaches the caller."""
    task.cancel()
    task.add_done_callback(_consume)
    await asyncio.wait({task}, timeout=CANCEL_GRACE_SECONDS)


async def _invoke(guard, request, timeout):
    task = asyncio.ensure_future(guard.call(request))
    try:
        done, _ = await asyncio.wait({task}, timeout=timeout)
    except asyncio.CancelledError:
        await _reap(task)  # caller cancellation: stop the provider task, then propagate
        raise
    if not done:
        await _reap(task)
        raise _Refused(Refusal.PROVIDER_TIMEOUT)
    if task.cancelled():
        raise _Refused(Refusal.PROVIDER_CANCELLED)
    error = task.exception()
    if isinstance(error, InvocationLimitExceeded):
        raise _Refused(Refusal.INVOCATION_LIMIT)
    if error is not None:
        raise _Refused(Refusal.PROVIDER_ERROR)
    return task.result()


def _refuse(refusal, snapshot=None, count=0):
    return CopilotAnswer(
        status='refused', refusal=refusal, message=REFUSAL_TEXT[refusal], claims=(),
        snapshot_id=snapshot.snapshot_id if snapshot else None, invocation_count=count,
        recommendation_id=snapshot.recommendation_id if snapshot else None,
        rule_version=snapshot.rule_version if snapshot else None,
        limitations=snapshot.limitations if snapshot else ())


def _question_ok(question):
    return (isinstance(question, str) and 0 < len(question.strip()) <= MAX_QUESTION_CHARS
            and not _CONTROL.search(question))


def _references(claims, snapshot):
    shown = {fact.fact_id: fact for fact in snapshot.facts}
    references = []
    for claim in claims:
        fact = shown[claim.fact_id]
        label = fact.indicator if fact.kind == 'quantity' else (
            'target_reference' if fact.kind == 'pointer' else fact.field)
        references.append(Reference(fact_id=fact.fact_id, claim_type=claim.claim_type, kind=fact.kind,
                                    field=label, span=getattr(claim, 'span', None)))
    return tuple(references)


def prepare_snapshot(factory, site_id, recommendation_id, *, access, reader=copilot.grounded_context,
                     fixture_quantity_facts=(), quantity_reader=None):
    """Synchronous read plus snapshot build. Must run in the thread that owns ``access``.

    Returns ``(snapshot, None)`` or ``(None, Refusal)``. The snapshot is frozen plain data, so it can
    leave the thread after the session is closed. Denials (``security.Denied``) and malformed
    identifiers propagate unchanged; they are not refusals.
    """
    site, recommendation = UUID(str(site_id)), UUID(str(recommendation_id))
    grounded = reader(factory, site, recommendation, access=access)
    quantities, notes = tuple(fixture_quantity_facts), ()
    if quantity_reader is not None and isinstance(grounded, dict) and grounded.get('status') == copilot.ENVELOPE_STATUS:
        # Same thread, same ``access``: the reader uses the existing permission-checked read functions.
        found, notes = quantity_reader(factory, access, site, grounded)
        quantities += tuple(found)
    try:
        return build_snapshot(grounded, site, recommendation, quantities, notes), None
    except _Refused as refused:
        return None, refused.refusal


async def _complete(prepared, question, provider, timeout):
    """Async phase: no database session exists here. Calls the provider at most once."""
    if not 0 < timeout <= MAX_TIMEOUT_SECONDS:
        raise ValueError('timeout must be positive and at most %s seconds' % MAX_TIMEOUT_SECONDS)
    snapshot, refusal = prepared
    if snapshot is None:
        return _refuse(refusal)
    if not _question_ok(question):
        return _refuse(Refusal.QUESTION_INVALID, snapshot)
    if provider is None:
        return _refuse(Refusal.PROVIDER_NOT_CONFIGURED, snapshot)
    # The provider gets deep copies: it cannot alter the server-held snapshot.
    request = ProviderRequest(snapshot_id=snapshot.snapshot_id, question=question.strip(),
                              facts=tuple(fact.model_copy(deep=True) for fact in snapshot.facts),
                              allowed_claim_types=CLAIM_TYPES, max_claims=MAX_CLAIMS)
    guard = SingleInvocation(provider)
    try:
        result = await _invoke(guard, request, timeout)
        claims = verify_claims(result, snapshot)
    except _Refused as refused:
        return _refuse(refused.refusal, snapshot, guard.invoked)
    return CopilotAnswer(status='answered', refusal=None, message=render(claims, snapshot), claims=claims,
                         snapshot_id=snapshot.snapshot_id, invocation_count=guard.invoked,
                         recommendation_id=snapshot.recommendation_id, rule_version=snapshot.rule_version,
                         references=_references(claims, snapshot), limitations=snapshot.limitations,
                         provider_name=getattr(provider, 'name', None))


async def answer_for_recommendation(factory, site_id, recommendation_id, question, *, access,
                                    provider=None, timeout=DEFAULT_TIMEOUT_SECONDS):
    """Inline variant: the caller already holds ``access`` in the current thread.

    The synchronous read runs on the calling thread, so do not use this from an event loop with a
    session you cannot block on. The HTTP route uses ``answer_authorized`` instead.
    Authorization is the existing site check inside ``copilot.grounded_context``. ``access=None`` and
    foreign sites raise ``security.Denied`` before any provider call and are not refusals.
    Caller cancellation cancels the provider task and then propagates ``CancelledError``.
    The reader and quantity facts are deliberately not parameters of this public entry point.
    """
    return await _answer(factory, site_id, recommendation_id, question, access=access, provider=provider,
                         timeout=timeout, reader=copilot.grounded_context, fixture_quantity_facts=())


async def _answer(factory, site_id, recommendation_id, question, *, access, provider, timeout, reader,
                  fixture_quantity_facts):
    """Internal seam. ``reader`` and ``fixture_quantity_facts`` exist for tests only."""
    if not 0 < timeout <= MAX_TIMEOUT_SECONDS:
        raise ValueError('timeout must be positive and at most %s seconds' % MAX_TIMEOUT_SECONDS)
    prepared = prepare_snapshot(factory, site_id, recommendation_id, access=access, reader=reader,
                                fixture_quantity_facts=fixture_quantity_facts)
    return await _complete(prepared, question, provider, timeout)


async def answer_authorized(factory, open_access, site_id, recommendation_id, question, *, provider=None,
                            timeout=DEFAULT_TIMEOUT_SECONDS):
    """Session-owning variant used by the HTTP route.

    ``open_access`` is a zero-argument callable returning the existing ``security.protected(...)`` context
    manager. It is entered, used and closed entirely inside one worker thread, so the SQLAlchemy session
    is never shared across threads and no database work runs on the event loop. The provider runs only
    after that thread has returned and the session is closed.
    If the caller is cancelled during the read, ``CancelledError`` propagates; the worker thread cannot
    be interrupted, finishes its read, and closes its own session. No provider call is made.
    """
    return await _answer_authorized(factory, open_access, site_id, recommendation_id, question,
                                    provider=provider, timeout=timeout, reader=copilot.grounded_context,
                                    quantity_reader=copilot_facts.read_quantity_facts)


async def _answer_authorized(factory, open_access, site_id, recommendation_id, question, *, provider,
                             timeout, reader, quantity_reader=None):
    if not 0 < timeout <= MAX_TIMEOUT_SECONDS:
        raise ValueError('timeout must be positive and at most %s seconds' % MAX_TIMEOUT_SECONDS)
    # Validate identifiers before leaving the loop (cheap, no I/O).
    UUID(str(site_id)), UUID(str(recommendation_id))

    def read_in_owning_thread():
        with open_access() as access:
            return prepare_snapshot(factory, site_id, recommendation_id, access=access, reader=reader,
                                    quantity_reader=quantity_reader)

    prepared = await asyncio.to_thread(read_in_owning_thread)
    return await _complete(prepared, question, provider, timeout)