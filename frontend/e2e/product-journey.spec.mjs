import { expect } from '@playwright/test';
import { test } from './backend-fixture.mjs';

// Product journeys over the real stack: Chrome, TLS proxy, FastAPI, isolated PostgreSQL, seeded synthetic scenario
// (4 events: remeasured, measured zero, not measured, none; 1 delivery 100.00/95.00; 3 recommendations).
// Same proven entry as the shared fixture's login(): the password is set through the native value setter and a single
// input event, because the session gate deliberately clears credentials on window focus changes. Never logged or asserted.
const sign = async (page, backend, name = 'site_a_writer') => {
  await page.goto('/ringkasan');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { level: 1, name: 'Masuk' })).toBeVisible();
  await page.getByLabel('Akun sintetis').fill(name);
  await page.getByLabel('Kata sandi').evaluate((input, secret) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, secret);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, backend.passwords[name]);
  await expect.poll(() => page.getByLabel('Kata sandi').evaluate(i => i.value.length)).toBe(backend.passwords[name].length);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ringkasan' })).toBeVisible({ timeout: 20000 });
};const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1);

test('DEMO scenario: product journey - queue, history, quality, recommendations, Copilot, recording', async ({ page, backend }, testInfo) => {
  test.setTimeout(180000);
  const scenario = backend.identity.scenario;
  const baseline = await backend.snapshot();
  await sign(page, backend);

  // Start page: a work queue built from real records (2 events needing weight + 3 open recommendations).
  const queue = page.getByRole('region', { name: 'Perlu ditindaklanjuti' });
  await expect(queue.getByRole('listitem')).toHaveCount(5);
  await expect(queue.getByText('Belum ada pengukuran')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Kondisi data' }).getByText('Kejadian tanpa pengukuran').locator('xpath=following-sibling::dd')).toHaveText('1');
  await testInfo.attach('product-ringkasan', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // History: four events; the remeasured one keeps two separate measurements, digits exactly as recorded (2,0 / 1,9), no total.
  await page.getByRole('navigation', { name: 'Navigasi utama' }).getByRole('link', { name: 'Riwayat' }).click();
  await expect(page.getByRole('table', { name: 'Riwayat kejadian' }).getByRole('row')).toHaveCount(5);   // header + 4
  await page.goto(`/riwayat/${scenario.events.remeasured}`);
  const detail = page.getByRole('article', { name: 'Rincian kejadian' });
  await expect(detail.getByText('2 pengukuran pada kejadian ini')).toBeVisible();
  await expect(detail.getByText('2,0 kg', { exact: true })).toBeVisible();
  await expect(detail.getByText('1,9 kg', { exact: true })).toBeVisible();
  await expect(detail.getByText(/3,9/)).toHaveCount(0);
  await page.goto(`/riwayat/${scenario.events.no_measurement}`);
  await expect(page.getByRole('article', { name: 'Rincian kejadian' }).getByText(/Ini bukan 0 kg/)).toBeVisible();
  await page.goto(`/riwayat/${scenario.events.measured_zero}`);
  await expect(page.getByRole('article', { name: 'Rincian kejadian' }).getByText('Ditimbang, hasil nol')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Rincian kejadian' }).getByText('0 kg', { exact: true })).toBeVisible();

  // Data quality names the unmeasured event as a finding.
  await page.goto('/mutu-data');
  await expect(page.getByRole('region', { name: 'Perlu dilengkapi' }).getByText('Belum ditimbang')).toBeVisible();

  // Recommendations + deterministic Copilot over the delivery: sent and received stay separate; nothing is written.
  await page.goto('/rekomendasi');
  await page.getByRole('button', { name: 'Perbedaan pengiriman dan penerimaan' }).click();
  const copilot = page.getByRole('region', { name: 'Tanya Copilot (mode lokal deterministik)' });
  const answered = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/copilot'));
  await copilot.getByLabel(/Pertanyaan/).fill('Apa kuantitas pengiriman ini?');
  await copilot.getByRole('button', { name: 'Tanya', exact: true }).click();
  const answer = await (await answered).json();
  expect(answer.message).toContain('dispatch_quantity: 100.00 kg');
  expect(answer.message).toContain('received_quantity: 95.00 kg');
  expect(answer.message).not.toContain(': 5.00 kg');
  const afterRead = await backend.snapshot();
  expect(afterRead.counts).toEqual(baseline.counts);
  expect(afterRead.data.audit_events.length).toBe(baseline.data.audit_events.length);
  await testInfo.attach('product-rekomendasi', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // Recording: a remeasurement of an existing event adds a measurement, never an event. "Belum dicatat" keeps weights null.
  await page.goto(`/catat?kejadian=${scenario.events.no_measurement}`);
  await page.getByRole('radio', { name: /Belum dicatat/ }).check();
  await page.getByLabel(/Pangan dalam keadaan apa/).selectOption('as_served');
  await page.getByLabel('Cara berat diperoleh').fill('Catatan petugas');
  await page.getByLabel('Asal data').fill('Lembar catatan manual');
  await page.getByLabel('Kapan diukur?, tanggal').fill('2026-11-07');
  await page.getByLabel('Kapan diukur?, jam').fill('15:00');
  await page.getByLabel('Kapan diukur?, zona waktu').selectOption('+08:00');
  await page.getByRole('button', { name: 'Simpan pengukuran' }).click();
  await expect(page.getByText('Pengukuran tersimpan pada kejadian yang sama.')).toBeVisible();
  const afterWrite = await backend.snapshot();
  expect(afterWrite.counts.waste_events).toBe(baseline.counts.waste_events);          // same event identity
  expect(afterWrite.counts.measurements).toBe(baseline.counts.measurements + 1);
  const created = afterWrite.data.measurements.find(m => !baseline.data.measurements.some(b => b.measurement_id === m.measurement_id));
  expect(created).toMatchObject({ observation_status: 'missing', gross: null, tare: null, net: null, event_id: scenario.events.no_measurement });

  // New event, then its first measurement.
  await page.goto('/catat');
  await page.getByRole('radio', { name: /Pangan terbuang/ }).check();
  await page.getByLabel('Kapan terjadi?, tanggal').fill('2026-11-07');
  await page.getByLabel('Kapan terjadi?, jam').fill('16:00');
  await page.getByLabel('Kapan terjadi?, zona waktu').selectOption('+08:00');
  await page.getByRole('button', { name: 'Simpan kejadian' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tambah pengukuran' })).toBeVisible();
  expect((await backend.snapshot()).counts.waste_events).toBe(baseline.counts.waste_events + 1);
});

test('DEMO scenario: product layout at tablet and phone width, bottom navigation and site isolation', async ({ page, backend }, testInfo) => {
  test.setTimeout(240000);
  await sign(page, backend);
  for (const [name, size] of [['tablet', { width: 768, height: 900 }], ['ponsel', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 800 }]]) {
    await page.setViewportSize(size);
    for (const path of ['/ringkasan', '/riwayat', '/catat', '/mutu-data', '/rekomendasi', '/analitik', '/operasional/penerimaan', '/laporan', '/pengaturan/akses']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await noOverflow(page), `${name} ${path} overflow`).toBe(true);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/ringkasan');
  const quick = page.getByRole('navigation', { name: 'Navigasi cepat' });
  await expect(quick).toBeVisible();
  await quick.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
  await testInfo.attach('product-ponsel', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // Another site's writer never sees site A's events.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/ringkasan');
  await page.getByRole('button', { name: 'Keluar' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Masuk' })).toBeVisible();
  await sign(page, backend, 'site_b_writer');
  await page.goto('/riwayat');
  await expect(page.getByText('Belum ada kejadian')).toBeVisible();
});
