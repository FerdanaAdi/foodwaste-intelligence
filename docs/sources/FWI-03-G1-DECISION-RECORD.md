# FWI-03 G1 decision record

This record documents the G1 internal approval of FWI-03 Consolidated Methodology v1.3. It approves an internal design baseline only, and it serves as the G1 approval sheet (lembar pengesahan).

- Decision ID: FWI-SPPG-D01-G1-CONSOLIDATED-01.
- Effective date: 31 December 2026 (WITA, UTC+08:00).
- Approver: the Owner, acting as the single internal authority. No forum meeting was held.
- Evidence: the Owner's written approval of the decision package, as one unit, in the working session on the effective date. No formal signature was provided (NOT_PROVIDED).
- Approved baseline: FWI-03 Consolidated Methodology v1.3, SHA-256 `5394dbcb7fd914a6635013cf7eb4eb7d2c293ffcab79561a10333b8176a6fa5a`. Source identity: `docs/sources/FWI-SOURCE-MANIFEST.md`.
- Original registers: not modified; they still show 13/13 "Belum diputuskan". For G1 status, this record is authoritative.

## Scope

Approval text from the G1 Internal Approval Pack, section 8, adopted as written:

> “Kami menyetujui FWI-03 Consolidated Methodology v1.3 sebagai baseline desain metodologis internal dengan hasil dan syarat sebagaimana dicatat pada Decision Register G1 dan notulen persetujuan. Persetujuan ini terbatas pada definisi, formula, batas interpretasi, dan tata kelola desain. Persetujuan ini tidak menyatakan validasi operasional, tidak menetapkan FWI sebagai KPI resmi BGN, tidak memberikan akses sistem pemerintah, tidak mengizinkan pengumpulan data lapangan, dan tidak mengaktifkan KPI yang berstatus bersyarat atau ditahan.”

Not approved by this record:

- External authority: SPPG food-safety and SOP/CCP decisions, nutrition and portion standards, accounting recognition, the data controller and legal basis for personal data, access to government systems, and G4 field permits.
- Any pilot, field data collection or contact with an SPPG.
- KPI release or activation. OP-08, FI-02 and NI-03 remain HELD.
- G2 to G5. G2 remains NOT_STARTED.
- Operational rules that `AGENTS.md` keeps OPEN: effective measurement, correction application, allocation, yield, sampling and cost.

## Interpretations approved with the package

- A1, meaning of SETUJU: each decision is recorded as "setuju" with no added condition. The approved text is the register text as written: Rumusan Inti and Syarat / Guardrail (see "Decision register"). The review recommendation for DEC-03, DEC-06 and DEC-07 was "Setuju bersyarat". Their limits remain because they are part of that text: the yield definition stays a working definition, there is no universal residual threshold, and the aggregate method stays a candidate. C-01 to C-06 are tracked as gate follow-ups with an owner, deadline and closing evidence (exit criterion 3); they do not make the G1 decisions conditional.
- A2, single internal authority: the Owner holds all six G1 functions (see "Roles and role conflict"). FWI-03 section 14.1 states the G1 criterion as "Owner approves definitions, scopes, statuses, 20 controls and held metrics." G1 therefore had no independent check; independent review starts at G2.
- A3, evidence: written approval without a formal signature. FWI-03 section 14.1 lists "Signed decision log." as G1 evidence. The Owner accepted written approval, this record and its local commit instead. A formal signature can be added later through a change request.
- A4, identity: the approver is recorded as "Owner". No personal name is recorded in the repository.
- A5, scope: G1 approves definitions, formulas, interpretation limits and design governance only. The operational rules listed under "Scope" stay OPEN, and `AGENTS.md` keeps that statement unchanged.

## Roles and role conflict

| G1 function (G1 Internal Approval Pack, section 6) | Holder |
|---|---|
| Penanggung jawab / otoritas internal | Owner |
| Lead metodologi / QA | Owner |
| Akuntansi / biaya | Owner |
| Operasional / proses MBG | Owner |
| Data / produk / privasi | Owner |
| Penghubung gizi / keamanan pangan | Owner |

Section 6 requires: "Satu orang dapat memegang lebih dari satu fungsi hanya jika konflik peran dicatat." Recorded conflict: one person holds all six functions, so G1 has no separation of duties and no internal second review. The accounting, operations and nutrition or food-safety functions are held at a conceptual level only; they do not replace G2 expert review or any field test.

Dissent: none recorded; single internal authority.

## Decision register

Order: DEC-01 to DEC-13. The columns Topik, Rekomendasi Telaah, Rumusan Inti and Syarat / Guardrail are quoted verbatim from the G1/G2 execution register v1.0, sheet "G1 Decisions". The G1 approval register v1.1 describes the same 13 decision IDs in longer wording; that wording is not a separate approval text.

| DEC | Topik | Rekomendasi Telaah | Rumusan Inti | Syarat / Guardrail | Owner decision | Follow-up |
|---|---|---|---|---|---|---|
| DEC-01 | Kode KPI kanonik | Setuju | Kode v1.3 menjadi ID kanonik; kode lama hanya melalui crosswalk. | Change control + jejak historis wajib. | SETUJU | none |
| DEC-02 | Massa raw/cooked | Setuju | Massa aktual dicatat terpisah; raw-equivalent hanya nilai turunan. | Konversi hanya dengan item/resep/batch/proses/yield cocok; no double count. | SETUJU | none |
| DEC-03 | Yield post-trim | Setuju bersyarat | Y = cooked output / edible prepared input post-trim yang benar-benar masuk proses. | Working definition; wajib review metrologi/proses + bench G3. | SETUJU | C-01; stays a working definition |
| DEC-04 | Hidangan campuran | Setuju | Tanpa alokasi komponen dan yield tertelusur, laporkan cooked mass aktual. | Raw-equivalent diblokir bila mapping tidak valid. | SETUJU | none |
| DEC-05 | Profil DQ-05 | Setuju | Inventory balance dan process/batch balance dipisahkan. | Tidak ada plug value; boundary tidak lengkap = BLOCKED/N/A. | SETUJU | none |
| DEC-06 | Residual DQ-05 | Setuju bersyarat | Tidak ada threshold residual universal pada baseline. | Residual deskriptif sampai uncertainty budget dan acceptance criteria tersedia. | SETUJU | C-02; no universal residual threshold |
| DEC-07 | Aggregate plate waste | Setuju bersyarat | Metode agregat tetap kandidat; perlu paired comparison dengan individual weighing. | Sampling, bias/agreement, contamination dan missing data harus ditetapkan. | SETUJU | C-03; stays a candidate method |
| DEC-08 | KPI ditahan | Setuju — pertahankan hold | OP-08, FI-02 dan NI-03 tetap nonaktif. | Tidak masuk skor/dashboard KPI operasional. | SETUJU | C-04; OP-08, FI-02 and NI-03 stay HELD |
| DEC-09 | API/integrasi | Setuju | Tidak mengasumsikan API/endpoint/token/hak akses. | Manual import/export fallback; integrasi perlu izin dan dokumentasi. | SETUJU | C-05 |
| DEC-10 | Analisis gizi | Setuju | Estimasi agregat/kontekstual; bukan intake/defisiensi individu. | Food form, recipe, BDD dan sumber komposisi harus cocok. | SETUJU | none |
| DEC-11 | Batas finansial | Setuju | Estimasi biaya = informasi manajerial, bukan otomatis kerugian akuntansi/TGR. | Cost pool/driver, sumber harga, periode dan overlap tertelusur. | SETUJU | none |
| DEC-12 | Privasi | Setuju | Data agregat default; PII hanya dengan tujuan/dasar/kewenangan/kontrol sah. | Minimisasi, akses minimum, retensi, security dan audit trail. | SETUJU | C-06 |
| DEC-13 | Guardrail layanan | Setuju | Waste reduction tidak boleh menurunkan gizi/porsi, keamanan, higiene atau mutu layanan. | Keputusan keselamatan tetap pada pihak berwenang. | SETUJU | safety decisions stay with the competent authority |

## Exit criteria

The criteria are quoted verbatim from the G1 approval register v1.1, sheet "Exit Checklist".

| # | Kriteria keluar G1 | Status | Evidence |
|---|---|---|---|
| 1 | Seluruh 13 keputusan memiliki hasil forum: setuju, setuju bersyarat, revisi, atau tunda/tidak setuju. | MET | 13/13 SETUJU in "Decision register" |
| 2 | Pihak pemberi persetujuan dan mandat internalnya tercatat pada notulen atau lembar pengesahan. | MET | Owner as single internal authority; this record is the approval sheet; formal signature NOT_PROVIDED |
| 3 | Semua syarat memiliki pemilik, tenggat, dan bukti penutupan atau gate tujuan (G2/G3/G4). | MET | C-01 to C-06 in "Conditions C-01 to C-06" |
| 4 | Tidak ada perubahan formula atau definisi yang disisipkan tanpa revisi terdokumentasi. | MET | decision text quoted verbatim and checked against the register; MET-07 adds a G2 question, not a definition or formula (CR-001) |
| 5 | Status 24 KPI tetap 3 lulus desain rumus, 18 bersyarat, dan 3 ditahan kecuali revisi diputuskan formal. | MET | no KPI status revision was decided |
| 6 | OP-08, FI-02, dan NI-03 tetap nonaktif; G1 tidak memberikan izin aktivasi. | MET | DEC-08; `HELD_CODES` in `src/fwi/domain/kpi_catalogue.py` unchanged |
| 7 | Batasan API, privasi, massa/yield, DQ-05, nutrisi, dan finansial tetap tercantum pada baseline. | MET | guardrails quoted: API DEC-09; privacy DEC-12; mass and yield DEC-02, DEC-03, DEC-04; DQ-05 DEC-05, DEC-06; nutrition DEC-10; finance DEC-11 |
| 8 | Notulen, decision log, versi dokumen, dan daftar syarat disimpan sebagai audit trail. | PENDING | met by the local commit that adds this record; check with `git log -- docs/sources/FWI-03-G1-DECISION-RECORD.md` |

G1 Internal Approval Pack, section 7: "G1 dinyatakan selesai hanya setelah hasil keputusan tertulis lengkap dan kriteria keluar di atas dipenuhi." The decisions are approved from the effective date. G1 is closed only when criterion 8 is met.

G1 closeout items in the execution register, sheet "G1 Closeout": G1-01 to G1-03 were already Complete. This record closes G1-04 "Pihak berwenang dan ruang kewenangan diidentifikasi", G1-05 "Disposisi final 13 DEC dicatat", G1-06 "Notulen / approval evidence tersedia" and G1-07 "Baseline version + effective date ditetapkan". G1-08 "Change log + distribusi baseline dikunci" closes with the local commit.

## Conditions C-01 to C-06

The condition text and target gate are quoted verbatim from the G1 approval register v1.1, sheet "Conditions". The owner of every condition is the Owner. Deadlines are events, not calendar dates. The executors are G2 slots, and none is assigned.

| C | DEC | Kondisi / tindak lanjut | Gate tujuan | Deadline | Closing evidence | Executor |
|---|---|---|---|---|---|---|
| C-01 | DEC-03 | Definisi yield dipertahankan sebagai working definition; verifikasi ketelitian alur ukur dan konsistensi output/input masih memerlukan review/bench. | G2 / G3 | before yield is used beyond the working definition | MET-04 operational yield definition and a G3 bench-test log | R1 |
| C-02 | DEC-06 | Susun uncertainty budget dan kriteria penerimaan residual berdasarkan sumber ketidakpastian serta batas sistem; jangan menetapkan threshold universal terlebih dahulu. | G2 / G3 | before any residual is used as pass/fail | MET-05 uncertainty budget and acceptance criteria, adopted through a change request | R1 |
| C-03 | DEC-07 | Rancang paired comparison aggregate plate waste vs individual weighing; tetapkan sampling, coverage, analisis selisih, dan batas interpretasi. | G2 / G4 | before the aggregate method is used in any pilot | MET-06 G4 protocol and a paired-comparison report | R1 |
| C-04 | DEC-08 | OP-08, FI-02, NI-03 tetap berstatus ditahan sampai temuan khusus pada masing-masing indikator ditutup melalui bukti yang sesuai. | G2 / G3 / G4 | the hold stays until G5 accepts a release per indicator | hold-release criteria from MET-07 (OP-08), COST-06 (FI-02) and NUT-05 (NI-03) | R1, R2, R3 |
| C-05 | DEC-09 | Setiap rencana integrasi sistem wajib memiliki bukti izin, endpoint/dokumentasi resmi, kontrol akses, dan mekanisme keamanan sebelum implementasi. | G2 / tahap implementasi | before any integration design or implementation | official documentation, written permission, access scope and a security review | R5 with the official system owner |
| C-06 | DEC-12 | Tetapkan data owner, tujuan pemrosesan, dasar pemrosesan, akses minimum, retensi, dan prosedur insiden sebelum identitas pribadi diproses. | G2 / tahap implementasi | before any personal data is processed | data owner, purpose, legal basis, minimum access, retention and incident procedure (PRV-02, PRV-04) | R5 with the data controller |

## Version, change log and audit trail

- Baseline: FWI-03 Consolidated Methodology v1.3, SHA-256 `5394dbcb7fd914a6635013cf7eb4eb7d2c293ffcab79561a10333b8176a6fa5a`. Status: G1-approved internal design baseline, effective 31 December 2026 (WITA).
- Change control, G1 Internal Approval Pack, section 10:

> Setelah baseline disahkan, perubahan definisi, formula, numerator/denominator, batas proses, klasifikasi KPI, atau guardrail harus diajukan sebagai change request. Catat alasan, dampak, pemberi persetujuan, versi yang berubah, dan artefak yang harus diperbarui. Jangan menimpa data historis atau mengganti baseline tanpa jejak perubahan.

- Change log. Append rows only; never edit or delete a row.

| CR | Date | Change | Reason | Impact | Approver | Version | Artifacts |
|---|---|---|---|---|---|---|---|
| CR-000 | 2026-12-31 | G1 approval: DEC-01 to DEC-13 SETUJU; DEC-08 keeps OP-08, FI-02 and NI-03 HELD | Owner decision on package FWI-SPPG-D01-G1-CONSOLIDATED-01 | FWI-03 v1.3 becomes the G1-approved internal design baseline; no definition or formula changes | Owner | FWI-03 v1.3, unchanged | this record; `docs/sources/FWI-SOURCE-MANIFEST.md`; `AGENTS.md`; `README.md`; `docs/ai/HANDOFF.md` |
| CR-001 | 2026-12-31 | New G2 question MET-07 | No register question covers releasing OP-08 from hold; COST-06 and NUT-05 cover FI-02 and NI-03 | The G2 question set grows from 27 to 28; no gate status changes | Owner | G2 question set; registers unchanged | this record |
| CR-002 | 2026-12-31 | New G2 question PRV-06 | No register question covers DEC-09 and finding G2-09 (data exchange without presumed API access) | The G2 question set grows from 28 to 29; no gate status changes | Owner | G2 question set; registers unchanged | this record; `docs/product/FWI-DATA-PRIVACY-RETENTION-v0.1.md` |

- Audit trail: this record, the source manifest, the handoff entry for this decision, and the local commit that adds them. Pushing that commit is a separate Owner decision.

## G2 reviewer slots

Status: five slots DEFINED/UNASSIGNED. G2 remains NOT_STARTED; no reviewer is assigned and no review has started. Question set: the 27 register questions plus MET-07 (CR-001) and PRV-06 (CR-002), 29 in total. Findings: 8 open and 3 on hold (G2-04, G2-05, G2-06).

| Slot | Questions | Findings | Competence |
|---|---|---|---|
| R1 Metrology and measurement method | MET-01 to MET-07 | G2-01, G2-02, G2-03, G2-04 (G2-04 also needs operational input) | weighing equipment, measurement uncertainty, paired-comparison statistics |
| R2 Cost accounting and MFCA | COST-01 to COST-06 | G2-05, G2-10 | MFCA (ISO 14051) and cost accounting |
| R3 Nutrition | NUT-01 to NUT-05 | G2-06, G2-11 | food composition, edible portion (BDD), nutrition standards for the target groups |
| R4 Food safety | FS-01 to FS-05 | G2-07 | food safety for catering and food rescue |
| R5 Privacy and data governance | PRV-01 to PRV-06 | G2-08, G2-09 | personal data protection law (UU PDP), children's data, data security |

Deliverables are the "Output Diminta" of each question in the execution register, sheet "G2 Expert Questions":

- R1: MET-01: Spesifikasi alat + batas penggunaan. MET-02: Protokol pengukuran. MET-03: Pemetaan assurance alat. MET-04: Definisi operasional yield. MET-05: Uncertainty budget untuk G3. MET-06: Protokol G4. MET-07: OP-08 hold-release criteria (CR-001).
- R2: COST-01: Peta entitas/cost object. COST-02: Peta quantity centres. COST-03: Matriks pool-driver. COST-04: Kontrol double count. COST-05: Label dan batas penggunaan. COST-06: Hold-release criteria FI-02.
- R3: NUT-01: Protokol mapping gizi. NUT-02: Aturan konversi. NUT-03: Batas interpretasi dashboard. NUT-04: Nutrition safeguard. NUT-05: Hold-release criteria NI-03.
- R4: FS-01: Decision rights dan safety gate. FS-02: Kriteria verifikasi per skenario. FS-03: Daftar larangan/hold. FS-04: Hard-stop rules. FS-05: Evidence checklist.
- R5: PRV-01: Keputusan minimisasi data. PRV-02: Controller/processor map. PRV-03: Child-data safeguard. PRV-04: Privacy/security control matrix. PRV-05: Field minimisation rules. PRV-06: Data-exchange boundary dan kontrol ekspor (CR-002).

Conflict rules for assignment:

- A reviewer is not the author of the FWI artefact under review.
- The reviewer's affiliation is recorded in the register column "Reviewer / Afiliasi".
- Any role conflict is recorded, as the G1 Internal Approval Pack, section 6, requires.
- The R4 reviewer holds no waste-reduction KPI target (FS-04: "Bagaimana keputusan safety dipisahkan dari tekanan KPI?").

Authority limits:

- G2 review is advisory and gives reasons and evidence. Dossier, section 5: "Review tidak boleh berupa persetujuan umum tanpa alasan dan bukti."
- G2 results enter the baseline only as change requests. Dossier, section 1: "Perubahan hasil G2 masuk sebagai change request terhadap baseline, bukan mengganti sejarah keputusan."
- A reviewer does not approve G1, activate a KPI, set a threshold alone or permit fieldwork.

Gap closed: DEC-09 and finding G2-09 are covered by PRV-06 (CR-002).

## MET-07 (CR-001)

- Slot: R1. Domain: Metrologi & metode ukur, with operational input (finding G2-04 is "Operasional/metrologi"). DEC / KPI: DEC-08/OP-08.
- Question, in register style: "Bukti apa yang diperlukan untuk melepas OP-08 dari hold?" It follows COST-06: "Bukti apa yang diperlukan untuk melepas FI-02 dari hold?"
- Minimum evidence: distinguishable dispatch, receipt, return, damage, redistribution and mass-loss events, plus custody (from finding G2-04 and the DEC-08 rationale).
- Output: OP-08 hold-release criteria.
- Status: Belum ditugaskan (UNASSIGNED). The registers are not modified; MET-07 exists in this record only.

## PRV-06 (CR-002)

- Slot: R5. Domain: Privasi & tata kelola data (finding G2-09 is "Tata kelola data"). DEC / KPI: DEC-09.
- Question, in register style: "Pertukaran data apa yang diizinkan (ekspor/impor manual, berbagi berkas), siapa pemilik datanya, dan kontrol apa yang wajib tanpa mengasumsikan akses API?"
- Minimum evidence: a data-flow map, the list of exports and imports, the data owner, and written permission for any outbound exchange (from finding G2-09 and condition C-05).
- Output: data-exchange boundary and export controls.
- Status: Belum ditugaskan (UNASSIGNED). The registers are not modified; PRV-06 exists in this record only. Policy context: `docs/product/FWI-DATA-PRIVACY-RETENTION-v0.1.md`.

## Sources

Canonical sources, identified in `docs/sources/FWI-SOURCE-MANIFEST.md`: FWI-03 Consolidated Methodology v1.3 (section 14.1, Gate pengesahan), the G1 approval register v1.1 (sheets "Exit Checklist" and "Conditions") and the G1/G2 execution register v1.0 (sheets "G1 Decisions", "G1 Closeout", "G2 Expert Questions" and "G2 Findings").

Supporting sources cited above, held in the Owner-held local store and not listed in the manifest:

| Document | File name | SHA-256 |
|---|---|---|
| G1 Internal Approval Pack v1.0 | `FWI-03_G1_Internal_Approval_Pack_v1_0.docx` | `c4786302b84aa848ce3e1acd32da98e23e8195a081413d81fe4f3b74e0950362` |
| G1/G2 consolidated dossier v1.0 | `FWI03_G1G2.docx` | `502e4706902e4063ea79aa2a811beb7affec5ccef86341a22bd9b0a2912e8d54` |

Adding these two documents to the manifest is a separate decision.
