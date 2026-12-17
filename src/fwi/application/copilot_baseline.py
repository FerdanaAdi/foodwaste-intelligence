"""Deterministic local operational baseline provider.

This is NOT a language model and calls nothing. It implements the provider interface by applying
fixed, explicit rules: the question only chooses which already-verified facts to show and in what
order. It never writes a sentence, never reads outside the request's facts and never adds a number.
Every claim it returns is still verified against the server-held snapshot like any other provider.

The rules are intentionally plain keyword intents (Indonesian and English). They are a convenience for
ordering evidence, not natural-language understanding.
"""
import re
from fwi.application.copilot_contract import MAX_CLAIMS, MAX_QUOTE_CHARS, ProviderRequest

NAME = 'deterministic-local-baseline'
_CONTROL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]')

_QUANTITIES = 'quantities'  # marker: every quantity fact in the request (fixture-only today)
# Canonical display order of the facts a recommendation can show.
_ORDER = ('E1', 'T1', 'E3', 'E2', 'E4', 'P1', 'T2')
# Default overview when no intent is recognised: the rule, why it fired, evidence level, status, source pointer
# and the stored action; the rule version is always shown in the citation. Quantities fill the rest (max 8).
_OVERVIEW = ('E1', 'T1', 'E3', 'E4', 'P1', 'T2')
# Intent -> fact ids (kept in canonical order). Several intents combine by union.
_INTENTS = (
    (('mengapa', 'kenapa', 'why', 'alasan', 'sebab', 'dasar'), ('E1', 'T1', 'E3')),
    (('bukti', 'evidence', 'sumber', 'source', 'coverage', 'cakupan', 'versi', 'version'),
     ('E3', 'E2', 'P1')),
    (('tindakan', 'saran', 'action', 'lakukan', 'recommended', 'sebaiknya', 'disarankan'), ('T1', 'T2')),
    (('kuantitas', 'quantity', 'jumlah', 'massa', 'berat', 'indikator', 'angka', 'pengukuran', 'ukur',
      'measurement', 'timbang', 'kg'), (_QUANTITIES,)),
    (('status', 'state', 'tinjauan', 'ditinjau'), ('E4',)),
    (('batas', 'batasan', 'limit', 'limitation', 'keterbatasan', 'simpulkan', 'konklusi', 'pasti'),
     ('E3', 'P1')),
)


def _tokens(question):
    return set(re.findall(r'[a-z]+', question.casefold()))


def _selected_ids(question):
    words = _tokens(question)
    chosen = set()
    for keywords, ids in _INTENTS:
        if words.intersection(keywords):
            chosen.update(ids)
    return chosen or set(_OVERVIEW)  # no recognised intent: show the structured overview


def _claim_for(fact):
    if fact.kind == 'text':
        text = fact.text[:MAX_QUOTE_CHARS]
        if not text.strip() or _CONTROL.search(text):
            return None  # never quote text the verifier would refuse
        return {'claim_type': 'stored_text_quote', 'fact_id': fact.fact_id, 'span': text}
    if fact.kind == 'pointer':
        return {'claim_type': 'target_pointer_statement', 'fact_id': fact.fact_id}
    if fact.kind == 'quantity':
        kind = 'quantity_statement' if fact.status in ('value', 'verified_zero') else 'not_available_statement'
        return {'claim_type': kind, 'fact_id': fact.fact_id}
    if fact.value is None:
        return {'claim_type': 'not_available_statement', 'fact_id': fact.fact_id}
    kind = {'state': 'state_statement', 'coverage': 'coverage_statement'}.get(fact.field)
    return {'claim_type': kind or 'rule_statement', 'fact_id': fact.fact_id}


class DeterministicBaselineProvider:
    name = NAME

    async def generate(self, request: ProviderRequest):
        wanted = _selected_ids(request.question)
        by_id = {fact.fact_id: fact for fact in request.facts}
        overview = wanted == set(_OVERVIEW)
        ordered = [by_id[fid] for fid in _ORDER if fid in wanted and fid in by_id]
        if overview or _QUANTITIES in wanted:
            ordered += [fact for fact in request.facts if fact.kind == 'quantity']
        claims = [claim for claim in map(_claim_for, ordered) if claim is not None][:MAX_CLAIMS]
        return {'snapshot_id': request.snapshot_id, 'claims': claims}
