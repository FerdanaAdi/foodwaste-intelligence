import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { authSnapshot, checkSession, invalidateAuth, localOperatorSeen, organizationId, parseSession, resetRuntimeMode,
  RUNTIME_HEADER, type Session } from '@/backend/auth';
import { LOCAL_BANNER } from '@/domain/types';
import { CSV_HEADER, dataOrigin, parsePublicCsv } from '@/product/lib/publicImport';
import { initialOperationDate, todayWita } from '@/product/lib/operationDate';
import { authResponse } from './backend-auth-fixture';

class Channel {
  static all = new Set<Channel>();
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor() { Channel.all.add(this); }
  postMessage(data: unknown) { for (const peer of Channel.all) if (peer !== this) peer.onmessage?.({ data } as MessageEvent); }
  close() { Channel.all.delete(this); }
}
const SITE = '6f3b0c2e-1a4d-5e6f-8a9b-0c1d2e3f4a5b'.replace('-5e6f', '-4e6f');
const ORGANIZATION = '5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f';
const local: Session = { principal_id: '9c1b2a3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d', auth_context_id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5e',
  csrf_token: 'c'.repeat(64), runtime_mode: 'local_operator', organization_id: ORGANIZATION,
  sites: [{ site_id: SITE, permissions: ['event.create', 'event.read', 'measurement.create', 'measurement.read'] }] };
const header = CSV_HEADER.join(',');

/** A local-mode backend marks every response with the runtime header; a standard backend never does. */
function server({ mark = true, issue = 200, keeps = true, intents = [] as unknown[] }:
  { mark?: boolean; issue?: number; keeps?: boolean; intents?: unknown[] } = {}) {
  let issued = false;
  const reply = (value: unknown, status = 200) => {
    const response = authResponse(value, status, local);
    if (mark) response.headers.set(RUNTIME_HEADER, 'local_operator');
    return response;
  };
  return vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/auth/session') return issued && keeps ? reply(local) : reply({ detail: 'authentication required' }, 401);
    if (url === '/auth/local-session' && options?.method === 'POST') { issued = issue === 200; return reply(issue === 200 ? { csrf_token: 'd'.repeat(64) } : { detail: 'forbidden' }, issue); }
    if (url === '/auth/intents' && options?.method === 'POST') return reply({ intent_id: '7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a', state: 'registered' }, 201);
    if (url === '/auth/intents') return reply(intents);
    if (/^\/local\/v0\.1\/intents\/[0-9a-f-]{36}\/close$/.test(url) && options?.method === 'POST') {
      intents = []; return reply({ intent_id: url.split('/')[4], closed: true });
    }
    if (url === '/local/v0.1/setup') return reply({ mode: 'local_operator', organization_name: 'Organisasi lokal', site_name: 'Dapur lokal', site_id: SITE });
    if (url === '/local/v0.1/public-imports') return reply({ import_id: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e', events: 2, data_origin: 'PUBLIC',
      provenance: 'PUBLIC | import 2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e | P | T | https://data.example.org/x | published not stated | retrieved 2026-12-31' }, 201);
    return reply({ detail: 'not found' }, 404);
  });
}
const calls = (fetch: ReturnType<typeof server>, url: string) => fetch.mock.calls.filter(c => c[0] === url);

beforeEach(() => { sessionStorage.clear(); vi.stubGlobal('BroadcastChannel', Channel); resetRuntimeMode(); invalidateAuth('', 'checking'); });
afterEach(() => { cleanup(); invalidateAuth(); vi.unstubAllGlobals(); Channel.all.clear(); resetRuntimeMode(); });

it('opens a local operator session without any login form, username or password', async () => {
  const fetch = server(); vi.stubGlobal('fetch', fetch);
  await checkSession();
  expect(authSnapshot().phase).toBe('ready');
  expect(authSnapshot().session?.runtime_mode).toBe('local_operator');
  expect(localOperatorSeen()).toBe(true);
  expect(fetch.mock.calls.map(c => [c[0], c[1]?.method ?? 'GET'])).toEqual([
    ['/auth/session', 'GET'], ['/auth/local-session', 'POST'], ['/auth/session', 'GET']]);
  expect(calls(fetch, '/auth/local-session')[0][1]?.body).toBe('{}');
  expect(JSON.stringify(fetch.mock.calls)).not.toMatch(/password|username|\/auth\/login|\/auth\/preauth/);
});

it('standard mode makes no extra request, stays anonymous and never asks for a local session', async () => {
  const fetch = server({ mark: false }); vi.stubGlobal('fetch', fetch);
  await checkSession();
  expect(authSnapshot().phase).toBe('anonymous');
  expect(localOperatorSeen()).toBe(false);
  expect(fetch.mock.calls.map(c => c[0])).toEqual(['/auth/session']);
});

it('a refused or unverified local session blocks instead of retrying or showing a login form', async () => {
  const refused = server({ issue: 403 }); vi.stubGlobal('fetch', refused);
  await checkSession();
  expect(authSnapshot().phase).toBe('blocked');
  expect(authSnapshot().message).toMatch(/HTTP 403/);
  expect(calls(refused, '/auth/local-session')).toHaveLength(1);
  invalidateAuth('', 'checking');
  const unverified = server({ keeps: false }); vi.stubGlobal('fetch', unverified);
  await checkSession();
  expect(authSnapshot().phase).toBe('blocked');
  expect(calls(unverified, '/auth/local-session')).toHaveLength(1);
  expect(calls(unverified, '/auth/session')).toHaveLength(2);
  invalidateAuth('', 'checking');
  vi.stubGlobal('fetch', server({ issue: 503 }));
  render(<MemoryRouter initialEntries={['/ringkasan']}><App /></MemoryRouter>);
  // The sign-in screen remounts per auth generation, so assert on the settled screen only.
  await waitFor(() => expect(screen.getByText(/HTTP 503/)).toBeInTheDocument());
  expect(screen.getByRole('heading', { level: 1, name: 'Operator lokal' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Buka sesi lokal' })).toBeEnabled();
  expect(screen.queryByLabelText(/Kata sandi|Akun sintetis|Password/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Masuk' })).toBeNull();
});

it('rejects an unknown runtime mode and an organization outside LOCAL_OPERATOR in the session body', () => {
  const response = authResponse(null, 200, local);
  expect(() => parseSession({ ...local, runtime_mode: 'field' } as unknown as Session, response)).toThrow();
  expect(parseSession(local, response).runtime_mode).toBe('local_operator');
  expect(() => parseSession({ ...local, organization_id: 'not-a-uuid' }, response)).toThrow();
  const { runtime_mode: _mode, ...standard } = local;
  expect(() => parseSession({ ...standard, organization_id: ORGANIZATION }, response)).toThrow();
});

it('writes for the session organization and opens forms on today only in local mode', async () => {
  expect(organizationId()).toBe('11111111-1111-4111-8111-111111111111');
  expect(initialOperationDate('2026-12-03')).toBe('2026-12-03');
  vi.stubGlobal('fetch', server()); await checkSession();
  expect(authSnapshot().phase).toBe('ready');
  expect(organizationId()).toBe(ORGANIZATION);
  expect(initialOperationDate('2026-12-03')).toBe(todayWita());
  expect(todayWita()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  invalidateAuth();
  expect(organizationId()).toBe('11111111-1111-4111-8111-111111111111');
  expect(initialOperationDate('2026-12-03')).toBe('2026-12-03');
});

it('parses public CSV strictly and keeps an empty weight as missing, not zero', () => {
  const ok = parsePublicCsv(`${header}\n2026-12-01,actual_loss_discard,consumption,as_served,12.5\n2026-12-01,at_risk_surplus,,cooked,0\n2026-12-02,actual_loss_discard,,raw,\n`);
  expect(ok.errors).toEqual([]);
  expect(ok.rows).toHaveLength(3);
  expect(ok.rows[1]).toEqual({ operation_date: '2026-12-01', event_type: 'at_risk_surplus', mass_basis: 'cooked', reported_net_kg: '0' });
  expect(ok.rows[2].reported_net_kg).toBeUndefined();
  for (const bad of ['tanggal,jenis\n', `${header}\n2026-02-30,actual_loss_discard,,raw,1`, `${header}\n2026-12-01,donation,,raw,1`,
    `${header}\n2026-12-01,actual_loss_discard,,kilogram,1`, `${header}\n2026-12-01,actual_loss_discard,,raw,1,5`,
    `${header}\n2026-12-01,actual_loss_discard,,raw,-1`, `${header}\n"2026-12-01",actual_loss_discard,,raw,1`, `${header}\n`]) {
    const parsed = parsePublicCsv(bad);
    expect(parsed.errors.length).toBeGreaterThan(0);
    expect(parsed.rows).toEqual([]);
  }
  expect(parsePublicCsv(header + '\n' + Array(501).fill('2026-12-01,actual_loss_discard,,raw,1').join('\n')).errors.join(' ')).toMatch(/500/);
});

it('labels data origin like the server', () => {
  expect(dataOrigin('PUBLIC | import 2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e | P | T | https://x.example')).toBe('PUBLIC');
  expect(dataOrigin('PUBLIC | typed by hand')).toBe('MANUAL');
  expect(dataOrigin('Fixture sintetis FWI-DEMO-001')).toBe('SYNTHETIC');
  expect(dataOrigin('Ditimbang operator lokal')).toBe('MANUAL');
});

it('lets the single operator close an unconfirmed save after checking the history, with no replay', async () => {
  const stale = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
  const fetch = server({ intents: [{ intent_id: stale, site_id: SITE, kind: 'p1', state: 'registered', event_id: null,
    result_id: null, registered_at: '2026-12-31T01:00:00Z' }] });
  vi.stubGlobal('fetch', fetch);
  render(<MemoryRouter initialEntries={['/ringkasan']}><App /></MemoryRouter>);
  const close = await screen.findByRole('button', { name: 'Sudah saya periksa, tutup' });
  expect(screen.getByText(/Penyimpanan operasional dimulai/)).toBeInTheDocument();
  await userEvent.setup().click(close);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Sudah saya periksa, tutup' })).toBeNull());
  const posts = fetch.mock.calls.filter(c => c[1]?.method === 'POST');
  expect(posts.map(c => c[0])).toEqual(['/auth/local-session', `/local/v0.1/intents/${stale}/close`]);  // nothing re-sent
  expect(posts[1][1]?.body).toBe('{"checked_history":true}');
  expect((posts[1][1]?.headers as Record<string, string>)['X-CSRF-Token']).toBe('c'.repeat(64));
});

it('shows the local banner, no logout, and imports cited public rows with one intent', async () => {
  const fetch = server(); vi.stubGlobal('fetch', fetch);
  render(<MemoryRouter initialEntries={['/lokal']}><App /></MemoryRouter>);
  expect(await screen.findByRole('heading', { level: 1, name: 'Data & lokasi lokal' })).toBeInTheDocument();
  expect(screen.getByText(LOCAL_BANNER)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Keluar/ })).toBeNull();
  expect(screen.queryByLabelText(/Kata sandi/)).toBeNull();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Judul sumber'), 'Laporan agregat contoh');
  await user.type(screen.getByLabelText('Penerbit sumber'), 'Penerbit contoh');
  await user.type(screen.getByLabelText('Alamat sumber (https)'), 'https://data.example.org/x');
  const area = screen.getByLabelText('Data CSV');
  await user.clear(area);
  await user.click(area);
  await user.paste(`${header}\n2026-12-01,actual_loss_discard,consumption,as_served,12.5\n2026-12-02,at_risk_surplus,,cooked,`);
  await user.click(screen.getByRole('button', { name: 'Impor sebagai PUBLIC' }));
  await waitFor(() => expect(screen.getByText('Impor tersimpan di server.')).toBeInTheDocument());
  const posted = calls(fetch, '/local/v0.1/public-imports');
  expect(posted).toHaveLength(1);
  const options = posted[0][1]!;
  expect((options.headers as Record<string, string>)['X-FWI-Intent']).toBe('7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a');
  const body = JSON.parse(String(options.body));
  expect(body.rows).toEqual([{ operation_date: '2026-12-01', event_type: 'actual_loss_discard', mass_basis: 'as_served', stage_code: 'consumption', reported_net_kg: '12.5' },
    { operation_date: '2026-12-02', event_type: 'at_risk_surplus', mass_basis: 'cooked' }]);
  expect(Object.keys(body).sort()).toEqual(['published_on', 'retrieved_on', 'rows', 'source_publisher', 'source_title', 'source_url']);
  expect(screen.getByText('PUBLIC')).toBeInTheDocument();
});
