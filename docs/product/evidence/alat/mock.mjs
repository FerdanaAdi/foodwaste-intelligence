// Synthetic in-browser API for visual review ONLY (never part of the product). Mirrors the seeded demo scenario:
// 4 events (one remeasured, one measured zero, one not measured, one with no measurement), 1 delivery 100.00/95.00, 3 recommendations.
export const SITE = '22222222-2222-4222-8222-222222222222';
export const ORG = '11111111-1111-4111-8111-111111111111';
const PRINCIPAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', CONTEXT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const IDS = { remeasured: id(1), zero: id(2), notMeasured: id(3), none: id(4), delivery: id(40) };
const ev = (eid, at, type, stage, step) => ({ event_id: eid, organization_id: ORG, site_id: SITE, event_type: type, stage_code: stage, process_step: step, operation_date: '2026-11-07', occurred_at: at, recorded_at: at });
const events = [
  ev(IDS.none, '2026-11-07T14:30:00+08:00', 'at_risk_surplus', 'serving', 'service_end'),
  ev(IDS.notMeasured, '2026-11-07T13:40:00+08:00', 'at_risk_surplus', 'preparation', 'batch_completion'),
  ev(IDS.zero, '2026-11-07T12:50:00+08:00', 'actual_loss_discard', 'serving', 'plate_return'),
  ev(IDS.remeasured, '2026-11-07T12:00:00+08:00', 'at_risk_surplus', 'cooking', 'batch_completion'),
];
const m = (n, eid, o) => ({ measurement_id: id(n), event_id: eid, gross: null, tare: null, net: null, original_unit: 'kg', mass_basis: 'as_served', observation_status: 'observed',
  provenance: 'Catatan petugas dapur', measurement_method: 'Timbangan digital', measured_at: '2026-11-07T12:05:00+08:00', recorded_at: '2026-11-07T12:06:00+08:00', ...o });
const measurements = {
  [IDS.remeasured]: [m(11, IDS.remeasured, { gross: '2.40', tare: '0.40', net: '2.00', instrument_ref: 'SCALE-SYN-01' }),
    m(12, IDS.remeasured, { gross: '2.30', tare: '0.40', net: '1.90', measured_at: '2026-11-07T12:30:00+08:00', recorded_at: '2026-11-07T12:31:00+08:00' })],
  [IDS.zero]: [m(13, IDS.zero, { gross: '0.40', tare: '0.40', net: '0', observation_status: 'measured_zero', measured_at: '2026-11-07T12:55:00+08:00' })],
  [IDS.notMeasured]: [m(14, IDS.notMeasured, { observation_status: 'not_measured', mass_basis: 'raw', measured_at: '2026-11-07T13:45:00+08:00' })],
  [IDS.none]: [],
};
const rec = (n, rule, type, ref, issue, action, cov, at) => ({ recommendation_id: id(n), organization_id: ORG, site_id: SITE, rule_code: rule, rule_version: 'p2-rules-provisional-v0', target_type: type, target_ref: ref,
  detected_issue: issue, coverage: cov, recommended_action: action, state: 'open', ack_reason: null, ack_actor: null, ack_at: null, recorded_at: at });
export const recs = [
  rec(51, 'event_coverage_insufficient', 'waste_event', IDS.none, 'no measurement recorded; coverage insufficient for analysis', 'review the linked record with the site team; FWI never applies an automatic change', 'partial', '2026-11-07T15:00:03+08:00'),
  rec(52, 'event_coverage_insufficient', 'waste_event', IDS.notMeasured, 'only missing/not_measured observations recorded; coverage insufficient for analysis', 'review the linked record with the site team; FWI never applies an automatic change', 'partial', '2026-11-07T15:00:02+08:00'),
  rec(53, 'delivery_reconciliation_review', 'delivery', IDS.delivery, 'dispatched and received quantities differ; the difference needs review (not an automatic waste event)', 'review the linked record with the site team; FWI never applies an automatic change', 'complete', '2026-11-07T15:00:01+08:00'),
];
const counts = { observed: 2, measured_zero: 1, estimated: 0, not_measured: 1, missing: 0 };
const quality = { summary: { event_count: 4, measurement_count: 4, observation_counts: counts, validation_counts: {}, missing_count: 0, needs_attention_count: 2, unmeasured_event_count: 1, estimated_count: 0 },
  records: events.map(e => ({ event_id: e.event_id, event_type: e.event_type, occurred_at: e.occurred_at, measurement_ids: (measurements[e.event_id] ?? []).map(x => x.measurement_id), observation_statuses: (measurements[e.event_id] ?? []).map(x => x.observation_status) })) };
const trends = { site_id: SITE, date_from: '2026-10-08', date_to: '2026-11-07', calculation_version: 'p1-trends-v0', note: 'descriptive',
  event_counts: { at_risk_surplus: 3, actual_loss_discard: 1 },
  mass_reporting: { status: 'unresolved_selection', reason: 'repeated measurement exists', reportable_mass: null },
  per_basis: [
    { mass_basis: 'as_served', event_count: 2, measurement_count: 3, observed_measurement_count: 2, measured_zero_count: 1, estimated_measurement_count: 0, missing_count: 0, not_measured_count: 0,
      aggregation: { status: 'policy_unresolved', reason: 'OD-P1-02 OPEN', eligible_mass: null, eligible_event_count: 0, raw_observed_mass: '3.90', raw_observation_count: 1, unresolved_event_count: 2 } },
    { mass_basis: 'raw', event_count: 1, measurement_count: 1, observed_measurement_count: 0, measured_zero_count: 0, estimated_measurement_count: 0, missing_count: 0, not_measured_count: 1,
      aggregation: { status: 'incomplete_observation', reason: 'incomplete', eligible_mass: null, eligible_event_count: 0, raw_observed_mass: null, raw_observation_count: 0, unresolved_event_count: 1 } }],
  completeness: { measurements_total: 4, events_total: 4, events_with_measurement: 3, events_without_measurement: 1 },
  delivery_residuals: [{ delivery_id: IDS.delivery, dispatch_quantity: '100.00', received_quantity: '95.00', difference: '5.00', reconciliation_status: 'review_needed' }],
  mixed_basis_ratio: { status: 'blocked', reason: 'not authorized' } };

export const session = { principal_id: PRINCIPAL, auth_context_id: CONTEXT, csrf_token: 'a'.repeat(64),
  sites: [{ site_id: SITE, permissions: ['event.create', 'event.read', 'measurement.create', 'measurement.read', 'alert.read', 'alert.ack', 'receipt.create', 'receipt.read', 'delivery.create', 'delivery.read', 'trends.read', 'kpi.read', 'membership.manage'] }] };

export function createApi({ authenticated = true, empty = false } = {}) {
  const st = { authenticated, writes: [] };
  const hdr = { 'content-type': 'application/json', 'x-fwi-principal': PRINCIPAL, 'x-fwi-auth-context': CONTEXT, 'cache-control': 'no-store' };
  const reply = (status, body) => ({ status, headers: hdr, body: JSON.stringify(body) });
  function handle(method, url, postData) {
    const body = postData ? JSON.parse(postData) : {};
    const u = new URL(url); const p = u.pathname; const q = u.searchParams;
    if (p === '/auth/session') return st.authenticated ? reply(200, session) : reply(401, { detail: 'authentication required' });
    if (p === '/auth/preauth') return reply(200, { csrf_token: 'b'.repeat(64) });
    if (p === '/auth/login') { st.authenticated = true; return reply(200, {}); }
    if (p === '/auth/logout') { st.authenticated = false; return reply(200, {}); }
    if (p === '/auth/intents') return method === 'POST' ? reply(201, { intent_id: id(777), state: 'registered' }) : reply(200, []);
    if (!st.authenticated) return reply(401, { detail: 'authentication required' });
    const list = empty ? [] : events;
    if (p === '/demo/v0.1/events' && method === 'GET') {
      let rows = list.filter(e => (!q.get('event_type') || e.event_type === q.get('event_type')) && (!q.get('stage_code') || e.stage_code === q.get('stage_code')));
      return reply(200, { events: rows, total: rows.length, page: 1, page_size: 20 });
    }
    if (p === '/demo/v0.1/events' && method === 'POST') { st.writes.push(p); return reply(201, { ...body, event_id: id(99), recorded_at: body.occurred_at }); }
    if (p === '/demo/v0.1/data-quality') return reply(200, empty ? { summary: { ...quality.summary, event_count: 0, measurement_count: 0, unmeasured_event_count: 0, needs_attention_count: 0, observation_counts: {} }, records: [] } : quality);
    let mm = /^\/demo\/v0\.1\/events\/([^/]+)(\/measurements)?$/.exec(p);
    if (mm) { const e = events.find(x => x.event_id === mm[1]); if (!e) return reply(404, { detail: 'not found' });
      if (mm[2] && method === 'POST') { st.writes.push(p); return reply(201, { ...body, measurement_id: id(60), event_id: e.event_id, recorded_at: body.measured_at }); }
      return reply(200, mm[2] ? measurements[e.event_id] : e); }
    if (p === '/p2/v0.1/recommendations') return reply(200, empty ? [] : recs);
    if (p === '/p2/v0.1/recommendations/rules') return reply(200, []);
    mm = /^\/p2\/v0\.1\/recommendations\/([^/]+)\/grounded-context$/.exec(p);
    if (mm) { const r = recs.find(x => x.recommendation_id === mm[1]);
      return reply(200, { status: 'grounded_context_only', reason: null, target_reference: { target_type: r.target_type, target_ref: r.target_ref, dereferenced: false },
        inference: { status: 'provider_not_configured', generated_answer: null }, limitations: ['Synthetic limitation.'],
        evidence: [{ citation: { type: 'p2_recommendation', id: r.recommendation_id, rule_version: r.rule_version }, stored_text_is_data: true,
          fields: { recommendation_id: r.recommendation_id, site_id: SITE, rule_code: r.rule_code, rule_version: r.rule_version, detected_issue: r.detected_issue, coverage: r.coverage, recommended_action: r.recommended_action, target_type: r.target_type, target_ref: r.target_ref, recorded_at: r.recorded_at, state: r.state } }] }); }
    if (p === '/p1/v0.1/trends') return reply(200, trends);
    if (p === '/p1/v0.1/receipts') return reply(200, []);
    if (p === '/p1/v0.1/kpi') return reply(200, []);
    if (p === '/demo/v0.1/master/namespaces' || p === '/demo/v0.1/master/references') return reply(200, []);
    return reply(404, { detail: 'not found' });
  }
  return { st, handle };
}
