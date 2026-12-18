# FWI Product Experience 01 — Owner review revision

Status: **PARTIAL / authenticated acceptance BLOCKED**, not milestone complete. Revision starts from local candidate `bb69b18e46bccd7b1e16b338fb7a3e9507dea2e8`; accepted application baseline remains `a4dcc71627d22867593587af208431607a6cb168`. Worktree and branch remain `fwi-product-experience-01` / `codex/fwi-product-experience-01`.

## Delivered behavior

| Area | Change | Scope / remaining limitation |
|---|---|---|
| Overview | Authorized DQ GET drives task queue, separate event/observation counts, explicit observation denominator, recent source navigation, operation-date filter | Does not invent totals or mass. Bounded source records/true server totals remain distinct. |
| Event workspace | Page-bounded search, chronological sort across timezone offsets/microseconds with stable ID, event detail/measurement/review actions, URL filters | Search and sort explicitly describe the currently loaded page, not the entire database. Existing pagination remains. |
| Capture | Current step, complete required source inputs, validation summary, same-event observation history/context | No new conversion, automatic net selection or POST replay; existing gross/tare/net contract remains. |
| Evidence | GET-only event selector, bounded search, searchable metadata list and per-record inspection, private file panel retained | Manual measurement/event ID lookup remains in advanced section. UNKNOWN marker cannot be cleared by reading. |
| Review | Event-based queue entry, verified source target, proposal inspection beside original values | Queue is selectable event sources, not a claim of all pending review decisions. No automatic approval/application. |
| Operations | Task-oriented cross-module navigation; production recipe/batch/lineage task tabs; interactive stored node/edge inspector | Existing receiving/lot/stock/distribution/service forms still need further product simplification. Recipe/batch/delivery catalog APIs are not invented. |
| Insights | Recommendations and source/review actions precede reference-cost entry; local grounded Copilot preserved | No external provider, unsupported KPI, valuation or causal claims. |
| Context | Supported date/stage scope preserved in URLs across overview/ledger/DQ/export, including direct navigation; export result remount on URL scope change | Auth/site controlled only by existing authorization boundary. No arbitrary global filter on unsupported pages. |
| Login / mobile | User-oriented login introduction, compact location/session bar, advanced technical disclosure, focused mobile navigation | Security effects, credential clearing, CSRF and private state lifecycle unchanged. |

## Actual verification

- TypeScript: PASS after final source edits (`node node_modules/typescript/bin/tsc`).
- Build: PASS after final UI refinement (`node node_modules/vite/bin/vite.js build --config vite.product.config.ts --configLoader runner`). 629.01kB JS chunk warning remains; no warning was suppressed.
- Full frontend: **629 PASS /41 files**, `product-evidence/owner-review-final-vitest.log`. This run preceded the last three UI-only disclosure/copy refinements. Those refinements were then verified with **51 PASS /3 files** (`owner-review-refinement-tests.log`), typecheck, build and the final browser run. Do not imply the full suite ran again after those refinements.
- New regression coverage: four events/four observations, zero excluded from attention queue, late former-site summary hidden, denied read sends no GET, reversed dates rejected, source drill-down period, bounded GET-only event picker, UTC/microsecond sort, latest-lineage response wins with zero link POST. Existing tests retained.
- Final Chrome159 actual rendering, sandbox enabled, Playwright1.65.0: **48 page/viewport checks PASS** (12 pages ×1440/1280/768/390, deviceScaleFactor1), no page overflow, 0 page errors, 0 unmatched mocked API routes, 0 POST. Local filtering returns the expected one row; lineage node inspection and period navigation to ledger/export checked. All are **browser contract-fixture evidence**, not backend/TLS/auth acceptance.
- Earlier Chrome launch exited before rendering; a minimal data-URL probe succeeded with `chromiumSandbox:true`; final run used that option. Default Playwright browser binary absent; installed Chrome used. No browser/security installation or trust change.
- `before-contract-screenshots/`: 24 actual baseline views at1440/390 from archived `bb69b18` under task-owned TEMP, using the identical fixture. `revision-contract-screenshots/`:48 current views, watermarked. Before/after and contact sheet assembled from these originals.
- Independent source review: PASS_WITH_CONDITIONS; no code blocker in scoped frontend delta. Reviewer did not rerun suites or backend. Sorting and lineage stale-response findings were resolved with regression tests.
- Existing jsdom navigation / React test diagnostics remain in raw logs. No lint script configured. No fresh backend PostgreSQL or real HTTPS authenticated test PASS is claimed.

## Backend blocker and authorization needed

Previous listeners5173/8000 belonged to `D:/Projects/FWI_evidence/live-uat-01/fwi_live_uat.ps1` (parent32764, Vite24148, Python35196/33300). Read-only launcher inspection confirms its normal shutdown sends `stop` to the harness and removes that owned schema, TLS and temporary credentials; it is not a data-preserving pause. We did not interrupt it or read its credentials/data. Ports later became free without action by this task.

The subsequent attempt to run the candidate's genuine existing E2E was **rejected before execution by automatic approval review**, citing insufficient explicit authority for stateful PostgreSQL fixtures, temporary TLS and runtime artifacts. No new schema, certificate, token or backend process was created by the rejected command. This is the current blocker, replacing the earlier occupied-port state.

Required Owner approval: execute existing Alembic `upgrade head` only in a newly generated UUID test schema owned by this task on `fwi_test/fwi_demo_test`, run the existing three-persona HTTPS browser harness with task-private temporary TLS and no system trust changes, and let the guarded fixture delete only that schema/TLS after tests. No UAT reuse, downgrade, schema migration edits or arbitrary port/Origin change. Permission to start a persistent Owner backend preview and its credential/lifecycle would also be explicit if requested.

## Preview and limits

Frontend build preview remains `http://127.0.0.1:4301`; it serves current React assets and existing public DemoStore/fixture routes. Protected routes retain real authentication and fail closed without an authorized backend. The browser fixture is test interception only, never an application fallback or an Owner login route. Therefore there is no verified integrated application URL yet.

Further operational simplification and authenticated visual/functional evidence remain open. Do not equate this revision, screenshots or green frontend tests with acceptance of all Owner product requirements. No backend/domain/dependency/methodology change; OP-08/FI-02/NI-03 remain HELD; synthetic-only; USD0; no push, merge or deploy.

Review assets: `OWNER_REVIEW_CONTACT_SHEET.png`, `OWNER_REVIEW_BEFORE_AFTER.png`, screenshots and `FWI_PRODUCT_EXPERIENCE_01_OWNER_REVIEW.zip` under `product-evidence`.
