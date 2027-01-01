# ADR-005 — LOCAL_OPERATOR runtime mode: one operator, no account, loopback only

**Status:** ACCEPTED — Owner instruction "FWI FINAL COMPLETION — SINGLE-OPERATOR LOCAL MODE", which explicitly allows changing the project rules for a local mode.

**Date:** 2027-01-01 (WITA)

**Base:** `3240761` on `kiro/fwi-product-transformation` (PR38, draft)

**Decision owner:** FWI Owner. **Relation to other ADRs:** ADR-001 to ADR-003 unchanged. ADR-004 (login, sessions, site authorization) stays in force for TEST and FIELD/REMOTE and is reused, not bypassed, by this mode.

## 1. Context

FWI is an independent prototype, not an official BGN system. Until now every run used synthetic accounts and synthetic data (ADR-004, D07/D09). The Owner wants one person to use FWI on one computer from an empty database: set up the kitchen, type manual aggregate data (menu, portions, procurement, receipt, stock, production, distribution, waste) and import public aggregate figures with their source, without a login, a registration, a password or a synthetic account. Field or remote use must keep authentication, RBAC, privacy rules and SOPs.

## 2. Decision: three runtime modes

| Mode | Who and where | Data | Authentication | Status |
|---|---|---|---|---|
| TEST | CI, browser harness, previews, demos | SYNTHETIC only | ADR-004 login with synthetic accounts | unchanged |
| LOCAL_OPERATOR | one operator on one computer; both servers bind 127.0.0.1 | MANUAL aggregates typed by the operator and PUBLIC aggregates imported with their source; never personal or children's data | no login; one fixed internal principal; loopback browser only | this ADR |
| FIELD/REMOTE | any other network, user, site or device | as approved by the privacy gates | ADR-004 plus RBAC, D07/D09 and SOPs | BLOCKED (controller, legal basis, G2) |

The mode is chosen once at startup by `FWI_RUNTIME_MODE`: empty or `standard` means standard (TEST); exactly `local_operator` means LOCAL_OPERATOR; any other value stops startup. Standard mode behaves exactly as before: `/auth/local-session` and `/local/v0.1/*` answer 404 and no response carries the mode header.

## 3. Mechanism

- **Session without login.** `POST /auth/local-session` issues an ordinary `AuthSession` for one internal principal (`local-operator`, stable uuid5 identifiers for organization, site and principal). The same `__Host-fwi-session` cookie, CSRF token, site permission checks, write intents and audit rules apply as for any session: absolute lifetime 8 hours, idle limit 30 minutes (existing rule). The principal's password hash is of a random value that is never stored or shown, so password login can never succeed. `/auth/preauth` and `/auth/login` answer 404 in this mode.
- **Loopback only.** Every local-mode auth and domain request passes, in this order: TLS and the pinned origin `https://127.0.0.1:5173` (`security.transport`); a loopback socket peer and exactly one Host header `127.0.0.1:5173` or `127.0.0.1:8000` (`local_operator.check_request`); CSRF on writes. The servers bind 127.0.0.1 only (`local_server_config`, Vite `host`). A foreign Origin, a foreign Host (DNS rebinding), a non-loopback peer or plain HTTP is refused before any session is issued.
- **Browser.** A local-mode backend marks its responses with `X-FWI-Runtime-Mode: local_operator`. After a 401 on `/auth/session` with that header, the frontend asks for the local session; standard mode makes no extra request. The session JSON gains `runtime_mode` and `organization_id` only in local mode. The sign-in screen shows no account or password field in local mode; a refused local session blocks with its HTTP status and never retries by itself.
- **One organization.** The frontend writes for, and checks responses against, the session's organization in local mode and the synthetic fixture organization otherwise. Forms that default to the public fixture day open on today's date (WITA) in local mode.
- **Grants.** Writer on the one local site; finance `read` and `record`, never `review` (one person cannot review their own facts); no CCP authority, so an SOP cannot be approved and CCP observations stay `needs_validation`. KPIs OP-08, FI-02 and NI-03 stay HELD; the catalogue is unchanged.
- **Data origin labels.** Each measurement shows MANUAL, PUBLIC or SYNTHETIC, derived from its provenance: PUBLIC only for the import pattern `PUBLIC | import <uuid4> | publisher | title | url | published | retrieved`, SYNTHETIC for fixture text, MANUAL otherwise.
- **Public aggregate import.** `POST /local/v0.1/public-imports` stores, in one transaction with one intent, one event and one measurement per CSV row (at most 500). A published figure is not a weighing at this kitchen: the measurement is `not_measured` with gross, tare and net empty, the figure is kept verbatim in `original_value_lexeme` with an explanation in `sample_context`, and no unit or mass-basis conversion is made. An empty figure stays missing, never zero. The source has no time of day, so the event is anchored at 00:00 WITA on the stated date and the measurement says so.
- **Setup.** `GET/POST /local/v0.1/setup` reads and renames the organization and the kitchen, with an audit event. Recipients stay free-text aggregate codes (no names) in the plan and dispatch forms.
- **Unconfirmed saves.** In standard mode an authorized officer reconciles a save whose result is unknown. The single operator has no second person, so `POST /local/v0.1/intents/{id}/close` with `{"checked_history": true}` lets them close their own registered intent once it is at least 2 minutes old, after checking the history. No record can exist for a registered intent (a record commits in the same transaction that marks its intent committed). The row is removed with an audit event `closed_unconfirmed`; a late request still carrying it is refused with 409. Nothing is re-sent; the operator types the record again if it is missing.
- **Persistence.** A dedicated PostgreSQL schema, default `fwi_local_operator` in database `fwi_demo_test` (the role `fwi_test` has no CREATEDB). `scripts/fwi_local.py prepare` creates the schema if missing, migrates it to head and initializes the operator idempotently; it never drops data and never re-enables a disabled principal or membership.
- **Launcher.** `deploy/fwi-local.ps1 start|stop|restart|status` (or `deploy/fwi-local.cmd`) checks prerequisites, ports and PostgreSQL 18, prepares the schema, makes a TLS certificate for the run (its CA key is deleted after signing), starts both servers hidden, waits for readiness through the whole chain and opens a dedicated browser profile that pins only that certificate. Stop ends only the processes it started or that hold 8000/5173 and run this repository's backend or Vite; data stays. Run guide: `docs/ops/LOCAL-OPERATOR.md`.

## 4. Alternatives not chosen

- Skip authentication in local mode: loses site scoping, intents, audit identity and every existing security test.
- Plain HTTP on localhost: the `__Host-` cookie and the pinned HTTPS origin require TLS; keeping one transport avoids a second code path.
- Automatic login with a stored password: puts a credential on disk and is still a login.
- A separate database: the role cannot create databases; a development database was not used for persistent operator data.
- Storing a public figure as a measured net with an invented gross and tare: would invent a weighing.
- A recipient registry: not built; recipients remain aggregate codes (gap).

## 5. Security boundaries and residual risks

- Any program running as the same Windows user can call the loopback servers, as with any local desktop application. Web pages from other origins are refused by Origin, CSRF, content-type and exact Host checks.
- The launcher's browser window runs Chrome with `--ignore-certificate-errors-spki-list` for this run's key, in its own profile only; Chrome shows an unsupported-flag notice. Other browsers and profiles do not trust the certificate.
- Local data is not encrypted at rest. Backups (`deploy/fwi-ops.ps1`) stay outside the repository (BL-1) and are not encrypted (BL-6).
- Free text can still receive a person's name by mistake (BL-3). The screens warn to use codes.
- LOCAL_OPERATOR is not a pilot, field validation or multi-user deployment. FIELD/REMOTE stays BLOCKED.

## 6. Verification

`tests/test_local_operator_postgresql.py` (standard mode unchanged; no credential; loopback, Host, Origin and HTTPS refusals; IPv6 loopback; idempotent initialization; persistence across an application restart; public import rules and refusals; setup audit; KPI HELD and CCP `needs_validation`; unconfirmed-save closing). Frontend: `tests/local-operator.test.tsx`, the W-25 proxy allowlist and `deploy/local-operator-journey.mjs` (real browser, axe WCAG 2.1 A/AA, launcher restart).
