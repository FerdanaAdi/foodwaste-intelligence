import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { listBackendEvents } from '@/backend/client';
import { isISODate } from '@/backend/contract';
import { authSnapshot } from '@/backend/auth';
import { readTrends, type BasisStat } from '@/backend/p1';
import { useResource } from '../adapters/useResource';
import { EVENT_TYPE, MASS_BASIS } from '../lib/vocab';
import { formatDate, formatKg, shortRef } from '../lib/format';
import { equalDecimal } from '../lib/decimal';
import { Button, EmptyState, Facts, Field, Loading, Notice, PageHeader, Section } from '../ui/primitives';
import { DataTable, type Col } from '../ui/DataTable';
import { StatusBar } from '../ui/StatusBar';

const dayShift = (iso: string, days: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

/** Descriptive coverage by mass basis. The backend reports no reportable mass (policy open), so none is shown or implied. */
export default function Analitik() {
  const [params, setParams] = useSearchParams();
  const site = authSnapshot().site;
  const [latest] = useResource(s => listBackendEvents({}, s), [site]);
  const newest = latest.status === 'ready' && latest.data.events.length ? latest.data.events.map(e => e.occurred_at.slice(0, 10)).sort().at(-1)! : null;
  const qFrom = params.get('dari'), qTo = params.get('sampai');
  const to = qTo && isISODate(qTo) ? qTo : newest;
  const from = qFrom && isISODate(qFrom) ? qFrom : to ? dayShift(to, -30) : null;
  const valid = !!from && !!to && from <= to;
  const [trends, reload] = useResource(async s => valid ? readTrends(site, from!, to!, s) : null, [site, from, to, valid]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };

  const columns: Col<BasisStat>[] = useMemo(() => [
    { id: 'basis', header: 'Keadaan pangan', sort: b => b.mass_basis, cell: b => <span className="font-medium">{MASS_BASIS[b.mass_basis as keyof typeof MASS_BASIS] ?? b.mass_basis}</span> },
    { id: 'kejadian', header: 'Kejadian', align: 'right', sort: b => b.event_count, cell: b => b.event_count },
    { id: 'ukur', header: 'Pengukuran', align: 'right', sort: b => b.measurement_count, cell: b => b.measurement_count },
    { id: 'status', header: 'Komposisi status', cell: b => <div className="min-w-48"><StatusBar counts={{ observed: b.observed_measurement_count, measured_zero: b.measured_zero_count, estimated: b.estimated_measurement_count, not_measured: b.not_measured_count, missing: b.missing_count }} /></div> },
  ], []);

  return <>
    <PageHeader title="Analitik" description="Cakupan pengukuran per keadaan pangan pada satu periode. Ini gambaran kelengkapan catatan, bukan persentase sisa pangan." />
    <form aria-label="Pilih periode" onSubmit={e => e.preventDefault()} className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:max-w-2xl">
      <Field id="an-dari" label="Dari tanggal" error={from && to && from > to ? 'Tanggal awal setelah tanggal akhir.' : undefined}>{p => <input {...p} type="date" value={from ?? ''} onChange={e => set('dari', e.target.value)} />}</Field>
      <Field id="an-sampai" label="Sampai tanggal">{p => <input {...p} type="date" value={to ?? ''} onChange={e => set('sampai', e.target.value)} />}</Field>
      <div className="col-span-2 flex items-end"><Button onClick={() => setParams({}, { replace: true })} disabled={!qFrom && !qTo}>Pakai periode otomatis</Button></div>
    </form>
    <p className="-mt-2 mb-4 text-[13px] text-fx-ink3">Periode otomatis: 30 hari sampai kejadian terbaru. Hari dihitung menurut UTC pada waktu kejadian.</p>

    {latest.status === 'loading' && <Loading label="Menentukan periode…" />}
    {latest.status === 'ready' && !newest && !qFrom && !qTo && <EmptyState title="Belum ada kejadian untuk dianalisis" why="Analitik muncul setelah ada kejadian yang tercatat." action={<Link to="/catat">Catat kejadian</Link>} />}
    {valid && trends.status === 'loading' && <Loading label="Memuat analitik…" />}
    {valid && trends.status === 'error' && <Notice tone="danger" title="Analitik belum dapat dimuat">{trends.message} <Button className="ml-2" onClick={reload}>Coba lagi</Button></Notice>}
    {valid && trends.status === 'ready' && trends.data && (() => { const t = trends.data; return <div className="space-y-2">
      <Notice tone="info" title="Berat untuk laporan belum ditentukan">Aturan memilih satu hasil timbang dari pengukuran ulang belum disetujui, jadi tidak ada total berat yang dihitung. Pengukuran per keadaan pangan tidak dijumlahkan satu sama lain.</Notice>
      <Section id="ringkas" title="Cakupan periode" description={`${formatDate(t.date_from)} sampai ${formatDate(t.date_to)}`}>
        <div className="grid gap-x-10 sm:grid-cols-2">
          <Facts rows={[
            ['Kejadian', <span className="num font-medium">{t.completeness.events_total ?? 0}</span>],
            ['Kejadian ada pengukuran', <span className="num font-medium">{t.completeness.events_with_measurement ?? 0}</span>],
            ['Kejadian tanpa pengukuran', <span className="num font-medium">{t.completeness.events_without_measurement ?? 0}</span>],
            ['Pengukuran', <span className="num font-medium">{t.completeness.measurements_total ?? 0}</span>],
          ]} />
          <Facts rows={Object.entries(t.event_counts).length ? Object.entries(t.event_counts).map(([k, v]) => [EVENT_TYPE[k] ?? k, <span className="num font-medium">{v}</span>]) : [['Jenis kejadian', 'Tidak ada pada periode ini']]} />
        </div>
      </Section>
      <Section id="basis" title="Per keadaan pangan" description="Mentah, matang, dan tersaji dilaporkan terpisah.">
        {t.per_basis.length === 0 ? <EmptyState title="Belum ada pengukuran pada periode ini" why="Kejadian tanpa pengukuran tidak masuk ke tabel ini. Ini bukan 0 kg." action={<Link to="/mutu-data">Lihat kejadian yang perlu dilengkapi</Link>} />
          : <DataTable caption="Pengukuran per keadaan pangan" rows={t.per_basis} columns={columns} getRowId={b => b.mass_basis} />}
        <p className="mt-2 text-[13px] text-fx-ink3">Rasio lintas keadaan pangan (misalnya mentah terhadap matang) tidak tersedia karena belum diizinkan secara metodologi.</p>
      </Section>
      <Section id="kirim" title="Pengiriman pada periode" description="Jumlah dikirim dan diterima ditampilkan terpisah.">
        {t.delivery_residuals.length === 0 ? <p className="text-[13px] text-fx-ink3">Tidak ada pengiriman pada periode ini.</p> :
          <DataTable caption="Pengiriman" rows={t.delivery_residuals} getRowId={d => d.delivery_id} columns={[
            { id: 'id', header: 'Pengiriman', cell: d => <span className="mono">#{shortRef(d.delivery_id)}</span> },
            { id: 'kirim', header: 'Dikirim', align: 'right', cell: d => formatKg(d.dispatch_quantity) },
            { id: 'terima', header: 'Diterima', align: 'right', cell: d => d.received_quantity === null ? 'Belum dicatat' : formatKg(d.received_quantity) },
            { id: 'status', header: 'Status', cell: d => d.received_quantity === null ? 'Menunggu penerimaan' : equalDecimal(d.dispatch_quantity, d.received_quantity) ? 'Jumlah sama' : 'Perlu ditinjau tim' },
          ] as Col<(typeof t.delivery_residuals)[number]>[]} />}
        <p className="mt-2 text-[13px] text-fx-ink3">Jika jumlah berbeda, tim perlu meninjaunya. Perbedaan itu tidak otomatis berarti sisa pangan.</p>
      </Section>
    </div>; })()}
  </>;
}
