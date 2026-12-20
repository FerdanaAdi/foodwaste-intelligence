import type { Recommendation } from '@/backend/p1';
import { alertMessageFor } from '@/components/alerts/alertMessages';
import { ALERT_STATE, TARGET_TYPE } from '../lib/vocab';
import type { EventRow } from './events';

export interface RecRow {
  id: string; title: string; explanation: string;
  state: string; stateLabel: string; open: boolean;
  targetType: string; targetLabel: string; targetRef: string;
  recordedAt: string; ruleVersion: string; source: Recommendation;
}

export function buildRecRows(items: readonly Recommendation[]): RecRow[] {
  return [...items].sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at)).map(r => {
    const msg = alertMessageFor(r.rule_code);
    return {
      id: r.recommendation_id,
      title: msg?.label ?? 'Aturan tanpa penjelasan',
      explanation: msg?.explanation ?? 'Penjelasan aturan ini belum tersedia. Baca catatan sumber.',
      state: r.state, stateLabel: ALERT_STATE[r.state] ?? 'Status tidak dikenal', open: r.state === 'open',
      targetType: r.target_type, targetLabel: TARGET_TYPE[r.target_type] ?? 'Catatan',
      targetRef: r.target_ref, recordedAt: r.recorded_at, ruleVersion: r.rule_version, source: r,
    };
  });
}

/** Where a person goes to see the record a recommendation is about. */
export function recTargetHref(r: Pick<RecRow, 'targetType' | 'targetRef'>): string {
  if (r.targetType === 'waste_event') return `/riwayat/${r.targetRef}`;
  if (r.targetType === 'delivery' || r.targetType === 'meal_service') return '/operasional/distribusi';
  return '/rekomendasi';
}

export interface Task {
  id: string; kind: 'event' | 'recommendation'; title: string; reason: string; href: string; when: string;
}

/** Work queue: events lacking usable weight evidence, and open recommendations. Most recent first. */
export function buildTasks(events: readonly EventRow[], recs: readonly RecRow[]): Task[] {
  const byId = new Map(events.map(e => [e.id, e]));
  const fromEvents: Task[] = events.filter(e => e.attention !== 'ok' && e.attention !== 'unknown').map(e => ({
    id: `event:${e.id}`, kind: 'event', title: `${e.typeLabel}, ${e.stageLabel.toLowerCase()}`,
    reason: e.attention === 'no_measurement' ? 'Belum ada pengukuran' : e.attention === 'no_weight' ? 'Pengukuran tanpa angka berat' : 'Baru ada perkiraan berat',
    href: `/riwayat/${e.id}`, when: e.occurredAt,
  }));
  const fromRecs: Task[] = recs.filter(r => r.open).map(r => ({
    id: `rec:${r.id}`, kind: 'recommendation', title: r.title, reason: recAbout(r, byId),
    href: `/rekomendasi?pilih=${r.id}`, when: r.recordedAt,
  }));
  return [...fromRecs, ...fromEvents].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
}

/** Names the record a recommendation is about, so two recommendations with the same rule can be told apart. */
export function recAbout(r: RecRow, byId: Map<string, EventRow>): string {
  const e = r.targetType === 'waste_event' ? byId.get(r.targetRef) : undefined;
  return e ? `Tentang ${e.typeLabel.toLowerCase()}, ${e.stageLabel.toLowerCase()}` : `Tentang ${r.targetLabel.toLowerCase()} yang perlu ditinjau`;
}
