import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { installDomainFetch, prepareSession, sessionA } from './backend-auth-fixture';

const SITE = sessionA.sites[0].site_id;
const ORG = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const E1 = id(1), E2 = id(2), M1 = id(11), M2 = id(12), R1 = id(21);
const event = (eid: string, at: string, type = 'at_risk_surplus') => ({ event_id: eid, organization_id: ORG, site_id: SITE, event_type: type, occurred_at: at, recorded_at: at, stage_code: 'preparation', operation_date: '2026-11-07' });
const measurement = (mid: string, eid: string, over: Record<string, unknown> = {}) => ({ measurement_id: mid, event_id: eid, gross: '2.40', tare: '0.40', net: '2.00', original_unit: 'kg', mass_basis: 'as_served',
  observation_status: 'observed', provenance: 'Catatan petugas', measurement_method: 'Timbangan digital', measured_at: '2026-11-07T12:05:00+08:00', recorded_at: '2026-11-07T12:06:00+08:00', ...over });
const rec = (state = 'open') => ({ recommendation_id: R1, organization_id: ORG, site_id: SITE, rule_code: 'event_coverage_insufficient', rule_version: 'p2-rules-provisional-v0', target_type: 'waste_event', target_ref: E2,
  detected_issue: 'no measurement recorded; coverage insufficient for analysis', coverage: 'partial', recommended_action: 'review the linked record', state, ack_reason: null, ack_actor: null, ack_at: null, recorded_at: '2026-11-07T13:00:00+08:00' });
const quality = { summary: { event_count: 2, measurement_count: 2, observation_counts: { observed: 1, measured_zero: 0, estimated: 0, not_measured: 1, missing: 0 }, validation_counts: {},
  missing_count: 0, needs_attention_count: 1, unmeasured_event_count: 1, estimated_count: 0 },
  records: [{ event_id: E1, event_type: 'at_risk_surplus', occurred_at: '2026-11-07T12:00:00+08:00', measurement_ids: [M1, M2], observation_statuses: ['observed', 'observed'] },
            { event_id: E2, event_type: 'actual_loss_discard', occurred_at: '2026-11-07T14:00:00+08:00', measurement_ids: [], observation_statuses: [] }] };
const json = (value: unknown, status = 200) => ({ status, ok: status < 300, json: async () => value }) as Response;

type Handler = (path: string, options?: RequestInit) => Response | undefined;
function serve(extra: Handler = () => undefined) {
  return installDomainFetch(async (path, options) => {
    const custom = extra(path, options); if (custom) return custom;
    if (path.startsWith('/demo/v0.1/events?')) return json({ events: [event(E2, '2026-11-07T14:00:00+08:00', 'actual_loss_discard'), event(E1, '2026-11-07T12:00:00+08:00')], total: 2, page: 1, page_size: 20 });
    if (path.startsWith('/demo/v0.1/data-quality')) return json(quality);
    if (path === `/demo/v0.1/events/${E1}`) return json(event(E1, '2026-11-07T12:00:00+08:00'));
    if (path === `/demo/v0.1/events/${E2}`) return json(event(E2, '2026-11-07T14:00:00+08:00', 'actual_loss_discard'));
    if (path === `/demo/v0.1/events/${E1}/measurements`) return json([measurement(M1, E1), measurement(M2, E1, { net: '1.90', gross: '2.30', measured_at: '2026-11-07T12:30:00+08:00' })]);
    if (path === `/demo/v0.1/events/${E2}/measurements`) return json([]);
    if (path.startsWith('/p2/v0.1/recommendations?')) return json([rec()]);
    return json({ detail: 'not found' }, 404);
  });
}
const mount = (route: string) => render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>);
const posts = (fetchMock: ReturnType<typeof serve>, suffix: string) => fetchMock.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'POST' && String(c[0]).endsWith(suffix));

beforeEach(async () => { sessionStorage.clear(); await prepareSession(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

describe('shell', () => {
  it('redirects the root to the product start page and shows the synthetic notice and one landmark set', async () => {
    serve(); mount('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ringkasan' })).toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'Peringatan data demo' })).toHaveTextContent(/NOT OFFICIAL BGN SYSTEM/);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Navigasi utama' })).toBeInTheDocument();
    expect(screen.getByText(/OP-08, FI-02, dan NI-03 ditahan dan tidak dihitung/)).toBeInTheDocument();
  });
});

describe('Ringkasan', () => {
  it('leads with what needs follow-up and never turns missing data into zero', async () => {
    serve(); mount('/ringkasan');
    const tasks = await screen.findByRole('region', { name: 'Perlu ditindaklanjuti' });
    expect(await within(tasks).findByText(/Belum ada pengukuran/)).toBeInTheDocument();
    expect(within(tasks).getByText('Cakupan pengukuran kejadian belum cukup')).toBeInTheDocument();
    const state = await screen.findByRole('complementary', { name: 'Kondisi data' });
    expect(within(state).getByText('Kejadian tanpa pengukuran').nextElementSibling).toHaveTextContent('1');
    expect(within(state).getByText(/bukan 0 kg/)).toBeInTheDocument();
    expect(screen.queryByText(/OP-08: \d|FI-02: \d|NI-03: \d/)).toBeNull();
  });
  it('explains an empty site and offers the next step', async () => {
    serve(path => path.startsWith('/demo/v0.1/events?') ? json({ events: [], total: 0, page: 1, page_size: 20 })
      : path.startsWith('/demo/v0.1/data-quality') ? json({ summary: { ...quality.summary, event_count: 0, measurement_count: 0, unmeasured_event_count: 0, observation_counts: {} }, records: [] })
      : path.startsWith('/p2/v0.1/recommendations?') ? json([]) : undefined);
    mount('/ringkasan');
    expect(await screen.findByText('Tidak ada tugas saat ini')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Catat kejadian' }).length).toBeGreaterThan(0);
  });
  it('shows a plain-language error with retry-safe wording when the server fails', async () => {
    serve(path => path.startsWith('/demo/v0.1/events?') ? json({ detail: 'x' }, 503) : undefined);
    mount('/ringkasan');
    expect(await screen.findAllByText(/Layanan sedang tidak tersedia/)).not.toHaveLength(0);
    expect(screen.queryByText(/HTTP 503|Backend gagal/)).toBeNull();
  });
});

describe('Riwayat', () => {
  it('lists events newest first and filters on the server through the URL', async () => {
    const user = userEvent.setup();
    const f = serve(); mount('/riwayat');
    const table = await screen.findByRole('table', { name: 'Riwayat kejadian' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Pangan terbuang');           // 14:00 is newer than 12:00
    expect(rows[1]).toHaveTextContent('Surplus berisiko terbuang');
    expect(rows[0]).toHaveTextContent('Belum ditimbang');
    expect(rows[1]).toHaveTextContent('2 pengukuran');
    await user.selectOptions(screen.getByLabelText('Jenis'), 'actual_loss_discard');
    await waitFor(() => expect(f.mock.calls.some(c => String(c[0]).includes('event_type=actual_loss_discard'))).toBe(true));
  });
  it('opens one event with separate measurements and no summed total', async () => {
    serve(); mount(`/riwayat/${E1}`);
    const detail = await screen.findByRole('article', { name: 'Rincian kejadian' });
    expect(await within(detail).findByText(/2 pengukuran pada kejadian ini/)).toBeInTheDocument();
    expect(within(detail).getByText(/tidak dijumlahkan/)).toBeInTheDocument();
    expect(within(detail).getByText('2,00 kg', { selector: 'p' })).toBeInTheDocument();
    expect(within(detail).getByText('1,90 kg', { selector: 'p' })).toBeInTheDocument();
    expect(within(detail).queryByText(/3,90|3\.90/)).toBeNull();     // never 2.00 + 1.90
    expect(within(detail).getByRole('link', { name: 'Tambah pengukuran' })).toHaveAttribute('href', `/catat?kejadian=${E1}`);
  });
  it('says an unmeasured event is not zero', async () => {
    serve(); mount(`/riwayat/${E2}`);
    const detail = await screen.findByRole('article', { name: 'Rincian kejadian' });
    expect(await within(detail).findByText('Belum ada pengukuran')).toBeInTheDocument();
    expect(within(detail).getByText(/Ini bukan 0 kg/)).toBeInTheDocument();
  });
});

describe('Catat kejadian', () => {
  it('blocks an empty submit with a focused error summary and sends nothing', async () => {
    const user = userEvent.setup();
    const f = serve(); mount('/catat');
    await user.click(await screen.findByRole('button', { name: 'Simpan kejadian' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Periksa 2 isian/);
    expect(alert).toHaveFocus();
    expect(posts(f, '/demo/v0.1/events')).toHaveLength(0);
  });
  it('saves an event once, with an explicit zone offset, then moves on to its measurement', async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> = {};
    const f = serve((path, options) => {
      if (path === '/demo/v0.1/events' && options?.method === 'POST') { body = JSON.parse(String(options.body)); return json({ ...event(E1, String(body.occurred_at)), event_type: body.event_type, stage_code: null, operation_date: null }, 201); }
      return undefined;
    });
    mount('/catat');
    await user.click(await screen.findByRole('radio', { name: /Surplus berisiko terbuang/ }));
    fireEvent.change(screen.getByLabelText('Kapan terjadi?, tanggal'), { target: { value: '2026-11-07' } });
    fireEvent.change(screen.getByLabelText('Kapan terjadi?, jam'), { target: { value: '12:00' } });
    fireEvent.change(screen.getByLabelText('Kapan terjadi?, zona waktu'), { target: { value: '+08:00' } });
    const save = screen.getByRole('button', { name: 'Simpan kejadian' });
    await user.dblClick(save);                                              // a double click must not double-send
    expect(await screen.findByRole('heading', { level: 1, name: 'Tambah pengukuran' })).toBeInTheDocument();
    expect(posts(f, '/demo/v0.1/events')).toHaveLength(1);
    expect(body).toMatchObject({ organization_id: ORG, site_id: SITE, event_type: 'at_risk_surplus', occurred_at: '2026-11-07T12:00:00+08:00' });
    expect(screen.getByText(/Kejadian tersimpan/)).toBeInTheDocument();
  });
  it('keeps weights empty (never 0) for missing or unweighed, and requires them for a weighed result', async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> = {};
    const f = serve((path, options) => {
      if (path === `/demo/v0.1/events/${E1}/measurements` && options?.method === 'POST') { body = JSON.parse(String(options.body)); return json(measurement(id(30), E1, { observation_status: body.observation_status, mass_basis: body.mass_basis, gross: null, tare: null, net: null }), 201); }
      return undefined;
    });
    mount(`/catat?kejadian=${E1}`);
    await screen.findByRole('form', { name: 'Pengukuran baru' });
    await user.click(screen.getByRole('radio', { name: /Belum dicatat/ }));
    expect(screen.queryByLabelText(/Berat total/)).toBeNull();
    expect(screen.getByText(/bukan 0 kg/, { selector: '[role="status"] *, [role="status"]' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Pangan dalam keadaan apa/), 'raw');
    await user.type(screen.getByLabelText('Cara berat diperoleh'), 'Timbangan digital');
    await user.type(screen.getByLabelText('Asal data'), 'Catatan petugas');
    fireEvent.change(screen.getByLabelText('Kapan diukur?, tanggal'), { target: { value: '2026-11-07' } });
    fireEvent.change(screen.getByLabelText('Kapan diukur?, jam'), { target: { value: '12:10' } });
    fireEvent.change(screen.getByLabelText('Kapan diukur?, zona waktu'), { target: { value: '+08:00' } });
    await user.click(screen.getByRole('button', { name: 'Simpan pengukuran' }));
    await waitFor(() => expect(posts(f, `/events/${E1}/measurements`)).toHaveLength(1));
    expect(body).toMatchObject({ observation_status: 'missing', gross: null, tare: null, net: null, mass_basis: 'raw', original_unit: 'kg' });
  });
  it('warns before sending when total minus container is not the food weight', async () => {
    const user = userEvent.setup();
    serve(); mount(`/catat?kejadian=${E1}`);
    await screen.findByRole('form', { name: 'Pengukuran baru' });
    await user.click(screen.getByRole('radio', { name: /Ditimbang$/ }));
    await user.type(screen.getByLabelText(/Berat total/), '2,40');
    await user.type(screen.getByLabelText(/Berat wadah/), '0,40');
    expect(await screen.findByText(/Total − wadah = 2,00 kg/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Berat pangan/), '1,50');
    expect(await screen.findByText(/berbeda dari berat pangan yang diisi/)).toBeInTheDocument();
  });
  it('locks the form and refuses to resend when a previous result is unknown', async () => {
    sessionStorage.setItem('fwi-int-005:synthetic-capture:pending', id(99));
    const f = serve(); mount(`/catat?kejadian=${E1}`);
    expect(await screen.findByText('Hasil penyimpanan belum pasti')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan pengukuran' })).toBeDisabled();
    expect(posts(f, '/measurements')).toHaveLength(0);
  });
});

describe('Mutu data', () => {
  it('lists events lacking weight and explains why, without a KPI', async () => {
    serve(); mount('/mutu-data');
    const findings = await screen.findByRole('region', { name: 'Perlu dilengkapi' });
    expect(await within(findings).findByText('Belum ditimbang')).toBeInTheDocument();
    expect(within(findings).getByText(/Ini bukan 0 kg/)).toBeInTheDocument();
    expect(within(findings).getByRole('link', { name: 'Tambah pengukuran' })).toHaveAttribute('href', `/catat?kejadian=${E2}`);
    expect(screen.getByText(/Belum ada penilaian validasi tercatat/)).toBeInTheDocument();
  });
});

describe('Rekomendasi', () => {
  it('opens a recommendation with its source, grounded context and the local Copilot, without writing', async () => {
    const user = userEvent.setup();
    const f = serve(path => path.includes('/grounded-context') ? json({ detail: 'x' }, 404) : undefined);
    mount('/rekomendasi');
    await user.click(await screen.findByRole('button', { name: 'Cakupan pengukuran kejadian belum cukup' }));
    const detail = await screen.findByRole('article', { name: 'Rincian rekomendasi' });
    expect(within(detail).getByRole('heading', { name: 'Cakupan pengukuran kejadian belum cukup' })).toHaveFocus();
    expect(within(detail).getByText(/tidak membuktikan waste aktual/)).toBeInTheDocument();
    expect(within(detail).getByRole('link', { name: /Buka kejadian terkait/ })).toHaveAttribute('href', `/riwayat/${E2}`);
    expect(screen.getByRole('region', { name: 'Tanya Copilot (mode lokal deterministik)' })).toBeInTheDocument();
    expect(f.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'POST' && !String(c[0]).startsWith('/auth/'))).toHaveLength(0);
  });
});
