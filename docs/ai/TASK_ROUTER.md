# FWI task router

All tasks: explicit goal/baseline/allowlist, AGENTS, current handoff, relevant source. Load only the matching row; not every resource. Missing skill means reference-only or pending, never fabricated activation.

| Task | Context and relevant skills | Optional tools | Verification / completion |
|---|---|---|---|
| UI/UX design | Design MASTER + relevant page delta; fwi-ui/domain; UIUX targeted search; Frontend Design public reference (not locally installed) | Figma read-only if authorized; Lucide/shadcn patterns | One representative real-browser desktop/mobile flow, critique and Owner acceptance status before broad propagation; no new palette by default |
| Frontend implementation | Existing API/components; fwi-ui; design contract; selected Superpowers verification; debugging if failure | Existing TanStack/Lucide/Playwright; Context7 for API uncertainty | Targeted interaction/state tests, typecheck/build, CSS-aware browser; preserve stale/site/UNKNOWN safeguards |
| Backend implementation | Relevant PRD/ADR/domain; fwi-domain/review; accepted API/schema contract | Graphify for dependencies; public Context7 docs | Targeted PostgreSQL/API authorization/audit/concurrency; disposable fixtures only with scoped permission; no unrelated UI suite |
| Debugging | Reproduction, smallest affected diff; systematic-debugging; domain/UI skill when relevant | Native search first; Graphify if relationships unclear; raw logs, RTK only where lossless enough | Demonstrate root cause, regression red/green when safe, verify original symptom; stop evidence-free loops |
| Independent review | Exact base/head/diff and raw evidence; fwi-review; verification-before-completion | Existing CLI; no new runtime | Findings file/line/severity/reproduction, executed versus reported evidence; reviewer does not overwrite candidate or self-claim independence |
| Documentation/configuration | Governing decisions, relevant current docs, fwi-oss-audit for tool/license boundaries | RTK routine status; Caveman communication only | Resolve links, compare hashes/allowlist, preserve history, reversible changes; no app tests unless behavior changes |

Recharts/Tremor/xyflow are conditional candidates, not required dependencies. ECC is reference-only. Repomix/ui-styling are held. Design-stage Superpowers skills remain proposals; do not force their full plugin/subagent/worktree/approval choreography into a small task.
