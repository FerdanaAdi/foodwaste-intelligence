import { expect } from '@playwright/test';
import { test, login } from './backend-fixture.mjs';

// The reproducible demonstration scenario (docs/demo/FWI-FINAL-DEMO.md): synthetic data seeded by the harness
// (FWI_DEMO_SCENARIO=1), then walked through the real authenticated UI, TLS proxy, API and database.
test('DEMO scenario: start guide, quality, delivery discrepancy and Copilot answers over seeded synthetic data', async ({ page, backend }, testInfo) => {
  const scenario = backend.identity.scenario;
  expect(scenario.recommendations).toBe(3);
  const baseline = await backend.snapshot();
  expect(baseline.counts.waste_events).toBe(4);       // remeasurement did not create another event
  expect(baseline.counts.measurements).toBe(4);       // 2 + measured zero + not measured

  await login(page, backend, 'site_a_writer');
  await page.goto('/backend-start');
  await expect(page.getByRole('heading', { level: 1, name: /Ringkasan dapur/ })).toBeVisible();
  await page.getByText('Panduan memulai dan batas pemakaian').click();
  await expect(page.getByRole('region', { name: 'Enam langkah' }).getByRole('link')).toHaveCount(6);
  await expect(page.locator('#main-content').getByText(/KPI OP-08, FI-02, NI-03 tetap HELD dan tidak dihitung/)).toBeVisible();

  // Quality: one event without any measurement, reported apart from missing and from measured zero.
  await page.goto('/backend-demo/data-quality');
  await expect(page.getByRole('heading', { name: /Mutu Data/ })).toBeVisible();
  await expect(page.getByText('Event tanpa pengukuran', { exact: true }).locator('xpath=following-sibling::p').first()).toHaveText('1');

  // Insights: the three recommendations produced by the product's own evaluation.
  await page.goto('/backend-insights');
  await expect(page.getByRole('button', { name: 'Lihat sumber' })).toHaveCount(3);
  const copilot = page.getByRole('region', { name: 'Tanya Copilot (mode lokal deterministik)' });
  const ask = async (question) => {
    const answered = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/copilot'));
    await copilot.getByLabel(/Pertanyaan/).fill(question);
    await copilot.getByRole('button', { name: 'Tanya', exact: true }).click();
    const response = await answered;
    expect(response.status()).toBe(200);
    return response.json();
  };

  // 1) Delivery discrepancy: dispatch and receiving are shown apart and the difference is not computed.
  await page.locator('li').filter({ hasText: scenario.delivery }).getByRole('button', { name: 'Lihat sumber' }).click();
  const delivery = await ask('Apa kuantitas pengiriman ini?');
  expect(delivery.status).toBe('answered');
  expect(delivery.message).toContain('dispatch_quantity: 100.00 kg; mass basis: as_served');
  expect(delivery.message).toContain('received_quantity: 95.00 kg; mass basis: as_served');
  expect(delivery.message).not.toContain(': 5.00 kg');
  await expect(copilot.getByRole('heading', { name: 'Ringkasan bukti terverifikasi' })).toBeFocused();
  await expect(copilot.getByText(/selisih tidak dihitung/)).toBeVisible();
  await testInfo.attach('demo-delivery-answer', { body: await copilot.screenshot(), contentType: 'image/png' });

  // 2) Event whose observation was not measured: missing is shown, never zero.
  await page.locator('li').filter({ hasText: scenario.events.not_measured }).getByRole('button', { name: 'Lihat sumber' }).click();
  await expect(copilot.getByText('Ringkasan bukti terverifikasi')).toHaveCount(0);   // no previous answer leaks into the new selection
  const missing = await ask('Apa kuantitas pengukuran?');
  expect(missing.message).toContain('net_mass: belum dicatat (missing); bukan nol.');
  expect(missing.message).not.toMatch(/net_mass: 0/);

  // 3) Event with no measurement at all: reported as an evidence gap, not as zero.
  await page.locator('li').filter({ hasText: scenario.events.no_measurement }).getByRole('button', { name: 'Lihat sumber' }).click();
  const gap = await ask('Mengapa rekomendasi ini muncul?');
  expect(gap.status).toBe('answered');
  expect(gap.evidence.some(item => item.kind === 'quantity')).toBe(false);
  expect(gap.inference).toMatchObject({ mode: 'deterministic_local', generated_answer: null, external_provider_status: 'provider_not_configured' });

  // The held indicators never appear, and a Copilot question writes nothing.
  for (const answer of [delivery, missing, gap]) for (const code of ['OP-08', 'FI-02', 'NI-03']) expect(answer.message).not.toContain(code);
  const after = await backend.snapshot();
  expect(after.counts).toEqual(baseline.counts);
  expect(after.data.audit_events.length).toBe(baseline.data.audit_events.length);

  // Mobile layout with an answer on screen.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await testInfo.attach('demo-mobile-390', { body: await copilot.screenshot(), contentType: 'image/png' });
});
