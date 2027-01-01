// Rehearses the UI half of e2e/product-journey.spec.mjs (selectors, labels, flows) against the in-browser synthetic API.
// It proves the UI flows and locators work; it does NOT prove backend/database assertions (those need the real stack).
import { chromium } from 'file:///D:/Projects/fwi-product-01/frontend/node_modules/playwright-core/index.mjs';
import { expect } from 'file:///D:/Projects/fwi-product-01/frontend/node_modules/@playwright/test/index.mjs';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createApi, IDS } from './mock.mjs';
const DIST = 'D:/Projects/FWI_evidence/product-01/dist', ORIGIN = 'https://127.0.0.1:5173';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const api = createApi({ authenticated: false });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: ORIGIN })).newPage();
await page.route(`${ORIGIN}/**`, route => {
  const u = new URL(route.request().url());
  if (/^\/(auth|demo\/v0\.1|p1\/v0\.1|p2\/v0\.1)\//.test(u.pathname)) return route.fulfill(api.handle(route.request().method(), route.request().url(), route.request().postData()));
  let f = normalize(join(DIST, u.pathname)); if (!existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'index.html');
  return route.fulfill({ status: 200, contentType: MIME[extname(f)] ?? 'application/octet-stream', body: readFileSync(f) });
});
const steps = []; const step = async (name, fn) => { try { await fn(); steps.push(`PASS ${name}`); } catch (e) { steps.push(`FAIL ${name}: ${String(e.message).split('\n')[0].slice(0, 150)}`); } };
await step('sign in through the form', async () => {
  await page.goto('/ringkasan');
  await expect(page.getByRole('heading', { level: 1, name: 'Masuk' })).toBeVisible();
  await page.getByLabel('Akun sintetis').fill('site_a_writer'); await page.getByLabel('Kata sandi').fill('x'.repeat(20));
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ringkasan' })).toBeVisible({ timeout: 15000 });
});
await step('queue shows 5 items and the unmeasured reason', async () => {
  const queue = page.getByRole('region', { name: 'Perlu ditindaklanjuti' });
  await expect(queue.getByRole('listitem')).toHaveCount(5); await expect(queue.getByText('Belum ada pengukuran')).toBeVisible();
});
await step('data condition: events without measurement = 1', async () => {
  await expect(page.getByRole('complementary', { name: 'Kondisi data' }).getByText('Kejadian tanpa pengukuran').locator('xpath=following-sibling::dd')).toHaveText('1');
});
await step('navigate to Riwayat; table has header + 4 rows', async () => {
  await page.getByRole('navigation', { name: 'Navigasi utama' }).getByRole('link', { name: 'Riwayat' }).click();
  await expect(page.getByRole('table', { name: 'Riwayat kejadian' }).getByRole('row')).toHaveCount(5);
});
await step('remeasured event: two separate values, no total', async () => {
  await page.goto(`/riwayat/${IDS.remeasured}`);
  const d = page.getByRole('article', { name: 'Rincian kejadian' });
  await expect(d.getByText('2 pengukuran pada kejadian ini')).toBeVisible();
  await expect(d.getByText('2,00 kg', { exact: true })).toBeVisible(); await expect(d.getByText('1,90 kg', { exact: true })).toBeVisible(); await expect(d.getByText(/3,90/)).toHaveCount(0);
});
await step('event without measurement says not 0 kg', async () => {
  await page.goto(`/riwayat/${IDS.none}`); await expect(page.getByRole('article', { name: 'Rincian kejadian' }).getByText(/Ini bukan 0 kg/)).toBeVisible();
});
await step('measured zero is labelled and shown as 0 kg', async () => {
  await page.goto(`/riwayat/${IDS.zero}`); const d = page.getByRole('article', { name: 'Rincian kejadian' });
  await expect(d.getByText('Ditimbang, hasil nol')).toBeVisible(); await expect(d.getByText('0 kg', { exact: true })).toBeVisible();
});
await step('mutu data lists the finding', async () => {
  await page.goto('/mutu-data'); await expect(page.getByRole('region', { name: 'Perlu dilengkapi' }).getByText('Belum ditimbang')).toBeVisible();
});
await step('recommendations: open detail with Copilot panel', async () => {
  await page.goto('/rekomendasi'); await page.getByRole('button', { name: 'Perbedaan pengiriman dan penerimaan' }).click();
  const c = page.getByRole('region', { name: 'Tanya Copilot (mode lokal deterministik)' });
  await expect(c.getByLabel(/Pertanyaan/)).toBeVisible(); await expect(c.getByRole('button', { name: 'Tanya', exact: true })).toBeVisible();
});
await step('record a "Belum dicatat" measurement on the unmeasured event', async () => {
  await page.goto(`/catat?kejadian=${IDS.none}`);
  await page.getByRole('radio', { name: /Belum dicatat/ }).check();
  await page.getByLabel(/Pangan dalam keadaan apa/).selectOption('as_served');
  await page.getByLabel('Cara berat diperoleh').fill('Catatan petugas'); await page.getByLabel('Asal data').fill('Lembar catatan manual');
  await page.getByLabel('Kapan diukur?, tanggal').fill('2026-11-07'); await page.getByLabel('Kapan diukur?, jam').fill('15:00'); await page.getByLabel('Kapan diukur?, zona waktu').selectOption('+08:00');
  await page.getByRole('button', { name: 'Simpan pengukuran' }).click();
  await expect(page.getByText('Pengukuran tersimpan pada kejadian yang sama.')).toBeVisible();
  if (!api.st.writes.some(w => w.endsWith('/measurements'))) throw new Error('measurement POST not sent');
});
await step('record a new event then land on measurement step', async () => {
  await page.goto('/catat'); await page.getByRole('radio', { name: /Pangan terbuang/ }).check();
  await page.getByLabel('Kapan terjadi?, tanggal').fill('2026-11-07'); await page.getByLabel('Kapan terjadi?, jam').fill('16:00'); await page.getByLabel('Kapan terjadi?, zona waktu').selectOption('+08:00');
  await page.getByRole('button', { name: 'Simpan kejadian' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tambah pengukuran' })).toBeVisible();
});
await step('mobile: bottom nav, menu dialog, Escape closes', async () => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/ringkasan');
  const quick = page.getByRole('navigation', { name: 'Navigasi cepat' }); await expect(quick).toBeVisible();
  await quick.getByRole('button', { name: 'Menu' }).click(); await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
});
await step('sign out returns to the sign-in screen', async () => {
  await page.setViewportSize({ width: 1280, height: 800 }); await page.goto('/ringkasan');
  await page.getByRole('button', { name: 'Keluar' }).first().click(); await expect(page.getByRole('heading', { level: 1, name: 'Masuk' })).toBeVisible();
});
await browser.close();
console.log(steps.join('\n')); console.log(`${steps.filter(s => s.startsWith('PASS')).length}/${steps.length} rehearsal steps passed`);
