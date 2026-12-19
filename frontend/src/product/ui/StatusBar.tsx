import { OBSERVATION } from '../lib/vocab';

const ORDER = ['observed', 'measured_zero', 'estimated', 'not_measured', 'missing'] as const;
const FILL: Record<(typeof ORDER)[number], string> = {
  observed: 'bg-fx-accent', measured_zero: 'bg-[#6aa690]', estimated: 'bg-fx-warn-line',
  not_measured: 'bg-fx-line2', missing: 'bg-fx-danger-line',
};

/** Composition of measurement statuses. Counts come from the server; the legend repeats every number as text. */
export function StatusBar({ counts }: { counts: Record<string, number> }) {
  const total = ORDER.reduce((n, k) => n + (counts[k] ?? 0), 0);
  const summary = ORDER.map(k => `${OBSERVATION[k]} ${counts[k] ?? 0}`).join(', ');
  if (total === 0) return <p className="text-[13px] text-fx-ink3">Belum ada pengukuran yang tercatat.</p>;
  return <div>
    <div role="img" aria-label={`Komposisi status pengukuran: ${summary}`} className="flex h-2.5 overflow-hidden rounded-full bg-fx-sunken">
      {ORDER.filter(k => (counts[k] ?? 0) > 0).map(k => <span key={k} className={FILL[k]} style={{ width: `${((counts[k] ?? 0) / total) * 100}%` }} />)}
    </div>
    <ul className="mt-3 space-y-1.5 text-[13px]">
      {ORDER.map(k => <li key={k} className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2"><span aria-hidden className={`size-2.5 rounded-sm ${FILL[k]}`} />{OBSERVATION[k]}</span>
        <span className="num font-medium">{counts[k] ?? 0}</span>
      </li>)}
    </ul>
  </div>;
}
