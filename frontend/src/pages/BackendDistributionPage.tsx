import {TaskNavigation,ReferenceField} from '@/components/workspace/TaskNavigation';
import {basisLabels,TimestampInput,TechnicalDetails} from '@/components/operational/OperationalUI';
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { readDelivery, createBackendDelivery, createBackendService, recordBackendReceiving,
  type Delivery, type Service } from "@/backend/p1";
import { BACKEND_MASS_BASES, isUUID } from "@/backend/contract";
import { authSnapshot, permits } from "@/backend/auth";

const field = "w-full rounded border border-slate-300 bg-white p-2";
const card = "rounded border bg-white p-4 space-y-3";
type Feedback = { kind: "error" | "success" | "unknown"; message: string } | null;
const DECIMAL = /^\d+(?:\.\d+)?$/;

function FeedbackLine({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return <p role={feedback.kind === "success" ? "status" : "alert"}
    className={feedback.kind === "unknown" ? "rounded border border-amber-300 bg-amber-50 p-3"
      : feedback.kind === "success" ? "rounded border border-emerald-300 bg-emerald-50 p-3"
      : "rounded border border-red-300 bg-red-50 p-3"}>{feedback.message}</p>;
}

function ReconciliationBadge({ status }: { status: string }) {
  if (status === "needs_review")
    return <span className="rounded bg-amber-100 px-2 py-1 text-amber-900">needs_review — perlu review, bukan waste otomatis</span>;
  if (status === "match")
    return <span className="rounded bg-emerald-100 px-2 py-1 text-emerald-900">match</span>;
  return <span className="rounded bg-slate-100 px-2 py-1 text-slate-700">not_received</span>;
}

export default function BackendDistributionPage() {
  const [params] = useSearchParams();
  const [task,setTask]=useState('dispatch');
  const deliveryContext = params.get('delivery');
  const [selectedDelivery, setSelectedDelivery] = useState<Delivery | null>(null);
  const [contextError, setContextError] = useState('');
  useEffect(() => {
    setSelectedDelivery(null);
    setContextError('');
    if (!deliveryContext) return;
    if (!isUUID(deliveryContext)) { setContextError('Identitas pengiriman tidak valid.'); return; }
    const controller = new AbortController();
    void readDelivery(deliveryContext, controller.signal).then(record => {
      if (!controller.signal.aborted && record.delivery_id === deliveryContext) setSelectedDelivery(record);
    }).catch(() => {
      if (!controller.signal.aborted) setContextError('Pengiriman tidak dapat dibaca dengan izin sesi ini.');
    });
    return () => controller.abort();
  }, [deliveryContext]);
  const [delivery, setDelivery] = useState({ to_site_id: "", dispatch_quantity: "", mass_basis: "as_served",
    dispatched_at: "" });
  const [deliveryFeedback, setDeliveryFeedback] = useState<Feedback>(null);
  const [lastDelivery, setLastDelivery] = useState<Delivery | null>(null);
  const [receiving, setReceiving] = useState({ delivery_id: "", received_quantity: "", received_at: "" });
  const [receivingFeedback, setReceivingFeedback] = useState<Feedback>(null);
  const [service, setService] = useState({ delivery_id: "", served_count: "", served_mass: "",
    mass_basis: "as_served", sampling_frame: "", sample_size: "", sampling_method: "" });
  const [serviceFeedback, setServiceFeedback] = useState<Feedback>(null);
  const [lastService, setLastService] = useState<Service | null>(null);
  const [busy, setBusy] = useState(false);
  const canWrite = permits("delivery.create") && permits("service.create");

  async function submitDelivery(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!isUUID(delivery.to_site_id) || !DECIMAL.test(delivery.dispatch_quantity) || !delivery.dispatched_at) {
      setDeliveryFeedback({ kind: "error", message: "UUID site tujuan, jumlah desimal, dan waktu wajib diisi." });
      return;
    }
    setBusy(true); setDeliveryFeedback(null);
    const result = await createBackendDelivery(delivery);
    setBusy(false);
    if (result.kind === "saved") {
      setLastDelivery(result.value);
      setService(v=>({...v,delivery_id:result.value.delivery_id}));setReceiving(v=>({...v,delivery_id:result.value.delivery_id}));
      setDelivery({ to_site_id: "", dispatch_quantity: "", mass_basis: "as_served", dispatched_at: "" });
      setDeliveryFeedback({ kind: "success", message: "Delivery tersimpan. Dispatch ≠ received dicatat terpisah." });
    } else setDeliveryFeedback({ kind: result.kind === "rejected" ? "error" : "unknown", message: result.message });
  }

  async function submitReceiving(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!isUUID(receiving.delivery_id) || !DECIMAL.test(receiving.received_quantity) || !receiving.received_at) {
      setReceivingFeedback({ kind: "error", message: "UUID delivery, jumlah desimal, dan waktu wajib diisi." });
      return;
    }
    setBusy(true); setReceivingFeedback(null);
    const result = await recordBackendReceiving(receiving.delivery_id, {
      received_quantity: receiving.received_quantity, received_at: receiving.received_at });
    setBusy(false);
    if (result.kind === "saved") {
      setLastDelivery(result.value);
      setReceivingFeedback({ kind: "success", message:
        `Receiving dicatat oleh site penerima (${authSnapshot().site.slice(0, 8)}…). Status: ${result.value.reconciliation_status}.` });
    } else setReceivingFeedback({ kind: result.kind === "rejected" ? "error" : "unknown", message: result.message });
  }

  async function submitService(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (service.served_mass && !DECIMAL.test(service.served_mass)) {
      setServiceFeedback({ kind: "error", message: "Served mass harus desimal atau kosong." });
      return;
    }
    setBusy(true); setServiceFeedback(null);
    const result = await createBackendService(service);
    setBusy(false);
    if (result.kind === "saved") {
      setLastService(result.value);
      setServiceFeedback({ kind: "success", message: "Meal service tersimpan (agregat; tanpa identitas siswa)." });
    } else setServiceFeedback({ kind: result.kind === "rejected" ? "error" : "unknown", message: result.message });
  }

  return <div className="space-y-6">
    <header className="space-y-2">
      <h1 className="text-2xl font-bold">Distribusi &amp; pelayanan</h1>
      <p>Jumlah dikirim, diterima, disajikan, dan sisa adalah hal yang berbeda dan dicatat terpisah. Selisih antara dikirim dan diterima ditandai untuk ditinjau, bukan otomatis dihitung sebagai sisa pangan. Tidak ada data pribadi siswa.</p>
    </header>    <nav className="work-operational-path" aria-label="Alur kerja operasional"><Link to="/backend-operations">Penerimaan &amp; persediaan</Link><Link to="/backend-production">Produksi &amp; ketertelusuran</Link><Link to="/backend-distribution">Distribusi &amp; pelayanan</Link><Link to="/backend-demo/ledger">Kejadian pangan</Link></nav>

    <TaskNavigation label="Pekerjaan distribusi" value={task} onChange={setTask} tasks={[{id:'dispatch',title:'Kirim pangan',description:'Dicatat oleh lokasi asal'},{id:'receiving',title:'Terima pengiriman',description:'Dicatat oleh lokasi tujuan'},{id:'service',title:'Catat pelayanan',description:'Jumlah tersaji, tanpa data pribadi'}]}/>
    {contextError && <p role="alert">{contextError}</p>}
    {!canWrite && <p role="status" className="rounded border border-slate-300 bg-slate-50 p-3 text-sm"><strong>Akun ini hanya dapat membaca.</strong> Mencatat pengiriman, penerimaan, dan layanan memerlukan izin pengiriman dan layanan. Hubungi pengelola akses lokasi jika Anda perlu mencatat.</p>}
    {selectedDelivery?.delivery_id === deliveryContext && selectedDelivery && <section className={card} aria-label="Pengiriman terpilih">
      <p>Pengiriman terverifikasi · {selectedDelivery.dispatch_quantity} {selectedDelivery.original_unit}</p>
      {selectedDelivery.to_site_id === authSnapshot().site && canWrite && <button type="button" onClick={() => {
        setReceiving(value => ({ ...value, delivery_id: selectedDelivery.delivery_id }));
        setService(value => ({ ...value, delivery_id: selectedDelivery.delivery_id }));setTask('receiving');
      }}>Pilih untuk penerimaan dan pelayanan</button>}
    </section>}
    {canWrite && <section hidden={task!=='dispatch'} className={card}>
      <h2 className="text-lg font-semibold">Pengiriman dari lokasi asal</h2>
      <form onSubmit={submitDelivery} className="grid gap-3 sm:grid-cols-4" noValidate>
        <ReferenceField label="UUID site tujuan" value={delivery.to_site_id} onChange={value=>setDelivery(v=>({...v,to_site_id:value}))} help="Gunakan referensi lokasi dari dokumen pengiriman yang disetujui. API belum menyediakan katalog seluruh lokasi tujuan."/>
        <label className="block">Jumlah dikirim (kg)<input className={field} inputMode="decimal" value={delivery.dispatch_quantity} onChange={e => setDelivery(v => ({ ...v, dispatch_quantity: e.target.value }))} /></label>
        <label className="block">Basis
          <select className={field} value={delivery.mass_basis} onChange={e => setDelivery(v => ({ ...v, mass_basis: e.target.value }))}>
            {BACKEND_MASS_BASES.map(b => <option key={b} value={b}>{basisLabels[b]}</option>)}
          </select>
        </label>
        <TimestampInput label="Waktu pengiriman" rawLabel="Waktu pengiriman (ISO+offset)" value={delivery.dispatched_at} onChange={value=>setDelivery(v=>({...v,dispatched_at:value}))}/>
        <button type="submit" disabled={busy} className="rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50 sm:col-span-4">Simpan pengiriman</button>
      </form>
      <FeedbackLine feedback={deliveryFeedback} />
      {lastDelivery && <div className="rounded border border-slate-300 bg-slate-50 p-3 text-sm">
        <p>Pengiriman tercatat · {lastDelivery.dispatch_quantity} {lastDelivery.original_unit} · {basisLabels[lastDelivery.mass_basis as keyof typeof basisLabels]??lastDelivery.mass_basis}</p><TechnicalDetails><p>ID pengiriman: {lastDelivery.delivery_id}</p></TechnicalDetails>
        {task==='dispatch'&&<p><ReconciliationBadge status={lastDelivery.reconciliation_status} /></p>}
        <Link to={`/backend-distribution?delivery=${lastDelivery.delivery_id}`}>Buka pengiriman ini</Link><button type="button" onClick={()=>setTask('service')}>Lanjut ke pelayanan</button>
      </div>}
    </section>}

    {canWrite && <section hidden={task!=='receiving'} className={card}>
      <h2 className="text-lg font-semibold">Penerimaan di lokasi tujuan</h2>
      <p className="text-sm">Login harus memakai membership site tujuan; site asal tidak dapat mencatat receiving (server menolak).</p>
      <form onSubmit={submitReceiving} className="grid gap-3 sm:grid-cols-4" noValidate>
        <ReferenceField label="UUID delivery" value={receiving.delivery_id} onChange={value=>setReceiving(v=>({...v,delivery_id:value}))} help="Pengiriman yang dipilih dari sumber atau baru dibuat diteruskan otomatis. Penerimaan tetap hanya boleh dicatat oleh lokasi tujuan." selectedLabel={receiving.delivery_id && (selectedDelivery?.delivery_id===receiving.delivery_id || lastDelivery?.delivery_id===receiving.delivery_id) ? 'Pengiriman terpilih dari alur kerja' : undefined}/>
        <label className="block">Jumlah diterima (kg)<input className={field} inputMode="decimal" value={receiving.received_quantity} onChange={e => setReceiving(v => ({ ...v, received_quantity: e.target.value }))} /></label>
        <TimestampInput label="Waktu penerimaan pengiriman" rawLabel="Waktu penerimaan (ISO+offset)" value={receiving.received_at} onChange={value=>setReceiving(v=>({...v,received_at:value}))}/>
        <button type="submit" disabled={busy} className="self-end rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50">Simpan penerimaan</button>
      </form>
      <FeedbackLine feedback={receivingFeedback} />{task==='receiving'&&lastDelivery?.delivery_id===receiving.delivery_id&&lastDelivery&&<ReconciliationBadge status={lastDelivery.reconciliation_status}/>}
    </section>}

    {canWrite && <section hidden={task!=='service'} className={card}>
      <h2 className="text-lg font-semibold">Pelayanan pangan</h2>
      <form onSubmit={submitService} className="grid gap-3 sm:grid-cols-7" noValidate>
        <ReferenceField label="UUID delivery (opsional)" value={service.delivery_id} onChange={value=>setService(v=>({...v,delivery_id:value}))} help="Kaitan pengiriman boleh kosong. Gunakan hanya referensi sumber yang dapat diakses oleh sesi aktif." optional selectedLabel={service.delivery_id && (selectedDelivery?.delivery_id===service.delivery_id || lastDelivery?.delivery_id===service.delivery_id) ? 'Pengiriman terpilih dari alur kerja' : undefined}/>
        <label className="block">Jumlah porsi tersaji<input className={field} inputMode="numeric" value={service.served_count} onChange={e => setService(v => ({ ...v, served_count: e.target.value }))} /></label>
        <label className="block">Berat tersaji (kg, opsional)<input className={field} inputMode="decimal" value={service.served_mass} onChange={e => setService(v => ({ ...v, served_mass: e.target.value }))} /></label>
        <label className="block">Basis massa
          <select className={field} value={service.mass_basis} onChange={e => setService(v => ({ ...v, mass_basis: e.target.value }))}>
            {BACKEND_MASS_BASES.map(b => <option key={b} value={b}>{basisLabels[b]}</option>)}
          </select>
        </label>
        <label className="block">Sampling frame (opsional)<input className={field} value={service.sampling_frame} onChange={e => setService(v => ({ ...v, sampling_frame: e.target.value }))} /></label>
        <label className="block">Jumlah sampel (opsional)<input className={field} inputMode="numeric" value={service.sample_size} onChange={e => setService(v => ({ ...v, sample_size: e.target.value }))} /></label>
        <label className="block">Metode sampling (opsional)<input className={field} value={service.sampling_method} onChange={e => setService(v => ({ ...v, sampling_method: e.target.value }))} /></label>
        <button type="submit" disabled={busy} className="rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50 sm:col-span-7">Simpan pelayanan</button>
      </form>
      <FeedbackLine feedback={serviceFeedback} />
      {lastService && <div className="rounded border border-slate-300 bg-slate-50 p-3 text-sm">
        <p>Service <span className="font-mono">{lastService.service_id}</span> · served {lastService.served_count ?? "N/A"}
          {lastService.served_mass ? ` · ${lastService.served_mass} ${lastService.original_unit} (${lastService.mass_basis})` : ""}</p>
        <p>Sampling: <strong>{lastService.sampling_coverage_status}</strong></p>
        <p className="text-xs text-slate-600">{lastService.estimate_note}</p>
      </div>}
    </section>}
  </div>;
}
