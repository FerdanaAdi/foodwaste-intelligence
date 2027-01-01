// Authenticated proxy contract; real TLS test requires Owner-authorized existing files.
import { strict as assert } from "node:assert";
import { createServer as httpServer } from "node:http";
import { createServer as httpsServer, request as httpsRequest, Agent } from 'node:https';
import { existsSync, readFileSync } from 'node:fs';
import { once } from "node:events";
import { test } from "node:test";
import { createServer, loadConfigFromFile } from "vite";

const tlsFiles = [process.env.FWI_TLS_CERTFILE, process.env.FWI_TLS_KEYFILE, process.env.FWI_BACKEND_CA_FILE];
const tlsReady = tlsFiles.every(p => p && existsSync(p));
test("W-25: only the exact scoped routes and methods forward, and unrelated secrets are stripped", { skip: !tlsReady && 'BLOCKED: approved TLS files unavailable' }, async () => {
  const received = [];
  const backend = httpsServer({ cert: readFileSync(tlsFiles[0]), key: readFileSync(tlsFiles[1]) }, (req, res) => {
    received.push({ method: req.method, headers: req.headers, url: req.url });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ synthetic: true }));
  });
  let vite;
  try {
    // Vite treats port 0 as its default port; reserve a concrete free port instead.
    const probe = httpServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    backend.listen(0, "127.0.0.1");
    await once(backend, "listening");
    const loaded = await loadConfigFromFile({ command: "serve", mode: "development" });
    assert.ok(loaded);
    const config = loaded.config;
    assert.equal(config.server.host, "127.0.0.1");
    const [context, proxy] = Object.entries(config.server.proxy)[0];
    assert.equal(proxy.target, "https://127.0.0.1:8000");
    assert.equal(proxy.secure, true);
    vite = await createServer({ ...config, configFile: false,
      optimizeDeps: { noDiscovery: true, include: [], entries: [] }, server: {
        ...config.server, port,
        proxy: { [context]: { ...proxy, target: `https://127.0.0.1:${backend.address().port}` } },
      } });
    await vite.listen();
    const origin = `https://127.0.0.1:${vite.httpServer.address().port}`;
    const agent = new Agent({ ca: readFileSync(tlsFiles[2]), rejectUnauthorized: true });
    const fetch = (url, options = {}) => new Promise((resolve, reject) => {
      const request = httpsRequest(url, { method: options.method ?? 'GET', agent,
        headers: { host: '127.0.0.1:5173', ...options.headers } }, response => {
          response.resume(); response.on('end', () => resolve({ status: response.statusCode }));
        });
      request.on('error', reject); request.end(options.body);
    });
    const path = "/demo/v0.1/events/33333333-3333-4333-8333-333333333333";
    const jsonHeaders = { "Content-Type": "application/json", cookie: "__Host-fwi-session=synthetic-test-only; unrelated=strip-me", authorization: "synthetic-test-only", "proxy-authorization": "synthetic-proxy-only", origin: 'https://127.0.0.1:5173' };
    for (const suffix of ["", "/measurements"]) {
      const response = await fetch(origin + path + suffix, { headers: jsonHeaders });
      assert.equal(response.status, 200);
    }
    for (const url of ["/demo/v0.1/events", `${path}/measurements`]) {
      const response = await fetch(origin + url, { method: "POST", headers: jsonHeaders, body: "{}" });
      assert.equal(response.status, 200);
    }
    // P0 integration adds explicit list/read and metadata/proposal routes.
    // This backend is a proxy recorder; API validation/authorization stays server-side.
    const site = "22222222-2222-4222-8222-222222222222";
    const target = "33333333-3333-4333-8333-333333333333";
    const addedReads = [
      `/auth/memberships?site_id=${site}`,
      `/demo/v0.1/events?site_id=${site}&page=1&page_size=20`,
      `/demo/v0.1/data-quality?site_id=${site}`,
      `/demo/v0.1/data-quality?site_id=${site}&stage_code=preparation&operation_date_from=2026-11-04&operation_date_to=2026-11-05`,
      "/demo/v0.1/administration",
      `/demo/v0.1/evidence/${target}/content`,
      "/demo/v0.1/master/namespaces",
      "/demo/v0.1/master/references?namespace=stage&include_inactive=true",
      "/demo/v0.1/master/references/history?namespace=stage&code=synthetic",
      `/demo/v0.1/evidence?target_kind=event&target_id=${target}`,
      `/demo/v0.1/reviews?target_kind=event&target_id=${target}`,
      `/demo/v0.1/export?site_id=${site}&dataset=events`,
      `/p2/v0.1/recommendations/${target}/grounded-context?site_id=${site}`,
    ];
    for (const url of addedReads) assert.equal((await fetch(origin + url, { headers: jsonHeaders })).status, 200);
    const copilotPath = `/p2/v0.1/recommendations/${target}/copilot`;
    for (const url of ["/demo/v0.1/evidence", "/demo/v0.1/reviews", "/auth/memberships", "/demo/v0.1/master/references", `/demo/v0.1/reviews/${target}/approval`, copilotPath]) {
      assert.equal((await fetch(origin + url, { method: "POST", headers: jsonHeaders, body: "{}" })).status, 200);
    }
    // LOCAL_OPERATOR (ADR-005): exact routes and methods only. The backend still decides whether it runs in that mode.
    const localReads = ["/auth/mode", "/local/v0.1/setup"];
    const localWrites = ["/auth/local-session", "/local/v0.1/setup", "/local/v0.1/public-imports", `/local/v0.1/intents/${target}/close`];
    for (const url of localReads) assert.equal((await fetch(origin + url, { headers: jsonHeaders })).status, 200);
    for (const url of localWrites) assert.equal((await fetch(origin + url, { method: "POST", headers: jsonHeaders, body: "{}" })).status, 200);
    for (const [url, method] of [["/auth/local-session", "GET"], ["/local/v0.1/public-imports", "GET"], ["/auth/mode", "POST"],
      ["/local/v0.1/setup?unexpected=1", "GET"], ["/local/v0.1/public-imports?site_id=x", "POST"], ["/local/v0.1/other", "POST"], ["/local/v0.1/", "GET"],
      [`/local/v0.1/intents/${target}/close`, "GET"], ["/local/v0.1/intents/not-a-uuid/close", "POST"], [`/local/v0.1/intents/${target}`, "POST"]]) {
      assert.equal((await fetch(origin + url, { method, headers: jsonHeaders, body: method === "POST" ? "{}" : undefined })).status, 404);
    }
    assert.equal((await fetch(origin + "/local/v0.1/setup", { method: "PUT", headers: jsonHeaders })).status, 405);
    assert.equal((await fetch(origin + "/auth/local-session", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 403);
    assert.equal((await fetch(origin + "/auth/local-session", { method: "POST", headers: { ...jsonHeaders, origin: "https://evil.invalid" }, body: "{}" })).status, 403);
    assert.equal((await fetch(origin + "/local/v0.1/public-imports", { method: "POST", headers: { ...jsonHeaders, "Content-Type": "text/csv" }, body: "a" })).status, 415);
    // New read routes do not grant arbitrary query keys or namespace/export writes.
    for (const url of ["/auth/memberships?unexpected=1", "/demo/v0.1/events?unexpected=1", "/demo/v0.1/export?unexpected=1",
      "/demo/v0.1/evidence?site_id=unapproved", "/demo/v0.1/reviews?unexpected=1",
      `/demo/v0.1/data-quality?site_id=${site}&occurred_from=2026-11-04`,
      `/demo/v0.1/data-quality?site_id=${site}&stage=preparation`]) {
      assert.equal((await fetch(origin + url, { headers: jsonHeaders })).status, 404);
    }
    for (const url of ["/demo/v0.1/master/namespaces", "/demo/v0.1/export", "/demo/v0.1/data-quality"]) {
      assert.equal((await fetch(origin + url, { method: "POST", headers: jsonHeaders, body: "{}" })).status, 404);
    }
    for (const method of ["PUT", "PATCH", "DELETE", "OPTIONS"]) {
      assert.equal((await fetch(origin + path, { method })).status, 405);
    }
    assert.equal((await fetch(origin + "/demo/v0.1/events?unexpected=1")).status, 404);
    assert.equal((await fetch(origin + path + "/audit")).status, 404);
    assert.equal((await fetch(origin + "/demo/v0.1/events/bad/measurements", { method: "POST", headers: jsonHeaders, body: "{}" })).status, 404);
    assert.equal((await fetch(origin + path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 404);
    assert.equal((await fetch(origin + "/demo/v0.1/events", { method: "POST", headers: { origin: 'https://127.0.0.1:5173' }, body: "{}" })).status, 415);
    assert.equal((await fetch(origin + "/demo/v0.1/events", { method: "POST", headers: { "content-type": "application/json", origin: "http://evil.example" }, body: "{}" })).status, 403);
    // Copilot: only the exact JSON POST forwards; query strings, GET, other paths and methods fail closed.
    assert.ok(received.every(r => (!r.headers.cookie || r.headers.cookie === '__Host-fwi-session=synthetic-test-only') && !r.headers.authorization && !r.headers["proxy-authorization"]));
    assert.deepEqual(received.map(r => r.method), ["GET", "GET", "POST", "POST", ...addedReads.map(() => "GET"), "POST", "POST", "POST", "POST", "POST", "POST",
      ...localReads.map(() => "GET"), ...localWrites.map(() => "POST")]);
    assert.deepEqual(received.slice(-(localReads.length + localWrites.length)).map(r => r.url), [...localReads, ...localWrites]);
  } finally {
    if (vite) await vite.close();
    backend.closeAllConnections();
    await new Promise(resolve => backend.close(resolve));
  }
});

test('no TLS configuration or cleartext socket can forward a protected operation', async () => {
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' });
  const handlers = [];
  for (const plugin of loaded.config.plugins) {
    if (plugin?.name === 'fwi-synthetic-demo-scoped-proxy') plugin.configureServer({ middlewares: { use: fn => handlers.push(fn) } });
  }
  const probe = (url, method='GET', headers={}) => {
    let status, forwarded = false;
    handlers[0]({ url, method, socket: { encrypted: false }, headers: { host: '127.0.0.1:5173', ...headers } },
      { set statusCode(value) { status = value; }, end() {} }, () => { forwarded = true; });
    assert.equal(forwarded, false);
    return status;
  };
  assert.equal(probe('/auth/session'), 503);
  assert.equal(probe('/auth/login', 'POST', { origin: 'https://127.0.0.1:5173', 'content-type': 'application/json' }), 503);
  assert.equal(probe('/demo/v0.1/events', 'POST', { origin: 'https://evil.invalid', 'content-type': 'application/json' }), 403);
  assert.equal(probe('/auth/session?extra=1'), 404);
  assert.equal(probe('/auth/logout', 'DELETE'), 405);
  assert.equal(probe('/auth/session', 'GET', { host: undefined, ':authority': '127.0.0.1:5173' }), 503);
  assert.equal(probe('/auth/session', 'GET', { ':authority': 'foreign.invalid' }), 403);
  assert.equal(probe('/auth/session', 'GET', { host: undefined }), 403);
});

test('proxy forwards only FWI cookies and removes credential/peer spoofing headers', async () => {
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' });
  const proxy = Object.values(loaded.config.server.proxy)[0];
  let callback;
  proxy.configure({ on: (name, fn) => { if (name === 'proxyReq') callback = fn; } });
  const headers = new Map(Object.entries({ cookie: '__Host-fwi-session=opaque; unrelated=private; __Host-fwi-preauth=opaque-preauth',
    authorization: 'strip', 'proxy-authorization': 'strip', 'x-forwarded-for': 'strip', 'forwarded': 'strip',
    'x-csrf-token': 'synthetic-csrf', 'x-fwi-intent': 'synthetic-intent' }));
  callback({ getHeader: name => headers.get(name), setHeader: (name, value) => headers.set(name, value), removeHeader: name => headers.delete(name) });
  assert.equal(headers.get('cookie'), '__Host-fwi-session=opaque; __Host-fwi-preauth=opaque-preauth');
  assert.equal(headers.get('x-csrf-token'), 'synthetic-csrf');
  assert.equal(headers.get('x-fwi-intent'), 'synthetic-intent');
  assert.equal(headers.has('authorization') || headers.has('proxy-authorization') || headers.has('x-forwarded-for') || headers.has('forwarded'), false);
  assert.equal(proxy.target, 'https://127.0.0.1:8000');
  assert.equal(proxy.secure, true);
});


test('combined P0/P1/P2 allowlists preserve TLS, query and method boundaries', async () => {
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' });
  let handler;
  for (const plugin of loaded.config.plugins) {
    if (plugin?.name === 'fwi-synthetic-demo-scoped-proxy')
      plugin.configureServer({ middlewares: { use: fn => { handler = fn; } } });
  }
  const key = Object.keys(loaded.config.server.proxy)[0];
  const probe = (url, method='GET') => {
    let status, forwarded = false;
    handler({ url, method, socket: { encrypted: false }, headers: {
      host: '127.0.0.1:5173', origin: 'https://127.0.0.1:5173', 'content-type': 'application/json' } },
      { set statusCode(value) { status = value; }, end() {} }, () => { forwarded = true; });
    assert.equal(forwarded, false);
    return status;
  };
  const site = '22222222-2222-4222-8222-222222222222';
  for (const path of [`/p1/v0.1/trends?site_id=${site}&date_from=2026-11-01&date_to=2026-11-09`,
    `/p1/v0.1/receipts?site_id=${site}`, '/p2/v0.1/recommendations/rules', '/p2/v0.1/kpi',
    `/demo/v0.1/events?site_id=${site}`,
    `/demo/v0.1/data-quality?site_id=${site}&stage_code=preparation&operation_date_from=2026-11-04&operation_date_to=2026-11-05`,
    `/p2/v0.1/recommendations/${site}/grounded-context?site_id=${site}`]) {
    assert.equal(new RegExp(key).test(path), true);
    assert.equal(probe(path), 503); // allowed route still cannot bypass TLS
  }
  assert.equal(probe('/demo/v0.1/data-quality?unexpected=1'), 404);
  assert.equal(probe(`/demo/v0.1/data-quality?site_id=${site}&stage=preparation`), 404);
  assert.equal(probe('/demo/v0.1/data-quality', 'POST'), 404);
  assert.equal(probe('/p1/v0.1/receipts', 'POST'), 503);
  assert.equal(probe('/p1/v0.1/receipts?unexpected=1'), 404);
  assert.equal(probe('/p2/v0.1/recommendations/rules?unexpected=1'), 404);
  assert.equal(probe('/p1/v0.1/receipts', 'DELETE'), 405);
  // T3 Copilot POST: exact UUID path, no query; reads and other paths stay closed.
  // Service plans: exact UUID/date/site reads and action-only POSTs, no generic wildcard.
  const lookup = '/p1/v0.1/service-plans/lookup?site_id=' + site + '&operation_date=2026-12-03&service_ref=lunch&menu_id=' + site + '&business_operation_ref=SYN%2F1&intent_id=' + site;
  assert.equal(probe('/p1/v0.1/menus?site_id=' + site), 503);
  assert.equal(probe(lookup), 503);
  assert.equal(probe(lookup.replace('service_ref=lunch', 'service_ref=' + encodeURIComponent('é'.repeat(120)))), 503);
  assert.equal(probe(lookup.replace('business_operation_ref=SYN%2F1', 'business_operation_ref=' + encodeURIComponent('🍚'.repeat(120)))), 503);
  for (const path of [lookup + '&extra=1', lookup.replace('&intent_id=' + site, ''), '/p1/v0.1/menus', '/p1/v0.1/menus?site_id=' + site + '&extra=1']) assert.equal(probe(path), 404);
  assert.equal(probe(lookup, 'POST'), 404);
  const plan = '/p1/v0.1/service-plans/' + site;
  assert.equal(probe(plan + '?site_id=' + site + '&operation_date=2026-12-03'), 503);
  assert.equal(probe('/p1/v0.1/service-plans', 'POST'), 503);
  for (const action of ['total', 'allocations', 'finalize']) assert.equal(probe(plan + '/' + action, 'POST'), 503);
  for (const path of [plan, plan + '?site_id=' + site, plan + '?site_id=' + site + '&operation_date=2026-12-03&extra=1',
      plan + '?site_id=foreign&operation_date=2026-12-03', plan + '/operations', plan + '/finalize?retry=1']) {
    assert.equal(probe(path), 404); assert.equal(probe(path, 'POST'), 404);
  }
  // Stage3C: existing routes only; unknown actions, invalid identifiers and queries fail closed.
  const procurement = '/p1/v0.1/procurement/orders', execution = '/p1/v0.1/executions';
  for (const root of [procurement, execution]) {
    assert.equal(probe(root, 'POST'), 503);
    assert.equal(probe(root + '/' + site + '?site_id=' + site + '&operation_date=2026-12-03'), 503);
    for (const path of [root, root + '/invalid?site_id=' + site + '&operation_date=2026-12-03', root + '/' + site + '?site_id=' + site + '&operation_date=2026-12-03&extra=1']) assert.equal(probe(path), 404);
  }
  for (const suffix of ['/lines', '/lines/' + site, '/finalize', '/cancel', '/receipts']) assert.equal(probe(procurement + '/' + site + suffix, 'POST'), 503);
  for (const suffix of ['/inputs', '/portions', '/dispatches', '/dispatches/' + site + '/observations', '/dispatches/' + site + '/finalize']) {
    assert.equal(probe(execution + '/' + site + suffix, 'POST'), 503);
    assert.equal(probe(execution + '/' + site + suffix + '?retry=1', 'POST'), 404);
  }
  const procurementLookup = procurement + '/lookup?site_id=' + site + '&order_ref=SYN&business_operation_ref=SYN&intent_id=' + site + '&action=create&subject_ref=';
  const executionLookup = execution + '/lookup?site_id=' + site + '&batch_id=' + site + '&business_operation_ref=SYN&intent_id=' + site;
  for (const path of [procurementLookup, executionLookup]) {assert.equal(probe(path), 503);assert.equal(probe(path + '&extra=1'), 404);assert.equal(probe(path, 'POST'), 404);}
  // Stage4C: exact CCP/finance entity reads, lookups and action POSTs; no release/total/listing route.
  const ccp = '/p1/v0.1/ccp', finance = '/p2/v0.1/finance';
  for (const path of [ccp + '/sops/' + site + '?site_id=' + site, ccp + '/observations/' + site + '?site_id=' + site, finance + '/facts/' + site + '?site_id=' + site]) {
    assert.equal(probe(path), 503); assert.equal(probe(path + '&extra=1'), 404); assert.equal(probe(path, 'POST'), 404);
    assert.equal(probe(path.split('?')[0]), 404); assert.equal(probe(path.replace('?site_id=' + site, '?site_id=foreign')), 404);
  }
  for (const root of [ccp, finance]) {
    const recordLookup = root + '/lookup?site_id=' + site + '&business_operation_ref=SYN&intent_id=' + site;
    assert.equal(probe(recordLookup), 503); assert.equal(probe(recordLookup + '&extra=1'), 404); assert.equal(probe(recordLookup, 'POST'), 404);
  }
  for (const path of [ccp + '/sops', ccp + '/sops/' + site + '/approval', ccp + '/observations', ...['deviations', 'corrections', 'verifications'].map(s => ccp + '/observations/' + site + '/' + s),
      finance + '/facts', ...['revisions', 'bindings', 'reviews'].map(s => finance + '/facts/' + site + '/' + s)]) {
    assert.equal(probe(path, 'POST'), 503); assert.equal(probe(path + '?retry=1', 'POST'), 404);
  }
  for (const path of [ccp + '/observations/' + site + '/release', ccp + '/sops/invalid/approval', finance + '/facts/' + site + '/valuation', finance + '/totals', ccp + '/sops?site_id=' + site, finance + '/facts?site_id=' + site])
    { assert.equal(probe(path, 'POST'), 404); assert.equal(probe(path), 404); }
  const copilot = `/p2/v0.1/recommendations/${site}/copilot`;
  assert.equal(probe(copilot, 'POST'), 503);
  assert.equal(probe(copilot), 404);
  assert.equal(probe(copilot, 'DELETE'), 405);
  assert.equal(probe(`${copilot}?site_id=${site}`, 'POST'), 404);
  assert.equal(probe(`${copilot}?provider=external`, 'POST'), 404);
  assert.equal(probe('/p2/v0.1/recommendations/not-a-uuid/copilot', 'POST'), 404);
  assert.equal(probe(`${copilot}/extra`, 'POST'), 404);
  // T3 Stage 2B grounded context: exact GET, UUID path id and only site_id=UUID.
  const grounded = `/p2/v0.1/recommendations/${site}/grounded-context`;
  assert.equal(probe(grounded), 404);
  assert.equal(probe(`${grounded}?site_id=not-a-uuid`), 404);
  assert.equal(probe(`${grounded}?site_id=${site}&state=open`), 404);
  assert.equal(probe(`${grounded}?state=open&site_id=${site}`), 404);
  assert.equal(probe(`/p2/v0.1/recommendations/not-a-uuid/grounded-context?site_id=${site}`), 404);
  assert.equal(probe(`${grounded}/extra?site_id=${site}`), 404);
  assert.equal(probe(`${grounded}?site_id=${site}`, 'POST'), 404);
  assert.equal(probe(`${grounded}?site_id=${site}`, 'DELETE'), 405);
});
