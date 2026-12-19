// Global setup for isolated-port runs. Starts the tunnel, then PROVES that both a browser navigation and a Playwright API
// request addressed to the pinned origin reach THIS run's Vite (identified by a per-run token header) and not any other
// listener on 5173. If proof fails, the whole run aborts before any test can touch another preview.
import { chromium } from '@playwright/test';
import { startLoopbackTunnel } from './loopback-tunnel.mjs';

export default async function setup() {
  if (process.env.FWI_TEST_ISOLATED_PORTS !== '1') return undefined;
  const token = process.env.FWI_TEST_ISOLATION_TOKEN;
  const vite = Number(process.env.FWI_TEST_VITE_PORT), backend = Number(process.env.FWI_TEST_BACKEND_PORT), tunnelPort = Number(process.env.FWI_TEST_TUNNEL_PORT);
  if (!token || !vite || !backend || !tunnelPort) throw new Error('isolation environment incomplete');
  const tunnel = await startLoopbackTunnel({ port: tunnelPort, mappings: { '127.0.0.1:5173': vite, '127.0.0.1:8000': backend } });
  const browser = await chromium.launch({ channel: 'chrome', proxy: { server: `http://127.0.0.1:${tunnelPort}`, bypass: '<-loopback>' } });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: process.env.FWI_TEST_TEMPORARY_TLS === '1' });
    const page = await context.newPage();
    const nav = await page.goto('https://127.0.0.1:5173/__fwi_isolation_probe');
    const apiResp = await context.request.get('https://127.0.0.1:5173/__fwi_isolation_probe');
    for (const [kind, r] of [['browser', nav], ['api-request', apiResp]]) {
      if (!r || r.headers()['x-fwi-isolated-run'] !== token) throw new Error(`ISOLATION FAILED: ${kind} traffic for 127.0.0.1:5173 did not reach this run's Vite; refusing to run tests`);
    }
    if (tunnel.stats.connections < 1) throw new Error('ISOLATION FAILED: tunnel carried no connection');
    console.log(`isolation verified: pinned origin reaches isolated Vite :${vite}, backend :${backend}; tunnel connections=${tunnel.stats.connections}`);
  } finally { await browser.close(); }
  return async () => { console.log(`tunnel refused: ${JSON.stringify(tunnel.stats.refused)}`); await tunnel.close(); };
}
