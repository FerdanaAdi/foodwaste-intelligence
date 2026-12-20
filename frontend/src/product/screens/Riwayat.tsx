import { useMemo } from 'react';
import { Link, Outlet, useMatch, useSearchParams } from 'react-router';
import { listBackendEvents, readBackendDataQuality, type DataQualityFilters, type LedgerFilters } from '@/backend/client';
import { isISODate } from '@/backend/contract';
import { authSnapshot, permits } from '@/backend/auth';
import { useResource } from '../adapters/useResource';
import { ATTENTION_LABEL, buildEventRows, type EventRow } from '../adapters/events';
import { EVENT_TYPE, OBSERVATION, STAGE_OPTIONS } from '../lib/vocab';
import { formatDate, formatDateTime } from '../lib/format';
import { Badge, Button, ButtonLink, EmptyState, Field, Loading, Notice, PageHeader } from '../ui/primitives';
import { DataTable, type Col } from '../ui/DataTable';

const KEYS = ['event_type', 'stage_code', 'operation_date_from', 'operation_date_to'] as const;

/** History: filterable table of events. Filters and page live in the URL, so a view can be shared and survives reload. */
export default function Riwayat() {
  const [params, setParams] = useSearchParams();
  const open = useMatch('/riwayat/:eventId');
  const selectedId = open?.params.eventId ?? null;
  const site = authSnapshot().site;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters: LedgerFilters = useMemo(() => {
    const f: LedgerFilters = {};
    for (const k of KEYS) { const v = params.get(k); if (v && (!k.startsWith('operation_date') || isISODate(v))) f[k] = v; }
    if (page > 1) f.page = page;
    return f;
  }, [params, page]);
  const dqFilters: DataQualityFilters = { stage_code: filters.stage_code, operation_date_from: filters.operation_date_from, operation_date_to: filters.operation_date_to };
  const key = JSON.stringify(filters);

  const [events, reload] = useResource(s => listBackendEvents(filters, s), [site, key]);
  const [quality] = useResource(s => readBackendDataQuality(s, dqFilters), [site, key]);
  const rows = useMemo(() => events.status === 'ready' ? buildEventRows(events.data.events, quality.status === 'ready' ? quality.data : null) : [], [events, quality]);

  function change(k: (typeof KEYS)[number], v: string) {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    next.delete('page');
    setParams(next, { replace: true });
  }
  const filtered = KEYS.some(k => params.get(k));
  const detailQuery = params.toString() ? `?${params.toString()}` : '';

  const columns: Col<EventRow>[] = useMemo(() => [
    { id: 'waktu', header: 'Waktu kejadian', sort: r => Date.parse(r.occurredAt), cell: r =>
      <Link to={`/riwayat/${r.id}${detailQuery}`} aria-current={r.id === selectedId ? 'true' : undefined} className="num font-medium">{formatDateTime(r.occurredAt)}</Link> },
    { id: 'jenis', header: 'Jenis', sort: r => r.typeLabel, cell: r => r.typeLabel },
    { id: 'tahap', header: 'Tahap', sort: r => r.stageLabel, cell: r => r.stageLabel },
    { id: 'tgl', header: 'Tanggal kegiatan', sort: r => r.operationDate ?? '', cell: r => <span className="num">{formatDate(r.operationDate)}</span> },
    { id: 'ukur', header: 'Pengukuran', cell: r => <div>
      <Badge tone={r.attention === 'ok' ? 'accent' : r.attention === 'unknown' ? 'neutral' : 'warn'}>{ATTENTION_LABEL[r.attention]}</Badge>
      {r.measurementCount !== null && r.measurementCount > 0 && <p className="num mt-1 text-[13px] text-fx-ink3">{r.measurementCount} pengukuran, {[...new Set(r.statuses)].map(s => OBSERVATION[s as keyof typeof OBSERVATION] ?? s).join(', ')}</p>}
    </div> },
  ], [detailQuery, selectedId]);

  const total = events.status === 'ready' ? events.data.total : 0;
  const size = events.status === 'ready' ? events.data.page_size : 20;
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  const goPage = (p: number) => { const next = new URLSearchParams(params); if (p > 1) next.set('page', String(p)); else next.delete('page'); setParams(next, { replace: true }); };

  return <>
    <div className={selectedId ? 'hidden lg:block' : undefined}>
      <PageHeader title="Riwayat kejadian" description="Semua kejadian di lokasi ini, terbaru dahulu. Pilih satu untuk melihat pengukurannya."
        actions={permits('event.create') ? <ButtonLink to="/catat" variant="primary">Catat kejadian</ButtonLink> : undefined} />
    </div>
    <div className={selectedId ? 'grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_26rem]' : undefined}>
      <div className={selectedId ? 'hidden min-w-0 lg:block' : undefined}>
        <form aria-label="Saring riwayat" className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4" onSubmit={e => e.preventDefault()}>
          <Field id="f-jenis" label="Jenis">{p => <select {...p} value={params.get('event_type') ?? ''} onChange={e => change('event_type', e.target.value)}>
            <option value="">Semua jenis</option>{Object.entries(EVENT_TYPE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>
          <Field id="f-tahap" label="Tahap">{p => <select {...p} value={params.get('stage_code') ?? ''} onChange={e => change('stage_code', e.target.value)}>
            <option value="">Semua tahap</option>{STAGE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</Field>
          <Field id="f-dari" label="Tanggal kegiatan dari">{p => <input {...p} type="date" value={params.get('operation_date_from') ?? ''} onChange={e => change('operation_date_from', e.target.value)} />}</Field>
          <Field id="f-sampai" label="Sampai">{p => <input {...p} type="date" min={params.get('operation_date_from') ?? undefined} value={params.get('operation_date_to') ?? ''} onChange={e => change('operation_date_to', e.target.value)} />}</Field>
        </form>
        {filtered && <p className="mb-3 text-[13px]"><button type="button" className="cursor-pointer text-fx-accent underline underline-offset-2" onClick={() => setParams({}, { replace: true })}>Hapus semua saringan</button></p>}

        {events.status === 'loading' && <Loading label="Memuat riwayat…" />}
        {events.status === 'error' && <Notice tone="danger" title="Riwayat belum dapat dimuat">{events.message} <Button className="ml-2" onClick={reload}>Coba lagi</Button></Notice>}
        {events.status === 'ready' && rows.length === 0 && <EmptyState title={filtered ? 'Tidak ada kejadian yang cocok' : 'Belum ada kejadian'}
          why={filtered ? 'Tidak ada kejadian dengan saringan ini. Longgarkan saringan atau hapus semuanya.' : 'Kejadian yang Anda catat akan muncul di sini, terbaru di atas.'}
          action={filtered ? <Button onClick={() => setParams({}, { replace: true })}>Hapus saringan</Button> : <ButtonLink to="/catat" variant="primary">Catat kejadian</ButtonLink>} />}
        {rows.length > 0 && <>
          <DataTable caption="Riwayat kejadian" rows={rows} columns={columns} getRowId={r => r.id} selectedId={selectedId} initialSort={[]}
            rail={r => r.attention === 'ok' ? 'ok' : r.attention === 'unknown' ? 'unknown' : 'attention'} />
          <nav aria-label="Halaman riwayat" className="mt-3 flex items-center justify-between text-[13px]">
            <p className="num text-fx-ink3" role="status">Menampilkan {from}–{to} dari {total}</p>
            <div className="flex gap-2"><Button disabled={page <= 1} onClick={() => goPage(page - 1)}>Sebelumnya</Button><Button disabled={to >= total} onClick={() => goPage(page + 1)}>Berikutnya</Button></div>
          </nav>
        </>}
        {quality.status === 'error' && rows.length > 0 && <Notice tone="warn" className="mt-3">Ringkasan pengukuran belum dapat dimuat, sehingga kolom Pengukuran ditandai “Belum diketahui”.</Notice>}
      </div>
      {selectedId && <div className="min-w-0 lg:border-l lg:border-fx-line lg:pl-8"><Outlet /></div>}
    </div>
  </>;
}
