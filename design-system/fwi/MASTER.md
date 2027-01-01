# FWI — canonical design retrieval contract

**Acceptance: CANDIDATE / CHANGES_REQUIRED; no Owner visual approval established.** This is a retrieval contract, not a new design or a runtime token override. Domain/security acceptance is separate.

## Sources and conflict handling
- Current implemented Field Ledger candidate: `../../docs/product/FWI-ART-DIRECTION-v3.md`; raw evidence `../../docs/product/FWI-ART-DIRECTION-v3-EVIDENCE.md`; implemented values/components remain in `../../frontend/src/product/tokens.css` and adjacent source.
- Earlier blue/slate candidate: `../../docs/product-experience-01/DESIGN_SYSTEM.md` is retained historical evidence, not a concurrent second master. Do not combine palettes or infer either was Owner-approved.
- Contract precedence: accepted domain/ADR decisions → Owner task/acceptance → this retrieval policy → candidate source documents. If candidate doc and CSS disagree, report the difference; do not silently redesign.

## Shared references and interaction rules
- Tokens: existing Field Ledger colors/type/spacing in the source above; local Source Sans 3/Source Serif 4. No palette, font download or geometry change in this task.
- Components: `../../frontend/src/components/ui/Button.tsx`, `../../frontend/src/product/ui/DataTable.tsx`; existing forms/session/dialog/source components own behavior. Lucide consistency; shadcn patterns are references, not a mandatory rewrite.
- URL/site/session context must remain bound to the current authenticated request. Stale responses/errors must not replace a newer selection. POST UNKNOWN is never replayed automatically.
- Missing, zero and not-measured get distinct labels; repeat observations retain the same event. Preserve mass basis/unit/provenance and approved denominators. HELD KPIs never show invented numbers.

## Acceptance policy
- Before expanding a visual direction: implement one representative task flow and inspect actual CSS-enabled desktop/mobile browser screenshots plus interactions. Mark Owner acceptance as pending until supplied.
- Separate engineering, domain, visual, interaction, accessibility, responsive, security and independent-review results; see shared workflow quality gates. A build, CSS-disabled unit test or overflow assertion does not prove visual usability.
- Check 1440/1280/768/390 px when layout changes warrant them; normal zoom; keyboard/focus, readable labels, error/loading/empty/success and local scroll versus page overflow. WCAG AA contrast targets 4.5:1 normal text, 3:1 large text and relevant UI boundaries; document exceptions accurately.
- Current bounded pilot status is **PASS_WITH_NOTES**, not blanket contrast/timestamp closure or Owner visual acceptance. See the evidence/status section below. Mobile sorting, **MAJOR existing preview browser sandbox configuration**, W22 root cause and coverage gaps remain open.

## Page deltas (read only the relevant file)
- `pages/capture.md`
- `pages/records-review.md`
- `pages/operations-insights.md`

Page deltas narrow interaction checks; they do not override domain, security or shared tokens. New visual overrides require explicit scope and recorded acceptance status.


## Current evidence and acceptance status — 21 December 2026
- FWI-PILOT-INDEPENDENT-REVIEW-02: **PASS_WITH_NOTES**, scoped to primary-action contrast and distribution timestamp layout. The tint selector no longer catches solid bg-sky-700; the timestamp fieldset spans the form with adaptive columns. This changes neither accepted palette direction nor methodology.
- TERUJI static/offline review: calculated contrast1.2366 →8.3474 rest/focus,11.0181 hover; original timestamp/submission JavaScript was not changed by the pilot. Historical browser probes report readable geometry at320/360/390/430/768/1280/1440px. Mock screenshots/probes are separate from historical real-stack test logs; Bukti/Laporan side checks cover390/1440px only.
- Historical logs: targeted1 PASS and full32 PASS/1 SKIP. The skip is capture-final-screens.spec.mjs:12 because FWI_FINAL_SCREENSHOTS_DIR was unset. Fresh regression **NOT_RUN** in review/documentation work. Do not promote historical Vitest677/typecheck/build or backend counts to newly executed results.
- Remaining acceptance limits: disabled-state assertions, complete keyboard traversal across widths, full offset/submission cases and broader workflow/accessibility coverage are not established. Mobile sort values, preview sandbox MAJOR, W22 root-cause uncertainty and teardown warnings remain open. Runtime SEC equivalence/cleanup is not newly verified. No Owner visual approval or production/field-validation acceptance.
- Discovery closeout remains **PARTIAL**: fresh Kiro extension-host at23:38:27 WITA (15:38:27Z), automatic AGENTS/fwi-contract injection and five skill names reported by the probe. Skill application **BELUM TERVERIFIKASI**; runtime catalogue reporting and automatic steering injection are separate observations. See ../../docs/ai/HANDOFF.md for exact log/session references; no requirement to load every skill or broaden a security hold.
- Protected SEC checkout/state and its snapshot remain separate from this candidate. No instruction here authorizes migration, restore, commit or integration. This section is the current bounded status; retained page/candidate evidence with older OPEN statements must not erase this review or imply broader acceptance.
- Historical v3 manifest remains unchanged:19/20 matches before this task (HANDOFF),18/20 after editing HANDOFF and MASTER. Preserve the original manifest and evidence; use separate task backup hashes for these authorized documentation changes.
