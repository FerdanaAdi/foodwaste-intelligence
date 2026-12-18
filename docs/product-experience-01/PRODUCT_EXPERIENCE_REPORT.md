# FWI Product Experience 01 — implementation and verification report

## Verdict

PARTIAL — frontend changes verified; authenticated product acceptance BLOCKED. This milestone is not complete. Worktree `C:/Users/Ferdana/.codex/worktrees/fwi-product-experience-01/foodwaste-intelligence`, branch `codex/fwi-product-experience-01`; base remote main verified `a4dcc71627d22867593587af208431607a6cb168`.

## Actual changes

- React application shell: grouped persistent working navigation, responsive mobile menu, command search dialog, keyboard navigation, local icons, clear API/fixture/DemoStore source indicators.
- Shared presentation layer for existing event, measurement, production, distribution, insight/Copilot, evidence/review/export/master/membership pages; existing React components, forms and requests remain active.
- Start page: task-oriented orientation and working links, preserving tested six-step guidance and research limits.
- ESM-compatible config paths for Node22+/runner; cache paths isolated. No proxy allowlist, secure-cookie, Origin, CSRF, authorization or data-contract change.
- Test for the legacy emoji-only navigation label was updated to read text directly after replacing emoji with decorative SVG. Assertions for actual names/routes remain.
- New authenticated product browser test covers 13 routes ×4 widths and snapshot nonmutation; prepared but NOT EXECUTED due occupied ports.

## Actual results

- TypeScript: PASS (`node node_modules/typescript/bin/tsc`).
- Production build: PASS (`node node_modules/vite/bin/vite.js build --config vite.product.config.ts --configLoader runner`). Existing >500kB JS chunk warning remains.
- Full Vitest: 619 PASS /39 files on the final post-review run (130.17 s), recorded in `product-evidence/vitest-final.log`. React/jsdom diagnostic warnings remain; do not equate them with a clean console log.
- Targeted shell/app: 14 PASS /2 files after code-review updates.
- Proxy TLS: 4 PASS /0 FAIL /0 SKIP. Initial process without TLS env was 3 PASS /1 SKIP; rerun used task-private ephemeral TLS and preserved backend verification.
- Actual Chrome frontend-only smoke: 24 combinations (six routes ×1440/1280/768/390), zero page overflow and zero JS page errors; mobile menu focus/Escape and command navigation PASS. Actual screenshots retained; they show fixture/DemoStore pages and login, not authenticated backend pages.
- No configured lint script; NOT RUN.
- Backend PostgreSQL standalone tests /candidate authenticated E2E: NOT RUN/BLOCKED. No PostgreSQL schema was created because Playwright refused before the harness started.

## Concrete blocker

The repository requires HTTPS origin `https://127.0.0.1:5173` and backend `https://127.0.0.1:8000`. Existing unrelated services own these ports: Vite PID24148 and Python harness PID35196 (command points to `D:/Projects/foodwaste-intelligence`). The E2E launch error was:

`Error: https://127.0.0.1:5173/backend-demo/capture is already used ...`

No service was stopped/reused. No alternate insecure API port or auth bypass was introduced. Host read-only preflight confirmed PostgreSQL18.6 and `fwi_test/fwi_demo_test`; the initial sandbox network probe had no response, while the authorized host probe succeeded. No Owner/UAT schema or credentials were read.

Owner action needed: free the existing contract ports when that work is safe, or explicitly authorize a controlled pause/resume of those exact services. Then run the prepared authenticated suite on a new owned UUID schema; do not reuse the existing service/schema.

## Available preview

`http://127.0.0.1:4301` is a running frontend-only build preview (PID20096 at startup). It is suitable for inspecting the updated shell, existing DemoStore/fixture views and login appearance. Protected API actions remain unavailable here: no HTTP fallback is added. Do not treat this URL as authenticated product readiness.

Rebuild/start from `frontend`:

```powershell
node node_modules/typescript/bin/tsc
node node_modules/vite/bin/vite.js build --config vite.product.config.ts --configLoader runner
node node_modules/vite/bin/vite.js preview --config vite.product.config.ts --configLoader runner --host 127.0.0.1 --port 4301 --strictPort
```

Authenticated suite after ports are available requires repository-approved temporary TLS and UUID harness environment, and uses `node node_modules/@playwright/test/cli.js test --config playwright.product.config.mjs product-experience.spec.mjs final-demo.spec.mjs release-acceptance.spec.mjs`. No credential goes in Git/logs; trace remains off.

## Remaining scope

Backend-connected visual/functional checks, authenticated screenshots and Owner product acceptance remain unverified. No full replacement of operational interaction design, dashboard data aggregation, global period state or new graph was implemented; working baseline capabilities were preserved. Do not interpret a shared visual layer as closure of every requested experience improvement.

The unused `product-experience/` scaffold was started under the earlier recovered prototype brief, then superseded by the Owner's complete integrated-application specification. It remains untracked and excluded from delivery/commit. Previous source worktrees and Design Studio are unchanged. Temporary task cert/key remain private outside Git; no trust store was changed. No push, merge, deployment, real data or external expenditure.
