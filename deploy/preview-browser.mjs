// Opens the running isolated product in a dedicated headed Chrome profile and signs in as site_a_writer.
// The browser reaches the pinned origin https://127.0.0.1:5173 through the test tunnel; TLS verification stays on, trusting only
// this run's certificate key (SPKI pin) in this throwaway profile. The password is read from the private file and never printed.
import { chromium } from '../frontend/node_modules/playwright-core/index.mjs';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
const base = process.env.FWI_PREVIEW_DIR;
const spki = readFileSync(`${base}/spki.txt`, 'utf8').trim();
const password = readFileSync(`${base}/credentials.txt`, 'utf8').split(/\r?\n/).find(l => l.startsWith('site_a_writer')).split(':')[1].trim();
mkdirSync(`${base}/chrome-profile`, { recursive: true });
const context = await chromium.launchPersistentContext(`${base}/chrome-profile`, {
  channel: 'chrome', headless: false, viewport: null, ignoreHTTPSErrors: false,
  proxy: { server: `http://127.0.0.1:${process.env.FWI_TEST_TUNNEL_PORT}`, bypass: '<-loopback>' },
  args: [`--ignore-certificate-errors-spki-list=${spki}`, '--window-size=1400,950', '--window-position=40,30'],
});
const page = context.pages()[0] ?? await context.newPage();
await page.goto('https://127.0.0.1:5173/ringkasan'); await page.waitForLoadState('networkidle');
await page.getByLabel('Akun sintetis').fill('site_a_writer');
await page.getByLabel('Kata sandi').evaluate((input, secret) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, secret);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}, password);
await page.getByRole('button', { name: 'Masuk', exact: true }).click();
await page.getByRole('heading', { level: 1, name: 'Ringkasan' }).waitFor({ timeout: 25000 });
await page.waitForFunction(() => !document.body.innerText.includes('Memuat'), null, { timeout: 30000 }).catch(() => {});
await page.screenshot({ path: `${base}/preview-ringkasan.png` });
console.log('BROWSER: signed in as site_a_writer on /ringkasan');
context.on('close', () => process.exit(0));
// Evidence of the live window's current state (what the person sees), refreshed while the preview runs.
setInterval(() => { page.screenshot({ path: `${base}/preview-latest.png` }).catch(() => {}); }, 4000);
while (!existsSync(`${base}/stop.flag`)) await new Promise(r => setTimeout(r, 2000));
await context.close();
