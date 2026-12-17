# FWI v0.1.0 — laporan akseptasi rilis (prototipe sintetis terbatas)

Prototipe riset independen, data sintetis saja. **Bukan** sistem resmi BGN, tidak terintegrasi dengan SIPGN, AKSIS, LPDH
atau Stop Boros Pangan, belum divalidasi di lapangan, bukan layanan produksi. Dokumen ini tidak mengklaim pengurangan
sisa pangan, penghematan, validasi ilmiah, kepatuhan WCAG, maupun kelayakan PKM-KI 2027. Bagian 3 menggantikan tabel
status PRD §14 yang sudah usang; PRD tidak diubah.

## 1. Versi dan reproduksibilitas
| Item | Nilai |
|---|---|
| Baseline | `main` `25574013af5b31eee240bf5dd5e71d43582d2390` (PR #36). CI dispatch pada baseline: run 50053948297, 3 job success |
| Versi | `fwi` 0.1.0 (`pyproject.toml`), frontend 0.1.0 |
| Runtime terverifikasi | Python 3.14.10, PostgreSQL 18.6, Node 24.20.0, npm 11.19.0, Chrome (Playwright, channel `chrome`) |
| Kunci dependensi frontend | `frontend/package-lock.json` SHA-256 `E68A3007C572AF57AA53075A43284C53DBAFB53396C7C414B402B40D9200022D` |
| Kandidat rilis | commit ujung branch `kiro/fwi-final-release` pada Draft PR (SHA persis dan CI ada di laporan akhir dan deskripsi PR) |
| Penyedia eksternal / biaya API | tidak ada / USD 0 |

## 2. Inventaris kapabilitas
- **Measurement Core:** autentikasi sintetis dan isolasi org/site (ADR-004), master data berversi, event ledger, capture
  dan pengukuran ulang (event tetap satu), gross/tare/net, nol terukur vs missing vs tidak diukur, metadata bukti dan
  berkas privat berizin, review/koreksi/audit, dashboard mutu data (tanpa KPI), ekspor CSV.
- **Operational Intelligence:** penerimaan dan stok, menu/resep/batch produksi dan lineage, distribusi (dispatch dan
  receipt terpisah) dan sesi layanan, disposisi dengan gerbang keamanan pangan, tren deskriptif `/p1/v0.1/trends`.
- **Decision Intelligence:** katalog KPI (nilai tidak dihitung), referensi biaya (valuasi diblokir), 4 aturan rekomendasi
  struktural deterministik, konteks grounded, Copilot deterministik lokal (`POST /p2/v0.1/recommendations/{id}/copilot`).
- **Copilot** adalah aturan tetap yang memilih dan mengurutkan bukti terverifikasi. Bukan LLM, tanpa penyedia, tanpa
  jawaban generatif, tidak menulis data (diuji: jumlah kejadian, pengukuran dan audit tidak berubah).

## 3. Matriks keterlacakan PRD (18 kelompok FR)
Status: COMPLETE / PARTIAL / BLOCKED / NOT IMPLEMENTED / DEFERRED / UNVERIFIED. "Bukti" menunjuk tes otomatis yang lulus
(bagian 5) atau kode; tidak ada klaim di luar itu.

| FR | Kelompok | Status | Dasar dan batas |
|---|---|---|---|
| FR-001 | Org/site, akun, membership, permission | COMPLETE | Auth sintetis, isolasi lintas site, administrasi akses tercatat (jurnal e2e `membership`). Akun sintetis, bukan IdP produksi |
| FR-002 | Master data minimal | COMPLETE | Kode stabil dan versi, halaman Master. Pemetaan DTO master lanjutan masih OPEN di HANDOFF lama |
| FR-003 | Material/Waste Event Ledger | COMPLETE | Satu identitas event, duplikasi ID ditolak, waktu kejadian/input/tanggal operasi terpisah |
| FR-004 | Measurement Capture | COMPLETE | Gross/tare/net, basis, metode, status. Unit kanonik hanya kg tanpa konversi (disengaja) |
| FR-005 | Evidence & provenance | PARTIAL | Metadata dan berkas privat dengan kontrol akses ada. Keputusan penyimpanan fisik (ADR-005) belum ada |
| FR-006 | Mutu, validasi, koreksi, audit | PARTIAL | Review, persetujuan, audit, missing≠0 ada. Koreksi/validasi efektif masih OPEN |
| FR-007 | Dashboard mutu data P0 | COMPLETE | Filter site/periode/tahap, event/record/status, tanpa KPI |
| FR-008 | Export CSV/XLSX | PARTIAL | CSV lengkap dengan lineage dan status. XLSX tidak didukung (OD-006 OPEN) |
| FR-101 | Lot/penerimaan, stock movement | COMPLETE | Sebagai catatan; konversi lintas basis diblokir |
| FR-102 | Resep/menu/batch produksi | COMPLETE | Sebagai catatan dan lineage; yield lintas basis diblokir |
| FR-103 | Distribusi, delivery, serving | COMPLETE | Dispatch dan receipt terpisah, selisih tidak dihitung |
| FR-104 | Material-flow/transfer linkage | COMPLETE | Transfer bukan event timbulan baru |
| FR-105 | Disposisi, rescue/handover | COMPLETE | Dengan gerbang keamanan pangan; alokasi melebihi referensi ditandai |
| FR-106 | Operational trends | COMPLETE | Deskriptif dengan cakupan, unit dan basis |
| FR-201 | Katalog KPI terkontrol | COMPLETE | Katalog saja |
| FR-202 | Preview KPI lolos gate | BLOCKED | Tanpa nilai karena gerbang metodologi; OP-08, FI-02, NI-03 HELD |
| FR-203 | Referensi biaya manajerial | PARTIAL | Referensi tersimpan (harga kosong = tidak diketahui). Valuasi dan alokasi diblokir |
| FR-204 | Rekomendasi/alert | COMPLETE | 4 aturan struktural, tanpa ambang numerik, tanpa klaim sebab atau dampak |

Ringkasan (18 kelompok): 13 COMPLETE (FR-001, 002, 003, 004, 007, 101–106, 201, 204), 4 PARTIAL (FR-005, 006, 008, 203),
1 BLOCKED (FR-202), 0 NOT IMPLEMENTED, 0 DEFERRED, 0 UNVERIFIED. COMPLETE berarti fungsi yang dijanjikan PRD untuk
prototipe sintetis ada dan teruji, bukan validasi lapangan.

## 4. Keterlacakan riset ke implementasi
- Regresi meja FWI-03 (`docs/testing/FWI-03-desk-regression.md`, dijaga `tests/test_fwi03_desk_matrix.py`): 30 kasus
  terpetakan, **bukan** 30 lulus: 2 PASS GUARD, 3 PARTIAL, 6 BLOCKED, 19 NOT IMPLEMENTED. Tidak ada kasus yang diubah menjadi lulus.
- Kendala domain dan lokasi penegakan: event stabil (`waste-event-measurement-v0.1.md`, tes ledger), missing/tidak diukur
  bukan nol (mutu data, Copilot, e2e demo), basis massa raw/cooked/served eksplisit, tidak ada penjumlahan atau konversi
  universal, KPI OP-08/FI-02/NI-03 HELD dan tidak dihitung, tidak ada data siswa pribadi atau data SPPG nyata.
- Tidak ada rumus, KPI, estimasi biaya, atau konversi gizi baru pada rilis ini.

## 5. Bukti verifikasi (lokal, Windows, PostgreSQL 18.6 nyata)
Log mentah: `D:\Projects\FWI_evidence\final-release-01\` (di luar repositori).
| Pemeriksaan | Hasil |
|---|---|
| Backend `pytest` penuh (PG, `FWI_REQUIRE_POSTGRES=1`) | 818 passed, 6 subtests passed, 0 skipped |
| Frontend `vitest` | 39 file, 619 tests passed |
| `npm run typecheck` / `npm run build` | exit 0 / sukses; satu peringatan ukuran chunk (>500 kB) tetap |
| Chromium (Playwright, `FWI_BROWSER_MEMBERSHIP_ADMIN=site_a_writer`) | 27 passed (26 lama + `release-acceptance`) |
| W-25 `npm run test:proxy` (TLS) | 4 pass, 0 fail, 0 skipped |
| Startup manual harness (dengan dan tanpa `FWI_DEMO_SCENARIO=1`) | dengan: JSON `ready` memuat `scenario` (4 event, 1 delivery, 3 rekomendasi); tanpa: aplikasi kosong. Cleanup `cleanup_verified: true` |
| CI pada baseline `main` | run 50053948297, success |

## 6. Verifikasi UI desktop dan ponsel
`frontend/e2e/release-acceptance.spec.mjs` membuka 14 halaman pada lebar 1280 dan 390 px dengan data skenario sintetis
dan memeriksa: tanpa gulir horizontal, tepat satu h1 per halaman, tautan "Lompat ke konten utama" (tab pertama, lalu
fokus berikutnya masuk ke konten), semua kontrol terlihat punya nama aksesibel, tanpa galat konsol/halaman/HTTP ≥ 400
setelah login, dan penelusuran tidak mengubah jumlah data. Semua lulus di Windows. CI Linux (run 50059462715, font
berbeda) menemukan satu cacat nyata: `/backend-operations` meluap 7 px pada 390 px karena tabel Katalog KPI (hash
`source_doc_revision` panjang). Perbaikan satu-satunya pada kode produk: tabel dibungkus `overflow-x-auto` dan sel sumber
`break-all` (`BackendOperationsPage.tsx`). Vitest 619 dan typecheck tetap lulus.
Tangkapan layar asli dari aplikasi berjalan ada di `docs/release/screenshots/` (`desktop-*.png`, `mobile-*.png`).
Cara membuat ulang: set `FWI_RELEASE_SCREENSHOTS_DIR` lalu jalankan spec tersebut.

Batas aksesibilitas (tidak ada klaim WCAG): tidak ada pemindaian axe; tidak ada uji pembaca layar; kontras warna tidak
diukur; pemeriksaan nama aksesibel bersifat heuristik; hanya Chromium/Chrome diuji.

## 7. Arsitektur dan aliran data (ringkas)
Browser → Vite dev server (HTTPS, proxy) → FastAPI (TLS, sesi cookie + CSRF, otorisasi per site) → lapisan aplikasi
(ledger, measurement, p1, p2, copilot, export) → PostgreSQL 18 (transaksi dengan `lock_timeout` 5 s dan `statement_timeout`
30 s, migrasi Alembic). Berkas bukti disimpan privat di `FWI_EVIDENCE_ROOT`. Rujukan: ADR-001..004,
`docs/architecture/FWI-ARCH-001_System_Data_Architecture_v0.2.md`, `docs/domain/waste-event-measurement-v0.1.md`.
Copilot: rekomendasi → fakta berotorisasi (`copilot_facts.py`) → jawaban aturan tetap (`copilot_baseline.py`) → parser
klaim ketat di frontend (`parseCopilot`); tidak ada penulisan.

## 8. Instalasi, startup, data sintetis, demo
Lihat [`docs/demo/FWI-FINAL-DEMO.md`](../demo/FWI-FINAL-DEMO.md) (prosedur startup terverifikasi, skenario data, naskah
demo 5–8 menit). Skenario hanya dapat diisi lewat harness `scripts/browser_e2e_harness.py serve`; `FWI_DEMO_SCENARIO=1`
saja tidak menjalankan seeder di luar harness. Aplikasi tanpa skenario mulai kosong.

## 9. Batas, keputusan terbuka, dan backlog
- Tidak ada penyimpanan bukti produksi (ADR-005 belum ada); XLSX tidak ada (OD-006); koreksi/validasi efektif OPEN.
- KPI OP-08, FI-02, NI-03 HELD; FR-202 BLOCKED; valuasi biaya diblokir; 19 kasus desk NOT IMPLEMENTED, 6 BLOCKED.
- Loopback HTTPS dengan CA sementara; browser manual perlu mempercayai CA tersebut (repo tidak menyediakannya).
- Akun sintetis; tanpa IdP, tanpa deployment, tanpa integrasi pemerintah, tanpa penyedia AI, tanpa prediksi.
- Teks aturan rekomendasi mentah ditampilkan dalam bahasa Inggris dan berlabel "asli, tidak diterjemahkan"; format
  tanggal mengikuti locale browser. Peringatan bundel >500 kB. Hanya Chrome yang diuji.
- Belum ada ulasan independen atas rilis ini; Static demo dan Scenario Lab berada di cabang terpisah dan tidak digabung.
- Backlog bila disetujui: ADR-005, XLSX, pemindaian aksesibilitas (perlu persetujuan dependensi), kalkulator KPI setelah gerbang metodologi.
