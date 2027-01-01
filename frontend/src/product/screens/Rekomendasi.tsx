import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { authSnapshot, permits } from '@/backend/auth';
import { acknowledgeBackendRecommendation, evaluateRecommendations, readRecommendations } from '@/backend/p1';
import AlertSourcePanel from '@/components/alerts/AlertSourcePanel';
import GroundedContextPanel from '@/components/alerts/GroundedContextPanel';
import CopilotPanel from '@/components/alerts/CopilotPanel';
import { alertContextKey } from '@/components/alerts/useAlertSource';
import { ALERT_DISCLAIMER } from '@/components/alerts/alertMessages';
import { useResource } from '../adapters/useResource';
import { listBackendEvents } from '@/backend/client';
import { buildEventRows } from '../adapters/events';
import { buildRecRows, recAbout, recTargetHref, type RecRow } from '../adapters/recommendations';
import { formatDateTime } from '../lib/format';
import { Badge, Button, EmptyState, Field, Loading, Notice, PageHeader, Section } from '../ui/primitives';

type Filter = 'semua' | 'open' | 'reviewed';

/** Recommendations: structural, rule-based alerts. Pick one to see its source, grounded facts and the deterministic Copilot. */
export default function Rekomendasi() {
  const [params, setParams] = useSearchParams();
  const context = authSnapshot();
  const site = context.site;
  const canAck = permits('alert.ack');
  const selectedId = params.get('pilih');
  const [filter, setFilter] = useState<Filter>('semua');
  const [revision, setRevision] = useState(0);
  const [recs, reload] = useResource(s => readRecommendations(site, s), [site, revision]);
  const rows = useMemo(() => recs.status === 'ready' ? buildRecRows(recs.data) : [], [recs]);
  const [events] = useResource(s => listBackendEvents({}, s), [site]);
  const eventById = useMemo(() => new Map((events.status === 'ready' ? buildEventRows(events.data.events, null) : []).map(e => [e.id, e])), [events]);
  const aboutOf = (r: RecRow) => recAbout(r, eventById);
  const visible = rows.filter(r => filter === 'semua' || (filter === 'open' ? r.open : !r.open));
  const selected = rows.find(r => r.id === selectedId) ?? null;
  const select = (id: string | null) => { const n = new URLSearchParams(params); if (id) n.set('pilih', id); else n.delete('pilih'); setParams(n, { replace: false }); };

  const [evalBusy, setEvalBusy] = useState(false);
  const evalFlight = useRef(false);
  const evalPath = `/p2/v0.1/recommendations/evaluate?site_id=${encodeURIComponent(site)}`;
  const pending = (path: string) => { try { return !!sessionStorage.getItem(`fwi-p1-pending:${context.session!.principal_id}:${site}:${path}`); } catch { return true; } };
  const [evalLocked, setEvalLocked] = useState(() => pending(evalPath));
  const [fb, setFb] = useState<{ tone: 'success' | 'danger' | 'warn'; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function evaluate() {
    if (!canAck || evalFlight.current || evalLocked || pending(evalPath)) { setFb({ tone: 'danger', text: 'Pemeriksaan tidak dikirim: izin atau pengaman operasi belum mengizinkan.' }); return; }
    evalFlight.current = true; setEvalBusy(true); setFb(null); setNote(null);
    try {
      const r = await evaluateRecommendations();
      if (r.kind === 'saved') { setRevision(n => n + 1); setNote(`${r.value.alerts.length} rekomendasi dihasilkan; ${r.value.insufficient.length} target belum cukup datanya untuk disimpulkan. Hasil “data belum cukup” tidak disimpan.`); }
      else { if (r.kind === 'unknown') setEvalLocked(true); setFb({ tone: r.kind === 'rejected' ? 'danger' : 'warn', text: r.kind === 'rejected' ? 'Pemeriksaan ditolak server.' : 'Hasil pemeriksaan belum pasti. Jangan kirim ulang.' }); }
    } catch { setEvalLocked(true); setFb({ tone: 'warn', text: 'Hasil pemeriksaan belum pasti. Jangan kirim ulang.' }); }
    finally { evalFlight.current = false; setEvalBusy(false); }
  }


  return <>
    <div className={selected ? 'hidden lg:block' : undefined}>
      <PageHeader title="Rekomendasi" description="Peringatan berbasis aturan tetap tentang kelengkapan dan kecocokan catatan. Ini bukan prediksi dan bukan bukti masalah selesai."
        actions={canAck ? <Button variant="primary" busy={evalBusy} disabled={evalLocked} onClick={() => { void evaluate(); }}>Periksa sekarang</Button> : undefined} />
    </div>
    {fb && <Notice tone={fb.tone} className="mb-4">{fb.text}</Notice>}
    {note && <Notice tone="info" className="mb-4">{note}</Notice>}
    {evalLocked && <Notice tone="warn" className="mb-4">Pemeriksaan terakhir belum terkonfirmasi. Jangan kirim ulang; muat ulang daftar untuk melihat hasil tersimpan.</Notice>}
    <div className={selected ? 'grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_30rem]' : undefined}>
      <div className={selected ? 'hidden min-w-0 lg:block' : undefined}>
        <div role="group" aria-label="Saring status" className="mb-3 flex flex-wrap gap-2">
          {([['semua', 'Semua'], ['open', 'Perlu ditinjau'], ['reviewed', 'Sudah ditinjau']] as const).map(([v, l]) =>
            <Button key={v} variant={filter === v ? 'primary' : 'secondary'} aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}</Button>)}
        </div>
        {recs.status === 'loading' && <Loading label="Memuat rekomendasi…" />}
        {recs.status === 'error' && <Notice tone="danger" title="Rekomendasi belum dapat dimuat">{recs.message} <Button className="ml-2" onClick={reload}>Coba lagi</Button></Notice>}
        {recs.status === 'ready' && visible.length === 0 && <EmptyState title={rows.length === 0 ? 'Belum ada rekomendasi' : 'Tidak ada yang cocok'}
          why={rows.length === 0 ? 'Rekomendasi muncul setelah pemeriksaan aturan menemukan catatan yang perlu ditinjau.' : 'Ubah saringan status untuk melihat rekomendasi lain.'}
          action={rows.length === 0 && canAck ? <Button variant="primary" busy={evalBusy} disabled={evalLocked} onClick={() => { void evaluate(); }}>Periksa sekarang</Button> : undefined} />}
        {visible.length > 0 && <ul aria-label="Daftar rekomendasi" className="divide-y divide-fx-line border-y border-fx-line">
          {visible.map(r => <li key={r.id} data-selected={r.id === selectedId} className={`flex items-stretch gap-4 py-3 ${r.id === selectedId ? 'bg-fx-accent-soft' : ''}`}>
            <span aria-hidden className={`w-[3px] flex-none ${r.open ? 'bg-fx-warn' : 'bg-fx-line2'}`} />
            <div className="min-w-0 flex-1">
              <button type="button" aria-current={r.id === selectedId ? 'true' : undefined} onClick={() => select(r.id)}
                className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-left text-[16px] font-semibold text-fx-accent underline underline-offset-2 lg:min-h-8">{r.title}</button>
              <p className="text-[14px] text-fx-ink2">{aboutOf(r)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fx-ink3">
                <Badge tone={r.open ? 'warn' : 'neutral'}>{r.stateLabel}</Badge>
                <span className="num">{formatDateTime(r.recordedAt)}</span></p>
            </div>
          </li>)}
        </ul>}
      </div>
      {selected && <RecDetail key={`${alertContextKey(context)}:${selected.id}`} rec={selected} about={aboutOf(selected)} canAck={canAck} onBack={() => select(null)} onChanged={() => setRevision(n => n + 1)} />}
    </div>
  </>;
}

function RecDetail({ rec, about, canAck, onBack, onChanged }: { rec: RecRow; about: string; canAck: boolean; onBack: () => void; onChanged: () => void }) {
  const context = authSnapshot();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [rec.id]);
  const ackPath = `/p2/v0.1/recommendations/${encodeURIComponent(rec.id)}/acknowledge`;
  const pending = () => { try { return !!sessionStorage.getItem(`fwi-p1-pending:${context.session!.principal_id}:${context.site}:${ackPath}`); } catch { return true; } };
  const [action, setAction] = useState<'acknowledged' | 'dismissed'>('acknowledged');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const [unknown, setUnknown] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const locked = unknown || pending();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (flight.current || locked) return;
    if (!reason.trim()) { setErr('Isi alasan tinjauan. Alasan tercatat bersama tindakan.'); return; }
    if (reason.length > 300) { setErr('Alasan maksimal 300 karakter.'); return; }
    setErr(''); setDone(''); flight.current = true; setBusy(true);
    try {
      const r = await acknowledgeBackendRecommendation(rec.id, { state: action, reason: reason.trim() });
      if (r.kind === 'saved') { setDone('Tinjauan tercatat. Ini bukan bukti masalah selesai, dan catatan sumber tidak berubah.'); setReason(''); onChanged(); }
      else if (r.kind === 'rejected') setErr('Tinjauan ditolak server.');
      else { setUnknown(true); }
    } catch { setUnknown(true); } finally { flight.current = false; setBusy(false); }
  }

  return <article aria-label="Rincian rekomendasi" className="min-w-0 space-y-4 lg:border-l lg:border-fx-line lg:pl-8">
    <Button variant="ghost" className="lg:hidden" onClick={onBack}>Kembali ke daftar</Button>
    <header>
      <h2 ref={heading} tabIndex={-1} className="fx-serif text-[24px] font-medium leading-tight outline-none">{rec.title}</h2>
      <p className="mt-1 text-[15px] font-medium">{about}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2"><Badge tone={rec.open ? 'warn' : 'neutral'}>{rec.stateLabel}</Badge></div>
    </header>
    <section aria-label="Apa yang ditemukan" className="border-l-[3px] border-fx-warn pl-4">
      <h3 className="text-[15px] font-semibold">Apa yang ditemukan</h3>
      <p className="mt-0.5 text-[15px]">{rec.explanation}</p>
    </section>
    <section aria-label="Mengapa muncul">
      <h3 className="text-[15px] font-semibold">Mengapa muncul</h3>
      <p className="mt-0.5 text-[14px] text-fx-ink2">Aturan tetap memeriksa {rec.targetLabel.toLowerCase()} ini dan menyimpan hasilnya pada <span className="num">{formatDateTime(rec.recordedAt)}</span>. Ini pemeriksaan kelengkapan, bukan prediksi.</p>
      <details className="mt-1 text-[13px] text-fx-ink3"><summary className="min-h-7 max-lg:min-h-11 cursor-pointer">Rincian teknis aturan</summary>
        <p className="mono mt-1 break-all">{rec.source.rule_code}, versi {rec.ruleVersion}</p></details>
      {rec.source.ack_reason && <p className="mt-1 text-[14px] text-fx-ink2">Alasan tinjauan: {rec.source.ack_reason}</p>}
    </section>
    <Notice tone="info">{ALERT_DISCLAIMER}</Notice>
    <div className="fx-panels space-y-1">
      <details open className="pt-3">
        <summary className="min-h-11 py-1 text-[15px] font-semibold lg:min-h-9">Bukti yang dipakai</summary>
        <p className="mb-1 mt-1 text-[13px] text-fx-ink3">Teks dari sistem dikutip apa adanya sebagai data, bukan perintah.</p>
        <AlertSourcePanel alert={rec.source} />
        <GroundedContextPanel recommendationId={rec.id} siteId={rec.source.site_id}
          expected={{ target_type: rec.source.target_type, target_ref: rec.source.target_ref, rule_version: rec.source.rule_version }} />
      </details>
      <CopilotPanel recommendationId={rec.id} siteId={rec.source.site_id} expected={{ rule_version: rec.source.rule_version }} />
    </div>
    <section aria-label="Tindakan berikut"><h3 className="text-[15px] font-semibold">Tindakan berikut</h3>
      <ul className="mt-1 space-y-1 text-[14px]"><li><Link to={recTargetHref(rec)}>Buka {rec.targetLabel.toLowerCase()} terkait</Link></li>
        <li><Link to={`/bukti${rec.targetType === 'waste_event' ? `?kejadian=${rec.targetRef}` : ''}`}>Lihat atau tambah bukti pendukung</Link></li></ul></section>
    {canAck && rec.open && <Section id="tinjau" title="Catat tinjauan">
      <form onSubmit={e => { void submit(e); }} noValidate className="space-y-3">
        <Field id="tindakan" label="Tindakan">{p => <select {...p} value={action} onChange={e => setAction(e.target.value as typeof action)}><option value="acknowledged">Sudah ditinjau</option><option value="dismissed">Tutup (tidak relevan)</option></select>}</Field>
        <Field id="alasan" label="Alasan" error={err} hint="Wajib, maksimal 300 karakter.">{p => <textarea {...p} rows={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />}</Field>
        <Button type="submit" variant="primary" busy={busy} disabled={locked}>Simpan tinjauan</Button>
        {done && <Notice tone="success">{done}</Notice>}
        {locked && <Notice tone="warn">Hasil tinjauan terakhir belum pasti. Jangan kirim ulang; muat ulang daftar untuk memeriksa.</Notice>}
      </form>
    </Section>}
  </article>;
}
