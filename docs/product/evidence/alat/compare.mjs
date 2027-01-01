// Builds before/after comparison sheets from real screenshots (no editing of the captured pixels).
import { chromium } from 'file:///D:/Projects/fwi-product-01/frontend/node_modules/playwright-core/index.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
const ROOT = 'D:/Projects/FWI_evidence/product-01';
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true });
const pairs = [
  ['Ringkasan', 'before/before-ringkasan', 'r7/after-ringkasan'],
  ['Riwayat', 'before/before-riwayat', 'r7/after-riwayat'],
  ['Catat kejadian', 'before/before-catat', 'r7/after-catat'],
  ['Mutu data', 'before/before-mutu-data', 'r7/after-mutu-data'],
  ['Rekomendasi', 'before/before-rekomendasi', 'r7/after-rekomendasi-detail'],
];
const b64 = p => 'data:image/png;base64,' + readFileSync(`${ROOT}/${p}.png`).toString('base64');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const [w, scale] of [[1440, 0.5], [390, 0.9]]) {
  for (const [name, before, after] of pairs) {
    const page = await browser.newPage({ viewport: { width: Math.round(w * scale * 2 + 60), height: 800 } });
    const html = `<body style="margin:0;background:#e9e7e0;font:600 14px Segoe UI,Arial;color:#1a2520;padding:16px">
      <div style="display:flex;gap:28px;align-items:flex-start">
      ${[['Sebelum', before], ['Sesudah', after]].map(([l, p]) => `<figure style="margin:0"><figcaption style="margin-bottom:8px">${name} · ${l} · ${w}px</figcaption><img src="${b64(`${p}-${w}`)}" style="width:${w * scale}px;display:block;border:1px solid #c4c0b2;background:#fff"></figure>`).join('')}
      </div></body>`;
    await page.setContent(html); await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/bandingkan-${name.toLowerCase().replace(/\s+/g, '-')}-${w}.png`, fullPage: true });
    await page.close();
  }
}
await browser.close(); console.log('sheets written');
