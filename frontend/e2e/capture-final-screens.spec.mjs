import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, login } from './backend-fixture.mjs';

// Evidence capture only: writes real screenshots of the running product (real FastAPI + PostgreSQL, seeded synthetic
// scenario) when FWI_FINAL_SCREENSHOTS_DIR is set. It asserts nothing about product behaviour and writes no data.
const PAGES = [['ringkasan', '/ringkasan'], ['riwayat', '/riwayat'], ['catat', '/catat'], ['mutu-data', '/mutu-data'],
  ['rekomendasi', '/rekomendasi'], ['analitik', '/analitik'], ['produksi', '/operasional/produksi'], ['distribusi', '/operasional/distribusi'], ['penerimaan', '/operasional/penerimaan'],
  ['bukti', '/bukti'], ['tinjauan', '/tinjauan'], ['laporan', '/laporan'], ['pengaturan', '/pengaturan/akses']];
const WIDTHS = [[1440, 900], [1280, 800], [768, 1024], [430, 932], [390, 844], [360, 800], [320, 700]];

test('DEMO scenario: capture real-stack screenshots of the product', async ({ page, backend }) => {
  const dir = process.env.FWI_FINAL_SCREENSHOTS_DIR;
  test.skip(!dir, 'set FWI_FINAL_SCREENSHOTS_DIR to capture evidence');
  test.setTimeout(300000);
  mkdirSync(dir, { recursive: true });
  await login(page, backend, 'site_a_writer');
  const before = await backend.snapshot();
  for (const [w, h] of WIDTHS) {
    await page.setViewportSize({ width: w, height: h });
    for (const [name, path] of PAGES) {
      await page.goto(path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
      await page.screenshot({ path: join(dir, `${name}-${w}.png`), fullPage: true });
    }
  }
  const events = backend.identity.scenario.events;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/riwayat/${events.remeasured}`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
  await page.screenshot({ path: join(dir, 'riwayat-detail-1440.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/riwayat/${events.remeasured}`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
  await page.screenshot({ path: join(dir, 'riwayat-detail-390.png'), fullPage: true });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/rekomendasi'); await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Perbedaan pengiriman dan penerimaan' }).click(); await page.waitForTimeout(600);
    await page.screenshot({ path: join(dir, `rekomendasi-detail-${w}.png`), fullPage: true });
  }
  const after = await backend.snapshot();
  if (JSON.stringify(after.counts) !== JSON.stringify(before.counts)) throw new Error('capture changed data');
});
