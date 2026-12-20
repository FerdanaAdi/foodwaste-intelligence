import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { readBackendDataQuality, type DataQualityFilters, type DataQualityRecord } from '@/backend/client';
import { authSnapshot } from '@/backend/auth';
import { isISODate } from '@/backend/contract';
import { useResource } from '../adapters/useResource';
import { ATTENTION_LABEL, ATTENTION_WHY, attentionOf, type Attention } from '../adapters/events';
import { EVENT_TYPE, OBSERVATION } from '../lib/vocab';
import { formatDateTime } from '../lib/format';
import { Badge, Button, ButtonLink, EmptyState, Facts, Field, Loading, Notice, PageHeader, Section } from '../ui/primitives';
import { DataTable, type Col } from '../ui/DataTable';
import { StatusBar } from '../ui/StatusBar';

const VALIDATION: Record<string, string> = { accepted: 'Diterima', rejected: 'Ditolak', pending: 'Menunggu', needs_review: 'Perlu ditinjau', unvalidated: 'Belum dinilai' };
type Finding = DataQualityRecord & { attention: Attention };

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

  const findings: Finding[] = useMemo(() => dq.status !== 'ready' ? [] : dq.data.records
    .map(r => ({ ...r, attention: attentionOf(r.measurement_ids.length, r.observation_statuses) }))
    .filter(r => r.attention !== 'ok'), [dq]);
  const order: Attention[] = ['no_measurement', 'no_weight', 'estimate_only'];
  const columns: Col<Finding>[] = [
    { id: 'kejadian', header: 'Kejadian', cell: r => <Link to={`/riwayat/${r.event_id}`} className="font-medium">{EVENT_TYPE[r.event_type] ?? r.event_type}</Link> },
    { id: 'waktu', header: 'Waktu', sort: r => r.occurred_at ? Date.parse(r.occurred_at) : 0, cell: r => <span className="num">{formatDateTime(r.occurred_at)}</span> },
    { id: 'temuan', header: 'Temuan', sort: r => order.indexOf(r.attention), cell: r => <div><Badge tone="warn">{ATTENTION_LABEL[r.attention]}</Badge><p className="mt-1 text-[13px] text-fx-ink3">{ATTENTION_WHY[r.attention]}</p></div> },
    { id: 'aksi', header: 'Tindakan', cell: r => <Link to={`/catat?kejadian=${r.event_id}`}>Tambah pengukuran</Link> },
  ];
  const validation = dq.status === 'ready' ? Object.entries(dq.data.summary.validation_counts) : [];

  return <>
    <PageHeader title="Mutu data" description="Seberapa lengkap catatan Anda. Halaman ini menghitung catatan, bukan sisa pangan, dan tidak menampilkan indikator kinerja." />
    <form aria-label="Saring mutu data" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:max-w-2xl" onSubmit={e => e.preventDefault()}>
      <Field id="mq-dari" label="Tanggal kegiatan dari">{p => <input {...p} type="date" value={params.get('operation_date_from') ?? ''} onChange={e => set('operation_date_from', e.target.value)} />}</Field>
      <Field id="mq-sampai" label="Sampai">{p => <input {...p} type="date" min={params.get('operation_date_from') ?? undefined} value={params.get('operation_date_to') ?? ''} onChange={e => set('operation_date_to', e.target.value)} />}</Field>
      <div className="col-span-2 flex items-end sm:col-span-1"><Button onClick={() => setParams({}, { replace: true })} disabled={![...params.keys()].length}>Hapus saringan</Button></div>
    </form>
    {dq.status === 'loading' && <Loading label="Menghitung mutu data…" />}
    {dq.status === 'error' && <Notice tone="danger" title="Mutu data belum dapat dimuat">{dq.message} <Button className="ml-2" onClick={reload}>Coba lagi</Button></Notice>}
    {dq.status === 'ready' && <div className="grid gap-x-12 gap-y-2 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div>
        <Section id="temuan" title="Perlu dilengkapi" description="Kejadian yang belum punya hasil timbang. Tidak ada yang dianggap nol.">
          {findings.length === 0
            ? <EmptyState title={dq.data.summary.event_count === 0 ? 'Belum ada kejadian pada saringan ini' : 'Tidak ada yang perlu dilengkapi'}
                why={dq.data.summary.event_count === 0 ? 'Longgarkan saringan, atau catat kejadian pertama.' : 'Setiap kejadian pada saringan ini punya sedikitnya satu hasil timbang atau nol terukur.'}
                action={dq.data.summary.event_count === 0 ? <ButtonLink to="/catat" variant="primary">Catat kejadian</ButtonLink> : undefined} />
            : <DataTable caption="Kejadian yang perlu dilengkapi" rows={findings} columns={columns} getRowId={r => r.event_id} />}
        </Section>
      </div>
      <aside aria-label="Ringkasan mutu data" className="lg:border-l lg:border-fx-line lg:pl-8">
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
          {validation.length === 0 ? <p className="text-[13px] text-fx-ink3">Belum ada penilaian validasi tercatat. Ini tidak berarti data sudah lolos validasi.</p>
            : <Facts rows={validation.map(([k, v]) => [VALIDATION[k] ?? k, <span className="num font-medium">{v}</span>])} />}
        </Section>
      </aside>
    </div>}
  </>;
}
