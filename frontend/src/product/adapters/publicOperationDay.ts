import raw from '../../data/sppg_gunung_kelua_2026-12-03.public.json?raw';
/** Byte-identical public fixture mirror; test enforces equality. Public context only: never a site mapping, delivery, measurement or seed. */
export type PublicFact = { id: string; scope: string; value: unknown; unit: string;
  denominator: {value: unknown; unit: string | null; meaning: string};
  provenance: {source_id: string; url: string; date: string | null; date_kind: string; source_date: unknown; location: string; status: 'TERUJI' | 'DIKLAIM' | 'ASUMSI'; status_meaning: string}; note: string };
export const publicOperationDay = JSON.parse(raw) as {requested_operation_date: string; site_label: string; facts: PublicFact[]};
export const dayFacts = publicOperationDay.facts.filter(f => f.scope === 'gunung_kelua_day');
export const externalFacts = publicOperationDay.facts.filter(f => f.scope !== 'gunung_kelua_day');
export function factText(f: PublicFact): string {
  if (f.value === null) return 'Belum tersedia';
  if (typeof f.value === 'object') {
    const t = f.value as {local_time?: string; utc_offset?: string};
    return t.local_time ? t.local_time + ' WITA (UTC' + t.utc_offset + ')' : JSON.stringify(f.value);
  }
  return typeof f.value === 'number' ? f.value.toLocaleString('id-ID') : String(f.value);
}
