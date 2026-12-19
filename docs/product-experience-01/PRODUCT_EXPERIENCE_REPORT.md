# FWI Product Experience — final operational UX

**READY FOR OWNER REVIEW WITH CONDITIONS.** Source base `4166ead94d728967ab706041f4bbe5b07a58d5a4`; isolated branch `codex/fwi-product-ux-final`. This is the integrated React application with real FastAPI/PostgreSQL, not a standalone prototype. Local commit is recorded in the delivery message; no push, merge or deployment.

## Delivered
- Production starts with a task choice; menu → recipe → batch carries returned identities without copying UUIDs. Batch IO guards and the eleven deterministic stale/openBatch regressions remain intact.
- Receiving/stock, disposition and analytics are separate tasks. Distribution has send/receive/service tasks; drafts remain mounted and returned delivery identity carries forward. Date/time/explicit offset entry reuses the existing timestamp contract.
- Evidence and disposition use authorized event selection. Technical references are secondary, never presented as verified merely because a manual value exists. Busy source controls and sequence/abort guards reject stale GET results and errors around writes.
- Recommendations precede rule/reference details. Historical backend text stays verbatim under disclosure. Existing grounded Copilot, UNKNOWN/no-replay, permissions and HELD safeguards remain.
- Membership offers current authorized roster selection. Catalogue, reports, dataset and preparation/download states use operational language. Existing complete capture, ledger, overview, review and URL scope are preserved.

## Verification
| Check | Actual result |
|---|---|
| Full frontend | 641 PASS / 42 files, one worker, no retry |
| Final affected frontend tests | 55 PASS / 3 files |
| Typecheck / build | PASS / PASS; JS 636.22 kB bundle warning |
| PostgreSQL targeted | 103 PASS, 66 warnings; not full backend; no downgrade module |
| Strict backend-CA proxy TLS | 4 PASS / 0 FAIL / 0 SKIP |
| Full Windows Chrome HTTPS | 29 PASS / 0 FAIL / 0 SKIP / 0 RETRY |
| Final text-only encoding repair | Export heading fixed to UTF-8/ASCII; targeted export/frontend and three actual export/visual browser tests repeated |
| Actual authenticated screenshots | 52: 13 pages × 1440/1280/768/390px, normal zoom |
| Data preservation | Preview schema OID and eight table counts preserved; historical namespace names/OIDs/owners unchanged |
| Scoped source review | PASS_WITH_CONDITIONS; reviewer performed no tests/visual acceptance |

Browser journeys cover real login/session/site isolation, capture and repeated measurements, null versus zero, persistent operational records/lineage, proposals without applying numerical corrections, Evidence/private access, exports, memberships, Copilot and guided production. GET screenshot browsing compares complete domain snapshots and audit before/after. No extra mass or waste event is invented.

## Failures retained and corrected
Initial full frontend run had 632 PASS/6 FAIL: five legacy navigation/copy assumptions and one existing 5 s capture timeout. After corresponding UI selector updates, a complete run passed 640; the frozen final source passed 641. The timeout is not classified as flaky without proof. No assertion, timeout, retry or skip was relaxed.
Early browser runs stopped at an obsolete heading and then a helper attempting a hidden input before its disclosure existed. The helper now waits for the attached input and follows the visible disclosure. The next full run had26 PASS/3 FAIL: one rule-registry assertion required opening its new disclosure; two mobile suites exposed the same29px membership roster overflow. The original assertion remains, and the fieldset/table wrapper now permits local scrolling rather than expanding the page. Targeted confirmation precedes the final complete29-test run. Actual visual inspection also caught one non-UTF8 middle-dot byte in the export heading. After the full run it was replaced by an ASCII separator; source-wide strict UTF-8, typecheck/build, export/frontend and three actual export/visual browser checks were repeated. Application logic remained identical. Runner exit propagation was corrected so a failed browser check cannot be reported as success. Full local diagnostic logs remain available outside the curated package.

## Visual and functional review
Actual screenshots, workflow-state screenshots, CONTACT_SHEET.png and BEFORE_AFTER_1440/390.png are in `product-evidence/final-ux/review`. Before images are the prior authenticated application with equivalent synthetic seed, not the identical database: generated identities/timestamps may differ. Owner review determines final product acceptance; automated no-overflow assertions alone are not a visual-quality or accessibility certificate.

## Honest limits
No catalogue API was invented. Existing recipe/batch/delivery/destination references still need explicit advanced lookup where the backend exposes no eligible-record list. OP-08/FI-02/NI-03 remain HELD; effective measurement, numerical correction application, methodology decisions and XLSX remain OPEN. This is synthetic engineering evidence, not production/field acceptance.
React act/jsdom navigation diagnostics, Starlette/httpx/Alembic deprecations, Windows Proactor/graceful-shutdown messages and bundle size warning remain disclosed. No dependency changes were made. The separate preview retains existing credentials/schema/storage/TLS and has no automatic cleanup; use its dedicated test Chrome profile. No private credentials, keys, tokens or authenticated traces are included in the review ZIP.

Curated log copies normalize user-home paths and trailing empty lines only. Byte-identical raw logs and all failed runs are preserved in the external task evidence archive; no assertion or test output is invented.
