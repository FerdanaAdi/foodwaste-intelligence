# FWI data privacy and retention decision v0.1 (D07 and D09)

This record documents two Owner decisions: D07 (consent and privacy) and D09 (retention and backup). They set internal policy defaults within DEC-12 of the G1 baseline. They do not authorise processing of real data, do not establish a legal basis and are not a statement of legal compliance.

- Decision ID: FWI-SPPG-D07-D09-PACKAGE-01.
- Effective date: 31 December 2026 (WITA, UTC+08:00).
- Approver: the Owner, acting as the single internal authority. Evidence: the Owner's written approval of the package, as one unit, in the working session. No formal signature was provided (NOT_PROVIDED).
- Approved items: D07-1 to D07-5, D09-1 to D09-4, and CR-002 (new G2 question PRV-06, recorded in `docs/sources/FWI-03-G1-DECISION-RECORD.md`).
- Unchanged status: the data controller, the legal basis, real-data retention durations and any real data remain BLOCKED. G2 remains NOT_STARTED. OP-08, FI-02 and NI-03 remain HELD.

## Basis

- DEC-12 (G1), Rumusan Inti: "Data agregat default; PII hanya dengan tujuan/dasar/kewenangan/kontrol sah." Syarat / Guardrail: "Minimisasi, akses minimum, retensi, security dan audit trail."
- Condition C-06: "Tetapkan data owner, tujuan pemrosesan, dasar pemrosesan, akses minimum, retensi, dan prosedur insiden sebelum identitas pribadi diproses."
- FWI-03 v1.3, privacy by design: "No student identifiers or identifiable faces in default waste records/dashboards; individual/photo pilot requires documented legal basis, authorization, access and retention controls."
- FWI-03 v1.3, privacy governance evidence: "Data inventory, data-flow map, purpose/legal-basis assessment, privacy notice, access matrix, retention schedule, security review, authorization and pilot approval."
- FWI-02 v1.0: "Data sensitivity and retention schedule; aggregate/no student name default." and "Set lawful basis, notice/consent if needed, access, retention, deletion and incident process."
- Open items that stay open: PRD `OPEN-06` and `NFR-07` (retention, backup, RPO and RTO targets are not set).

## Data inventory

Repository state at base `72776413a3392697488cfd7b200cd3cf803f38e4`. All stored data is synthetic.

| Class | Data | Location | Privacy risk |
|---|---|---|---|
| K1 Staff identity | `username` (80 characters, unique), `password_hash`, `enabled`; site memberships, roles and grants | `src/fwi/infrastructure/database/models.py:196`, `:197` | a username can hold a real name |
| K2 Secrets and sessions | session and pre-auth secret hashes; login throttle keys | `models.py:213`, `:233`; expiry in `src/fwi/application/security.py:130` (30-minute idle), `:221` (8-hour absolute), `:182` (5-minute pre-auth), `:203` (15-minute throttle window); throttle keys are digests of the source and the username (`security.py:199`) | rows stay after expiry because purge is deferred (`docs/backend/FWI-SEC-01B-1.md:55`) |
| K3 Write intents | principal, site, state and time of each write intent | `models.py:240` | retention is OPEN (ADR-004) |
| K4 Operational facts | events, measurements, plans, procurement, lots, execution, dispatch, CCP and finance facts; `recipient_ref` (120 characters); `served_count` as an aggregate | `src/fwi/infrastructure/database/models_execution.py:47`; `models_p1.py:222` | `recipient_ref` can hold a person's name |
| K5 Attribution and audit | `actor_principal_id` across tables; legacy text fields `actor`, `recorded_by` and `actor_id` | `models.py:124`, `:187`, `:188` | CCP and finance history is immutable (`docs/testing/FWI-SPPG-STAGE4A-CCP-01.md:6`; handoff entry FWI-SPPG-STAGE4B-FINANCE-01), which conflicts with deletion requests |
| K6 Free text | notes (500), reasons (300 to 1000), CCP detail (1000), rationale and title fields | `models_p1.py:36`, `:301`; `models_ccp.py:89`; `models_finance.py:53` | staff can type personal data |
| K7 Evidence files | PDF, JPEG or PNG up to 10 MiB, stored under `FWI_EVIDENCE_ROOT` with an ACL | `models.py:305`, `:306`; `src/fwi/application/p0_completion.py:11`, `:38` | no EXIF or metadata removal exists; photos can show faces and carry location metadata |
| K8 CSV exports | site-filtered export | `docs/backend/FWI-EXPORT-01A.md:35` | retention and delivery are not implemented |
| K9 Database backups | `pg_dump` per schema with SHA-256; restore only into a new schema | `deploy/fwi-ops.ps1:20`, `:53` | backups include credential and session hashes; the default output `deploy/backups` is inside the repository and not ignored by Git |
| K10 Test evidence | run artefacts outside the repository | Owner-held local evidence store | retention is decision D14 |
| K11 Synthetic test schemas | per-run database schemas | run cleanup records | already dropped at the end of each run (residual 0) |

## D07 consent and privacy (approved)

- D07-1 Aggregate only. No student or beneficiary identity is collected. `recipient_ref` must be a non-personal code at school or site level. `served_count` stays an aggregate.
- D07-2 Minimum staff data. `username` is a function pseudonym, not a full name, email address or phone number. No other staff attribute is stored. Actions are attributed by `principal_id`. Free text must not contain personal data.
- D07-3 No individual data or photos by default. During the prototype, uploads are limited to synthetic or non-identifying documents. Real photos are allowed only after all of these conditions hold: PRV-05 shows they are necessary, a legal basis exists, metadata is removed, faces and student ID numbers (NIS) are excluded, and finding G2-08 is resolved by an amendment.
- D07-4 Notice before any real staff account: a privacy notice covering purpose, data, retention, access and contact. Consent is not assumed as the legal basis; the controller decides the legal basis.
- D07-5 No children's data. Any proposal that touches children's data goes through PRV-03 and an amendment for finding G2-08.

## D09 retention and backup (approved)

- D09-1 Retention schedule per data class (table below). Real-data durations are TO_BE_SET by the controller before any real data; this record sets no duration. The expiry values in code are session lifetimes, not retention periods.
- D09-2 A deletion procedure is required before any real data. For each class it states who deletes, how, how deletion is verified and where it is logged. Backups expire by schedule. After a restore, the deletion log is applied again before the data is used. The conflict between immutable history and deletion requests is resolved through PRV-04 and an ADR; pseudonymising principals is one option.
- D09-3 Backups stay synthetic until gate B2. No backup is stored inside the repository; this needs the K9 fix (BL-1) before any real data. Backups of real data must be encrypted, access-restricted and covered by restore-test evidence. RPO and RTO stay OPEN (`OPEN-06`) and are set in B2 together with D10.
- D09-4 Exports and transfer. Exporting real data needs approval and a short retention set by the owner of the export. No outbound transfer (DEC-09, C-05).

| Class | Retention trigger | Deletion method | Owner | Real-data duration | Status |
|---|---|---|---|---|---|
| K1 | account disabled or membership ended | delete or pseudonymise the principal, per the ADR in D09-2 | controller (BLOCKED) | TO_BE_SET | BLOCKED |
| K2 | expiry or revocation | purge expired rows | Owner | TO_BE_SET | purge not implemented (BL-4) |
| K3 | intent committed or abandoned | purge after reconciliation | Owner | TO_BE_SET | OPEN (ADR-004) |
| K4 | end of the purpose set by the controller | delete or aggregate | controller (BLOCKED) | TO_BE_SET | BLOCKED |
| K5 | as K4 | pseudonymise actor references; immutable history needs the ADR in D09-2 (BL-5) | controller (BLOCKED) | TO_BE_SET | BLOCKED |
| K6 | as the parent record | delete with the parent record; personal data must not be entered (BL-3) | controller (BLOCKED) | TO_BE_SET | BLOCKED |
| K7 | as the parent record | delete the file and its reference | controller (BLOCKED) | TO_BE_SET | BLOCKED |
| K8 | delivery complete | delete the export file | Owner | TO_BE_SET | not implemented |
| K9 | backup age, by schedule | delete archive and checksum; apply the deletion log again after a restore | Owner | TO_BE_SET | synthetic only |
| K10 | decision D14 | decision D14 | Owner | not applicable (synthetic) | pending D14 |
| K11 | end of run | drop the schema | Owner | not applicable (synthetic) | in practice |

## Amendment: LOCAL_OPERATOR mode (ADR-005)

The Owner allowed a local mode by instruction on 2027-01-01 (WITA): one operator on one computer, loopback only, no account (`docs/architecture/adr/ADR-005_local-operator-mode.md`). This amendment changes the data scope for that mode only.

- Allowed in LOCAL_OPERATOR: MANUAL aggregate data typed by the operator (weights, portions, quantities, references) and PUBLIC aggregate figures imported with their source. Each measurement is labelled MANUAL, PUBLIC or SYNTHETIC from its provenance.
- Still prohibited in every mode: personal data, children's or student data, photos of people, and names in free text or `recipient_ref` (recipients are school or site codes). D07-1 to D07-5 apply in full.
- Unchanged: FIELD/REMOTE use, any personal data, the data controller, the legal basis and real-data durations remain BLOCKED. G2 remains NOT_STARTED. OP-08, FI-02 and NI-03 remain HELD.
- K1: one internal principal `local-operator` without a password or personal data. K2: local sessions follow the existing lifetimes.
- K3: the operator may close an own unconfirmed save (registered intent) that is at least 2 minutes old, after checking the history; the row is removed and the audit event `closed_unconfirmed` stays. This is the local form of "purge after reconciliation".
- K4 to K7: stored in the local schema (default `fwi_local_operator`) until the operator removes them; there is no purge or deletion tool yet (BL-4, BL-5).
- K9: backups with `deploy/fwi-ops.ps1` stay outside the repository (BL-1) and are not encrypted (BL-6); keep them on an encrypted, access-restricted disk. K10: journey evidence stays outside the repository.

## Alternatives not chosen

- D07, individual or photo pilot now: rejected; there is no controller or legal basis, and PRV-05 is unanswered.
- D07, pseudonyms issued by the site: allowed as a stricter variant of D07-2; it needs a process at the site.
- D07, one shared account: rejected; it loses attribution and breaks the independent CCP approval (UAT-09).
- D09, set durations now: rejected; there is no legal basis.
- D09, keep data until a complaint: rejected; it conflicts with DEC-12 and FWI-02.

## Risks and dependencies

- Highest risks: a real photo with metadata; a database dump committed from `deploy/backups`; names entered through free text or `recipient_ref`; immutable tables that cannot honour a deletion request.
- Dependencies: data controller and legal basis (external, BLOCKED); G2 slot R5 for PRV-01 to PRV-06 (UNASSIGNED); D10 hosting and authentication; D11 incident procedure; D14 evidence retention.

## Reconciliation with G1, G2 and the gates

- DEC-12 and C-06: D07 follows DEC-12 (aggregate default; personal data only with a valid basis). C-06 stays open because the data owner, legal basis and access matrix do not exist. D07 and D09 cover part of C-06: data minimisation, the retention structure and the link to the incident procedure (D11).
- DEC-09, finding G2-09 and C-05: CSV export and manual import or export are data exchange. Finding G2-09 ("Interoperability boundary"; evidence "Authorised exchange, ownership, no presumed API access.") had no G2 question. CR-002 adds PRV-06 to slot R5.
- R5 questions, register text for PRV-01 to PRV-05:
  - PRV-01: "Bisakah tujuan FWI dicapai tanpa identitas siswa/penerima manfaat?"
  - PRV-02: "Jika data personal diproses, siapa controller/processor dan dasar pemrosesannya?"
  - PRV-03: "Bagaimana kewajiban khusus data anak dipenuhi?"
  - PRV-04: "Bagaimana akses minimum, retensi, backup, audit log dan incident response dikendalikan?"
  - PRV-05: "Apakah foto wajah/NIS benar-benar diperlukan untuk plate waste?"
  - PRV-06 (CR-002): "Pertukaran data apa yang diizinkan (ekspor/impor manual, berbagi berkas), siapa pemilik datanya, dan kontrol apa yang wajib tanpa mengasumsikan akses API?"
- Gates: G1 is closed locally and approves design only. D07 and D09 are Owner internal policy, not G2 results; G2 remains NOT_STARTED. Gate B1 needs a signed privacy package with the FWI-03 evidence listed under "Basis". Gate B4 needs a controller and a legal basis. KPIs are unaffected.

## Acceptance criteria

For this record:

1. K1 to K11 are listed with field or file references that can be checked against the repository.
2. Each class has a retention trigger, deletion method, owner and status. Real-data durations are TO_BE_SET.
3. D07-1 to D07-5 and D09-1 to D09-4 are recorded as Owner decisions. The controller and legal basis are BLOCKED.
4. The backlog below is recorded and not fixed.
5. CR-002 is logged and PRV-06 is in slot R5 (`docs/sources/FWI-03-G1-DECISION-RECORD.md`).
6. No code, configuration, schema or KPI change. SEC49 is unchanged.

Gate to real data, not met: a data controller and legal basis; a privacy notice; retention durations; a tested deletion procedure; encryption and access control for backups; G2 dispositions for PRV-01 to PRV-06; and the incident procedure (D11).

## Backlog (recorded, not fixed)

Each item is a separate task for gate B2, with an ADR where noted.

| ID | Class | Item |
|---|---|---|
| BL-1 | K9 | move the default backup output outside the repository, add a Git ignore rule and a test |
| BL-2 | K7 | remove EXIF and other metadata, or block JPEG and PNG for real data |
| BL-3 | K4, K6 | guard against personal data in free text and `recipient_ref` |
| BL-4 | K2, K3 | purge expired secrets, sessions, throttle rows and reconciled intents |
| BL-5 | K1, K5 | ADR for deletion requests against immutable history, including pseudonymised principals |
| BL-6 | K9 | encryption and restore-test evidence for real-data backups, together with D10 |

## Sources

- FWI-02 v1.0, FWI-03 v1.3 and the two G1/G2 registers: identity in `docs/sources/FWI-SOURCE-MANIFEST.md`. PRV questions and findings G2-08 and G2-09: G1/G2 execution register v1.0. Condition C-06: G1 approval register v1.1.
- DEC-12 text and CR-002: `docs/sources/FWI-03-G1-DECISION-RECORD.md`.
- Code and document references: base commit `72776413a3392697488cfd7b200cd3cf803f38e4`.
