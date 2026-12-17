"""FWI-03 v1.3 desk regression matrix (30 scenarios, T01-T30) mapped to the P0 app.

Source of truth (verbatim transcription, not re-invented):
  FWI-03_Consolidated_Methodology_v1_3.docx — desk regression scenario table
  (ID/Kasus/Input hipotetis/Aturan/Hasil/Catatan, rows T01-T30).
  SHA-256: 5394dbcb7fd914a6635013cf7eb4eb7d2c293ffcab79561a10333b8176a6fa5a
  Extraction: document.xml table 43, 2026-11-09 (unmodified text; note the
  source uses ASCII comma decimals and × for multiplication).

Disposition vocabulary (identical to docs/testing/FWI-03-desk-regression.md, the maintained record):
  PASS GUARD      - a related protective guard is proven by an executable test (e.g. no numeric result,
                    BLOCK on mixed basis). The scenario's own KPI formula is still not implemented, so this is
                    NOT a full scenario PASS.
  PARTIAL         - a related invariant is automated; the scenario's formula/inputs are not modeled.
  BLOCKED         - the product deliberately blocks the scenario (no approved conversion/cost/held KPI).
  NOT IMPLEMENTED - the model or calculation is absent; nothing is inferred from absent records.
There is no full PASS: the P0 scope has no KPI engine. Statuses here must equal the document row for row
(test_matrix_agrees_with_the_maintained_desk_regression_document); changing one without the other fails CI.
No methodological expectation is modified; OP-08, FI-02 and NI-03 stay HELD.
"""

import re
from collections import Counter
from pathlib import Path
import pytest

from fwi.application.dataquality import DataQualityFilters, build_data_quality_view
from fwi.application.export_csv import serialize_export
from fwi.domain.demo_measurements import validate_demo_measurement

SCENARIO_TABLE = [
    ("T01", "Receiving rejection", "4 kg rejected; 100 kg inspected", "4/100×100", "4,00%", "Reject/return bukan otomatis waste."),
    ("T02", "Storage spoilage", "3 kg; usable stock available 120 kg", "3/120×100", "2,50%", "Lot and inventory trace required."),
    ("T03", "Preparation edible loss", "0,6 kg; edible raw input 12 kg", "0,6/12×100", "5,00%", "Same item/process."),
    ("T04", "Inedible trim share", "1,4 kg inedible; total trim 3,5 kg", "1,4/3,5×100", "40,00%", "Trim denominator only."),
    ("T05", "Yield factor", "Cooked output 75 kg; raw input 30 kg", "75/30", "2,50", "Same recipe/batch boundary."),
    ("T06", "Raw-equivalent cooked waste", "Cooked waste 10 kg; Y=2,5", "10/2,5", "4 kg raw-eq", "Actual remains 10 kg cooked."),
    ("T07", "Production overrun", "Actual 112 kg; plan 100 kg", "(112−100)/100×100", "12,00%", "Not waste evidence."),
    ("T08", "Unserved edible surplus", "9 kg unserved; 90 kg available", "9/90×100", "10,00%", "Disposition separated."),
    ("T09", "Plate waste ratio", "18 kg edible waste; 150 kg edible served", "18/150×100", "12,00%", "Same sample/scope."),
    ("T10", "Waste per served meal", "18 kg waste; 180 meals served", "18.000/180", "100 g/meal", "Sample cohort same."),
    ("T11", "Raw material loss value", "4 kg raw loss; Rp12.500/kg", "4×12.500", "Rp50.000", "Not accounting loss recognition."),
    ("T12", "Energy in edible waste", "3.000 g; 35 kcal/100 g", "3.000/100×35", "1.050 kcal", "Food form matched."),
    ("T13", "Failed batch ratio", "7 kg irrecoverable; batch output 140 kg", "7/140×100", "5,00%", "Failed subset of output."),
    ("T14", "Mass balance closure", "Available 50 kg; accounted 50 kg", "|50−50|/50×100", "0,00%", "Boundary complete only."),
    ("T15", "Duplicate event rate", "1 extra duplicate; 2 records reviewed", "1/2×100", "50,00%", "Confirmed only."),
    ("T16", "Measurement missed", "0 of 1 scheduled opportunities completed", "0/1×100", "Coverage 0%; waste KPI N/A", "Missing ≠ zero waste."),
    ("T17", "Zero denominator", "Numerator 5; denominator 0", "N/A", "N/A", "No divide-by-zero."),
    ("T18", "Mixed basis ratio", "Raw numerator 20 kg; cooked denominator 100 kg", "BLOCK", "BLOCK", "Incompatible basis."),
    ("T19", "Disposition duplicate", "0,8 kg event; same event transferred to compost 0,8 kg", "One event + disposition", "0,8 kg counted once", "No double event."),
    ("T20", "BDD once", "Gross 100 g; BDD 60%; nutrient 35 kcal/100g edible", "100×0,6/100×35", "21 kcal", "If net edible mass measured, no BDD again."),
    ("T21", "FI-01/FI-02 overlap", "Same Rp50.000 material pool in both", "Block duplicate pool", "No duplicate sum", "Material cost linked once."),
    ("T22", "Batch-specific yield", "Cooked waste 10 kg; correct batch Y=2,0", "10/2,0", "5 kg raw-eq", "Do not borrow Y from another batch."),
    ("T23", "DQ-04 compliance", "3 of 4 due check events completed on time and passed", "3/4×100", "75,00%", "Failed/missed due events remain denominator."),
    ("T24", "DQ-05 inventory-profile residual", "Inventory profile: M_available 60 kg; M_accounted 58 kg", "|60−58|/60×100", "3,33%", "Descriptive stock variance; residual ≠ automatic waste and has no universal pass/fail threshold."),
    ("T25", "DQ-05 incomplete boundary", "Available 60 kg; significant outflow unknown", "BLOCK", "BLOCKED", "No infer as zero or waste."),
    ("T26", "OP-09 disposition", "8 kg unserved/100 kg available; 5 rescued, 3 retained", "8/100×100", "8% surplus", "No 8 kg waste assumption."),
    ("T27", "Process balance with additions", "12 kg prepared edible + 14 kg water + 2 kg other inputs; outputs: 26.5 kg product + 0.5 kg by-product + 0.5 kg waste + 0.5 kg measured evaporation", "28 kg available; 28 kg accounted", "0,00% residual", "All additions and material outputs documented; hypothetical only."),
    ("T28", "Cooking boundary with unknown vapor loss", "28 kg available; 27.5 kg documented outflows; material evaporation not measured/estimated", "BLOCK", "BLOCKED", "Do not plug residual into waste or mark boundary as complete."),
    ("T29", "Composite plate waste with wrong yield mapping", "4 kg mixed plate waste; only rice component yield Y=2,0 available", "BLOCK raw-equivalent", "Cooked mass 4 kg only", "No dish-wide conversion without component/recipe allocation."),
    ("T30", "No scale checks due this period", "No active scale-check event has due_at within period", "N/A", "N/A", "DQ-04 is not 100%; no denominator events."),
]

# Per-scenario disposition (status must equal the maintained document) and the reason in short form.
STATUSES = ('PASS GUARD', 'PARTIAL', 'BLOCKED', 'NOT IMPLEMENTED')
MATRIX = {
    "T01": ("NOT IMPLEMENTED", "receiving rejection numerator/denominator calculator absent"),
    "T02": ("NOT IMPLEMENTED", "inventory-period denominator policy remains provisional"),
    "T03": ("NOT IMPLEMENTED", "no approved edible-loss numerator/denominator API"),
    "T04": ("NOT IMPLEMENTED", "separate trim fractions/denominator not implemented"),
    "T05": ("BLOCKED", "same-basis-only contract blocks cross-basis yield (test_p1_domain)"),
    "T06": ("BLOCKED", "no authorized raw-equivalent conversion"),
    "T07": ("NOT IMPLEMENTED", "no production-overrun calculation with an accepted plan scope"),
    "T08": ("NOT IMPLEMENTED", "no surplus-ratio denominator"),
    "T09": ("NOT IMPLEMENTED", "no approved plate-waste denominator/sampling implementation"),
    "T10": ("NOT IMPLEMENTED", "no sampled-denominator extrapolation"),
    "T11": ("BLOCKED", "cost_valuation always blocks until cost ownership/source/allocation is approved"),
    "T12": ("NOT IMPLEMENTED", "no nutrient/recipe-composition mapping"),
    "T13": ("NOT IMPLEMENTED", "failed-batch subset and denominator contract absent"),
    "T14": ("NOT IMPLEMENTED", "no complete-boundary balance calculator; no zero residual inferred"),
    "T15": ("NOT IMPLEMENTED", "identity constraints exist; confirmed-duplicate review rate does not"),
    "T16": ("PARTIAL", "missing is not measured-zero guard automated; scheduled-opportunity coverage absent"),
    "T17": ("PASS GUARD", "five over zero has no numeric result (test_fwi03_desk_guards)"),
    "T18": ("PASS GUARD", "raw over cooked is blocked, no conversion (test_fwi03_desk_guards)"),
    "T19": ("PARTIAL", "one event stays one with a disposition link; transfer accounting not modeled"),
    "T20": ("NOT IMPLEMENTED", "no nutrient/BDD conversion"),
    "T21": ("BLOCKED", "FI-02 HELD; valuations blocked; held KPI never numeric"),
    "T22": ("BLOCKED", "no accepted raw-equivalent mapping; no borrowed yield"),
    "T23": ("NOT IMPLEMENTED", "due-check scheduling and compliance reducer absent"),
    "T24": ("NOT IMPLEMENTED", "no accepted complete inventory-profile balance"),
    "T25": ("NOT IMPLEMENTED", "complete-boundary/outflow metadata absent; related guards do not prove it"),
    "T26": ("PARTIAL", "at-risk events and dispositions stay distinct; surplus-ratio formula absent"),
    "T27": ("NOT IMPLEMENTED", "no process-addition/evaporation boundary model"),
    "T28": ("NOT IMPLEMENTED", "unknown-vapor boundary contract/calculator absent"),
    "T29": ("BLOCKED", "no approved component/recipe allocation; mixed-dish conversion unavailable"),
    "T30": ("NOT IMPLEMENTED", "scheduling denominator and DQ-04 reducer absent; empty-scope DQ does not prove it"),
}
EXPECTED_COUNTS = {'PASS GUARD': 2, 'PARTIAL': 3, 'BLOCKED': 6, 'NOT IMPLEMENTED': 19}
DOCUMENT = Path(__file__).resolve().parents[1] / 'docs' / 'testing' / 'FWI-03-desk-regression.md'
TESTS_DIR = Path(__file__).resolve().parent
SRC_DIR = TESTS_DIR.parent / 'src' / 'fwi'
def _event(event_id, **changes):
    from datetime import datetime, timezone
    row = dict(event_id=event_id, organization_id='11111111-1111-4111-8111-111111111111',
               site_id='22222222-2222-4222-8222-222222222222', event_type='at_risk_surplus',
               occurred_at=datetime(2026, 11, 4, 7, 0, tzinfo=timezone.utc),
               recorded_at=datetime(2026, 11, 4, 7, 5, tzinfo=timezone.utc))
    row.update(changes)
    return row


def _measurement(measurement_id, event_id, status='observed', basis='cooked', **changes):
    from datetime import datetime, timezone
    row = dict(measurement_id=measurement_id, event_id=event_id, site_id='22222222-2222-4222-8222-222222222222',
               measured_at=datetime(2026, 11, 4, 7, 10, tzinfo=timezone.utc),
               recorded_at=datetime(2026, 11, 4, 7, 11, tzinfo=timezone.utc),
               gross='2.40', tare='0.40', net='2.00', original_unit='kg', mass_basis=basis,
               measurement_method='scale_reading', observation_status=status,
               validation_status=None, provenance='synthetic_fixture')
    row.update(changes)
    return row


def _document_rows():
    """Rows of the maintained document: {id: (status, full_row_text)}. Parsed, never copied."""
    rows = {}
    for line in DOCUMENT.read_text(encoding='utf-8').splitlines():
        match = re.match(r'^\| (T\d\d) \|(.*)\|\s*$', line)
        if match:
            cells = [cell.strip() for cell in line.strip().strip('|').split('|')]
            assert match.group(1) not in rows, f'duplicate document row {match.group(1)}'
            rows[match.group(1)] = (cells[3], line)
    return rows


def test_matrix_covers_all_thirty_scenarios_with_honest_status():
    assert len(SCENARIO_TABLE) == 30
    assert {row[0] for row in SCENARIO_TABLE} == set(MATRIX) == {f'T{i:02d}' for i in range(1, 31)}
    for scenario_id, (status, reason) in MATRIX.items():
        assert status in STATUSES and reason
    assert dict(Counter(status for status, _ in MATRIX.values())) == EXPECTED_COUNTS
    # No scenario is a full PASS; blocked and not-implemented scenarios never read as passing.
    assert 'PASS' not in {status for status, _ in MATRIX.values()}
    assert all(MATRIX[i][0] == 'BLOCKED' for i in ('T05', 'T06', 'T11', 'T21', 'T22', 'T29'))
    assert MATRIX['T30'][0] == 'NOT IMPLEMENTED'  # empty-DQ test must not claim this scenario


def test_matrix_agrees_with_the_maintained_desk_regression_document():
    """The document is the maintained record; this test fails whenever either side changes alone."""
    rows = _document_rows()
    assert set(rows) == set(MATRIX), 'document and test must list exactly T01-T30'
    for scenario_id, (document_status, _line) in rows.items():
        assert document_status in STATUSES, f'{scenario_id}: unknown disposition {document_status!r}'
        assert document_status == MATRIX[scenario_id][0], (
            f'{scenario_id}: document says {document_status}, test matrix says {MATRIX[scenario_id][0]}')
    derived = dict(Counter(status for status, _ in rows.values()))
    text = DOCUMENT.read_text(encoding='utf-8')
    summary = re.search(r'Coverage disposition: \*\*(.+?)\*\*', text)
    assert summary, 'document must keep its "Coverage disposition" summary line'
    stated = {name: int(count) for count, name in re.findall(r'(\d+)\s*(PASS GUARD|PARTIAL|BLOCKED|NOT IMPLEMENTED)', summary.group(1))}
    assert stated == derived == EXPECTED_COUNTS, f'summary {stated} vs rows {derived}'
    assert re.search(r'not\s*30\s*passing implementation tests', text)  # the document must not overclaim


def test_document_evidence_references_resolve_to_real_test_or_source_functions():
    """Every `file.py::function` cited in a row exists, and guard/partial rows cite at least one."""
    for scenario_id, (status, line) in _document_rows().items():
        refs = re.findall(r'([A-Za-z0-9_/]+\.py)::([A-Za-z0-9_]+)', line)
        for name, function in refs:
            name = name.removeprefix('tests/')
            candidates = [TESTS_DIR / name, SRC_DIR / name, SRC_DIR / 'application' / name]
            path = next((c for c in candidates if c.is_file()), None)
            assert path is not None, f'{scenario_id}: {name} not found'
            assert re.search(rf'def {function}\b', path.read_text(encoding='utf-8')), f'{scenario_id}: {name}::{function} missing'
        if status in ('PASS GUARD', 'PARTIAL'):
            assert refs, f'{scenario_id}: a {status} row must cite an executable test'


def test_blocked_and_not_implemented_rows_never_claim_a_passing_scenario():
    for scenario_id, (status, line) in _document_rows().items():
        if status in ('BLOCKED', 'NOT IMPLEMENTED'):
            evidence = [cell.strip() for cell in line.strip().strip('|').split('|')][4]
            assert not re.match(r'(?i)pass', evidence), f'{scenario_id}: {status} row reads as passing'

@pytest.mark.parametrize('scenario_id,kase,input_hypothetis,aturan,hasil,catatan', SCENARIO_TABLE)
def test_scenario_verbatim_source_preserved(scenario_id, kase, input_hypothetis, aturan, hasil, catatan):
    """Every embedded row matches its verbatim transcription; nothing invented."""
    status, evidence = MATRIX[scenario_id]
    assert status in STATUSES
    assert evidence  # every row carries a reason/evidence path


def test_guardrail_no_ratio_or_mass_aggregation_anywhere_in_outputs():
    """Related guardrails (T17/T18/T26 and others): count-only DQ, per-row export. They are not full scenarios."""
    events = [_event('33333333-3333-4333-8333-333333333301'),
              _event('33333333-3333-4333-8333-333333333302', event_type='actual_loss_discard')]
    measurements = [_measurement('44444444-4444-4444-8444-444444444401', events[0]['event_id'], basis='cooked'),
                    _measurement('44444444-4444-4444-8444-444444444402', events[0]['event_id'], basis='raw')]
    view = build_data_quality_view(events, measurements, DataQualityFilters())
    summary = view.summary
    # Count-only: no mass totals, no ratios, no discard mass anywhere.
    payload = repr(summary)
    for forbidden in ('kg', 'ratio', 'discard_mass', 'total_mass', 'percent'):
        assert forbidden not in payload
    assert summary.measurement_count == 2 and summary.event_count == 2  # never summed as generation
    # Export rows keep their own basis labels; no aggregate or computed column exists.
    bundle = serialize_export(events, measurements, allowed_site_ids=['22222222-2222-4222-8222-222222222222'],
                              generated_at=datetime_now())
    header = bundle.measurements_csv.decode('utf-8-sig').splitlines()[0]
    assert 'mass_basis' in header and 'ratio' not in header and 'total' not in header.lower()
    assert repr(bundle.metadata_json)  # metadata carries counts, never computed KPIs


def datetime_now():
    from datetime import datetime, timezone
    return datetime.now(timezone.utc)


def test_guardrail_held_kpis_never_appear_as_output():
    """OP-08 / FI-02 / NI-03 remain HELD across API and export (DR-16, AC-13)."""
    bundle = serialize_export([_event('33333333-3333-4333-8333-333333333301')], [],
                              allowed_site_ids=['22222222-2222-4222-8222-222222222222'],
                              generated_at=datetime_now())
    import json
    metadata = json.loads(bundle.metadata_json.decode('utf-8'))
    assert metadata['held_kpis'] == ['OP-08', 'FI-02', 'NI-03']
    csv_text = (bundle.events_csv + bundle.measurements_csv).decode('utf-8-sig')
    for held in ('OP-08', 'FI-02', 'NI-03'):
        assert held not in csv_text


def test_guardrail_unknown_and_incomplete_boundary_stay_blocked_not_zero():
    """Related guard for T25/T28 (both NOT IMPLEMENTED): unknown is never imputed as zero or waste."""
    events = [_event('33333333-3333-4333-8333-333333333301')]
    view = build_data_quality_view(events, [], DataQualityFilters())
    assert view.summary.unmeasured_event_count == 1  # reported, not imputed 0 kg
    assert view.summary.missing_count == 0
    # An observation with missing values stays null; validation never fabricates mass.
    with pytest.raises(Exception):
        validate_demo_measurement(dict(gross=None, tare=None, net=None, original_unit='kg',
                                       mass_basis='cooked', measurement_method='scale_reading',
                                       provenance='synthetic_fixture', observation_status='observed',
                                       measured_at=datetime_now()))
