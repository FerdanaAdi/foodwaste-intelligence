# FWI source document manifest

This is an identity register for the FWI source documents. It is not an approval record.

- Recorded: 2026-12-31, task FWI-SPPG-D13-CANONICAL-DOCS-01.
- Location of the originals: Owner-held local store, outside this repository. The originals are not copied into this repository and are not modified.
- Identity check: in this task the SHA-256 of each original was recomputed and matched the value recorded in task FWI-SPPG-STAGE5C03B0-OWNER-PREPARATION-01. The FWI-03 value also matches the value in `docs/testing/FWI-03-desk-regression.md`.
- Updated: 2026-12-31, task FWI-SPPG-D01-G1-CONSOLIDATED-01: G1 status, the gate status of FWI-03 and both registers, and the meaning of the baseline. All seven SHA-256 values were recomputed in this update and still match.

## Canonical sources

| Role | File name | Version label | Bytes | SHA-256 | Gate status | Permitted use |
|---|---|---|---|---|---|---|
| Event semantics and architecture | `FWI-02_Critical_Reconciliation_and_Architecture_Baseline_v1_0.docx` | v1.0, desk-research baseline (title page) | 67802 | `416f975d01dae0e49a56cc346c4128648c8d2fca9a93553229c681544e50a3e8` | No approval record located in this repository | Prototype design baseline only |
| Methodology and KPI | `FWI-03_Consolidated_Methodology_v1_3.docx` | Versi 1.3, 1 November 2026 (title page) | 87911 | `5394dbcb7fd914a6635013cf7eb4eb7d2c293ffcab79561a10333b8176a6fa5a` | G0 complete; G1 APPROVED 2026-12-31 as internal design baseline (single Owner; `docs/sources/FWI-03-G1-DECISION-RECORD.md`); G2 NOT_STARTED | Prototype design baseline only |
| Product and MVP blueprint | `FWI-04_MVP_Product_Requirements_Solution_Blueprint_v0_1(1).docx` | v0.1, working design baseline (title page) | 53686 | `e18ebc25557922056bae95104e4d848892454034987a732fe718a5476f8a0979` | No approval record located in this repository | Prototype design baseline only |
| G1 approval register | `FWI-03_G1_Internal_Approval_Register_v1_1_Batch_Review.xlsx` | v1.1 batch review (file name) | 31791 | `ea75159be1c2d8ee8eca537d0af8c1be080b4c71b02d69155e1d7b82b8f07e15` | Original unchanged; still shows G1 NOT_DECIDED. Current G1 status: `docs/sources/FWI-03-G1-DECISION-RECORD.md` | Gate status evidence only |
| G1/G2 execution register | `FWI-03_G1_G2_Execution_Register_v1_0.xlsx` | v1.0 (file name) | 23103 | `1bb10268097256dfbb02696b5a23d104dc8adb6fb2da97365c8419a5242527f9` | Original unchanged; still shows G1 NOT_DECIDED and G2 NOT_STARTED. Current G1 status: `docs/sources/FWI-03-G1-DECISION-RECORD.md`; G2 still NOT_STARTED | Gate status evidence only |

## Gate status

G1 status comes from `docs/sources/FWI-03-G1-DECISION-RECORD.md`. The other statuses are read from the two registers, except where the FWI-03 release-gate table is cited.

- G0: desk validation complete.
- G1: APPROVED as the internal design baseline by the Owner as single internal authority on 31 December 2026 (WITA, UTC+08:00); record: `docs/sources/FWI-03-G1-DECISION-RECORD.md`. The original registers are unchanged and still show 13/13 "Belum diputuskan".
- G2: NOT_STARTED. 27/27 expert questions are "Belum ditugaskan" and none has a reviewer. Reviewer log: 27/27 "Belum direview". Findings: 8 open and 3 on hold.
- G3 and G4: not started, and G5 must not be claimed as passed (FWI-03 release-gate table).
- OP-08, FI-02 and NI-03 remain HELD.

## Meaning of the baseline

- `AGENTS.md` uses FWI-03 v1.3 as the internal design baseline approved at G1 (record: `docs/sources/FWI-03-G1-DECISION-RECORD.md`). FWI-02 v1.0 and FWI-04 v0.1 remain the prototype design baseline only, as the Owner set in task FWI-SPPG-D13-CANONICAL-DOCS-01.
- None of these is operational or field validation, expert review, pilot permission, external authority or KPI activation. G1 approves definitions, formulas, interpretation limits and design governance only.
- This manifest records identity only; it records no approval and infers none. Each approval must have its own record that states its evidence, including whether a formal signature exists, and is cited from the gate status above. The G1 record has no formal signature (NOT_PROVIDED).

## Copies and non-canonical versions

- Byte-identical copies: three copies of the G1 approval register v1.1, with file names ending in ` (1)`, ` (2)` and ` (3)`, have the same SHA-256 as the canonical file. They are not separate sources.
- FWI-04: only the file ending in `(1)` was found in the Owner-held local store (top-level listing).
- Older versions, not canonical:
  - `FWI-02_Critical_Reconciliation_and_Architecture_Baseline_v0_1.docx`, 61593 bytes, SHA-256 `57bb86fe15a451c59e5ce0b29d414d87457a5a05fd5c257c4951c464bcf6fa62`.
  - `FWI-03_G1_Internal_Approval_Register_v1_0.xlsx`, 24720 bytes, SHA-256 `c760a8071f1370b9275f0b52f09a4906cd9f7a2a254a80809bd9171942fc3442`.

## Re-check

Compute the SHA-256 of an original in the Owner-held local store, for example with PowerShell `Get-FileHash -Algorithm SHA256 <file>`, and compare it with this manifest. A different value means a different document; do not substitute it.
