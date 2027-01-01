import { expect } from '@playwright/test';
import { test, login } from './backend-fixture.mjs';
// CSS-aware regression for two hosted-workflow defects on the real stack (Chrome, TLS proxy, FastAPI, isolated PostgreSQL):
// 1. the enabled primary save button lost its solid background to a pale-tint override (measured 1.24:1);
// 2. the three-part timestamp control occupied one column of a four-column form grid (offset input 43 px, page overflow).
// Reads computed styles and geometry only. Types into inputs but never submits; asserts that no write request is sent.

const WIDTHS = [320, 360, 390, 430, 768, 1280, 1440];
const TASKS = [['Kirim pangan', 'Waktu pengiriman'], ['Terima pengiriman', 'Waktu penerimaan pengiriman']];

// WCAG 2.x contrast of the element's text against its alpha-composited background stack.
const contrastOf = el => {
  const parse = c => { const p = c.match(/rgba?\(([^)]+)\)/)[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const stack = [];
  for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) { stack.push(c); if (c.a >= 1) break; } }
  let bg = { r: 255, g: 255, b: 255, a: 1 }; for (const c of stack.reverse()) bg = over(c, bg);
  const fg = over(parse(getComputedStyle(el).color), bg);
  const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
};

test('DEMO scenario: enabled save buttons and timestamp controls on distribution stay readable at seven widths', async ({ page, backend }) => {
  test.setTimeout(240000);
  const writes = [];
  page.on('request', r => { if (r.method() !== 'GET' && !new URL(r.url()).pathname.startsWith('/auth/')) writes.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await login(page, backend, 'site_a_writer');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/operasional/distribusi');
    await page.waitForLoadState('networkidle');
    for (const [task, legend] of TASKS) {
      await page.getByRole('button', { name: new RegExp(task) }).first().click();
      const section = page.locator('section:not([hidden])').filter({ has: page.locator('form') }).first();
      const save = section.locator('button[type=submit]').first();
      await expect(save).toBeEnabled();
      // Contrast at rest, hover and keyboard focus (normal-size 14 px text: WCAG AA 4.5:1).
      await page.mouse.move(0, 0);
      expect(await save.evaluate(contrastOf), `${width}px ${task} rest`).toBeGreaterThanOrEqual(4.5);
      await save.hover();
      expect(await save.evaluate(contrastOf), `${width}px ${task} hover`).toBeGreaterThanOrEqual(4.5);
      await page.mouse.move(0, 0);
      // Reach the button by keyboard (programmatic focus after a pointer click is not :focus-visible in Chromium).
      await save.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
      await expect(save).toBeFocused();
      expect(await save.evaluate(el => el.matches(':focus-visible'))).toBe(true);
      expect(await save.evaluate(contrastOf), `${width}px ${task} focus`).toBeGreaterThanOrEqual(4.5);

      // Timestamp control spans the form row; every part keeps a usable width; no page-level horizontal overflow.
      const fieldset = section.locator('fieldset.ux-time').filter({ has: page.getByText(legend, { exact: true }) });
      const geo = await fieldset.evaluate(f => ({
        fieldset: f.getBoundingClientRect().width, form: f.closest('form').getBoundingClientRect().width,
        parts: [...f.querySelectorAll('.ux-time-grid input')].map(i => ({ w: i.getBoundingClientRect().width, right: i.getBoundingClientRect().right })),
        fsRight: f.getBoundingClientRect().right,
      }));
      expect(geo.fieldset, `${width}px ${task} fieldset spans form`).toBeGreaterThanOrEqual(geo.form - 1);
      for (const p of geo.parts) { expect(p.w, `${width}px ${task} part width`).toBeGreaterThanOrEqual(120); expect(p.right).toBeLessThanOrEqual(geo.fsRight + 1); }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}px overflow`).toBeLessThanOrEqual(1);
    }
  }

  // Keyboard and value semantics (one width): parts are reachable in order and compose ISO-8601 with the typed offset.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/operasional/distribusi');
  await page.getByRole('button', { name: /Kirim pangan/ }).first().click();
  const date = page.getByLabel('Waktu pengiriman: tanggal'), time = page.getByLabel('Waktu pengiriman: jam'), offset = page.getByLabel('Waktu pengiriman: offset');
  await date.fill('2026-11-07'); await time.fill('12:30'); await offset.focus(); await page.keyboard.type('+08:00');
  await expect(page.getByLabel('Waktu pengiriman (ISO+offset)')).toHaveValue('2026-11-07T12:30+08:00');
  await page.keyboard.press('Shift+Tab');
  await expect(time).toBeFocused();
  for (let i = 0; i < 4 && !(await date.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Shift+Tab');
  await expect(date).toBeFocused();
  expect(writes).toEqual([]);
});
