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
import { Badge, Button, EmptyState, Facts, Field, Loading, Notice, PageHeader, Section } from '../ui/primitives';
import { DataTable, type Col } from '../ui/DataTable';
import { StatusBar } from '../ui/StatusBar';

/** Where a section's numbers come from, in plain words, with the technical path folded away. */
function Source({ what, path }: { what: string; path: string }) {
  return <details className="mt-3 text-[13px] text-fx-ink3">
    <summary className="min-h-7 max-lg:min-h-11 cursor-pointer">Sumber: {what}</summary>
    <p className="mt-1">Dihitung server dari catatan tersimpan lokasi ini. Tidak ada angka yang dihitung ulang di browser kecuali pembandingan jumlah dikirim dan diterima.</p>
    <p className="mono mt-1 break-all">{path}</p>
  </details>;
}

const UNAVAILABLE: Array<{ name: string; why: string; held?: boolean }> = [
  { name: 'Total berat sisa pangan untuk laporan', why: 'Aturan memilih satu hasil timbang dari pengukuran ulang belum disetujui, jadi tidak ada total yang dihitung.' },
  { name: 'Rasio lintas keadaan pangan, misalnya mentah terhadap matang', why: 'Belum diizinkan secara metodologi. Keadaan pangan berbeda tidak dikonversi atau dijumlahkan.' },
  { name: 'Indikator OP-08', why: 'Ditahan dan tidak dihitung.', held: true },
  { name: 'Indikator FI-02', why: 'Ditahan dan tidak dihitung.', held: true },
  { name: 'Indikator NI-03', why: 'Ditahan dan tidak dihitung.', held: true },
];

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
      <Section id="ringkas" title="Kelengkapan periode" description={`${formatDate(t.date_from)} sampai ${formatDate(t.date_to)}`}>
        {(() => { const ev = t.completeness.events_total ?? 0, withM = t.completeness.events_with_measurement ?? 0;
          return <div className="grid gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <p className="text-[16px]"><span className="num text-[40px] font-semibold leading-none">{withM}</span> dari <span className="num font-semibold">{ev}</span> kejadian punya pengukuran</p>
              {ev > 0 && <div role="img" aria-label={`${withM} dari ${ev} kejadian punya pengukuran`} className="mt-3 flex h-2 bg-fx-sunken"><span className="bg-fx-accent" style={{ width: `${(withM / ev) * 100}%` }} /></div>}
              <p className="mt-2 max-w-md text-[14px] text-fx-ink3">Ini kelengkapan catatan. Pengukuran bisa berisi hasil timbang, perkiraan, atau “tidak ditimbang”; lihat komposisi di bawah. {ev - withM > 0 && <Link to="/mutu-data">Lihat {ev - withM} kejadian yang perlu dilengkapi.</Link>}</p>
            </div>
            <Facts rows={[
              ['Kejadian', <span className="num font-medium">{ev}</span>],
              ['Kejadian tanpa pengukuran', <span className="num font-medium">{t.completeness.events_without_measurement ?? 0}</span>],
              ['Pengukuran', <span className="num font-medium">{t.completeness.measurements_total ?? 0}</span>],
              ...(Object.entries(t.event_counts).length ? Object.entries(t.event_counts).map(([k, v]) => [EVENT_TYPE[k] ?? k, <span className="num font-medium">{v}</span>] as [string, React.ReactNode]) : []),
            ]} />
          </div>; })()}
        <Source what="ringkasan kelengkapan periode" path={`GET /p1/v0.1/trends?site_id=…&date_from=${t.date_from}&date_to=${t.date_to}`} />
      </Section>
      <Section id="basis" title="Per keadaan pangan" description="Mentah, matang, dan tersaji dilaporkan terpisah.">
        {t.per_basis.length === 0 ? <EmptyState title="Belum ada pengukuran pada periode ini" why="Kejadian tanpa pengukuran tidak masuk ke tabel ini. Ini bukan 0 kg." action={<Link to="/mutu-data">Lihat kejadian yang perlu dilengkapi</Link>} />
          : <DataTable caption="Pengukuran per keadaan pangan" rows={t.per_basis} columns={columns} getRowId={b => b.mass_basis} />}
        <Source what="komposisi status per keadaan pangan" path="Bagian per_basis dari GET /p1/v0.1/trends" />
      </Section>
      <Section id="kirim" title="Pengiriman pada periode" description="Jumlah dikirim dan diterima ditampilkan terpisah.">
        {t.delivery_residuals.length === 0 ? <p className="text-[14px] text-fx-ink3">Tidak ada pengiriman pada periode ini.</p> :
          <DataTable caption="Pengiriman" rows={t.delivery_residuals} getRowId={d => d.delivery_id} columns={[
            { id: 'id', header: 'Pengiriman', cell: d => <span className="mono">#{shortRef(d.delivery_id)}</span> },
            { id: 'kirim', header: 'Dikirim', align: 'right', cell: d => formatKg(d.dispatch_quantity) },
            { id: 'terima', header: 'Diterima', align: 'right', cell: d => d.received_quantity === null ? 'Belum dicatat' : formatKg(d.received_quantity) },
            { id: 'status', header: 'Status', cell: d => d.received_quantity === null ? 'Menunggu penerimaan' : equalDecimal(d.dispatch_quantity, d.received_quantity) ? 'Jumlah sama' : 'Perlu ditinjau tim' },
          ] as Col<(typeof t.delivery_residuals)[number]>[]} />}
        <p className="mt-2 text-[14px] text-fx-ink3">Jika jumlah berbeda, tim perlu meninjaunya. Perbedaan itu tidak otomatis berarti sisa pangan.</p>
        <Source what="pengiriman dan penerimaan tercatat" path="Bagian delivery_residuals dari GET /p1/v0.1/trends" />
      </Section>
      <Section id="belum" title="Belum tersedia" description="Angka ini sengaja tidak ditampilkan. Tidak ada nilai pengganti atau perkiraan.">
        <ul className="divide-y divide-fx-line border-y border-fx-line">
          {UNAVAILABLE.map(u => <li key={u.name} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3">
            <span aria-hidden className="w-[3px] flex-none self-stretch bg-fx-held" />
            <div className="min-w-0 flex-1 basis-64"><p className="font-medium">{u.name}</p><p className="text-[14px] text-fx-ink3">{u.why}</p></div>
            <Badge tone="held">{u.held ? 'Ditahan' : 'Belum tersedia'}</Badge>
          </li>)}
        </ul>
      </Section>
    </div>; })()}
  </>;
}
