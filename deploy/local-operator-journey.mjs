/**
 * LOCAL_OPERATOR browser journey (ADR-005) against a running launcher instance (deploy/fwi-local.ps1).
 * Not a Playwright spec, so CI never runs it. Headless Chrome uses its own throwaway profile and pins only this
 * run's certificate key; TLS verification stays on. It types example aggregate values only: no personal or
 * children's data, no real SPPG data.
 *
 *   node deploy/local-operator-journey.mjs create <launcher -DataDir> <evidence dir>
 *       no login form, session mode, setup, manual event + measurements (observed and missing), menu, procurement
 *       order + partial receipt + lot, service plan with an aggregate recipient code, public CSV import, KPI HELD,
 *       CCP NEEDS_VALIDATION, axe WCAG 2.1 A/AA on each page
 *   node deploy/local-operator-journey.mjs verify <launcher -DataDir> <evidence dir>
 *       after a launcher restart: same operator identity, same records, labels and values
 *
 * Use a separate -Schema and -DataDir for this journey so the operator's real local data is never touched.
 */
import { chromium } from '../frontend/node_modules/playwright-core/index.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fillField } from '../frontend/e2e/ux-helpers.mjs';

const [phase, dataDir, outDir] = process.argv.slice(2);
if (!['create', 'verify'].includes(phase) || !dataDir || !outDir) {
  console.error('usage: node deploy/local-operator-journey.mjs create|verify <launcher data dir> <evidence dir>');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const ORIGIN = 'https://127.0.0.1:5173';
const AXE = resolve(import.meta.dirname, '../frontend/node_modules/axe-core/axe.min.js');
const STATE = join(outDir, 'journey-state.json');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const wita = offsetDays => new Date(Date.now() + 8 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
const today = wita(0), yesterday = wita(-1);
// Business references are unique per run, so the journey can run again against the same journey schema.
const run = Date.now().toString(36).slice(-6).toUpperCase(), service = `makan-siang-${run.toLowerCase()}`;
const spki = readFileSync(join(dataDir, 'run', 'tls', 'spki.txt'), 'utf8').trim();
const results = { phase, date_wita: today, checks: [], axe: {}, screenshots: [], outbound: [], page_errors: [], console_errors: [] };

const context = await chromium.launchPersistentContext(join(outDir, `profile-${phase}`), {
  channel: 'chrome', headless: true, viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: false,
  args: [`--ignore-certificate-errors-spki-list=${spki}`],
});
const page = context.pages()[0] ?? await context.newPage();
page.setDefaultTimeout(20000);
page.on('request', r => { const u = new URL(r.url()); if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) results.outbound.push(r.url()); });
page.on('pageerror', e => results.page_errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') results.console_errors.push(m.text()); });

function check(name, ok, detail) {
  results.checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
  if (!ok) throw new Error(`CHECK FAILED: ${name} ${detail === undefined ? '' : JSON.stringify(detail)}`);
}
async function shot(name) {
  const path = join(outDir, `${phase}-${name}.png`);
  await page.screenshot({ path, fullPage: true });
  results.screenshots.push(path);
}
async function axe(name) {
  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => (await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map(v => ({
    id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 3).map(n => n.target.join(' ')) })));
  results.axe[name] = violations;
  const blocking = violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  check(`axe ${name}: no serious or critical WCAG 2.1 A/AA violation`, blocking.length === 0, blocking);
}
// Same-origin fetch from the page: the browser's own cookie, Origin and Sec-Fetch headers, nothing added.
async function api(path, init = {}) {
  return page.evaluate(async ([p, i]) => {
    const r = await fetch(p, { credentials: 'same-origin', cache: 'no-store', ...i });
    let body = null; try { body = await r.json(); } catch { /* not JSON */ }
    return { status: r.status, body };
  }, [path, init]);
}
async function write(path, body, kind, csrf, site) {
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
  const intent = await api('/auth/intents', { method: 'POST', headers, body: JSON.stringify({ site_id: site, kind }) });
  check(`intent for ${path}`, intent.status === 201, intent.status);
  return api(path, { method: 'POST', headers: { ...headers, 'X-FWI-Intent': intent.body.intent_id }, body: JSON.stringify(body) });
}
async function noLoginForm(where) {
  check(`${where}: no password field`, await page.locator('input[type=password]').count() === 0);
  check(`${where}: no account or password label`, await page.getByLabel(/Kata sandi|Akun sintetis|Password/).count() === 0);
  check(`${where}: no sign-in button`, await page.getByRole('button', { name: 'Masuk', exact: true }).count() === 0);
}
async function posted(pathEnd, action) {
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(pathEnd));
  response.catch(() => {});  // a failed action is reported by the caller; never an unhandled rejection
  await action();
  const r = await response;
  let body = null; try { body = await r.json(); } catch { /* not JSON */ }
  return { status: r.status(), body };
}
async function open(path, heading) {
  await page.goto(ORIGIN + path);
  await page.getByRole('heading', { level: 1, name: heading }).first().waitFor();
  await page.waitForLoadState('networkidle');
}

// UNKNOWN recovery for the single operator: a save the server refused keeps its intent registered, which locks the
// forms. After checking the history, the operator closes it in the UI once it is older than 2 minutes.
async function closeUnconfirmed(where) {
  const open_ = (await api('/auth/intents')).body.filter(i => i.state === 'registered');
  results[`${where}_unconfirmed_found`] = open_.length;
  if (!open_.length) return;
  const wait = Math.max(...open_.map(i => Date.parse(i.registered_at))) + 125e3 - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  await open('/ringkasan', 'Ringkasan');
  for (const _ of open_) {
    const closed = await posted('/close', () => page.getByRole('button', { name: 'Sudah saya periksa, tutup' }).first().click());
    check(`${where}: unconfirmed save closed by the operator`, closed.status === 200, closed.status);
    await page.getByText('Penyimpanan ditutup.', { exact: false }).waitFor();
  }
  check(`${where}: no unconfirmed save left`, (await api('/auth/intents')).body.every(i => i.state !== 'registered'));
  await shot('00-unconfirmed-closed');
}

async function sessionChecks(where) {
  await open('/ringkasan', 'Ringkasan');
  await noLoginForm(where);
  check(`${where}: local banner`, await page.getByText('OPERATOR LOKAL — DATA MANUAL / PUBLIK AGREGAT', { exact: false }).count() > 0);
  const session = await api('/auth/session');
  check(`${where}: session is LOCAL_OPERATOR without any credential`, session.status === 200 && session.body.runtime_mode === 'local_operator',
    { status: session.status, runtime_mode: session.body?.runtime_mode });
  check(`${where}: one organization, one site`, UUID.test(session.body.organization_id) && session.body.sites.length === 1);
  check(`${where}: password login is absent`, (await api('/auth/preauth')).status === 404);
  const login = await api('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.body.csrf_token },
    body: JSON.stringify({ username: 'local-operator', password: 'not-a-real-password' }) });
  check(`${where}: POST /auth/login is 404`, login.status === 404, login.status);
  return session.body;
}

async function create() {
  const session = await sessionChecks('create');
  const site = session.sites[0].site_id, csrf = session.csrf_token;
  await closeUnconfirmed('create');
  await shot('01-ringkasan-no-login');
  await axe('ringkasan');

  // Setup: organization and kitchen names.
  await open('/lokal', 'Data & lokasi lokal');
  await page.getByLabel('Nama organisasi').fill('Yayasan Contoh Lokal');
  await page.getByLabel('Nama lokasi dapur').fill('Dapur Contoh Lokal');
  const setup = await posted('/local/v0.1/setup', () => page.getByRole('button', { name: 'Simpan nama' }).click());
  check('setup saved', setup.status === 200 && setup.body.site_name === 'Dapur Contoh Lokal', setup);
  await page.getByText('Nama tersimpan di server.').waitFor();
  await axe('lokal');

  // Manual event, then an observed and a missing measurement on the same event.
  await open('/catat', 'Catat kejadian');
  await page.getByRole('radio', { name: 'Pangan terbuang', exact: true }).check();
  await page.getByLabel('Kapan terjadi?, tanggal').fill(today);
  await page.getByLabel('Kapan terjadi?, jam').fill('12:30');
  await page.getByLabel('Kapan terjadi?, zona waktu').selectOption('+08:00');
  await page.getByText('Detail tambahan (opsional)').click();
  await page.getByLabel('Tahap kegiatan').selectOption('plate');
  await page.getByLabel('Tanggal kegiatan dapur').fill(today);
  await axe('catat-kejadian');
  const event = await posted('/demo/v0.1/events', () => page.getByRole('button', { name: 'Simpan kejadian' }).click());
  check('manual event stored', event.status === 201 && UUID.test(event.body.event_id), event.status);
  await page.getByRole('heading', { level: 1, name: 'Tambah pengukuran' }).waitFor();
  const eventId = event.body.event_id;
  check('event belongs to the session organization', event.body.organization_id === session.organization_id);
  await page.getByRole('radio', { name: 'Ditimbang', exact: true }).check();
  await page.getByLabel(/Pangan dalam keadaan apa/).selectOption('as_served');
  await page.getByLabel('Berat total (kg)').fill('2.5');
  await page.getByLabel('Berat wadah (kg)').fill('0.5');
  await page.getByLabel('Berat pangan (kg)').fill('2.0');
  await page.getByLabel('Cara berat diperoleh').fill('Timbangan digital');
  await page.getByLabel('Asal data', { exact: true }).fill('Ditimbang operator lokal (uji perjalanan)');
  await page.getByLabel('Kapan diukur?, tanggal').fill(today);
  await page.getByLabel('Kapan diukur?, jam').fill('12:45');
  await page.getByLabel('Kapan diukur?, zona waktu').selectOption('+08:00');
  await axe('catat-pengukuran');
  const observed = await posted('/measurements', () => page.getByRole('button', { name: 'Simpan pengukuran' }).click());
  check('observed measurement stored', observed.status === 201 && observed.body.net !== null, observed.status);
  await page.getByText('Pengukuran tersimpan pada kejadian yang sama.').waitFor();
  await page.getByRole('radio', { name: 'Belum dicatat', exact: true }).check();
  await page.getByLabel(/Pangan dalam keadaan apa/).selectOption('as_served');
  await page.getByLabel('Cara berat diperoleh').fill('Catatan petugas');
  await page.getByLabel('Asal data', { exact: true }).fill('Lembar catatan manual operator lokal');
  await page.getByLabel('Kapan diukur?, tanggal').fill(today);
  await page.getByLabel('Kapan diukur?, jam').fill('13:00');
  await page.getByLabel('Kapan diukur?, zona waktu').selectOption('+08:00');
  const missing = await posted('/measurements', () => page.getByRole('button', { name: 'Simpan pengukuran' }).click());
  check('missing measurement stored with no number, not zero', missing.status === 201 && missing.body.observation_status === 'missing' &&
    missing.body.gross === null && missing.body.tare === null && missing.body.net === null, missing.body);
  await shot('02-catat-pengukuran');

  // Menu (production master data) for the service plan.
  await page.goto(ORIGIN + '/operasional/produksi');
  await page.getByRole('button', { name: 'Menu & resep', exact: true }).click();
  await page.getByLabel('Kode menu', { exact: true }).fill(`LOKAL-MENU-${run}`);
  await page.getByLabel('Nama', { exact: true }).fill('Nasi, lauk, sayur (contoh)');
  const menu = await posted('/p1/v0.1/menus', () => page.getByRole('button', { name: 'Simpan menu', exact: true }).click());
  check('menu stored', menu.status === 201 && UUID.test(menu.body.menu_id), menu.status);
  await axe('produksi');
  await shot('03-produksi-menu');

  // Service plan with total portions and one aggregate recipient code (no names).
  await page.goto(ORIGIN + '/operasional/hari?langkah=distribusi');
  const plan = page.getByRole('region', { name: 'Rencana layanan & alokasi porsi' });
  await plan.waitFor();
  await plan.getByLabel('Kode layanan', { exact: true }).fill(service);
  await plan.getByRole('combobox', { name: 'Menu tersimpan', exact: true }).selectOption(menu.body.menu_id);
  await plan.getByLabel('Total porsi usulan', { exact: true }).fill('120');
  await plan.getByLabel('Referensi operasi bisnis', { exact: true }).fill(`LOKAL-PLAN-${run}`);
  await plan.getByLabel('Provenance operasi', { exact: true }).fill('Rencana porsi dicatat operator lokal');
  const planned = await posted('/p1/v0.1/service-plans', () => plan.getByRole('button', { name: 'Simpan draft rencana', exact: true }).click());
  check('service plan stored', planned.status === 201 && planned.body.plan.total_portions === 120, planned.status);
  check('service plan date defaults to today in local mode', planned.body.plan.operation_date === today, planned.body.plan.operation_date);
  await plan.getByText(/revisi 1/).first().waitFor();
  await plan.getByLabel('Referensi penerima eksternal', { exact: true }).fill('SD-KODE-01');
  await plan.getByLabel('Alokasi porsi usulan', { exact: true }).fill('120');
  await plan.getByLabel('Referensi operasi bisnis', { exact: true }).fill(`LOKAL-ALOKASI-${run}`);
  const allocated = await posted('/allocations', () => plan.getByRole('button', { name: 'Simpan alokasi penerima', exact: true }).click());
  check('aggregate recipient allocation stored', allocated.status === 201 &&
    allocated.body.plan.allocations.some(a => a.recipient_ref === 'SD-KODE-01' && a.allocated_portions === 120), allocated.status);
  await axe('distribusi-rencana');
  await shot('04-rencana-porsi');

  // Procurement order, finalization, partial receipt with a lot (stock).
  await page.goto(ORIGIN + '/operasional/hari?langkah=pengadaan');
  const buy = page.getByRole('region', { name: 'Pengadaan & penerimaan parsial' });
  await buy.waitFor();
  const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value);
  for (const [label, value] of [['Referensi operasi pengadaan', `LOKAL-PO-BUAT-${run}`], ['Provenance pengadaan', 'Nota pesanan dicatat operator lokal'],
    ['Referensi pesanan', `LOKAL-PO-${run}`], ['Pemasok eksternal', 'PEMASOK-KODE-1'], ['Status sumber pengadaan', 'operator_recorded'],
    ['Referensi line', 'LINE-1'], ['Kode item', 'beras'], ['Satuan asli pesanan', 'kg'], ['Basis massa pesanan', 'raw'],
    ['Kuantitas dipesan (kosong = missing)', '25']]) await fill(label, value);
  // Finalization needs the ordered quantity allocated to a stored service plan (context only, not extra portions).
  await page.getByText('Alokasi konteks rencana (opsional, bukan tambahan porsi)', { exact: true }).click();
  await fill('ID rencana alokasi', planned.body.plan.plan_id);
  await fill('Revisi rencana alokasi', String(allocated.body.plan.revision));
  await fill('Kuantitas alokasi', '25');
  const order = await posted('/p1/v0.1/procurement/orders', () => page.getByRole('button', { name: 'Buat draft pesanan', exact: true }).click());
  check('procurement order stored', order.status === 201 && order.body.order.order_ref === `LOKAL-PO-${run}`, order.status);
  check('procurement date defaults to today in local mode', order.body.order.operation_date === today, order.body.order.operation_date);
  // Each operation names its own business reference and provenance; the form clears both after a confirmed save.
  await fill('Referensi operasi pengadaan', `LOKAL-PO-FINAL-${run}`);
  await fill('Provenance pengadaan', 'Pesanan difinalkan operator lokal');
  const final = await posted('/finalize', () => page.getByRole('button', { name: 'Finalisasi pesanan', exact: true }).click());
  check('procurement order finalized', final.status === 201 && final.body.order.status === 'finalized', { status: final.status, body: final.body });
  await page.getByLabel('Line tersimpan', { exact: true }).selectOption(order.body.order.lines[0].line_id);
  for (const [label, value] of [['Referensi operasi pengadaan', `LOKAL-TERIMA-${run}`], ['Provenance pengadaan', 'Surat jalan dicatat operator lokal'],
    ['Status sumber pengadaan', 'operator_recorded'],
    ['Referensi penerimaan', `TERIMA-${run}`], ['Waktu penerimaan dengan offset', `${today}T07:00:00+08:00`], ['Kuantitas diterima (kosong = missing)', '20'],
    ['Referensi lot (opsional)', `LOT-BERAS-${run}`], ['Kuantitas lot', '20']]) await fill(label, value);
  await page.getByLabel('Satuan asli lot', { exact: true }).selectOption('kg');
  await page.getByLabel('Basis massa lot', { exact: true }).selectOption('raw');
  const received = await posted('/receipts', () => page.getByRole('button', { name: 'Catat penerimaan parsial', exact: true }).click());
  const line = received.body?.order?.lines?.[0];
  check('partial receipt and lot stored; remaining stays explicit', received.status === 201 && line?.lots?.length === 1 &&
    Number(line.remaining_quantity) === 5, { status: received.status, remaining: line?.remaining_quantity });
  await axe('pengadaan');
  await shot('05-pengadaan-penerimaan');

  // Public aggregate CSV import with its source.
  await open('/lokal', 'Data & lokasi lokal');
  await page.getByLabel('Judul sumber').fill('Contoh laporan agregat publik (uji perjalanan)');
  await page.getByLabel('Penerbit sumber').fill('Penerbit contoh');
  await page.getByLabel('Alamat sumber (https)').fill('https://example.org/laporan-agregat');
  const csv = ['tanggal_operasi,jenis_kejadian,kode_tahap,basis_massa,berat_bersih_kg_dilaporkan',
    `${yesterday},actual_loss_discard,plate,as_served,12.5`, `${yesterday},at_risk_surplus,,cooked,`].join('\n');
  await page.getByLabel('Data CSV').fill(csv);
  await page.getByRole('button', { name: 'Periksa CSV' }).click();
  await page.getByText('2 baris siap diimpor; 1 tanpa angka dari sumber.').waitFor();
  const imported = await posted('/local/v0.1/public-imports', () => page.getByRole('button', { name: 'Impor sebagai PUBLIC' }).click());
  check('public import stored as PUBLIC with two events', imported.status === 201 && imported.body.data_origin === 'PUBLIC' &&
    imported.body.events === 2, imported.status);
  await page.getByText('Impor tersimpan di server.').waitFor();
  await axe('lokal-impor');
  await shot('06-impor-publik');

  // KPI stay HELD; CCP stays NEEDS_VALIDATION (no approval authority for the single operator).
  const kpi = await api('/p2/v0.1/kpi');
  const held = Object.fromEntries((kpi.body ?? []).filter(k => ['OP-08', 'FI-02', 'NI-03'].includes(k.kpi_code)).map(k => [k.kpi_code, k.design_status]));
  check('KPI OP-08, FI-02, NI-03 are HELD', kpi.status === 200 && Object.keys(held).length === 3 && Object.values(held).every(v => v === 'held'), held);
  for (const code of Object.keys(held)) check(`KPI ${code} preview is held_blocked`, (await api(`/p2/v0.1/kpi/${code}/preview`)).body?.status === 'held_blocked');
  const common = { organization_id: session.organization_id, site_id: site, provenance: 'Dicatat operator lokal' };
  const sop = await write('/p1/v0.1/ccp/sops', { ...common, business_operation_ref: `LOKAL-SOP-${run}`, sop_ref: `SOP-MASAK-${run}`, version: 1,
    source_ref: 'Prosedur dapur lokal, belum divalidasi', stage: 'cooking', service_ref: service, original_unit: 'degC',
    effective_from: yesterday, lower_limit: '75' }, 'p1', csrf, site);
  check('CCP SOP stored as needs_validation', sop.status === 201 && sop.body.record.validation_status === 'needs_validation', sop.status);
  const approval = await write(`/p1/v0.1/ccp/sops/${sop.body.record.sop_version_id}/approval`, { ...common,
    business_operation_ref: `LOKAL-SOP-APPROVE-${run}`, expected_revision: 1, validation_evidence: 'self approval attempt' }, 'p1', csrf, site);
  check('CCP SOP approval refused for the single operator', approval.status === 403, approval.status);
  const ccp = await write('/p1/v0.1/ccp/observations', { ...common, business_operation_ref: `LOKAL-OBS-${run}`, observation_ref: `OBS-${run}`,
    operation_date: today, service_ref: service, stage: 'cooking', original_unit: 'degC', value: '80',
    observed_at: `${today}T10:00:00+08:00`, sop_version_id: sop.body.record.sop_version_id }, 'p1', csrf, site);
  check('CCP observation stays needs_validation', ccp.status === 201 && ccp.body.record.assessment_status === 'needs_validation', ccp.status);

  // Event detail labels.
  await open(`/riwayat/${eventId}`, /./);
  const detail = page.getByRole('article', { name: 'Rincian kejadian' });
  await detail.waitFor();
  check('manual measurements labelled MANUAL', await detail.getByText('Asal data: MANUAL').count() === 2);
  await axe('riwayat-detail');
  await shot('07-riwayat-manual');
  const publicEvent = imported.body.event_ids[0];
  await open(`/riwayat/${publicEvent}`, /./);
  check('public measurement labelled PUBLIC', await page.getByText('Asal data: PUBLIC').count() === 1);
  check('public value kept verbatim, not measured here', await page.getByText(/public source reports net 12\.5 kg \(as_served\); not measured at this kitchen/).count() === 1);
  await shot('08-riwayat-publik');

  const state = { run, principal_id: session.principal_id, auth_context_id: session.auth_context_id, organization_id: session.organization_id,
    site_id: site, event_id: eventId, measurements: [observed.body.measurement_id, missing.body.measurement_id],
    observed_net: observed.body.net, menu_id: menu.body.menu_id, plan_id: planned.body.plan.plan_id, order_id: order.body.order.order_id,
    plan_date: planned.body.plan.operation_date, order_date: order.body.order.operation_date,
    import_id: imported.body.import_id, public_event_ids: imported.body.event_ids, sop_version_id: sop.body.record.sop_version_id,
    observation_id: ccp.body.record.observation_id };
  writeFileSync(STATE, JSON.stringify(state, null, 2));
  results.state = state;
}

async function verify() {
  const before = JSON.parse(readFileSync(STATE, 'utf8'));
  const session = await sessionChecks('verify');
  // The refused CCP self-approval left one unconfirmed save; the operator closes it, and capture opens again.
  await closeUnconfirmed('verify');
  check('the refused approval was the unconfirmed save', results.verify_unconfirmed_found >= 1, results.verify_unconfirmed_found);
  await open('/catat', 'Catat kejadian');
  check('event capture is open again after closing', await page.getByRole('button', { name: 'Simpan kejadian' }).isEnabled());
  check('same internal operator identity after restart', session.principal_id === before.principal_id && session.organization_id === before.organization_id &&
    session.sites[0].site_id === before.site_id, { before: before.principal_id, after: session.principal_id });
  check('a new session was issued (no credential reused)', session.auth_context_id !== before.auth_context_id);
  await shot('01-ringkasan-after-restart');
  const setup = await api('/local/v0.1/setup');
  check('setup names persisted', setup.body?.site_name === 'Dapur Contoh Lokal' && setup.body?.organization_name === 'Yayasan Contoh Lokal', setup.body);
  const measurements = await api(`/demo/v0.1/events/${before.event_id}/measurements`);
  const ids = (measurements.body ?? []).map(m => m.measurement_id).sort();
  check('event keeps both measurements', measurements.status === 200 && JSON.stringify(ids) === JSON.stringify([...before.measurements].sort()), ids);
  const observed = measurements.body.find(m => m.measurement_id === before.measurements[0]);
  check('observed value unchanged', observed.net === before.observed_net && observed.observation_status === 'observed', observed);
  const missing = measurements.body.find(m => m.measurement_id === before.measurements[1]);
  check('missing is still missing, not zero', missing.observation_status === 'missing' && missing.net === null);
  const menus = await api(`/p1/v0.1/menus?site_id=${before.site_id}`);
  check('menu persisted', (menus.body ?? []).some(m => m.menu_id === before.menu_id && m.menu_code === `LOKAL-MENU-${before.run}`));
  const plan = await api(`/p1/v0.1/service-plans/${before.plan_id}?site_id=${before.site_id}&operation_date=${before.plan_date}`);
  check('service plan persisted with the aggregate recipient code', plan.status === 200 && plan.body.allocations.some(a => a.recipient_ref === 'SD-KODE-01'), plan.status);
  const order = await api(`/p1/v0.1/procurement/orders/${before.order_id}?site_id=${before.site_id}&operation_date=${before.order_date}`);
  check('procurement order, receipt and lot persisted', order.status === 200 && order.body.status === 'finalized' && order.body.lines[0].lots.length === 1, order.status);
  const sop = await api(`/p1/v0.1/ccp/sops/${before.sop_version_id}?site_id=${before.site_id}`);
  check('CCP SOP still needs_validation', sop.body?.validation_status === 'needs_validation', sop.body?.validation_status);
  await open(`/riwayat/${before.event_id}`, /./);
  check('manual labels after restart', await page.getByText('Asal data: MANUAL').count() === 2);
  await shot('02-riwayat-manual-after-restart');
  await open(`/riwayat/${before.public_event_ids[0]}`, /./);
  check('public label after restart', await page.getByText('Asal data: PUBLIC').count() === 1);
  await axe('riwayat-publik');
  await shot('03-riwayat-publik-after-restart');
  await open('/riwayat', 'Riwayat kejadian');
  check('history lists the stored events', await page.locator('a[href*="/riwayat/"]').count() >= 3);
  await axe('riwayat');
  await shot('04-riwayat-after-restart');
}

let failure = null;
try {
  await (phase === 'create' ? create() : verify());
  check('no outbound request left 127.0.0.1:5173', results.outbound.length === 0, results.outbound);
  check('no uncaught page error', results.page_errors.length === 0, results.page_errors);
} catch (error) {
  failure = String(error?.stack ?? error);
  await page.screenshot({ path: join(outDir, `${phase}-failure.png`), fullPage: true }).catch(() => {});
} finally {
  results.status = failure ? 'FAIL' : 'PASS';
  if (failure) results.failure = failure;
  writeFileSync(join(outDir, `${phase}-results.json`), JSON.stringify(results, null, 2));
  await context.close();
}
console.log(JSON.stringify({ phase, status: results.status, checks: results.checks.length, failed: results.checks.filter(c => !c.ok).map(c => c.name),
  axe_pages: Object.keys(results.axe).length, screenshots: results.screenshots.length, failure: failure?.split('\n')[0] }));
process.exit(failure ? 1 : 0);
