import { useMemo } from 'react';
import { Link } from 'react-router';
import { ChevronRight, ClipboardList, Sparkles } from 'lucide-react';
import { listBackendEvents, readBackendDataQuality } from '@/backend/client';
import { authSnapshot } from '@/backend/auth';
import { readRecommendations } from '@/backend/p1';
import { useResource } from '../adapters/useResource';
import { ATTENTION_LABEL, buildEventRows, type EventRow } from '../adapters/events';
import { buildRecRows, buildTasks } from '../adapters/recommendations';
import { formatDateTime } from '../lib/format';
import { Badge, ButtonLink, EmptyState, Facts, Loading, Notice, PageHeader, Section } from '../ui/primitives';
import { DataTable, type Col } from '../ui/DataTable';
import { StatusBar } from '../ui/StatusBar';

const attentionTone = (a: EventRow['attention']) => a === 'ok' ? 'accent' : a === 'unknown' ? 'neutral' : 'warn';

const COLUMNS: Col<EventRow>[] = [
  { id: 'waktu', header: 'Waktu', sort: r => Date.parse(r.occurredAt), cell: r => <Link to={`/riwayat/${r.id}`} className="num">{formatDateTime(r.occurredAt)}</Link> },
  { id: 'jenis', header: 'Jenis', cell: r => r.typeLabel },
  { id: 'tahap', header: 'Tahap', cell: r => r.stageLabel },
  { id: 'status', header: 'Pengukuran', cell: r => <Badge tone={attentionTone(r.attention)}>{ATTENTION_LABEL[r.attention]}</Badge> },
];

/** Start page: what needs follow-up first, then the latest records and the shape of the data. No invented totals. */
export default function Ringkasan() {
  const site = authSnapshot().site;
  const [events] = useResource(s => listBackendEvents({}, s), [site]);
  const [quality] = useResource(s => readBackendDataQuality(s), [site]);
  const [recs] = useResource(s => readRecommendations(site, s), [site]);

  const rows = useMemo(() => events.status === 'ready'
    ? buildEventRows(events.data.events, quality.status === 'ready' ? quality.data : null) : [], [events, quality]);
  const recRows = useMemo(() => recs.status === 'ready' ? buildRecRows(recs.data) : [], [recs]);
  const tasks = useMemo(() => buildTasks(rows, recRows), [rows, recRows]);
  const settled = events.status !== 'loading' && quality.status !== 'loading' && recs.status !== 'loading';

  return <>
    <PageHeader title="Ringkasan" description="Yang perlu ditindaklanjuti dan kejadian terbaru di lokasi dapur Anda."
      actions={<ButtonLink to="/catat" variant="primary">Catat kejadian</ButtonLink>} />
    <div className="grid gap-x-10 gap-y-2 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div>
        <Section id="tugas" title="Perlu ditindaklanjuti" description="Kejadian tanpa angka berat dan rekomendasi yang menunggu tinjauan.">
          {!settled && <Loading label="Memuat tugas…" />}
          {settled && (events.status === 'error' || recs.status === 'error') && <Notice tone="danger" className="mb-3">
            {events.status === 'error' ? events.message : recs.status === 'error' ? recs.message : ''} Daftar di bawah bisa belum lengkap.</Notice>}
          {settled && tasks.length === 0 && events.status !== 'error' && <EmptyState title="Tidak ada tugas saat ini"
            why={rows.length === 0 ? 'Belum ada kejadian di lokasi ini. Mulai dengan mencatat kejadian pertama.' : 'Semua kejadian terbaru sudah punya hasil timbang dan tidak ada rekomendasi terbuka.'}
            action={rows.length === 0 ? <ButtonLink to="/catat" variant="primary">Catat kejadian</ButtonLink> : undefined} />}
          {tasks.length > 0 && <ul className="divide-y divide-fx-line border-y border-fx-line">
            {tasks.slice(0, 8).map(t => <li key={t.id}>
              <Link to={t.href} className="flex min-h-14 items-center gap-3 px-1 py-2.5 text-fx-ink no-underline hover:bg-fx-sunken hover:text-fx-ink">
                {t.kind === 'recommendation' ? <Sparkles aria-hidden size={16} className="flex-none text-fx-warn" /> : <ClipboardList aria-hidden size={16} className="flex-none text-fx-warn" />}
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.title}</span>
                  <span className="block text-[13px] text-fx-ink3">{t.reason} · <span className="num">{formatDateTime(t.when)}</span></span></span>
                <ChevronRight aria-hidden size={16} className="flex-none text-fx-ink3" />
              </Link>
            </li>)}
          </ul>}
          {tasks.length > 8 && <p className="mt-2 text-[13px] text-fx-ink3">Menampilkan 8 dari {tasks.length} tugas.</p>}
        </Section>

        <Section id="terbaru" title="Kejadian terbaru" actions={<Link to="/riwayat" className="text-[13px]">Lihat semua riwayat</Link>}>
          {events.status === 'loading' && <Loading label="Memuat kejadian…" />}
          {events.status === 'error' && <Notice tone="danger">{events.message}</Notice>}
          {events.status === 'ready' && rows.length === 0 && <EmptyState title="Belum ada kejadian" why="Kejadian yang Anda catat akan muncul di sini." action={<ButtonLink to="/catat">Catat kejadian</ButtonLink>} />}
          {rows.length > 0 && <DataTable caption="Kejadian terbaru" rows={rows.slice(0, 6)} columns={COLUMNS} getRowId={r => r.id} />}
        </Section>
      </div>

      <aside aria-label="Kondisi data" className="lg:border-l lg:border-fx-line lg:pl-8">
        <Section id="kondisi" title="Kondisi data" description="Dihitung dari catatan tersimpan di lokasi ini.">
          {quality.status === 'loading' && <Loading label="Memuat…" />}
          {quality.status === 'error' && <Notice tone="danger">{quality.message}</Notice>}
          {quality.status === 'ready' && <>
            <Facts rows={[
              ['Kejadian', <span className="num font-medium">{quality.data.summary.event_count}</span>],
              ['Pengukuran', <span className="num font-medium">{quality.data.summary.measurement_count}</span>],
              ['Kejadian tanpa pengukuran', <span className="num font-medium">{quality.data.summary.unmeasured_event_count}</span>],
            ]} />
            <div className="mt-4"><StatusBar counts={quality.data.summary.observation_counts} /></div>
            <p className="mt-3 text-xs text-fx-ink3">“Belum dicatat” dan “Tidak ditimbang” bukan 0 kg. Hanya “Ditimbang, hasil nol” berarti benar-benar nol.</p>
            <Link to="/mutu-data" className="mt-3 inline-block text-[13px]">Buka mutu data</Link>
          </>}
        </Section>
        <Section id="rek" title="Rekomendasi">
          {recs.status === 'ready' && <p className="text-[13px]"><span className="num text-[22px] font-semibold">{recRows.filter(r => r.open).length}</span> perlu ditinjau
            dari <span className="num">{recRows.length}</span> tersimpan. <Link to="/rekomendasi">Buka rekomendasi</Link></p>}
          {recs.status === 'loading' && <Loading label="Memuat…" />}
          {recs.status === 'error' && <Notice tone="danger">{recs.message}</Notice>}
        </Section>
      </aside>
    </div>
  </>;
}
