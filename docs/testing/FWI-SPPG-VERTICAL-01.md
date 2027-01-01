# FWI-SPPG-VERTICAL-01
## Outcome
PASS for the local integrated vertical slice and targeted checks; public/operational evidence remains partial, not field-validated.
Branch kiro/fwi-product-transformation; HEAD 5d320446d0ed5cfd40d016a9073c047b95cc8022; parent 4de24ecca52b4b4d005ad1edb1492c0894e1a890. No commit/staging/push.

## Integration and data boundaries
- Authenticated product route /operasional/hari: Hari operasi -> Distribusi penerima -> Pencatatan sisa -> Audit. Existing distribution, Catat, EventPicker, EventDetail and product primitives reused; no redesign/backend/schema/dependency change.
- Canonical public fixture and its two existing supporting files remain byte-unchanged. A frontend mirror is byte-identical; tests/test_sppg_vertical_contract.py makes drift fail pytest. This preserves Vite filesystem restrictions instead of exposing the repository test directory.
- All 30 facts remain 10 TERUJI / 20 DIKLAIM, with per-fact source URL/date/location/unit/denominator/status. Menus, reported portions and schedule are context, never transaction payloads.
- Recipient allocations, ingredient stock/weight/prices and Gunung Kelua waste remain missing. Named institutions are not mapped to synthetic site UUIDs. Existing distribution API uses kg, not portions.
- Capture requires explicit occurrence/category and measured facts with provenance; only the operation-date field starts from the public reference day. It remains operator-editable; it is not inferred from timestamps. Existing kg unit, gross/tare/net, mass basis, timezone, single-flight/UNKNOWN locks and write-intent behavior are unchanged.
- Visited forms stay mounted when workflow steps change. Capture stays on the vertical URL after a confirmed event save; audit selection uses audit_event separately from capture kejadian. Existing authorization and auth/site keyed remount remain in force.
- Audit UI exposes existing source timestamps and separate measurements, not a new audit-administration API. Browser database assertions verify atomic server audit records with authenticated actors.
- Kolaka/Tasikmalaya/Sungai Pinang remain external. Kolaka metadata year 2027 is visible; percentages never become implied kg. HELD OP-08/FI-02/NI-03 remain inactive.
- This implements functional existing API paths in an isolated synthetic test environment; it does not demonstrate Gunung Kelua operational realization, public-recipient site mapping or field validation.

## Fresh execution
| Check | Result |
|---|---|
| Exact previous 59 baseline pure tests | 59 PASS, 0 FAIL, 0 SKIP (0.12 s) |
| Public fixture/browser mirror guard | 1 PASS, 0 FAIL, 0 SKIP (0.05 s) |
| sppg-operation-day + product-screens + final-product-workflows | 29 PASS (14.56 s) |
| product-workspace + backend-auth + backend-p1-extended | 57 PASS (21.41 s) |
| Existing event/measurement PostgreSQL suite | 14 PASS (31.57 s), 15 deprecation warnings |
| Four targeted PostgreSQL security regressions | 4 PASS (13.71 s), 5 deprecation warnings |
| Typecheck / production build | PASS / PASS (Vite build 5.36 s) |
| Real Windows Chrome HTTPS journey | 1 PASS (21.7 s total, 18.0 s test), no skipped test |
| Guarded browser cleanup | Both task UUID schemas absent; both manifests cleanup_verified=true |
| Screenshot inspection | Desktop 1440px and mobile 390px inspected; mobile page overflow assertion PASS |
| Final Git/hash/scope checks | Recorded in external verification summary |

Commands (all from this checkout, no installation):
- Python baseline: python -B -m pytest -p no:cacheprovider tests/test_sppg_public_dataset.py tests/test_domain_references.py tests/test_dataquality_readmodel.py -q
- Mirror: python -B -m pytest -p no:cacheprovider tests/test_sppg_vertical_contract.py -q
- Frontend: npm --prefix frontend run test -- sppg-operation-day.test.tsx product-screens.test.tsx final-product-workflows.test.tsx --maxWorkers=1
- Frontend/auth: npm --prefix frontend run test -- product-workspace.test.tsx backend-auth.test.tsx backend-p1-extended.test.tsx --maxWorkers=1
- PostgreSQL: python -B -m pytest -p no:cacheprovider tests/test_demo_postgresql.py -q
- Security: python -B -m pytest -p no:cacheprovider tests/test_security_postgresql.py::test_reader_idor_site_context_and_no_membership tests/test_security_postgresql.py::test_private_intent_registration_recovery_logout_and_no_replay tests/test_security_postgresql.py::test_audit_failure_rolls_back_intent_and_data tests/test_security_postgresql.py::test_no_unauthenticated_alternate_route_and_https_enforcement -q
- npm --prefix frontend run typecheck; npm --prefix frontend run build
- Browser (frontend cwd): npm run test:e2e:ci -- sppg-operation-day.spec.mjs --reporter=list --output <task-evidence>/playwright
- Python reused an existing interpreter read-only with PYTHONPATH=this checkout/src, PYTHONDONTWRITEBYTECODE=1, PYTEST_DISABLE_PLUGIN_AUTOLOAD=1; no environment installation.

Browser evidence: D:/Projects/FWI_evidence/sppg-vertical-01-20261222T004351
- hari-operasi-desktop.png, hari-operasi-mobile.png, audit-pengukuran.png.
- Existing harness seeded only owned UUID schemas in fwi_test/fwi_demo_test/PostgreSQL18 after role/database/owner/search_path checks. Test data was explicitly synthetic, not imported from public facts.
- Existing valid loopback TLS reused; Vite->backend CA verification kept enabled. Existing test-only temporary-TLS profile used, Windows trust unchanged. Chrome sandbox explicitly enabled for this new test. This is not public/production TLS acceptance.
- Journey: read-only initial public context leaves domain snapshot unchanged; explicit test-only 2.5kg dispatch -> one event -> missing, measured_zero and observed measurements -> audit shows three separate measurements, four authenticated audit records. Reader capture unavailable; foreign Site B GET rejected with 403/404; no foreign private source shown.
- Only test-owned backend/Vite processes were started/ended by the harness; no persistent preview is left running. No historical schema/server/TLS cleanup.

## Earlier failures and warnings
- Initial new EventPicker prop/test selector/type mismatches were corrected to existing APIs. A Vite denied-ID import was resolved with an exact mirror + executable equality guard, without weakening filesystem restrictions.
- This task initially introduced UTF-8 mojibake via Windows-default decoding. Original text was restored; affected suites and actual screenshots reverified. No weight-logic/assertion weakening.
- First browser attempt timed out on a wrong label (comma instead of existing colon/offset). It was corrected; first evidence and cleanup manifest retained. The fresh second run passed.
- A diagnostic single-test run selected one case and left 13 unselected; this is not a final skipped-test claim. Final affected suites ran all their cases.
- Runtime warnings: Starlette/httpx and Alembic path_separator deprecations, NO_COLOR/FORCE_COLOR, Windows Proactor WinError10054 and bounded graceful-shutdown warning. Browser assertions, authenticated audit evidence and subsequent schema-absence checks still passed.
- Source verification/recipient allocation/actual mass remain incomplete; full accessibility, full application CI and production readiness were not evaluated. No methodology/KPI changes.
- Applied resources: fwi-ui, fwi-domain and Superpowers verification-before-completion; native Git/Python/npm and existing Playwright. No new tool, dependency, external query or paid service; security holds preserved.

## Task changed paths
- docs/ai/HANDOFF.md
- docs/testing/FWI-SPPG-VERTICAL-01.md
- frontend/e2e/sppg-operation-day.spec.mjs
- frontend/src/App.tsx
- frontend/src/data/sppg_gunung_kelua_2026-12-03.public.json
- frontend/src/product/adapters/publicOperationDay.ts
- frontend/src/product/screens/Catat.tsx
- frontend/src/product/screens/EventDetail.tsx
- frontend/src/product/screens/HariOperasi.tsx
- frontend/src/product/shell/ProductShell.tsx
- frontend/tests/sppg-operation-day.test.tsx
- tests/test_sppg_vertical_contract.py

The three pre-existing dataset files above remain uncommitted and byte-unchanged. No other path changed.
