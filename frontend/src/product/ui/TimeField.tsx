import { useEffect, useRef, useState } from 'react';
import { Button } from './primitives';

/** Indonesian time zones. The backend requires an explicit offset; the person picks the zone of the place the event happened. */
export const ZONES = [
  { value: '+07:00', label: 'WIB (UTC+07:00)' },
  { value: '+08:00', label: 'WITA (UTC+08:00)' },
  { value: '+09:00', label: 'WIT (UTC+09:00)' },
] as const;

function browserZone(): string {
  const minutes = -new Date().getTimezoneOffset();
  return ZONES.find(z => { const [h] = z.value.slice(1).split(':'); return (Number(h) * 60) === minutes; })?.value ?? '+08:00';
}
const pad = (n: number) => String(n).padStart(2, '0');
const PARSE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?([+-]\d{2}:\d{2})$/;

/** Date + time + zone, emitted as "YYYY-MM-DDTHH:MM:00±HH:MM" or "" until complete. */
export function TimeField({ id, label, value, onChange, error }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const parsed = PARSE.exec(value);
  const [date, setDate] = useState(parsed?.[1] ?? '');
  const [time, setTime] = useState(parsed?.[2] ?? '');
  const [zone, setZone] = useState(parsed?.[3] ?? browserZone());
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) { const m = PARSE.exec(value); setDate(m?.[1] ?? ''); setTime(m?.[2] ?? ''); if (m) setZone(m[3]); last.current = value; }
  }, [value]);
  const emit = (d: string, t: string, z: string) => { const v = d && t ? `${d}T${t}:00${z}` : ''; last.current = v; onChange(v); };
  const now = () => {
    const d = new Date();
    const nd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, nt = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const z = browserZone(); setDate(nd); setTime(nt); setZone(z); emit(nd, nt, z);
  };
  const described = [`${id}-hint`, error ? `${id}-err` : ''].filter(Boolean).join(' ');
  return <fieldset className="min-w-0 border-0 p-0" aria-describedby={described}>
    <legend className="mb-1 p-0 text-[13px] font-medium">{label}</legend>
    <div className="grid grid-cols-[1fr_7rem] gap-2 sm:grid-cols-[1fr_8rem_1fr]">
      <input id={`${id}-d`} type="date" aria-label={`${label}, tanggal`} aria-invalid={error ? true : undefined} value={date} onChange={e => { setDate(e.target.value); emit(e.target.value, time, zone); }} />
      <input id={`${id}-t`} type="time" aria-label={`${label}, jam`} aria-invalid={error ? true : undefined} value={time} onChange={e => { setTime(e.target.value); emit(date, e.target.value, zone); }} />
      <select id={`${id}-z`} aria-label={`${label}, zona waktu`} className="col-span-2 sm:col-span-1" value={zone} onChange={e => { setZone(e.target.value); emit(date, time, e.target.value); }}>
        {ZONES.map(z => <option key={z.value} value={z.value}>{z.label}</option>)}
      </select>
    </div>
    <p id={`${id}-hint`} className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-fx-ink3">Zona waktu tempat kejadian dicatat. <Button variant="ghost" className="px-2 text-[13px] sm:!min-h-8" onClick={now}>Isi dengan waktu sekarang</Button></p>
    {error && <p id={`${id}-err`} className="mt-1 text-[13px] font-medium text-fx-danger">{error}</p>}
  </fieldset>;
}
