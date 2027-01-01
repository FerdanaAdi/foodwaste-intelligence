import { expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, login } from './backend-fixture.mjs';

// Release acceptance (FWI-FINAL-RELEASE-01): walks every authenticated page of the running app on seeded synthetic
// data at desktop and mobile width. Layout/keyboard/console checks always run. Screenshots are written only when
// FWI_RELEASE_SCREENSHOTS_DIR is set, so ordinary CI runs create no files.
const PAGES = [
  ['start', '/backend-start'],
  ['detail', '/backend-demo'],
  ['ledger', '/backend-demo/ledger'],
  ['capture', '/backend-demo/capture'],
  ['evidence', '/backend-demo/evidence'],
  ['review', '/backend-demo/review'],
  ['data-quality', '/backend-demo/data-quality'],
  ['export', '/backend-demo/export'],
  ['master', '/backend-demo/master'],
  ['memberships', '/backend-demo/memberships'],
  ['operations', '/backend-operations'],
  ['production', '/backend-production'],
  ['distribution', '/backend-distribution'],
  ['insights', '/backend-insights'],
];
const VIEWPORTS = [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 800 }]];

test('DEMO scenario: release acceptance of all pages at desktop and mobile width', async ({ page, backend }) => {
  test.setTimeout(180000);
  const shotsDir = process.env.FWI_RELEASE_SCREENSHOTS_DIR;
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const problems = [];
  await login(page, backend, 'site_a_writer');   // listeners attach after login: the pre-login session probe is a legitimate 401
  page.on('pageerror', error => problems.push(`pageerror: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') problems.push(`console: ${message.text()} @ ${message.location().url}`); });
  page.on('response', r => { if (r.status() >= 400) problems.push(`http ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} (at ${new URL(page.url()).pathname})`); });

  const baseline = await backend.snapshot();
  const findings = [];

  for (const [viewportName, size] of VIEWPORTS) {
    await page.setViewportSize(size);
    for (const [name, path] of PAGES) {
      await page.goto(path);
      const main = page.locator('#main-content');
      await expect(main).toBeVisible();
      await expect(page.getByRole('link', { name: 'Lompat ke konten utama' })).toHaveCount(1);
      await expect(main.getByRole('heading').first()).toBeVisible();
      // Let the page leave its loading state before measuring.
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${viewportName} ${name} horizontal overflow`).toBeLessThanOrEqual(1);
      const h1 = await page.getByRole('heading', { level: 1 }).count();
      if (h1 !== 1) findings.push(`${viewportName} ${name}: ${h1} h1`);
      const unnamed = await page.locator('button, a[href], input, select, textarea').evaluateAll(nodes => nodes
        .filter(n => n.offsetParent !== null)
        .filter(n => !(n.getAttribute('aria-label') || n.getAttribute('aria-labelledby') || n.textContent.trim() ||
          (n.labels && n.labels.length) || n.getAttribute('title') || n.getAttribute('type') === 'hidden'))
        .map(n => n.outerHTML.slice(0, 120)));
      expect(unnamed, `${viewportName} ${name} controls without accessible name`).toEqual([]);
      if (shotsDir) await page.screenshot({ path: join(shotsDir, `${viewportName}-${name}.png`), fullPage: true });
    }
  }

  // Keyboard: the skip link is the first tab stop and moves focus into the main content.
  await page.setViewportSize(VIEWPORTS[0][1]);
  await page.goto('/backend-start');
  await expect(page.locator('#main-content').getByRole('heading').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Lompat ke konten utama' })).toBeFocused();
  await page.keyboard.press('Enter');
  // <main> is not itself focusable; the browser moves the sequential-focus start to it, so the next Tab lands inside it.
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#main-content'))).toBe(true);

  // Browsing writes nothing.
  const after = await backend.snapshot();
  expect(after.counts).toEqual(baseline.counts);
  expect(problems).toEqual([]);
  test.info().annotations.push({ type: 'h1-findings', description: findings.join('; ') || 'none' });
  console.log(`H1 FINDINGS: ${findings.join('; ') || 'none'}`);
});
