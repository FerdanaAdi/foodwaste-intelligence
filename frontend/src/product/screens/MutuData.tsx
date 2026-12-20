import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { readBackendDataQuality, type DataQualityFilters, type DataQualityRecord } from '@/backend/client';
import { authSnapshot, permits } from '@/backend/auth';
import { isISODate } from '@/backend/contract';
import { useResource } from '../adapters/useResource';
import { ATTENTION_LABEL, ATTENTION_WHY, attentionOf, type Attention } from '../adapters/events';
import { EVENT_TYPE, OBSERVATION } from '../lib/vocab';
import { formatDateTime } from '../lib/format';
import { Badge, Button, ButtonLink, EmptyState, Facts, Field, Loading, Notice, PageHeader, Section } from '../ui/primitives';
import { StatusBar } from '../ui/StatusBar';

const VALIDATION: Record<string, string> = { accepted: 'Diterima', rejected: 'Ditolak', pending: 'Menunggu', needs_review: 'Perlu ditinjau', unvalidated: 'Belum dinilai' };
type Finding = DataQualityRecord & { attention: Attention };
type Gap = Exclude<Attention, 'ok' | 'unknown'>;

/** Triage order and the plain next step for each kind of gap. Nothing here is a mass or a KPI. */
const GAPS: Array<{ id: Gap; chip: string; heading: string; next: string }> = [
  { id: 'no_measurement', chip: 'Belum ada pengukuran', heading: 'Belum ada pengukuran sama sekali', next: 'Timbang lalu tambahkan pengukuran pada kejadian yang sama. Jika memang tidak ditimbang, catat “Tidak ditimbang” agar jelas bukan nol.' },
  { id: 'no_weight', chip: 'Tanpa angka berat', heading: 'Ada pengukuran, tetapi tanpa angka berat', next: 'Jika timbangan tersedia, tambahkan pengukuran berisi hasil timbang. Pengukuran lama tidak diubah.' },
  { id: 'estimate_only', chip: 'Hanya perkiraan', heading: 'Baru ada perkiraan berat', next: 'Ganti dengan hasil timbang bila bisa. Perkiraan tetap tercatat sebagai perkiraan.' },
];

export default function MutuData() {
  const [params, setParams] = useSearchParams();
  const site = authSnapshot().site;
  const filters: DataQualityFilters = useMemo(() => {
    const f: DataQualityFilters = {};
    const stage = params.get('stage_code'); if (stage) f.stage_code = stage;
    for (const k of ['operation_date_from', 'operation_date_to'] as const) { const v = params.get(k); if (v && isISODate(v)) f[k] = v; }
    return f;
  }, [params]);
  const [dq, reload] = useResource(s => readBackendDataQuality(s, filters), [site, JSON.stringify(filters)]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };
  const canMeasure = permits('measurement.create');

  const findings: Finding[] = useMemo(() => dq.status !== 'ready' ? [] : dq.data.records
    .map(r => ({ ...r, attention: attentionOf(r.measurement_ids.length, r.observation_statuses) }))
    .filter(r => r.attention !== 'ok' && r.attention !== 'unknown')
    .sort((a, b) => (b.occurred_at ? Date.parse(b.occurred_at) : 0) - (a.occurred_at ? Date.parse(a.occurred_at) : 0)), [dq]);
  const total = dq.status === 'ready' ? dq.data.records.length : 0;
  const complete = Math.max(0, total - findings.length);
  const gapParam = params.get('temuan');
  const only = GAPS.find(g => g.id === gapParam)?.id ?? null;
  const countOf = (g: Gap) => findings.filter(f => f.attention === g).length;
  const pick = (g: Gap | null) => set('temuan', g ?? '');
  const validation = dq.status === 'ready' ? Object.entries(dq.data.summary.validation_counts) : [];

  return <>
    <PageHeader title="Mutu data" description="Kejadian mana yang masih belum punya hasil timbang, apa artinya, dan langkah berikutnya. Halaman ini menghitung catatan, bukan sisa pangan, dan tidak menampilkan indikator kinerja." />
    <form aria-label="Saring mutu data" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:max-w-2xl" onSubmit={e => e.preventDefault()}>
      <Field id="mq-dari" label="Tanggal kegiatan dari">{p => <input {...p} type="date" value={params.get('operation_date_from') ?? ''} onChange={e => set('operation_date_from', e.target.value)} />}</Field>
      <Field id="mq-sampai" label="Sampai">{p => <input {...p} type="date" min={params.get('operation_date_from') ?? undefined} value={params.get('operation_date_to') ?? ''} onChange={e => set('operation_date_to', e.target.value)} />}</Field>
      <div className="col-span-2 flex items-end sm:col-span-1"><Button onClick={() => setParams({}, { replace: true })} disabled={![...params.keys()].length}>Hapus saringan</Button></div>
    </form>
    {dq.status === 'loading' && <Loading label="Menghitung mutu data…" />}
    {dq.status === 'error' && <Notice tone="danger" title="Mutu data belum dapat dimuat">{dq.message} <Button className="ml-2" onClick={reload}>Coba lagi</Button></Notice>}
    {dq.status === 'ready' && <div className="grid gap-x-12 gap-y-2 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div>
        <Section id="temuan" title="Perlu dilengkapi" description="Kejadian yang belum punya hasil timbang. Tidak ada yang dianggap nol.">
          {findings.length === 0
            ? <EmptyState title={total === 0 ? 'Belum ada kejadian pada saringan ini' : 'Tidak ada yang perlu dilengkapi'}
                why={total === 0 ? 'Longgarkan saringan, atau catat kejadian pertama.' : 'Setiap kejadian pada saringan ini punya sedikitnya satu hasil timbang atau nol terukur.'}
                action={total === 0 ? <ButtonLink to="/catat" variant="primary">Catat kejadian</ButtonLink> : undefined} />
            : <>
              <div role="group" aria-label="Jenis temuan" className="mb-4 flex flex-wrap gap-2">
                <Button variant={only === null ? 'primary' : 'secondary'} aria-pressed={only === null} onClick={() => pick(null)}>Semua temuan ({findings.length})</Button>
                {GAPS.filter(g => countOf(g.id) > 0).map(g => <Button key={g.id} variant={only === g.id ? 'primary' : 'secondary'} aria-pressed={only === g.id} onClick={() => pick(g.id)}>{g.chip} ({countOf(g.id)})</Button>)}
              </div>
              {GAPS.filter(g => (only === null || only === g.id) && countOf(g.id) > 0).map(g => <div key={g.id} className="mb-7">
                <h3 className="text-[16px] font-semibold">{g.heading} <span className="num font-normal text-fx-ink3">({countOf(g.id)})</span></h3>
                <p className="mt-0.5 max-w-2xl text-[14px] text-fx-ink2">{ATTENTION_WHY[g.id]} {g.next}</p>
                <ul className="mt-2 divide-y divide-fx-line border-y border-fx-line">
                  {findings.filter(f => f.attention === g.id).map(f => <li key={f.event_id} className="flex flex-wrap items-stretch gap-x-4 gap-y-2 py-3">
                    <span aria-hidden className="w-[3px] flex-none bg-fx-warn" />
                    <div className="min-w-0 flex-1 basis-60">
                      <Link to={`/riwayat/${f.event_id}`} className="text-[16px] font-semibold">{EVENT_TYPE[f.event_type] ?? f.event_type}</Link>
                      <p className="num text-[13px] text-fx-ink3">{formatDateTime(f.occurred_at)}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[14px]"><Badge tone="warn">{ATTENTION_LABEL[f.attention]}</Badge>
                        {f.observation_statuses.length > 0 && <span className="text-fx-ink3">Tercatat: {[...new Set(f.observation_statuses)].map(s => OBSERVATION[s as keyof typeof OBSERVATION] ?? s).join(', ')}</span>}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
                      {canMeasure && <ButtonLink to={`/catat?kejadian=${f.event_id}`} variant="primary">Tambah pengukuran</ButtonLink>}
                      <Link to={`/bukti?kejadian=${f.event_id}`}>Bukti pendukung</Link>
                      <Link to={`/tinjauan?kejadian=${f.event_id}`}>Ajukan tinjauan</Link>
                    </div>
                  </li>)}
                </ul>
              </div>)}
            </>}
        </Section>
      </div>
      <aside aria-label="Ringkasan mutu data" className="lg:border-l lg:border-fx-line lg:pl-8">
        <Section id="lengkap" title="Kelengkapan" description="Dihitung server dari catatan tersimpan pada saringan ini.">
          <p className="text-[14px]"><span className="num text-[28px] font-semibold">{complete}</span> dari <span className="num font-medium">{total}</span> kejadian sudah punya hasil timbang atau nol terukur.</p>
          {total > 0 && <div role="img" aria-label={`${complete} dari ${total} kejadian lengkap`} className="mt-2 flex h-2 bg-fx-sunken"><span className="bg-fx-accent" style={{ width: `${(complete / total) * 100}%` }} /></div>}
        </Section>
        <Section id="angka" title="Angka tercatat">
          <Facts rows={[
            ['Kejadian', <span className="num font-medium">{dq.data.summary.event_count}</span>],
            ['Pengukuran', <span className="num font-medium">{dq.data.summary.measurement_count}</span>],
            ['Kejadian tanpa pengukuran', <span className="num font-medium">{dq.data.summary.unmeasured_event_count}</span>],
            ['Perlu perhatian (server)', <span className="num font-medium">{dq.data.summary.needs_attention_count}</span>],
          ]} />
        </Section>
        <Section id="status" title="Status pengukuran"><StatusBar counts={dq.data.summary.observation_counts} />
          <p className="mt-3 text-[13px] text-fx-ink3">{OBSERVATION.missing} dan {OBSERVATION.not_measured.toLowerCase()} bukan 0 kg. Hanya “{OBSERVATION.measured_zero}” berarti nol sungguhan.</p></Section>
        <Section id="validasi" title="Penilaian validasi">
          {validation.length === 0 ? <p className="text-[14px] text-fx-ink3">Belum ada penilaian validasi tercatat. Ini tidak berarti data sudah lolos validasi.</p>
            : <Facts rows={validation.map(([k, v]) => [VALIDATION[k] ?? k, <span className="num font-medium">{v}</span>])} />}
        </Section>
      </aside>
    </div>}
  </>;
}
