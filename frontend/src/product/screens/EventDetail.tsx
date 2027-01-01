import { useMemo } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { readBackendEvent, readBackendMeasurements } from '@/backend/client';
import { permits } from '@/backend/auth';
import type { BackendMeasurement } from '@/backend/contract';
import { useResource } from '../adapters/useResource';
import { newestFirst } from '../adapters/events';
import { EDIBILITY, EVENT_TYPE, EVENT_TYPE_HINT, MASS_BASIS, OBSERVATION, OBSERVATION_HINT, stageLabel } from '../lib/vocab';
import { formatDate, formatDateTime, formatKg, shortRef } from '../lib/format';
import { dataOrigin } from '../lib/publicImport';
import { Badge, ButtonLink, EmptyState, Facts, Loading, Notice, Section } from '../ui/primitives';

const tone = (s: BackendMeasurement['observation_status']) =>
  s === 'observed' || s === 'measured_zero' ? 'accent' : s === 'estimated' ? 'warn' : 'neutral';
/** Evidence rail colour per measurement; the status is always also written as text in the badge. */
const RAIL = { accent: 'border-fx-accent', warn: 'border-fx-warn', neutral: 'border-fx-line2' } as const;

function MeasurementItem({ m }: { m: BackendMeasurement }) {
  const hasNumber = m.observation_status !== 'missing' && m.observation_status !== 'not_measured';
  return <li className={`border-l-[3px] py-4 pl-4 ${RAIL[tone(m.observation_status)]}`}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Badge tone={tone(m.observation_status)}>{OBSERVATION[m.observation_status]}</Badge>
      <span className="text-[13px] text-fx-ink3">{MASS_BASIS[m.mass_basis]}</span>
      <span className="num ml-auto text-[13px] text-fx-ink3">{formatDateTime(m.measured_at)}</span>
    </div>
    <p className="num mt-1.5 text-[24px] font-semibold leading-tight">
      {hasNumber ? formatKg(m.net) : <span className="text-[15px] font-medium text-fx-ink2">Belum ada angka berat</span>}
    </p>
    <p className="text-[14px] text-fx-ink3">{OBSERVATION_HINT[m.observation_status]}</p>
    {hasNumber && <p className="num mt-1 text-[14px] text-fx-ink2">Total dengan wadah {formatKg(m.gross)}, wadah {formatKg(m.tare)}, pangan {formatKg(m.net)}</p>}
    <p className="mt-1 text-[14px] text-fx-ink2"><Badge tone={dataOrigin(m.provenance) === 'PUBLIC' ? 'accent' : 'neutral'}>Asal data: {dataOrigin(m.provenance)}</Badge> Cara: {m.measurement_method}. Sumber: {m.provenance}.{m.instrument_ref ? ` Alat: ${m.instrument_ref}.` : ''}</p>
    {m.sample_context && <p className="mt-0.5 text-[13px] text-fx-ink3">Konteks: {m.sample_context}</p>}
    <details className="mt-1 text-[13px] text-fx-ink3"><summary>Rincian teknis</summary>
      <p className="mono mt-1 break-all">ID pengukuran: {m.measurement_id}</p>
      <p className="mt-0.5">Dicatat sistem: {formatDateTime(m.recorded_at)}{m.original_value_lexeme ? `. Nilai diketik: ${m.original_value_lexeme}` : ''}</p>
    </details>
  </li>;
}

/** One event and its separate measurements. Remeasurement is another measurement of the same event; nothing is summed. */
export default function EventDetail({ eventId: selectedId }: { eventId?: string } = {}) {
  const { eventId: routeId = '' } = useParams();
  const eventId = selectedId ?? routeId;
  const { search } = useLocation();
  const [event] = useResource(s => readBackendEvent(eventId, s), [eventId]);
  const [meas] = useResource(s => readBackendMeasurements(eventId, s), [eventId]);
  const list = useMemo(() => meas.status === 'ready' ? newestFirst(meas.data) : [], [meas]);
  const back = `/riwayat${search}`;

  return <article aria-label="Rincian kejadian" className="min-w-0">
    <Link to={back} className="mb-3 inline-flex min-h-11 items-center text-[14px] lg:hidden">Kembali ke riwayat</Link>
    {event.status === 'loading' && <Loading label="Memuat kejadian…" />}
    {event.status === 'error' && <Notice tone="danger" title="Kejadian tidak dapat dibuka">{event.message}</Notice>}
    {event.status === 'ready' && <>
      <header className="mb-4">
        <h2 className="fx-serif text-[24px] font-medium leading-tight">{EVENT_TYPE[event.data.event_type] ?? event.data.event_type}</h2>
        <p className="mt-1 text-[14px] text-fx-ink3">{EVENT_TYPE_HINT[event.data.event_type]} <span className="mono">#{shortRef(event.data.event_id)}</span></p>
        <div className="mt-3 flex flex-wrap gap-2">
          {permits('measurement.create') && <ButtonLink to={`/catat?kejadian=${event.data.event_id}`} variant="primary">Tambah pengukuran</ButtonLink>}
          <ButtonLink to={`/bukti?kejadian=${event.data.event_id}`}>Bukti pendukung</ButtonLink>
          <ButtonLink to={`/tinjauan?kejadian=${event.data.event_id}`}>Ajukan tinjauan</ButtonLink>
        </div>
      </header>
      <Facts rows={[
        ['Waktu kejadian', <span className="num">{formatDateTime(event.data.occurred_at)}</span>],
        ['Tanggal kegiatan dapur', formatDate(event.data.operation_date)],
        ['Tahap', stageLabel(event.data.stage_code)],
        ['Aktivitas', event.data.process_step ?? 'Belum dicatat'],
        ['Bagian pangan', event.data.edibility_status ? EDIBILITY[event.data.edibility_status] : 'Belum dicatat'],
        ['Dicatat sistem', <span className="num">{formatDateTime(event.data.recorded_at)}</span>],
      ]} />
      <Section id="pengukuran" title="Pengukuran" className="mt-4"
        description={meas.status === 'ready' ? `${list.length} pengukuran pada kejadian ini. Setiap pengukuran berdiri sendiri dan tidak dijumlahkan.` : undefined}>
        {meas.status === 'loading' && <Loading label="Memuat pengukuran…" />}
        {meas.status === 'error' && <Notice tone="danger">{meas.message}</Notice>}
        {meas.status === 'ready' && list.length === 0 && <EmptyState title="Belum ada pengukuran"
          why="Kejadian ini sudah tercatat, tetapi belum ditimbang. Ini bukan 0 kg."
          action={permits('measurement.create') ? <ButtonLink to={`/catat?kejadian=${event.data.event_id}`} variant="primary">Tambah pengukuran</ButtonLink> : undefined} />}
        {list.length > 0 && <ol className="divide-y divide-fx-line border-y border-fx-line">{list.map(m => <MeasurementItem key={m.measurement_id} m={m} />)}</ol>}
      </Section>
      <details className="mt-2 text-[13px] text-fx-ink3"><summary>Identitas kejadian</summary>
        <p className="mono mt-1 break-all">{event.data.event_id}</p></details>
    </>}
  </article>;
}
