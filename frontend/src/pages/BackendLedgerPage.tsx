import {compareEventInstants} from '@/components/workspace/eventOrdering';
import { useEffect, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router";
import { listBackendEvents, type LedgerFilters } from "@/backend/client";
import { authSnapshot, permits, subscribeAuth } from "@/backend/auth";
import { AccessDeniedState, EmptyState, LoadingState, ServiceUnavailableState } from "@/components/states/DisplayStates";

import { PageHeading, eventLabels } from '@/components/operational/OperationalUI';

const field = "w-full rounded border border-slate-300 bg-white p-2";
const EMPTY_FILTERS: LedgerFilters = { event_type: "", stage_code: "", operation_date_from: "", operation_date_to: "", page: 1 };
const PAGE_SIZE = 20;

/** Authorised live event ledger (FR-003). Site scope is enforced by the backend;
 *  unsupported filters are rejected by the server, never silently ignored. */
export default function BackendLedgerPage() {
  const auth = useSyncExternalStore(subscribeAuth, authSnapshot);
  const [params,setParams]=useSearchParams();
  const initialFilters={...EMPTY_FILTERS,...Object.fromEntries(['operation_date_from','operation_date_to','stage_code','event_type'].map(k=>[k,params.get(k)??'']))};
  const [filters, setFilters] = useState<LedgerFilters>(initialFilters);
  const [search,setSearch]=useState('');
  const [ascending,setAscending]=useState(false);
  const [applied, setApplied] = useState<LedgerFilters>(initialFilters);
  const [loadedKey,setLoadedKey]=useState('');
  const requestKey=JSON.stringify([auth.generation,auth.site,applied,params.toString()]);
  const [total, setTotal] = useState<number | null>(null);
  const [rows, setRows] = useState<import("@/backend/contract").BackendEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const canRead = permits('event.read');

  useEffect(() => {
    if (!canRead || !auth.site) return;
    const controller = new AbortController();
    setLoading(true); setError(null);
    void listBackendEvents({ ...applied, page: applied.page ?? 1 }, controller.signal)
      .then(page => { if(!controller.signal.aborted){setRows(page.events); setTotal(page.total);setLoadedKey(requestKey);} })
      .catch(error => {
        if (controller.signal.aborted) return;
        setRows(null); setTotal(null);setLoadedKey(requestKey);
        setError(error instanceof Error ? error.message : "Pembacaan ledger gagal.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [requestKey, canRead]);

  useEffect(()=>{const next={...EMPTY_FILTERS,...Object.fromEntries(['operation_date_from','operation_date_to','stage_code','event_type'].map(k=>[k,params.get(k)??'']))};setFilters(next);setApplied(next)},[params]);
  const visibleRows=(rows??[]).filter(r=>`${r.event_id} ${eventLabels[r.event_type]} ${r.stage_code??''} ${r.operation_date??''}`.toLowerCase().includes(search.toLowerCase())).slice().sort((a,b)=>(ascending?1:-1)*compareEventInstants(a,b));
  function submit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    for (const key of ["operation_date_from", "operation_date_to"] as const) {
      if (filters[key] && !/^\d{4}-\d{2}-\d{2}$/.test(filters[key]!)) {
        setFormError(`${key} harus berformat YYYY-MM-DD.`); return;
      }
    }
    const query=new URLSearchParams();for(const k of ['operation_date_from','operation_date_to','stage_code','event_type'] as const)if(filters[k])query.set(k,filters[k]!);setParams(query);setApplied({ ...filters, page: 1 });
  }

  if (!canRead && auth.phase === "ready") return <AccessDeniedState reason="Peran pada site aktif tidak memiliki izin membaca ledger (event.read)." />;
  return <div className="ux-page ux-ledger space-y-6">
    <PageHeading title="Riwayat Kejadian Sisa Pangan">Data persisten dari site berizin. Satu kejadian tetap satu baris meskipun memiliki beberapa pengukuran.</PageHeading>
    {permits('event.create') && <Link className="ux-action" to="/backend-demo/capture">＋ Catat Kejadian</Link>}


    <form onSubmit={submit} className="rounded border bg-white p-4 space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">Jenis kejadian
          <select className={field} value={filters.event_type ?? ""} onChange={e => setFilters(f => ({ ...f, event_type: e.target.value }))}>
            <option value="">— Semua —</option>
            <option value="at_risk_surplus">Surplus pangan berisiko</option>
            <option value="actual_loss_discard">Pangan hilang atau dibuang</option>
          </select>
        </label>
        <label className="block">Tahap kegiatan<input className={field} value={filters.stage_code ?? ""} onChange={e => setFilters(f => ({ ...f, stage_code: e.target.value }))} placeholder="mis. preparation" /></label>
        <label className="block">Tanggal kegiatan dapur dari<input className={field} value={filters.operation_date_from ?? ""} onChange={e => setFilters(f => ({ ...f, operation_date_from: e.target.value }))} placeholder="YYYY-MM-DD" aria-describedby={formError ? "ledger-date-error" : undefined} aria-invalid={!!formError} /></label>
        <label className="block">Tanggal kegiatan dapur sampai<input className={field} aria-describedby={formError ? "ledger-date-error" : undefined} aria-invalid={!!formError} value={filters.operation_date_to ?? ""} onChange={e => setFilters(f => ({ ...f, operation_date_to: e.target.value }))} placeholder="YYYY-MM-DD" /></label>
      </div>
      {formError && <p id="ledger-date-error" role="alert" className="text-red-700">{formError}</p>}
      <button type="submit" disabled={!canRead} className="rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50">Terapkan filter</button>
    </form>

    {(loading||loadedKey!==requestKey) && <LoadingState label="Memuat riwayat kejadian…" />}
    {!loading && loadedKey===requestKey && error && <ServiceUnavailableState detail={error} />}
    {!loading && loadedKey===requestKey && !error && rows !== null && rows.length === 0 && <EmptyState title="Belum ada kejadian yang cocok dengan pilihan ini"
      description="Belum ada kejadian yang cocok dengan lokasi dan pilihan ini. Ini bukan hasil pengukuran 0 kg." />}
    {!loading && loadedKey===requestKey && !error && rows !== null && rows.length > 0 && <section className="space-y-2">
      <p role="status" className="text-sm">Menampilkan {rows.length} dari {total} kejadian (halaman {applied.page ?? 1}, {PAGE_SIZE}/halaman). Sumber: catatan tersimpan yang dapat Anda akses.</p>
      <div className="work-ledger-tools"><label>Cari pada halaman ini<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tahap, jenis, tanggal, atau ID…"/></label><button type="button" onClick={()=>setAscending(v=>!v)}>Waktu: {ascending?'terlama dahulu':'terbaru dahulu'}</button><span>{visibleRows.length} baris cocok pada halaman ini</span></div><div className="overflow-x-auto rounded border bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Riwayat kejadian · waktu {ascending?'menaik':'menurun'} menurut instant sumber, ID sebagai penstabil</caption>
          <thead className="bg-slate-100">
            <tr>{["Kejadian", "Jenis", "Tahap", "Tanggal kegiatan dapur", "Tanggal dan waktu kejadian", "Tercatat"].map(h => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {visibleRows.map(row => <tr key={row.event_id} className="border-t border-slate-200">
              <td className="px-3 py-2"><Link className="text-sky-700 underline break-all" to={`/backend-demo/events/${row.event_id}`}>Lihat rincian</Link><div className="work-record-actions"><Link to={`/backend-demo/capture?event=${row.event_id}`}>Tambah pengukuran</Link><Link to={`/backend-demo/review?event=${row.event_id}`}>Periksa catatan</Link></div><details className="ux-technical"><summary>ID teknis</summary><span className="break-all">{row.event_id}</span></details></td>
              <td className="px-3 py-2">{eventLabels[row.event_type]}</td>
              <td className="px-3 py-2">{row.stage_code ?? <span className="text-slate-500">—</span>}</td>
              <td className="px-3 py-2">{row.operation_date ?? <span className="text-slate-500">tidak disuplai</span>}</td>
              <td className="px-3 py-2">{row.occurred_at}</td>
              <td className="px-3 py-2">{row.recorded_at}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2">
        <button type="button" className="rounded border px-3 py-2 disabled:opacity-50" disabled={(applied.page ?? 1) <= 1}
          onClick={() => setApplied(a => ({ ...a, page: (a.page ?? 1) - 1 }))}>Halaman sebelumnya</button>
        <button type="button" className="rounded border px-3 py-2 disabled:opacity-50"
          disabled={rows.length < PAGE_SIZE || (applied.page ?? 1) * PAGE_SIZE >= (total ?? 0)}
          onClick={() => setApplied(a => ({ ...a, page: (a.page ?? 1) + 1 }))}>Halaman berikutnya</button>
      </div>
    </section>}
  </div>;
}
