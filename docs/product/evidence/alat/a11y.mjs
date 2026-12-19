// Accessibility / keyboard probe (heuristic; NOT a WCAG conformance claim). Runs over the same in-browser synthetic API.
import { chromium } from 'file:///D:/Projects/fwi-product-01/frontend/node_modules/playwright-core/index.mjs';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createApi, IDS } from './mock.mjs';
const DIST = 'D:/Projects/FWI_evidence/product-01/dist', ORIGIN = 'https://127.0.0.1:5173';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const PAGES = ['/ringkasan', '/riwayat', `/riwayat/${IDS.remeasured}`, '/catat', `/catat?kejadian=${IDS.remeasured}`, '/mutu-data', '/rekomendasi', '/rekomendasi?pilih=00000000-0000-4000-8000-000000000053',
  '/analitik', '/bukti', '/tinjauan', '/operasional/penerimaan', '/operasional/produksi', '/operasional/distribusi', '/laporan', '/pengaturan/akses', '/pengaturan/referensi'];
const api = createApi();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = [];
for (const w of [1440, 390]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await page.route(`${ORIGIN}/**`, route => {
    const u = new URL(route.request().url());
    if (/^\/(auth|demo\/v0\.1|p1\/v0\.1|p2\/v0\.1)\//.test(u.pathname)) return route.fulfill(api.handle(route.request().method(), route.request().url()));
    let f = normalize(join(DIST, u.pathname)); if (!existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'index.html');
    return route.fulfill({ status: 200, contentType: MIME[extname(f)] ?? 'application/octet-stream', body: readFileSync(f) });
  });
  for (const path of PAGES) {
    await page.goto(ORIGIN + path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(200);
    const r = await page.evaluate(({ w }) => {
      const vis = el => { const s = getComputedStyle(el), b = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && b.width > 0 && b.height > 0; };
      const controls = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary')].filter(vis);
      const name = el => (el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') && [...el.getAttribute('aria-labelledby').split(' ')].map(i => document.getElementById(i)?.textContent).join(' ')) || el.labels?.[0]?.textContent || el.textContent || el.getAttribute('title') || '').trim();
      const unnamed = controls.filter(el => !name(el)).map(el => el.outerHTML.slice(0, 90));
      const min = w <= 480 ? 40 : 28;
      const small = controls.filter(el => { const inline = el.tagName === 'A' && (el.className.includes('sr-only') || el.closest('p, li > span, dd, label')); const b = el.getBoundingClientRect(); return !inline && b.height < min && el.type !== 'radio' && el.type !== 'checkbox'; }).map(el => `${el.tagName.toLowerCase()}:${name(el).slice(0, 28)}:${Math.round(el.getBoundingClientRect().height)}px`);
      const idsSeen = {}; const dup = [...document.querySelectorAll('[id]')].filter(e => idsSeen[e.id]++ ).map(e => e.id);
      return { unnamed, small, dup, landmarks: { main: document.querySelectorAll('main').length, h1: document.querySelectorAll('h1').length, lang: document.documentElement.lang, title: document.title } };
    }, { w });
    out.push({ w, path: path.replace(/[0-9a-f-]{36}/g, '<id>'), ...r });
  }
  // Keyboard walk: skip link first, then reaches the navigation and main content using only Tab; focus ring visible.
  await page.goto(ORIGIN + '/ringkasan'); await page.waitForLoadState('networkidle');
  const walk = [];
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); walk.push(await page.evaluate(() => { const a = document.activeElement; const s = getComputedStyle(a); return `${a.tagName.toLowerCase()}:${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 24)}|ring=${s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2}`; })); }
  out.push({ w, path: 'KEYBOARD', walk });
  await ctx.close();
}
await browser.close();
writeFileSync('D:/Projects/FWI_evidence/product-01/a11y-report.json', JSON.stringify(out, null, 1));
let issues = 0;
for (const r of out) {
  if (r.path === 'KEYBOARD') { console.log(`KEYBOARD ${r.w}: first=${r.walk[0]}  noRing=${r.walk.filter(x => x.endsWith('false')).length}/${r.walk.length}`); continue; }
  const bad = r.unnamed.length || r.small.length || r.dup.length || r.landmarks.main !== 1 || r.landmarks.h1 !== 1 || r.landmarks.lang !== 'id';
  if (bad) { issues++; console.log(`${r.w} ${r.path}: unnamed=${r.unnamed.length} small=${JSON.stringify(r.small.slice(0, 4))} dup=${r.dup.length} main=${r.landmarks.main} h1=${r.landmarks.h1} lang=${r.landmarks.lang}`); }
}
console.log(`pages checked: ${out.filter(r => r.path !== 'KEYBOARD').length}, pages with findings: ${issues}`);
