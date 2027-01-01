# FWI — shared agent contract

## Purpose and precedence
Build an independent food loss/waste prototype for MBG/SPPG; not an official BGN system. Data scope follows the runtime mode (Owner-approved ADR-005): **TEST** (CI, harness, previews, demos) uses synthetic data only; **LOCAL_OPERATOR** (one operator on one computer, loopback only, no account) holds only MANUAL aggregates typed by the operator and PUBLIC aggregates imported with their source; **FIELD/REMOTE** (any other network, user or site) keeps ADR-004 authentication, RBAC, the D07/D09 privacy rules and SOPs, and stays BLOCKED until its gates pass.
Precedence is by concern: product → `docs/product/PRD-v0.1.md` / FWI-04 v0.1; methodology/KPI → FWI-03 v1.3; event semantics → FWI-02 v1.0 and `docs/domain/waste-event-measurement-v0.1.md`; technology → accepted `docs/architecture/adr/`. FWI-03 v1.3 is the G1-approved internal design baseline (single Owner; record: `docs/sources/FWI-03-G1-DECISION-RECORD.md`); FWI-02 and FWI-04 are prototype design baseline only (identity and gate status: `docs/sources/FWI-SOURCE-MANIFEST.md`). None of this is operational or field validation, pilot permission, external authority or KPI activation. Execution instructions cannot override accepted domain decisions. Accepted ADRs supersede historical OPEN statements. Missing source: disclose, do not guess.

## Domain and security
- One actual generation occurrence has one stable event ID. Remeasurement, transfer, rescue and disposition are not new generation events.
- Keep event, measurement, validation, evidence, transfer and disposition distinct. Preserve gross/tare/net, units, mass basis, method, provenance, precision and quality. Never conflate raw/cooked/served mass or invent conversions.
- Measured zero, missing, not measured, N/A, estimated and blocked differ. Keep edibility, avoidability and food safety distinct; never trade nutrition/safety for waste reduction.
- OP-08, FI-02, NI-03 remain HELD. Unapproved effective-measurement, correction application, allocation, yield, sampling and cost rules remain OPEN.
- Never personal, student or children's data in any mode. Real operational data only as LOCAL_OPERATOR MANUAL or PUBLIC aggregates; TEST stays synthetic. No secrets, production/field-validation claims, assumed government API access (SIPGN/AKSIS/LPDH/Stop Boros Pangan), invented mandates or unapproved outbound transfer. Preserve auth, site scoping and UNKNOWN/no-auto-POST-replay; the only exception to login is the LOCAL_OPERATOR loopback session (ADR-005).

## Execution and context
1. Read task/allowlist, current `docs/ai/HANDOFF.md`, then only relevant context and source. Verify actual branch/HEAD/status; do not use historical SHA as current main.
2. Use `docs/ai/TASK_ROUTER.md` to select resources. No mandatory all-tool invocation. `docs/ai/TOKEN_POLICY.md` controls retrieval; workflow entry is `docs/ai/FWI_AI_WORKFLOW_v3.md`.
3. One implementer per task; authorized isolated workspace; preserve concurrent work. Small diffs; no unsolicited framework, dependency or architecture change.
4. Ask before unapproved dependencies, services, paid use, sensitive access, destructive action, methodology changes, publication/merge/deployment. Existing scoped Owner approval remains valid.
5. Run narrow relevant verification; expand for risk. CSS/interaction claims require actual browser evidence. Report command/result/skip/warnings. After two evidence-free failed attempts, stop that path and hand off reproduction plus next hypothesis.
6. Repomix and UIUX `ui-styling` remain SECURITY_HOLD. No hooks, trust bypass, cloud inference or unrestricted indexing. USD 0 external API budget.
7. Skills on demand: `.agents/skills/fwi-domain/SKILL.md`, `.agents/skills/fwi-ui/SKILL.md`, `.agents/skills/fwi-review/SKILL.md`, `.agents/skills/fwi-oss-audit/SKILL.md`. Accepted FWI decisions override generic suggestions.
8. Update a concise current handoff after meaningful completion; history stays linked, not discarded. Responses normally <=10 concise lines; expand for requested analysis/evidence. PRs include tests, risks and human approval.
