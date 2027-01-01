# FWI — current context entry

Workflow v3 reconciliation of local candidate `d2f13e8f0a714dc534ff029a290203a1f725e508`; not a remote-main verification or release approval. Read `HANDOFF.md` for current work and `TASK_ROUTER.md` for task-specific retrieval.

- Accepted stack is defined by ADR-001–004 under `../architecture/adr/`: Python/FastAPI, SQLAlchemy/Alembic, PostgreSQL and React/TypeScript/Vite/Tailwind; inspect manifests for actual versions. Auth/session/site boundaries are implemented; the old claim that FR-001 is absent is historical.
- Implemented code is capability evidence, not proof all FR acceptance criteria or production controls are complete. Use current PRD, actual source/tests and scoped reports for completeness claims.
- Data policy by runtime mode (ADR-005): TEST is synthetic-data-only; LOCAL_OPERATOR holds only MANUAL and PUBLIC aggregates on one loopback computer without an account; FIELD/REMOTE stays BLOCKED. Personal, student or children's data is never used. Synthetic or local verification does not establish field validation or production readiness.
- Domain precedence and invariants live in `../../AGENTS.md`; do not duplicate or reinterpret formulas here. OP-08/FI-02/NI-03 remain HELD; unresolved methodology and production evidence policy remain OPEN.
- Design candidate retrieval: `../../design-system/fwi/MASTER.md`. Field Ledger and earlier blue/slate directions are historical candidate evidence; neither becomes Owner-approved through this workflow task.
- Source detail: `../domain/waste-event-measurement-v0.1.md`, `../product/PRD-v0.1.md`, `../architecture/FWI-ARCH-001_System_Data_Architecture_v0.2.md`; accepted ADRs govern later technology decisions.
- Previous CONTEXT and complete handoff are preserved byte-for-byte under `history/workflow-v3-baseline-d2f13e8/`. Read relevant history sections only when needed; do not replay old implementation orders.
