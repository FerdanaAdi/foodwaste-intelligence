import { useEffect, useState } from 'react';
import { authSnapshot } from '@/backend/auth';
import { readReceiptLots, readReceipts, type Lot, type Receipt } from '@/backend/p1';
import { MASS_BASIS } from '../lib/vocab';
import { formatKg } from '../lib/format';

/** Choose a stock lot from the site's own receipts instead of pasting an ID. GET only; the server re-checks site scope on submit. */
export function LotPicker({ id, label, value, onChange, disabled }: { id: string; label: string; value: string; onChange: (lotId: string) => void; disabled?: boolean }) {
  const site = authSnapshot().site;
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [receiptId, setReceiptId] = useState('');
  const [lots, setLots] = useState<Lot[] | null>(null);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState(false);   // nothing is requested until the person opens the picker

  useEffect(() => {
    if (!opened) return;
    const c = new AbortController();
    readReceipts(site, c.signal).then(r => { if (!c.signal.aborted) setReceipts(r); }, () => { if (!c.signal.aborted) setError('Daftar penerimaan belum dapat dimuat.'); });
    return () => c.abort();
  }, [site, opened]);
  useEffect(() => {
    if (!receiptId) { setLots(null); return; }
    const c = new AbortController();
    setLots(null);
    readReceiptLots(receiptId, c.signal).then(l => { if (!c.signal.aborted) setLots(l); }, () => { if (!c.signal.aborted) setError('Lot pada penerimaan ini belum dapat dimuat.'); });
    return () => c.abort();
  }, [receiptId]);

  const chosen = lots?.find(l => l.lot_id === value);
  return <details className="min-w-0 rounded-[3px] border border-fx-line bg-fx-surface px-3 py-2" onToggle={e => { if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true); }}>
    <summary className="min-h-11 py-1 text-[13px] font-medium lg:min-h-9">{label} <span className="font-normal text-fx-ink3">(opsional)</span>{value && <span className="ml-2 text-[13px] font-normal text-fx-accent">terpilih</span>}</summary>
    <fieldset className="mt-2 min-w-0 space-y-2 border-0 p-0" disabled={disabled}>
    {error && <p role="status" className="text-[13px] text-fx-danger">{error}</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      <div>
        <label htmlFor={`${id}-r`} className="sr-only">Penerimaan</label>
        <select id={`${id}-r`} value={receiptId} onChange={e => { setReceiptId(e.target.value); onChange(''); }}>
          <option value="">{receipts === null ? 'Memuat penerimaan…' : receipts.length ? 'Pilih penerimaan' : 'Belum ada penerimaan'}</option>
          {(receipts ?? []).map(r => <option key={r.receipt_id} value={r.receipt_id}>{r.source_ref}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-l`} className="sr-only">Lot</label>
        <select id={`${id}-l`} value={value} disabled={!receiptId || lots === null} onChange={e => onChange(e.target.value)}>
          <option value="">{!receiptId ? 'Pilih penerimaan dahulu' : lots === null ? 'Memuat lot…' : lots.length ? 'Pilih lot' : 'Penerimaan ini belum punya lot'}</option>
          {(lots ?? []).map(l => <option key={l.lot_id} value={l.lot_id}>{l.lot_ref}, {l.item_code}</option>)}
        </select>
      </div>
    </div>
    {chosen && <p className="num text-[13px] text-fx-ink3">Lot dipilih: {chosen.lot_ref}, {formatKg(chosen.quantity)}, {MASS_BASIS[chosen.mass_basis as keyof typeof MASS_BASIS] ?? chosen.mass_basis}. Server memeriksa ulang izin saat disimpan.</p>}
    {value && !chosen && <p className="text-[13px] text-fx-ink3">Lot dari tautan terlampir. Pilih penerimaan untuk menggantinya.</p>}
    </fieldset>
  </details>;
}
