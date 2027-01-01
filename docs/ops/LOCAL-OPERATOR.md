# FWI LOCAL_OPERATOR: run guide

LOCAL_OPERATOR (ADR-005) lets one operator use FWI on one Windows computer without an account. Both servers listen on 127.0.0.1 only. Data is MANUAL (typed by the operator) or PUBLIC (imported from a cited public aggregate report); personal and children's data are never allowed. FWI is not an official BGN system, and this mode is not a field deployment.

## Prerequisites (checked by the launcher)

- Windows with PowerShell 5.1.
- Python 3.11 or newer with the project installed (`pip install -e .`). The launcher looks for `-Python`, then `FWI_PYTHON`, then `.venv` in the repository, then `..\foodwaste-intelligence\.venv`.
- PostgreSQL 18 on 127.0.0.1:5432 with role `fwi_dev` and operator database `fwi_demo_dev` (separate from `fwi_test` / `fwi_demo_test`), authenticated through pgpass (`%APPDATA%\postgresql\pgpass.conf`). No password is passed on the command line.
- Node.js 20 or newer, and `npm ci` run once in `frontend`.
- openssl (Git for Windows) and Chrome or Edge.
- Ports 8000 and 5173 free.

## Start, status, stop, restart

From the repository root:

```powershell
powershell -NoProfile -File deploy\fwi-local.ps1 start     # checks, prepares the database, starts, opens the browser
powershell -NoProfile -File deploy\fwi-local.ps1 status
powershell -NoProfile -File deploy\fwi-local.ps1 stop
powershell -NoProfile -File deploy\fwi-local.ps1 restart
```

`deploy\fwi-local.cmd start` (or double-clicking it) does the same. Options: `-NoBrowser`, `-DataDir <folder outside the repository>`, `-Schema fwi_local_<name>`, `-DatabaseUrl postgresql+psycopg://fwi_dev@127.0.0.1:5432/fwi_demo_dev`, `-Python <python.exe>`.

Start runs these steps and stops at the first failure with a message:

1. Prerequisites: Python, packages, code from this repository, PostgreSQL 18, Node, Vite, openssl, browser, free ports.
2. Database: creates the schema if missing, migrates it to head and initializes the operator. This is idempotent and never drops or overwrites data.
3. TLS: makes a certificate for this run, valid 30 days. The CA key is deleted after signing. Nothing is added to a trust store.
4. Servers: backend `https://127.0.0.1:8000` and frontend `https://127.0.0.1:5173`, hidden, logs in `<DataDir>\logs`.
5. Readiness: `/ready` on the backend, the page, and `/auth/mode` through the frontend proxy, with certificate verification on.
6. Browser: opens `https://127.0.0.1:5173/ringkasan` in its own profile, which trusts only this run's certificate key. Chrome shows a notice about an unsupported command-line flag; this is expected. Other browsers show a certificate error, because they do not trust the run certificate.

Stop ends the backend, the frontend and the launcher's browser window, and deletes the run's TLS keys. Data stays. A restart shows the same records.

## Where data lives

- PostgreSQL schema `fwi_local_operator` in operator database `fwi_demo_dev` (change with `-Schema`).
- `%LOCALAPPDATA%\FWI\local-operator` (change with `-DataDir`), restricted to the current user: `evidence\` (uploaded evidence files, metadata removed), `logs\`, `browser-profile\`, `run\` (state and TLS of the current run).
- Backup: `powershell -NoProfile -File deploy\fwi-ops.ps1 -Command Backup -Database fwi_demo_dev -PgUser fwi_dev -Schema fwi_local_operator -Out <private folder outside the repository>`. Backups are not encrypted (BL-6); keep them on an encrypted disk. A restore goes into a new schema, which you can then open with `-Schema`.

## Using the app from an empty database

- No login screen appears. The sidebar shows "Operator lokal · tanpa akun" and the banner "OPERATOR LOKAL — DATA MANUAL / PUBLIK AGREGAT, TANPA DATA PRIBADI".
- "Data & lokasi lokal" (`/lokal`): set the organization and kitchen names; import public aggregate figures.
- "Catat kejadian": one event, then one or more measurements. "Belum dicatat" and "Tidak ditimbang" are not 0 kg.
- "Operasional": menu and recipe, batch, procurement with partial receipt and lots, service plans with recipient codes, production and distribution, CCP observations and cost facts. Operational forms open on today's date (WITA); the date stays editable. The "Hari operasi" page also shows a public fixture day (Gunung Kelua, 3 December 2026) as labelled public context, not as your records.
- Recipients are school or site codes, never names of people.

### Public aggregate CSV

Header, exactly: `tanggal_operasi,jenis_kejadian,kode_tahap,basis_massa,berat_bersih_kg_dilaporkan`

- `tanggal_operasi`: `YYYY-MM-DD`, not after the retrieval date.
- `jenis_kejadian`: `actual_loss_discard` or `at_risk_surplus`.
- `kode_tahap`: empty or a code such as `plate`.
- `basis_massa`: `raw`, `after_preparation`, `cooked`, `ready_to_eat`, `as_served` or `other_documented`.
- `berat_bersih_kg_dilaporkan`: the figure exactly as published, in kg, or empty when the source gives none (empty is missing, not 0). At most 500 rows.

Each row becomes one event with one measurement labelled PUBLIC, status "Tidak ditimbang" (the figure was not weighed at this kitchen). The figure is kept verbatim and never converted. The source title, publisher, https address and dates are stored with every row.

### Unconfirmed saves

If a save's result is unknown, the app shows "Ada penyimpanan yang hasilnya belum pasti" and blocks new event capture, so nothing is sent twice. Check "Riwayat". If the record is not there, choose "Sudah saya periksa, tutup" (allowed 2 minutes after the save started), then type the record again. A closed save can never be stored later.

## KPI, CCP and limits

- OP-08, FI-02 and NI-03 stay HELD and are never calculated.
- The single operator cannot approve a CCP SOP, so CCP observations stay "needs validation".
- Finance facts can be recorded and read, not reviewed.
- There is no recipient registry; recipients are typed codes.

## Troubleshooting

- "port 8000 (or 5173) is in use": close the other program, or run `deploy\fwi-local.ps1 stop` if it is an earlier FWI run.
- "PostgreSQL is not reachable": start the PostgreSQL 18 service and check pgpass.
- "the application did not become ready": the launcher prints the last log lines and the readiness result; full logs are in `<DataDir>\logs`.
- After 30 minutes without activity the session ends. Returning to the window opens a new local session; if that fails, "Buka sesi lokal" shows the HTTP status.

## Verification journey (separate schema)

The browser journey must use its own schema and folder in the test database so the operator's data is never touched:

```powershell
$d = 'D:\FWI-evidence\journey-data'; $e = 'D:\FWI-evidence\journey'
powershell -NoProfile -File deploy\fwi-local.ps1 start -NoBrowser -DatabaseUrl postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test -Schema fwi_local_journey -DataDir $d
node deploy\local-operator-journey.mjs create $d $e
powershell -NoProfile -File deploy\fwi-local.ps1 restart -NoBrowser -DatabaseUrl postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test -Schema fwi_local_journey -DataDir $d
node deploy\local-operator-journey.mjs verify $d $e
powershell -NoProfile -File deploy\fwi-local.ps1 stop -DatabaseUrl postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test -Schema fwi_local_journey -DataDir $d
```

`create` checks the absence of any login form, the local session, setup, manual event and measurements, menu, service plan with a recipient code, procurement with partial receipt and lot, the public import, KPI HELD, CCP "needs validation" and axe (WCAG 2.1 A/AA) on each page. `verify`, after the restart, checks the same operator identity with a new session, every stored record and label, and closes the unconfirmed save left by the refused CCP approval. Results and screenshots go to the evidence folder.
