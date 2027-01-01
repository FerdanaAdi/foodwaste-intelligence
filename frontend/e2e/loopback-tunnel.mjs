// Test-only CONNECT tunnel (FWI-FINAL-INTEGRATION). Lets Chrome and Playwright keep using the pinned origin
// https://127.0.0.1:5173 (and the proxy's backend at 127.0.0.1:8000) while the bytes reach isolated loopback ports.
// It is a raw TCP tunnel: TLS is end-to-end between the browser and the isolated Vite/FastAPI, so the certificate is still
// verified for 127.0.0.1 and no origin, CSRF, cookie or authentication behaviour changes. Production code never imports this.
import http from 'node:http';
import net from 'node:net';

export function startLoopbackTunnel({ port, mappings }) {
  // mappings: { '127.0.0.1:5173': 15173, ... } - the allowlist is exactly these keys; everything else is refused.
  for (const [from, to] of Object.entries(mappings)) {
    if (!/^127\.0\.0\.1:\d+$/.test(from) || !Number.isInteger(to) || to < 1024 || to > 65535) throw new Error(`invalid tunnel mapping ${from} -> ${to}`);
  }
  const stats = { connections: 0, refused: [] };
  const server = http.createServer((req, res) => { res.writeHead(405, { allow: 'CONNECT' }); res.end('CONNECT only'); });
  server.on('connect', (req, clientSocket, head) => {
    const target = mappings[req.url];
    if (target === undefined) { stats.refused.push(req.url); clientSocket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const upstream = net.connect(target, '127.0.0.1', () => {
      stats.connections += 1;
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket); clientSocket.pipe(upstream);
    });
    const close = () => { upstream.destroy(); clientSocket.destroy(); };
    upstream.on('error', close); clientSocket.on('error', close); upstream.on('close', () => clientSocket.destroy()); clientSocket.on('close', () => upstream.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ stats, close: () => new Promise(done => { server.closeAllConnections?.(); server.close(done); }) }));
  });
}
