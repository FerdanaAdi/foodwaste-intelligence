import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';

const approvedOrigin = 'https://127.0.0.1:5173';
// Test-only isolation (never active outside FWI_LOCAL_SYNTHETIC_DEMO=1): the app still believes it is served from the pinned
// origin above; only the *listen* ports move. A CONNECT tunnel (frontend/e2e/loopback-tunnel.mjs) lets the browser keep using
// 127.0.0.1:5173/8000 while bytes reach these ports. TLS stays end-to-end; origin, CSRF and cookie rules are unchanged.
const isolated = process.env.FWI_LOCAL_SYNTHETIC_DEMO === '1' && !!process.env.FWI_TEST_ISOLATION_TOKEN;
const loopbackPort = (name: string, fallback: number) => {
  const raw = process.env[name];
  if (!isolated || raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1024 || n > 65535 || n === fallback) throw new Error(`${name} must be an unprivileged port other than ${fallback}`);
  return n;
};
const listenPort = loopbackPort('FWI_TEST_VITE_PORT', 5173);
const backendPort = loopbackPort('FWI_TEST_BACKEND_PORT', 8000);
const tlsPaths = [process.env.FWI_TLS_CERTFILE, process.env.FWI_TLS_KEYFILE, process.env.FWI_BACKEND_CA_FILE];
const tlsReady = tlsPaths.every(Boolean);
const https = tlsReady ? { cert: readFileSync(tlsPaths[0]!), key: readFileSync(tlsPaths[1]!) } : undefined;

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const EVENT = new RegExp(`^/demo/v0\\.1/events/${UUID}$`);
const MEASUREMENTS = new RegExp(`^/demo/v0\\.1/events/${UUID}/measurements$`);
const EVIDENCE_CONTENT = new RegExp(`^/demo/v0\\.1/evidence/${UUID}/content$`);
const PROPOSAL_APPROVAL = new RegExp(`^/demo/v0\\.1/reviews/${UUID}/approval$`);
const EVENT_CREATE = "/demo/v0.1/events";
// New demo routes (WP-01..WP-06). Queries are validated against per-route
// allowlists below; anything outside still fails closed.
const LEDGER_LIST = "/demo/v0.1/events";
const DATA_QUALITY = "/demo/v0.1/data-quality";
const MASTER_NAMESPACES = "/demo/v0.1/master/namespaces";
const MASTER_REFERENCES = "/demo/v0.1/master/references";
const MASTER_HISTORY = "/demo/v0.1/master/references/history";
const EVIDENCE = "/demo/v0.1/evidence";
const REVIEWS = "/demo/v0.1/reviews";
const EXPORT = "/demo/v0.1/export";
// LOCAL_OPERATOR mode (ADR-005). The backend answers these only when it runs in that mode; otherwise 404.
const LOCAL_PREFIX = "/local/v0.1/";
const LOCAL_GET = ["/auth/mode", "/local/v0.1/setup"];
const LOCAL_POST = ["/auth/local-session", "/local/v0.1/setup", "/local/v0.1/public-imports"];
const LOCAL_CLOSE = /^\/local\/v0\.1\/intents\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\/close$/;
const QUERY_KEYS: Record<string, string[]> = {
  ["/auth/memberships"]: ["site_id"],
  [LEDGER_LIST]: ["site_id", "event_type", "stage_code", "operation_date_from", "operation_date_to", "page", "page_size"],
  ["/p2/v0.1/recommendations"]: ["site_id", "recorded_from", "recorded_to", "state", "rule_version"],
  [DATA_QUALITY]: ["site_id", "stage_code", "operation_date_from", "operation_date_to"],
  [MASTER_REFERENCES]: ["namespace", "include_inactive"],
  [MASTER_HISTORY]: ["namespace", "code"],
  [EVIDENCE]: ["target_kind", "target_id"],
  [REVIEWS]: ["target_kind", "target_id"],
  [EXPORT]: ["site_id", "dataset", "event_type", "stage_code", "operation_date_from", "operation_date_to"],
};

// Provisional P1/P2 candidate routes; same dev-only allowlist discipline as above.
const DATE = "\\d{4}-\\d{2}-\\d{2}";
const LINEAGE_TYPE = "(?:waste_event|lot|batch|delivery|meal_service)";
const KPI_CODE = "[A-Z]{2}-[0-9]{2}";
const P1_GET = new RegExp(`^/p1/v0\\.1/(?:receipts/${UUID}|receipts/${UUID}/lots|lots/${UUID}` +
  `|recipes/${UUID}|batches/${UUID}|deliveries/${UUID}|services/${UUID}` +
  `|lineage/${LINEAGE_TYPE}/${UUID}|events/${UUID}/dispositions)$`);
const P1_GET_QUERY = new RegExp(`^/p1/v0\\.1/receipts\\?site_id=${UUID}$` +
  `|^/p1/v0\\.1/trends\\?site_id=${UUID}&date_from=${DATE}&date_to=${DATE}$` +
  `|^/p1/v0\\.1/menus\\?site_id=${UUID}$` +
  `|^/p1/v0\\.1/service-plans/lookup\\?site_id=${UUID}&operation_date=${DATE}&service_ref=[A-Za-z0-9_.%*+~-]{1,1440}&menu_id=${UUID}&business_operation_ref=[A-Za-z0-9_.%*+~-]{1,1440}&intent_id=${UUID}$` +
  `|^/p1/v0\\.1/service-plans/${UUID}\\?site_id=${UUID}&operation_date=${DATE}$`);
// Exact existing procurement/execution routes. No arbitrary path/query forwarding.
const REF = '[A-Za-z0-9_.%*+~-]{1,1440}';
const OPS_GET = new RegExp(`^/p1/v0\\.1/(?:procurement/orders|executions)/${UUID}\\?site_id=${UUID}&operation_date=${DATE}$` +
  `|^/p1/v0\\.1/procurement/orders/lookup\\?site_id=${UUID}&order_ref=${REF}&business_operation_ref=${REF}&intent_id=${UUID}&action=(?:create|add_line|line|finalize|cancel|receive)&subject_ref=(?:${REF})?$` +
  `|^/p1/v0\\.1/executions/lookup\\?site_id=${UUID}&batch_id=${UUID}&business_operation_ref=${REF}&intent_id=${UUID}$` +
  // Stage4C: exact existing CCP/finance entity reads and actor-bound committed-intent lookups only.
  `|^/p1/v0\\.1/ccp/(?:sops|observations)/${UUID}\\?site_id=${UUID}$` +
  `|^/p2/v0\\.1/finance/facts/${UUID}\\?site_id=${UUID}$` +
  `|^/p(?:1/v0\\.1/ccp|2/v0\\.1/finance)/lookup\\?site_id=${UUID}&business_operation_ref=${REF}&intent_id=${UUID}$`);
const OPS_POST = new RegExp(`^/p1/v0\\.1/(?:procurement/orders(?:/${UUID}/(?:lines(?:/${UUID})?|finalize|cancel|receipts))?` +
  `|executions(?:/${UUID}/(?:inputs|portions|dispatches(?:/${UUID}/(?:observations|finalize))?))?` +
  `|ccp/(?:sops(?:/${UUID}/approval)?|observations(?:/${UUID}/(?:deviations|corrections|verifications))?))$` +
  `|^/p2/v0\\.1/finance/facts(?:/${UUID}/(?:revisions|bindings|reviews))?$`);
const P2_GET = new RegExp(`^/p2/v0\\.1/kpi$|^/p2/v0\\.1/kpi/${KPI_CODE}/preview` +
  `(?:\\?(?:numerator_basis=[a-z_]+&denominator_basis=[a-z_]+|numerator_basis=[a-z_]+|denominator_basis=[a-z_]+))?$` +
  `|^/p2/v0\\.1/cost-references/${UUID}(?:/valuation)?$` +
  `|^/p2/v0\\.1/recommendations/rules$` +
  `|^/p2/v0\\.1/recommendations\\?site_id=${UUID}$` +
  // T3 Stage 2B: exact read-only grounded context; one UUID path id and only site_id=UUID.
  `|^/p2/v0\\.1/recommendations/${UUID}/grounded-context\\?site_id=${UUID}$`);
const P1_POST = new RegExp(`^/p1/v0\\.1/(?:receipts|receipts/${UUID}/lots|lots/${UUID}/movements` +
  `|menus|recipes|batches|batches/${UUID}/io|runs|deliveries|deliveries/${UUID}/receiving` +
  `|services|links|dispositions|service-plans|service-plans/${UUID}/(?:total|allocations|finalize))$`);
const P2_POST = new RegExp(`^/p2/v0\\.1/(?:cost-references` +
  `|recommendations/evaluate\\?site_id=${UUID}` +
  `|recommendations/${UUID}/acknowledge` +
  // T3 Copilot: exact path, JSON body only; no query string, provider or timeout is client-controlled.
  `|recommendations/${UUID}/copilot` +
  `|recommendations/rules/[a-z_]+/disable)$`);

export default defineConfig({
  // Development-only scoped boundary. NOT backend authentication/authorization.
  plugins: [react(), tailwindcss(), {
    name: "fwi-isolation-probe",
    configureServer(server) {
      // Proves to the test runner that traffic for the pinned origin reaches THIS instance (not another preview on 5173).
      server.middlewares.use((request, response, next) => {
        if (isolated && request.url === '/__fwi_isolation_probe') {
          response.setHeader('x-fwi-isolated-run', process.env.FWI_TEST_ISOLATION_TOKEN!); response.end('ok'); return;
        }
        next();
      });
    },
  }, {
    name: "fwi-synthetic-demo-scoped-proxy",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith('/auth/') && !request.url?.startsWith("/demo/v0.1/") && !request.url?.startsWith("/p1/v0.1/") && !request.url?.startsWith("/p2/v0.1/") && !request.url?.startsWith(LOCAL_PREFIX)) { next(); return; }
        const [route, query = ""] = request.url.split("?");
        const isP1Get = OPS_GET.test(request.url) || P1_GET.test(request.url) || P1_GET_QUERY.test(request.url) || P2_GET.test(request.url);
        const isP1Post = OPS_POST.test(request.url) || P1_POST.test(request.url) || P2_POST.test(request.url);
        const isEvent = EVENT.test(route);
        const isHistory = MEASUREMENTS.test(route);
        const scopedGet = ["/p2/v0.1/recommendations", LEDGER_LIST, DATA_QUALITY, MASTER_NAMESPACES, MASTER_REFERENCES, MASTER_HISTORY, EVIDENCE, REVIEWS, EXPORT];
        const scopedPost = [EVIDENCE, REVIEWS];
        const method = request.method;
        const allowed = method === "GET" ? (EVIDENCE_CONTENT.test(route) || route === "/demo/v0.1/administration" || isP1Get || isEvent || isHistory || ['/auth/preauth','/auth/session','/auth/intents','/auth/memberships', ...LOCAL_GET, ...scopedGet].includes(route))
          : method === "POST" ? (EVIDENCE_CONTENT.test(route) || PROPOSAL_APPROVAL.test(route) || route === MASTER_REFERENCES || isP1Post || route === EVENT_CREATE || isHistory || ['/auth/login','/auth/logout','/auth/intents','/auth/memberships', ...LOCAL_POST, ...scopedPost].includes(route) || LOCAL_CLOSE.test(route)) : false;
        if (!allowed) {
          response.statusCode = method === "GET" || method === "POST" ? 404 : 405;
          response.end("Synthetic demo route/method not allowed."); return;
        }
        // Scoped routes accept only their explicit query keys; unknown queries fail closed.
        if (query && QUERY_KEYS[route]) {
          const keys = [...new URLSearchParams(query).keys()];
          if (keys.some(key => !QUERY_KEYS[route]!.includes(key))) {
            response.statusCode = 404; response.end("Unsupported demo query."); return;
          }
        } else if (query && !isP1Get && !isP1Post) {
          response.statusCode = 404; response.end("Query strings are not allowed on this route."); return;
        }
        // Only accept local dev host. These guards are not an authentication substitute.
        // HTTPS browsers negotiate HTTP/2, whose authority replaces Host.
        // Reject absence, disagreement and every non-exact authority.
        const authorities = [request.headers.host, request.headers[':authority']].filter(v => v !== undefined);
        if (!authorities.length || authorities.some(v => v !== '127.0.0.1:5173')) {
          response.statusCode = 403; response.end("Development loopback only."); return;
        }
        if (request.headers.origin !== undefined && request.headers.origin !== approvedOrigin) {
          response.statusCode = 403; response.end('Unapproved origin.'); return;
        }
        if (method === "POST") {
          const origin = request.headers.origin;
          if (origin !== approvedOrigin) {
            response.statusCode = 403; response.end("Cross-origin write denied."); return;
          }
          if (!(EVIDENCE_CONTENT.test(route) ? /^(application\/pdf|image\/png|image\/jpeg)$/.test(request.headers["content-type"] || "") : /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers["content-type"] || ""))) {
            response.statusCode = 415; response.end("POST requires application/json."); return;
          }
        }
        if (!tlsReady || !request.socket.encrypted) {
          response.statusCode = 503; response.end('Approved HTTPS certificate configuration required.'); return;
        }
        next();
      });
    },
  }],
  server: {
    cors: false, // Same-origin proxy only; do not let Vite auto-approve preflight.
    host: "127.0.0.1",
    port: listenPort,
    https,
    strictPort: true,
    proxy: {
      "^/(?:auth/(?:preauth|session|login|logout|intents|memberships|mode|local-session)(?:\\?.*)?|local/v0\\.1/(?:setup|public-imports|intents/[0-9a-fA-F-]{36}/close)|demo/v0\\.1/(?:events(?:/[0-9a-fA-F-]+(?:/measurements)?)?|data-quality|master/(?:namespaces|references(?:/history)?)|evidence(?:/[0-9a-fA-F-]+/content)?|reviews(?:/[0-9a-fA-F-]+/approval)?|administration|export)(?:\\?.*)?|p[12]/v0\\.1(?:/[a-zA-Z0-9_-]+)*(?:\\?.*)?)$": {
        target: `https://127.0.0.1:${backendPort}`,
        secure: true,
        agent: tlsReady ? new Agent({ ca: readFileSync(tlsPaths[2]!), rejectUnauthorized: true }) : undefined,
        configure(proxy) {
          proxy.on("proxyReq", request => {
            const cookies = String(request.getHeader('cookie') ?? '').split(';').map(v => v.trim())
              .filter(v => /^__Host-fwi-(?:session|preauth)=/.test(v));
            if (cookies.length) request.setHeader('cookie', cookies.join('; ')); else request.removeHeader('cookie');
            request.removeHeader("authorization");
            request.removeHeader("proxy-authorization");
            for (const name of ['forwarded','x-forwarded-for','x-forwarded-proto','x-forwarded-host','x-real-ip']) request.removeHeader(name);
          });
        },
      },
    },
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
