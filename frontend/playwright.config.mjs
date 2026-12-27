import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const local = process.env.FWI_LOCAL_SYNTHETIC_DEMO === '1';
const port = 5173;
// Isolated-port mode (opt-in): the browser keeps the pinned origin https://127.0.0.1:5173; a test-only CONNECT tunnel
// carries it to private loopback ports so another preview on 5173/8000 is never touched. See e2e/isolation-setup.mjs.
const isolated = local && process.env.FWI_TEST_ISOLATED_PORTS === '1';
if (isolated) {
  process.env.FWI_TEST_ISOLATION_TOKEN ||= randomUUID();
  process.env.FWI_TEST_VITE_PORT ||= '15173'; process.env.FWI_TEST_BACKEND_PORT ||= '18000'; process.env.FWI_TEST_TUNNEL_PORT ||= '18080';
}
const vitePort = isolated ? Number(process.env.FWI_TEST_VITE_PORT) : port;
// Owner-authorized temporary self-signed loopback profile, test context only.
// Vite -> backend still verifies the supplied CA; production settings are unchanged.
const temporaryTLS = local && process.env.FWI_TEST_TEMPORARY_TLS === '1';
if (![process.env.FWI_TLS_CERTFILE, process.env.FWI_TLS_KEYFILE, process.env.FWI_BACKEND_CA_FILE].every(p => p && existsSync(p))) {
  throw new Error('BLOCKED: existing Owner-authorized HTTPS certificate/key/CA required; no creation or trust bypass');
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: isolated ? './e2e/isolation-setup.mjs' : undefined,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  outputDir: 'test-results',
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'browser-evidence/results.json' }]],
  use: {
    baseURL: `https://127.0.0.1:${port}`,
    launchOptions: { chromiumSandbox: true },
    ignoreHTTPSErrors: temporaryTLS,
    ...(isolated ? { proxy: { server: `http://127.0.0.1:${process.env.FWI_TEST_TUNNEL_PORT}`, bypass: '<-loopback>' } } : {}),
    // Authenticated traces can contain Cookie/CSRF/credential values. Do not
    // record until an approved sanitizer exists; screenshots/DB evidence remain.
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'],
    // One supported Chrome launch path locally and in CI; missing Chrome fails closed.
    channel: 'chrome',
  } }],
  webServer: {
    command: `npm run dev -- --port ${vitePort}`,
    url: isolated ? `https://127.0.0.1:${vitePort}/__fwi_isolation_probe` : `https://127.0.0.1:${port}/backend-demo/capture`,
    reuseExistingServer: false,
    ignoreHTTPSErrors: temporaryTLS,
    timeout: 30000,
  },
});
