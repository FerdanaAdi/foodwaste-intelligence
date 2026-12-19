import type { BackendEvent, BackendMeasurement } from '@/backend/contract';
import type { DataQualityLive } from '@/backend/client';
import { compareEventInstants } from '@/components/workspace/eventOrdering';
import { EVENT_TYPE, stageLabel } from '../lib/vocab';

/** How much usable weight evidence an event has. Never a mass, never zero-by-default. */
export type Attention = 'ok' | 'no_measurement' | 'no_weight' | 'estimate_only' | 'unknown';

export const ATTENTION_LABEL: Record<Attention, string> = {
  ok: 'Ada hasil timbang',
  no_measurement: 'Belum ditimbang',
  no_weight: 'Tanpa angka berat',
  estimate_only: 'Hanya perkiraan',
  unknown: 'Belum diketahui',
};
export const ATTENTION_WHY: Record<Attention, string> = {
  ok: 'Sedikitnya satu pengukuran berisi hasil timbang.',
  no_measurement: 'Kejadian ini belum punya pengukuran sama sekali. Ini bukan 0 kg.',
  no_weight: 'Pengukuran ada, tetapi belum ada angka berat (belum dicatat atau tidak ditimbang). Ini bukan 0 kg.',
  estimate_only: 'Hanya ada perkiraan berat, belum ada hasil timbang.',
  unknown: 'Ringkasan pengukuran belum tersedia untuk kejadian ini.',
};

export function attentionOf(count: number | null, statuses: readonly string[]): Attention {
  if (count === null) return 'unknown';
  if (count === 0) return 'no_measurement';
  if (statuses.includes('observed') || statuses.includes('measured_zero')) return 'ok';
  if (statuses.includes('estimated')) return 'estimate_only';
  return 'no_weight';
}

export interface EventRow {
  id: string; type: string; typeLabel: string;
  occurredAt: string; operationDate: string | null;
  stage: string | null; stageLabel: string; processStep: string | null;
  measurementCount: number | null; statuses: string[];
  attention: Attention;
}

/** Join ledger rows with the data-quality drill-down (one request, no per-event fetch). Newest first. */
export function buildEventRows(events: readonly BackendEvent[], quality: DataQualityLive | null): EventRow[] {
  const byId = new Map((quality?.records ?? []).map(r => [r.event_id, r]));
  return [...events].sort((a, b) => compareEventInstants(b, a)).map(e => {
    const q = byId.get(e.event_id);
    const count = q ? q.measurement_ids.length : null;
    const statuses = q ? q.observation_statuses : [];
    return {
      id: e.event_id, type: e.event_type, typeLabel: EVENT_TYPE[e.event_type] ?? e.event_type,
      occurredAt: e.occurred_at, operationDate: e.operation_date ?? null,
      stage: e.stage_code ?? null, stageLabel: stageLabel(e.stage_code), processStep: e.process_step ?? null,
      measurementCount: count, statuses, attention: attentionOf(count, statuses),
    };
  });
}

/** Measurements newest first for a single event. Observations stay separate; nothing is summed. */
export function newestFirst(measurements: readonly BackendMeasurement[]): BackendMeasurement[] {
  return [...measurements].sort((a, b) => Date.parse(b.measured_at) - Date.parse(a.measured_at) || b.recorded_at.localeCompare(a.recorded_at));
}
