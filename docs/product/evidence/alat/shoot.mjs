// Visual review harness (outside the repo). Serves the product build from dist/ and a synthetic in-browser API under the
// app's required origin by intercepting at the network layer. It never opens or touches ports 5173/8000.
// usage: node shoot.mjs <outDir> <set> [widths=1440,1280,768,390] [--empty]
import { chromium } from 'file:///D:/Projects/fwi-product-01/frontend/node_modules/playwright-core/index.mjs';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createApi, IDS } from './mock.mjs';

const [out, set = 'after', widthsArg = '1440,1280,768,390'] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const empty = process.argv.includes('--empty');
const DIST = 'D:/Projects/FWI_evidence/product-01/dist';
const ORIGIN = 'https://127.0.0.1:5173';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

const SETS = {
  after: [['masuk', '/ringkasan', { anon: true }], ['ringkasan', '/ringkasan'], ['riwayat', '/riwayat'], ['riwayat-detail', `/riwayat/${IDS.remeasured}`], ['riwayat-detail-kosong', `/riwayat/${IDS.none}`],
    ['catat', '/catat'], ['catat-pengukuran', `/catat?kejadian=${IDS.remeasured}`], ['mutu-data', '/mutu-data'], ['rekomendasi', '/rekomendasi'],
    ['rekomendasi-detail', `/rekomendasi?pilih=00000000-0000-4000-8000-000000000053`], ['analitik', '/analitik'], ['bukti', `/bukti?kejadian=${IDS.remeasured}`],
    ['penerimaan', '/operasional/penerimaan'], ['laporan', '/laporan'], ['pengaturan', '/pengaturan/akses']],
  before: [['ringkasan', '/backend-start'], ['riwayat', '/backend-demo/ledger'], ['catat', '/backend-demo/capture'], ['mutu-data', '/backend-demo/data-quality'], ['rekomendasi', '/backend-insights'], ['detail', `/backend-demo/events/${IDS.remeasured}`]],
};

const api = createApi({ authenticated: true, empty });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
mkdirSync(out, { recursive: true });
const report = [];
for (const w of widthsArg.split(',').map(Number)) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w <= 480 ? 844 : 900 }, deviceScaleFactor: 1, locale: 'id-ID' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', e => problems.push(`pageerror: ${e.message}`));
  page.on('console', msg => { if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) problems.push(`console: ${msg.text()}`); });
  await page.route(`${ORIGIN}/**`, route => {
    const url = new URL(route.request().url());
    if (/^\/(auth|demo\/v0\.1|p1\/v0\.1|p2\/v0\.1)\//.test(url.pathname)) return route.fulfill(api.handle(route.request().method(), route.request().url()));
    let file = normalize(join(DIST, url.pathname));
    if (!file.startsWith(normalize(DIST)) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
    return route.fulfill({ status: 200, contentType: MIME[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
  });
  for (const [name, path, opt] of SETS[set]) {
    api.st.authenticated = !opt?.anon;
    await page.goto(ORIGIN + path);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(250);
    const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, h1: document.querySelectorAll('h1').length, title: document.title }));
    report.push({ w, name, over: m.over, h1: m.h1, problems: problems.splice(0) });
    await page.screenshot({ path: join(out, `${set}-${name}-${w}.png`), fullPage: true });
  }
  await ctx.close();
}
await browser.close();
const bad = report.filter(r => r.over > 1 || r.h1 !== 1 || r.problems.length);
console.log(`${report.length} views, ${bad.length} flagged`);
for (const r of bad) console.log(JSON.stringify(r));
