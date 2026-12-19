import { describe, expect, it } from 'vitest';
import type { BackendEvent } from '@/backend/contract';
import type { DataQualityLive } from '@/backend/client';
import type { Recommendation } from '@/backend/p1';
import { equalDecimal, isDecimalText, subtractDecimal } from '@/product/lib/decimal';
import { formatDate, formatDateTime, formatKg, shortRef } from '@/product/lib/format';
import { EVENT_TYPE, MASS_BASIS, OBSERVATION, OBSERVATION_HINT, stageLabel } from '@/product/lib/vocab';
import { attentionOf, buildEventRows, newestFirst } from '@/product/adapters/events';
import { buildRecRows, buildTasks, recTargetHref } from '@/product/adapters/recommendations';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ev = (n: number, at: string, extra: Partial<BackendEvent> = {}): BackendEvent => ({
  event_id: ID(n), organization_id: ID(900), site_id: ID(901), event_type: 'at_risk_surplus', occurred_at: at, recorded_at: at, ...extra });

describe('exact decimal text', () => {
  it('subtracts without binary floating point', () => {
    expect(subtractDecimal('0.3', '0.1')).toBe('0.2');          // 0.3 - 0.1 !== 0.2 in floats
    expect(subtractDecimal('2.40', '0.40')).toBe('2.00');
    expect(subtractDecimal('1', '0.001')).toBe('0.999');
    expect(subtractDecimal('0.1', '0.3')).toBe('-0.2');
  });
  it('compares by value, not by spelling', () => {
    expect(equalDecimal('2.0', '2.00')).toBe(true);
    expect(equalDecimal('2.01', '2.1')).toBe(false);
  });
  it('rejects non-plain decimals', () => {
    for (const bad of ['', '1,5', '-1', '1e3', ' 1', 'NaN', '1.']) expect(isDecimalText(bad)).toBe(false);
    expect(subtractDecimal('x', '1')).toBeNull();
    expect(equalDecimal('1', 'x')).toBeNull();
  });
});

describe('display formatting never converts or rounds', () => {
  it('keeps the recorded wall clock and offset', () => {
    expect(formatDateTime('2026-11-07T12:00:00+08:00')).toBe('7 Nov 2026, 12.00 (UTC+08:00)');
    expect(formatDateTime('2026-11-07T23:30:00-05:00')).toBe('7 Nov 2026, 23.30 (UTC-05:00)');
    expect(formatDateTime('2026-11-07T00:05:00Z')).toBe('7 Nov 2026, 00.05 (UTC)');
  });
  it('shows an explicit non-value for missing data instead of a default', () => {
    expect(formatDate(null)).toBe('Belum dicatat');
    expect(formatDateTime(undefined)).toBe('Belum dicatat');
    expect(formatKg(null)).toBe('—');
  });
  it('shows mass digits as recorded, with a decimal comma', () => {
    expect(formatKg('2.00')).toBe('2,00 kg');
    expect(formatKg('0')).toBe('0 kg');
    expect(formatKg('0.10')).toBe('0,10 kg');
    expect(formatKg('+95.00')).toBe('95,00 kg');
  });
  it('shortRef is display-only', () => { expect(shortRef(ID(7))).toBe('00000000'); });
});

describe('vocabulary keeps the three "no number" states distinct from a measured zero', () => {
  it('uses different words and hints', () => {
    const words = [OBSERVATION.measured_zero, OBSERVATION.not_measured, OBSERVATION.missing];
    expect(new Set(words).size).toBe(3);
    expect(OBSERVATION_HINT.missing).toMatch(/bukan 0 kg/);
    expect(OBSERVATION_HINT.not_measured).toMatch(/bukan 0 kg/);
    expect(OBSERVATION_HINT.measured_zero).toMatch(/benar-benar 0 kg/);
  });
  it('keeps every mass basis distinct and unknown codes verbatim', () => {
    expect(new Set(Object.values(MASS_BASIS)).size).toBe(Object.keys(MASS_BASIS).length);
    expect(EVENT_TYPE.at_risk_surplus).not.toBe(EVENT_TYPE.actual_loss_discard);
    expect(stageLabel('custom_stage')).toBe('custom_stage');
    expect(stageLabel(null)).toBe('Belum dicatat');
  });
});

describe('attention classification', () => {
  it.each([
    [0, [], 'no_measurement'],
    [2, ['missing', 'not_measured'], 'no_weight'],
    [1, ['estimated'], 'estimate_only'],
    [1, ['observed'], 'ok'],
    [1, ['measured_zero'], 'ok'],                  // a measured zero is a real, complete result
    [3, ['missing', 'observed'], 'ok'],
    [null, [], 'unknown'],
  ] as const)('count=%s statuses=%j -> %s', (count, statuses, expected) => {
    expect(attentionOf(count as number | null, statuses as unknown as string[])).toBe(expected);
  });
});

const dq = (records: DataQualityLive['records']): DataQualityLive => ({
  summary: { event_count: records.length, measurement_count: 0, observation_counts: {}, validation_counts: {}, missing_count: 0, needs_attention_count: 0, unmeasured_event_count: 0, estimated_count: 0 },
  records });

describe('event rows', () => {
  it('orders by instant across offsets and keeps one row per event', () => {
    const rows = buildEventRows([ev(1, '2026-11-07T12:00:00+08:00'), ev(2, '2026-11-07T12:00:00+00:00'), ev(3, '2026-11-07T10:00:00+08:00')], null);
    expect(rows.map(r => r.id)).toEqual([ID(2), ID(1), ID(3)]);   // 12:00Z is later than 12:00+08:00 (=04:00Z)
    expect(new Set(rows.map(r => r.id)).size).toBe(3);
    expect(rows.every(r => r.attention === 'unknown')).toBe(true);   // no quality data: never guessed as ok or zero
  });
  it('joins quality records without summing anything', () => {
    const rows = buildEventRows([ev(1, '2026-11-07T12:00:00+08:00')], dq([{ event_id: ID(1), event_type: 'at_risk_surplus', occurred_at: null, measurement_ids: [ID(11), ID(12)], observation_statuses: ['observed', 'observed'] }]));
    expect(rows[0]).toMatchObject({ measurementCount: 2, attention: 'ok' });
  });
  it('lists measurements newest first and keeps all of them', () => {
    const m = (n: number, at: string) => ({ measurement_id: ID(n), measured_at: at, recorded_at: at } as never);
    expect(newestFirst([m(1, '2026-11-07T10:00:00+08:00'), m(2, '2026-11-07T12:00:00+08:00')]).map((x: { measurement_id: string }) => x.measurement_id)).toEqual([ID(2), ID(1)]);
  });
});

const rec = (n: number, state: string, target = 'waste_event', rule = 'event_coverage_insufficient'): Recommendation => ({
  recommendation_id: ID(n), organization_id: ID(900), site_id: ID(901), rule_code: rule, rule_version: 'v0', target_type: target, target_ref: ID(1),
  detected_issue: 'no measurement recorded', coverage: 'partial', recommended_action: 'review', state, ack_reason: null, ack_actor: null, ack_at: null, recorded_at: `2026-11-0${n}T10:00:00+08:00` });

describe('recommendations and tasks', () => {
  it('maps known rules to plain Indonesian and unknown rules honestly', () => {
    const rows = buildRecRows([rec(1, 'open'), rec(2, 'open', 'delivery', 'something_new')]);
    expect(rows.find(r => r.id === ID(1))!.title).toBe('Cakupan pengukuran kejadian belum cukup');
    expect(rows.find(r => r.id === ID(2))!.title).toBe('Aturan tanpa penjelasan');
  });
  it('links to the record a recommendation is about', () => {
    expect(recTargetHref({ targetType: 'waste_event', targetRef: ID(1) })).toBe(`/riwayat/${ID(1)}`);
    expect(recTargetHref({ targetType: 'delivery', targetRef: ID(2) })).toBe('/operasional/distribusi');
  });
  it('queues events without weight and open recommendations only', () => {
    const rows = buildEventRows([ev(1, '2026-11-07T12:00:00+08:00'), ev(2, '2026-11-06T12:00:00+08:00')], dq([
      { event_id: ID(1), event_type: 'at_risk_surplus', occurred_at: null, measurement_ids: [], observation_statuses: [] },
      { event_id: ID(2), event_type: 'at_risk_surplus', occurred_at: null, measurement_ids: [ID(5)], observation_statuses: ['measured_zero'] }]));
    const tasks = buildTasks(rows, buildRecRows([rec(3, 'open'), rec(4, 'acknowledged')]));
    expect(tasks.map(t => t.id).sort()).toEqual([`event:${ID(1)}`, `rec:${ID(3)}`].sort());   // measured zero is complete; acknowledged is not a task
    expect(tasks.find(t => t.id === `event:${ID(1)}`)!.reason).toMatch(/Belum ada pengukuran/);
  });
});
