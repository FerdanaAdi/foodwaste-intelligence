// Long-running test-only tunnel for deploy/live-preview.ps1 (see e2e/loopback-tunnel.mjs for the rules it enforces).
import { startLoopbackTunnel } from '../frontend/e2e/loopback-tunnel.mjs';
const vite = Number(process.env.FWI_TEST_VITE_PORT), backend = Number(process.env.FWI_TEST_BACKEND_PORT), port = Number(process.env.FWI_TEST_TUNNEL_PORT);
if (!process.env.FWI_TEST_ISOLATION_TOKEN || process.env.FWI_LOCAL_SYNTHETIC_DEMO !== '1') throw new Error('isolation environment required');
await startLoopbackTunnel({ port, mappings: { '127.0.0.1:5173': vite, '127.0.0.1:8000': backend } });
console.log(`tunnel up :${port} (5173->${vite}, 8000->${backend})`);
setInterval(() => {}, 1 << 30);
