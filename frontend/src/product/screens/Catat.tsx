import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CheckCircle2 } from 'lucide-react';
import { authSnapshot, permits } from '@/backend/auth';
import { listBackendEvents, readBackendEvent, readBackendMeasurements } from '@/backend/client';
import { BACKEND_MASS_BASES, isAwareTimestamp, isUUID, type BackendMeasurement } from '@/backend/contract';
import { SYNTHETIC_ORG_ID, clearCaptureJournal, createBackendEvent, createBackendMeasurement, eventErrors, measurementErrors,
  readCaptureJournal, saveCaptureJournal, type CaptureJournal, type EventInput, type MeasurementInput } from '@/backend/write';
import { useSyncExternalStore } from 'react';
import { subscribeAuth } from '@/backend/auth';
import { useResource } from '../adapters/useResource';
import { newestFirst } from '../adapters/events';
import { EDIBILITY, EVENT_TYPE, EVENT_TYPE_HINT, MASS_BASIS, OBSERVATION, OBSERVATION_HINT, STAGE_OPTIONS } from '../lib/vocab';
import { formatDateTime, formatKg, shortRef } from '../lib/format';
import { equalDecimal, isDecimalText, subtractDecimal } from '../lib/decimal';
import { Badge, Button, EmptyState, Field, Loading, Notice, PageHeader, Section } from '../ui/primitives';
import { TimeField } from '../ui/TimeField';

type Feedback = { tone: 'success' | 'danger' | 'warn'; text: string } | null;
const ABSENT = new Set(['missing', 'not_measured']);
const STATUS_ORDER: BackendMeasurement['observation_status'][] = ['observed', 'measured_zero', 'estimated', 'not_measured', 'missing'];
const norm = (v: string) => v.trim().replace(',', '.');

function Radio({ name, value, checked, onChange, label, hint }: { name: string; value: string; checked: boolean; onChange: () => void; label: string; hint: string }) {
  const base = `${name}-${value}`;
  return <label className={`flex cursor-pointer items-start gap-3 rounded-[3px] border px-3 py-2.5 ${checked ? 'border-fx-accent bg-fx-accent-soft' : 'border-fx-line2 bg-fx-surface hover:bg-fx-sunken'}`}>
    <input type="radio" name={name} value={value} checked={checked} onChange={onChange} aria-labelledby={`${base}-l`} aria-describedby={`${base}-h`} className="mt-1 !min-h-0 !w-auto" />
    <span><span id={`${base}-l`} className="block font-medium">{label}</span><span id={`${base}-h`} className="block text-[13px] font-normal text-fx-ink3">{hint}</span></span>
  </label>;
}

type Workflow = { path: string; operationDate: string };
const captureHref = (path: string, eventId: string) => path + (path.includes('?') ? '&' : '?') + 'kejadian=' + encodeURIComponent(eventId);
export default function Catat({ workflow }: { workflow?: Workflow }) {
  const [params] = useSearchParams();
  const eventId = (params.get('kejadian') ?? '').toLowerCase();
  return eventId && isUUID(eventId) ? <AddMeasurement key={eventId} eventId={eventId} /> : <NewEvent invalid={!!eventId} workflow={workflow} />;
}

/** Shared write bookkeeping: single flight, journal, UNKNOWN lock. Behaviour mirrors the legacy capture page. */
function useWriteGuard() {
  const auth = useSyncExternalStore(subscribeAuth, authSnapshot);
  const [journal, setJournal] = useState<CaptureJournal | null>(() => readCaptureJournal());
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const locked = journal !== null || !!auth.intents?.some(i => i.state === 'registered');
  useEffect(() => {
    if (!busy) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [busy]);
  const set = (v: CaptureJournal | null) => { if (v) saveCaptureJournal(v); else clearCaptureJournal(); setJournal(v); };
  const begin = (v: CaptureJournal): boolean => { try { set(v); return true; } catch { setJournal({ ...v, state: 'unknown' }); return false; } };
  const finish = () => { try { set(null); } catch { /* lock stays until checked */ } };
  const unknown = (v: CaptureJournal) => { setJournal(v); try { saveCaptureJournal(v); } catch { /* local lock remains */ } };
  return { locked, busy, setBusy, inFlight, begin, finish, unknown };
}

function UnknownNotice({ eventId }: { eventId?: string | null }) {
  return <Notice tone="warn" title="Hasil penyimpanan belum pasti">
    Belum bisa dipastikan apakah catatan terakhir tersimpan. Jangan kirim ulang agar tidak tercatat dua kali.
    Periksa <Link to={eventId ? `/riwayat/${eventId}` : '/riwayat'}>Riwayat</Link>, atau minta bantuan petugas berwenang. Formulir tetap terkunci sampai ada konfirmasi.
  </Notice>;
}

function ErrorSummary({ errors }: { errors: Record<string, string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const list = Object.entries(errors);
  useEffect(() => { if (list.length) ref.current?.focus(); }, [errors]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return null;
  return <div ref={ref} tabIndex={-1} role="alert" className="mb-4 rounded-[3px] border border-fx-danger-line bg-fx-danger-soft px-3 py-2.5 text-[13px] text-fx-danger outline-none">
    <p className="font-semibold">Periksa {list.length} isian sebelum menyimpan</p>
    <ul className="mt-1 list-disc pl-5">{list.map(([k, m]) => <li key={k}><a href={`#${k}`} className="text-fx-danger">{m}</a></li>)}</ul>
  </div>;
}

/* ------------------------------------------------------------------ new event */
function NewEvent({ invalid, workflow }: { invalid: boolean; workflow?: Workflow }) {
  const navigate = useNavigate();
  const guard = useWriteGuard();
  const saved = useRef(false);   // after a confirmed save, no further submit may reuse this draft
  const [type, setType] = useState<EventInput['event_type'] | ''>('');
  const [at, setAt] = useState('');
  const [stage, setStage] = useState('');
  const [step, setStep] = useState('');
  const [opDate, setOpDate] = useState(workflow?.operationDate ?? '');
  const [edibility, setEdibility] = useState('');
  const [source, setSource] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fb, setFb] = useState<Feedback>(null);
  const [recent] = useResource(s => listBackendEvents({}, s), [authSnapshot().site]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (guard.inFlight.current || guard.locked || saved.current) return;
    const next: Record<string, string> = {};
    if (!type) next['jenis'] = 'Pilih jenis kejadian.';
    if (!at || !isAwareTimestamp(at)) next['waktu-d'] = 'Isi tanggal dan jam kejadian.';
    if (edibility && !source.trim()) next['sumber-klasifikasi'] = 'Isi sumber penilaian bagian pangan, atau kosongkan pilihan bagian pangan.';
    const input: EventInput = { organization_id: SYNTHETIC_ORG_ID, site_id: authSnapshot().site, event_type: type as EventInput['event_type'], occurred_at: at,
      stage_code: stage, process_step: step, operation_date: opDate,
      ...(edibility ? { edibility_status: edibility as EventInput['edibility_status'], classification_source: source } : {}) };
    if (!Object.keys(next).length) Object.assign(next, Object.fromEntries(Object.entries(eventErrors(input)).map(([k, m]) => [k === 'occurred_at' ? 'waktu-d' : k, m])));
    setErrors(next); if (Object.keys(next).length) return;
    guard.inFlight.current = true; guard.setBusy(true); setFb(null);
    try {
      if (!guard.begin({ operation: 'event', eventId: null, state: 'pending' })) { setFb({ tone: 'danger', text: 'Penyimpanan sesi tidak tersedia. Tidak ada yang dikirim.' }); return; }
      const result = await createBackendEvent(input);
      if (result.kind === 'saved') { saved.current = true; navigate(captureHref(workflow?.path ?? '/catat', result.value.event_id) + '&baru=1', { replace: true }); guard.finish(); }
      else if (result.kind === 'rejected') { guard.finish(); setFb({ tone: 'danger', text: 'Kejadian ditolak server. Periksa isian lalu coba lagi.' }); }
      else { guard.unknown({ operation: 'event', eventId: null, state: 'unknown' }); }
    } finally { guard.inFlight.current = false; guard.setBusy(false); }
  }

  if (!permits('event.create')) return <><PageHeader title="Catat kejadian" /><Notice tone="info" title="Akun ini hanya dapat membaca">Anda dapat melihat <Link to="/riwayat">Riwayat</Link>, tetapi tidak dapat mencatat kejadian baru.</Notice></>;
  const recentEvents = recent.status === 'ready' ? [...recent.data.events].slice(0, 6) : [];
  return <>
    <PageHeader title="Catat kejadian" description="Mulai dari satu kejadian. Berat ditambahkan sesudahnya, dan boleh ditimbang ulang kapan saja tanpa membuat kejadian baru." />
    {invalid && <Notice tone="warn" className="mb-4">Kejadian pada tautan tidak dikenali, jadi Anda diarahkan ke formulir kejadian baru.</Notice>}
    {guard.locked && !guard.busy && <div className="mb-4"><UnknownNotice /></div>}
    {fb && <Notice tone={fb.tone} className="mb-4">{fb.text}</Notice>}
    <ol className="mb-6 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-fx-ink3" aria-label="Tahapan">
      <li aria-current="step" className="font-semibold text-fx-ink">1. Catat kejadian</li><li>2. Tambah pengukuran</li><li>3. Tinjau di riwayat</li>
    </ol>
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]">
      <form onSubmit={e => { void submit(e); }} noValidate className="space-y-5" aria-label="Kejadian baru">
        <ErrorSummary errors={errors} />
        <fieldset id="jenis" tabIndex={-1} className="min-w-0 space-y-2 border-0 p-0">
          <legend className="mb-1 p-0 text-[13px] font-medium">Apa yang terjadi?</legend>
          {(['at_risk_surplus', 'actual_loss_discard'] as const).map(v => <Radio key={v} name="jenis" value={v} checked={type === v} onChange={() => setType(v)} label={EVENT_TYPE[v]} hint={EVENT_TYPE_HINT[v]} />)}
        </fieldset>
        <TimeField id="waktu" label="Kapan terjadi?" value={at} onChange={setAt} error={errors['waktu-d']} />
        <details className="border-y border-fx-line px-1 py-1">
          <summary className="min-h-11 py-1 text-[13px] font-medium lg:min-h-9">Detail tambahan (opsional)</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field id="tahap" label="Tahap kegiatan">{p => <select {...p} value={stage} onChange={e => setStage(e.target.value)}><option value="">Belum dicatat</option>{STAGE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</Field>
            <Field id="aktivitas" label="Aktivitas saat kejadian" hint="Contoh: selesai memasak satu batch.">{p => <input {...p} value={step} onChange={e => setStep(e.target.value)} maxLength={200} />}</Field>
            <Field id="tgl-kegiatan" label="Tanggal kegiatan dapur" hint="Diisi sesuai catatan dapur, bisa berbeda dari tanggal kejadian." error={errors.operation_date}>{p => <input {...p} type="date" value={opDate} onChange={e => setOpDate(e.target.value)} />}</Field>
            <Field id="bagian" label="Bagian pangan">{p => <select {...p} value={edibility} onChange={e => setEdibility(e.target.value)}><option value="">Belum dicatat</option>{Object.entries(EDIBILITY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>
            {edibility && <div className="sm:col-span-2"><Field id="sumber-klasifikasi" label="Sumber penilaian bagian pangan" hint="Catat prosedur atau petugas yang menilai. Tidak diisi otomatis." error={errors['sumber-klasifikasi'] ?? errors.classification_source}>{p => <input {...p} value={source} onChange={e => setSource(e.target.value)} />}</Field></div>}
          </div>
        </details>
        <div className="flex items-center gap-3 pt-1">
          <Button type="submit" variant="primary" busy={guard.busy} disabled={guard.locked}>Simpan kejadian</Button>
          {guard.busy && <span role="status" className="text-[13px] text-fx-ink3">Menyimpan… jangan tutup halaman.</span>}
        </div>
      </form>
      <aside aria-label="Tambah ke kejadian yang ada">
        <Section id="ada" title="Tambah pengukuran ke kejadian yang ada" description="Menimbang ulang? Pilih kejadiannya. Kejadian tetap satu.">
          {recent.status === 'loading' && <Loading label="Memuat kejadian terakhir…" />}
          {recent.status === 'error' && <Notice tone="danger">{recent.message}</Notice>}
          {recent.status === 'ready' && recentEvents.length === 0 && <EmptyState title="Belum ada kejadian" why="Catat kejadian pertama di formulir ini." />}
          {recentEvents.length > 0 && <ul className="divide-y divide-fx-line border-y border-fx-line">
            {recentEvents.map(ev => <li key={ev.event_id}><Link to={captureHref(workflow?.path ?? '/catat', ev.event_id)} className="block min-h-12 px-1 py-2 text-fx-ink no-underline hover:bg-fx-sunken hover:text-fx-ink">
              <span className="block font-medium">{EVENT_TYPE[ev.event_type] ?? ev.event_type}</span>
              <span className="num block text-[13px] text-fx-ink3">{formatDateTime(ev.occurred_at)}</span></Link></li>)}
          </ul>}
          <p className="mt-2 text-[13px]"><Link to="/riwayat">Cari di seluruh riwayat</Link></p>
        </Section>
      </aside>
    </div>
  </>;
}

/* ------------------------------------------------------------ add measurement */
type Draft = { status: BackendMeasurement['observation_status'] | ''; basis: MeasurementInput['mass_basis'] | ''; gross: string; tare: string; net: string;
  method: string; provenance: string; at: string; instrument: string; sample: string; lexeme: string };
const EMPTY: Draft = { status: '', basis: '', gross: '', tare: '', net: '', method: '', provenance: '', at: '', instrument: '', sample: '', lexeme: '' };

function AddMeasurement({ eventId }: { eventId: string }) {
  const [params] = useSearchParams();
  const guard = useWriteGuard();
  const [attempt, setAttempt] = useState(0);
  const [event] = useResource(s => readBackendEvent(eventId, s), [eventId]);
  const [history] = useResource(s => readBackendMeasurements(eventId, s), [eventId, attempt]);
  const [d, setD] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fb, setFb] = useState<Feedback>(params.get('baru') ? { tone: 'success', text: 'Kejadian tersimpan. Sekarang tambahkan pengukurannya, atau lewati dan tambahkan nanti.' } : null);
  const absent = ABSENT.has(d.status);
  const list = useMemo(() => history.status === 'ready' ? newestFirst(history.data) : [], [history]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }));

  const g = norm(d.gross), t = norm(d.tare), n = norm(d.net);
  const expected = !absent && isDecimalText(g) && isDecimalText(t) ? subtractDecimal(g, t) : null;
  const mismatch = expected !== null && isDecimalText(n) && equalDecimal(expected, n) === false;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (guard.inFlight.current || guard.locked) return;
    const next: Record<string, string> = {};
    if (!d.status) next.status = 'Pilih hasil pengukuran.';
    if (!d.basis) next.basis = 'Pilih keadaan pangan saat ditimbang.';
    if (d.status && !absent) {
      for (const [k, v, label] of [['gross', g, 'berat total'], ['tare', t, 'berat wadah'], ['net', n, 'berat pangan']] as const)
        if (!isDecimalText(v)) next[k] = `Isi ${label} dengan angka, misalnya 2,40. Jangan memakai pemisah ribuan.`;
      if (d.status === 'measured_zero' && isDecimalText(n) && equalDecimal(n, '0') === false) next.net = 'Untuk hasil nol, berat pangan harus 0.';
    }
    if (!d.method.trim()) next.method = 'Isi cara berat diperoleh.';
    if (!d.provenance.trim()) next.provenance = 'Isi dari mana data berasal.';
    if (!d.at || !isAwareTimestamp(d.at)) next['waktu-d'] = 'Isi tanggal dan jam pengukuran.';
    const input: MeasurementInput = { observation_status: (d.status || 'observed') as MeasurementInput['observation_status'], mass_basis: (d.basis || 'raw') as MeasurementInput['mass_basis'],
      original_unit: 'kg', gross: absent ? null : g, tare: absent ? null : t, net: absent ? null : n, measurement_method: d.method.trim(), provenance: d.provenance.trim(), measured_at: d.at,
      ...(d.lexeme.trim() ? { original_value_lexeme: d.lexeme.trim() } : {}), ...(d.instrument.trim() ? { instrument_ref: d.instrument.trim() } : {}), ...(d.sample.trim() ? { sample_context: d.sample.trim() } : {}) };
    if (!Object.keys(next).length) Object.assign(next, Object.fromEntries(Object.entries(measurementErrors(input)).map(([k, m]) => [k, m])));
    setErrors(next); if (Object.keys(next).length) return;
    guard.inFlight.current = true; guard.setBusy(true); setFb(null);
    try {
      if (!guard.begin({ operation: 'measurement', eventId, state: 'pending' })) { setFb({ tone: 'danger', text: 'Penyimpanan sesi tidak tersedia. Tidak ada yang dikirim.' }); return; }
      const result = await createBackendMeasurement(eventId, input);
      if (result.kind === 'saved') { guard.finish(); setFb({ tone: 'success', text: 'Pengukuran tersimpan pada kejadian yang sama.' }); setD(EMPTY); setAttempt(a => a + 1); }
      else if (result.kind === 'rejected') { guard.finish(); setFb({ tone: 'danger', text: 'Pengukuran ditolak server, misalnya karena total − wadah tidak sama dengan berat pangan. Kejadian tetap tersimpan; perbaiki isian lalu coba lagi.' }); }
      else { guard.unknown({ operation: 'measurement', eventId, state: 'unknown' }); }
    } finally { guard.inFlight.current = false; guard.setBusy(false); }
  }

  const canWrite = permits('measurement.create');
  return <>
    <PageHeader title="Tambah pengukuran" description="Pengukuran ini ditambahkan pada kejadian yang sama. Kejadian tidak digandakan, dan pengukuran sebelumnya tidak diubah."
      actions={<Link to={`/riwayat/${eventId}`} className="text-[13px]">Lihat di riwayat</Link>} />
    {guard.locked && !guard.busy && <div className="mb-4"><UnknownNotice eventId={eventId} /></div>}
    {fb && <Notice tone={fb.tone} className="mb-4">{fb.text}</Notice>}
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]">
      <div>
        {event.status === 'loading' && <Loading label="Memuat kejadian…" />}
        {event.status === 'error' && <Notice tone="danger" title="Kejadian tidak dapat dibuka">{event.message} <Link to="/catat">Kembali ke catat kejadian</Link></Notice>}
        {event.status === 'ready' && <div className="mb-5 border-l-[3px] border-fx-accent bg-fx-surface py-1 pl-4">
          <p className="font-semibold">{EVENT_TYPE[event.data.event_type] ?? event.data.event_type} <span className="mono font-normal text-fx-ink3">#{shortRef(event.data.event_id)}</span></p>
          <p className="num text-[13px] text-fx-ink3">{formatDateTime(event.data.occurred_at)}</p>
        </div>}
        {!canWrite ? <Notice tone="info" title="Akun ini hanya dapat membaca">Anda tidak dapat menambah pengukuran.</Notice> : event.status === 'ready' && <form onSubmit={e => { void submit(e); }} noValidate className="space-y-5" aria-label="Pengukuran baru">
          <ErrorSummary errors={errors} />
          <fieldset id="status" tabIndex={-1} className="min-w-0 space-y-2 border-0 p-0">
            <legend className="mb-1 p-0 text-[15px] font-semibold">Apa hasil pengukurannya?</legend>
            {STATUS_ORDER.map(s => <Radio key={s} name="status" value={s} checked={d.status === s} label={OBSERVATION[s]} hint={OBSERVATION_HINT[s]}
              onChange={() => setD(x => ({ ...x, status: s, ...(ABSENT.has(s) ? { gross: '', tare: '', net: '' } : {}) }))} />)}
          </fieldset>
          <Field id="basis" label="Pangan dalam keadaan apa saat ditimbang?" error={errors.basis} hint="Keadaan berbeda tidak pernah dijumlahkan atau dikonversi.">
            {p => <select {...p} value={d.basis} onChange={e => set('basis', e.target.value as Draft['basis'])}><option value="">Pilih keadaan pangan</option>
              {BACKEND_MASS_BASES.map(b => <option key={b} value={b}>{MASS_BASIS[b]}</option>)}</select>}
          </Field>
          {absent ? <Notice tone="info">{d.status === 'missing' ? 'Angka berat dikosongkan. Berat belum dicatat bukan 0 kg.' : 'Angka berat dikosongkan. Tidak ditimbang bukan 0 kg.'}</Notice> : d.status && <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="gross" label="Berat total (kg)" hint="Pangan beserta wadah." error={errors.gross}>{p => <input {...p} inputMode="decimal" value={d.gross} onChange={e => set('gross', e.target.value)} />}</Field>
              <Field id="tare" label="Berat wadah (kg)" hint="Tidak otomatis nol." error={errors.tare}>{p => <input {...p} inputMode="decimal" value={d.tare} onChange={e => set('tare', e.target.value)} />}</Field>
              <Field id="net" label="Berat pangan (kg)" hint="Tanpa wadah." error={errors.net}>{p => <input {...p} inputMode="decimal" value={d.net} onChange={e => set('net', e.target.value)} />}</Field>
            </div>
            {expected !== null && !mismatch && <p className="num text-[13px] text-fx-ink3" role="status">Total − wadah = {formatKg(expected)}.</p>}
            {mismatch && <Notice tone="warn">Total − wadah = <span className="num font-medium">{formatKg(expected)}</span>, berbeda dari berat pangan yang diisi (<span className="num">{formatKg(n)}</span>). Server akan menolak jika tidak sesuai; periksa kembali angkanya.</Notice>}
          </div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="method" label="Cara berat diperoleh" error={errors.method}>{p => <><input {...p} list="cara" value={d.method} onChange={e => set('method', e.target.value)} /><datalist id="cara"><option value="Timbangan digital" /><option value="Timbangan manual" /><option value="Perkiraan visual" /></datalist></>}</Field>
            <Field id="provenance" label="Asal data" error={errors.provenance} hint="Siapa atau apa yang menjadi sumber angka.">{p => <><input {...p} list="asal" value={d.provenance} onChange={e => set('provenance', e.target.value)} /><datalist id="asal"><option value="Catatan petugas dapur" /><option value="Pembacaan timbangan" /><option value="Lembar catatan manual" /></datalist></>}</Field>
          </div>
          <TimeField id="waktu" label="Kapan diukur?" value={d.at} onChange={v => set('at', v)} error={errors['waktu-d']} />
          <details className="border-y border-fx-line px-1 py-1">
            <summary className="min-h-11 py-1 text-[13px] font-medium lg:min-h-9">Alat dan catatan sumber (opsional)</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <Field id="alat" label="Kode alat">{p => <input {...p} value={d.instrument} onChange={e => set('instrument', e.target.value)} />}</Field>
              <Field id="sampel" label="Konteks sampel">{p => <input {...p} value={d.sample} onChange={e => set('sample', e.target.value)} />}</Field>
              <Field id="lexeme" label="Angka seperti diketik" hint="Disimpan apa adanya.">{p => <input {...p} inputMode="decimal" value={d.lexeme} onChange={e => set('lexeme', e.target.value)} />}</Field>
            </div>
          </details>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" busy={guard.busy} disabled={guard.locked}>Simpan pengukuran</Button>
            {guard.busy && <span role="status" className="text-[13px] text-fx-ink3">Menyimpan… jangan tutup halaman.</span>}
          </div>
        </form>}
      </div>
      <aside aria-label="Pengukuran sebelumnya">
        <Section id="sebelumnya" title="Pengukuran pada kejadian ini" description={history.status === 'ready' ? `${list.length} tercatat. Tidak dijumlahkan.` : undefined}>
          {history.status === 'loading' && <Loading label="Memuat…" />}
          {history.status === 'error' && <Notice tone="danger">{history.message}</Notice>}
          {history.status === 'ready' && list.length === 0 && <EmptyState title="Belum ada pengukuran" why="Ini akan menjadi pengukuran pertama. Sebelum itu, kejadian dianggap belum ditimbang, bukan 0 kg." />}
          {list.length > 0 && <ol className="divide-y divide-fx-line border-y border-fx-line">{list.map(m => <li key={m.measurement_id} className={`border-l-[3px] py-2.5 pl-3 text-[14px] ${m.observation_status === 'observed' || m.observation_status === 'measured_zero' ? 'border-fx-accent' : m.observation_status === 'estimated' ? 'border-fx-warn' : 'border-fx-line2'}`}>
            <div className="flex flex-wrap items-center gap-2"><Badge tone={m.observation_status === 'observed' || m.observation_status === 'measured_zero' ? 'accent' : m.observation_status === 'estimated' ? 'warn' : 'neutral'}>{OBSERVATION[m.observation_status]}</Badge>
              <span className="text-fx-ink3">{MASS_BASIS[m.mass_basis]}</span></div>
            <p className="num mt-1 font-medium">{ABSENT.has(m.observation_status) ? 'Belum ada angka berat' : formatKg(m.net)} <span className="block text-[13px] font-normal text-fx-ink3">{formatDateTime(m.measured_at)}</span></p>
          </li>)}</ol>}
          {history.status === 'ready' && list.length > 0 && <p className="mt-2 flex items-center gap-1.5 text-[13px] text-fx-ink3"><CheckCircle2 aria-hidden size={13} />Pengukuran ulang tetap bagian dari kejadian yang sama.</p>}
        </Section>
      </aside>
    </div>
  </>;
}
