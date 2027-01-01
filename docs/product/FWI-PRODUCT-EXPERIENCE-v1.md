# FWI Product Experience v1 — riset, keputusan desain, arsitektur

Status: prototipe riset sintetis independen. Bukan sistem resmi BGN. Tidak ada klaim validasi lapangan, penghematan, atau kepatuhan WCAG.
Sumber riset dikutip dari halaman publik (parafrase). Tidak ada aset, merek, atau angka produk lain yang disalin.

## 1. Temuan riset dan implikasinya

| Sumber | Temuan (parafrase) | Keputusan di FWI |
|---|---|---|
| [Winnow](https://www.winnowsolutions.com/resources/news/100m-saved-one-plate-at-a-time-inside-winnows-global-movement-of-chefs), [Leanpath](https://blog.leanpath.com/leanpaths-mobile-first-approach) | Penangkapan diusahakan tanpa beban kerja tambahan; koki membuka aplikasi seluler saat ada lonjakan, melihat data terbaru, lalu bertindak di tempat. | Halaman awal adalah daftar **Perlu ditindaklanjuti**, bukan galeri kartu. Navigasi seluler memakai bilah bawah. FWI mencatat manual, jadi form pencatatan dibuat sependek dan seterang mungkin. |
| [Leanpath tahapan](https://blog.leanpath.com/food-waste-tracking-stages) | Pelacakan dibedakan menurut tahap: bahan, produk jadi, sisa piring. | Tahap kegiatan dan kondisi pangan (mentah, matang, tersaji) tetap eksplisit dan tidak dijumlahkan. |
| [FoodDocs](https://www.fooddocs.com/knowledge/how-to-implement-fooddocs-for-multi-site-compliance-and-traceability) | Tugas digital, tinjauan dari satu dasbor pusat, tindakan korektif, rekaman siap audit. | Antrean tugas, riwayat yang dapat diaudit, tinjauan terpisah dari catatan sumber. |
| [Linear](https://linear.app/now/behind-the-latest-design-refresh) | Elemen navigasi tidak boleh merebut perhatian dari area kerja; struktur dirasakan, bukan dilihat (lebih sedikit garis dan ikon). | Rel navigasi tenang, tanpa blok warna gelap penuh; pemisah halus; ikon kecil dan hanya untuk navigasi. |
| [Stripe empty state](https://docs.stripe.com/stripe-apps/patterns/empty-state), [full page](https://docs.stripe.com/stripe-apps/patterns/full-page-apps) | Keadaan kosong menjelaskan alasan dan langkah berikutnya; alur daftar ke rincian dan tab. | Setiap keadaan kosong punya penyebab dan tindakan. Riwayat memakai tabel + panel rincian. |
| [Attio](https://attio.com/help/reference/managing-your-data/views/filter-and-sort-views) | Tampilan tabel dengan filter dan urutan yang bernama; rekaman punya halaman sendiri. | Filter dan urutan tersimpan di URL (dapat dibagikan); rincian kejadian punya URL. |
| [Odoo 17 list/form](https://apps.odoo.com/apps/modules/17.0/web_master_detail) | Daftar dengan rincian di sebelahnya tanpa kehilangan posisi gulir dan filter. | Panel rincian berdampingan pada layar lebar, halaman penuh pada ponsel. |
| [Analisis desain AI generik](https://superdesign.dev/blog/why-ai-design-looks-generic), [tanda-tandanya](https://strictthemes.com/guides/ai-slop-ui-tells/) | Penyebab: model memilih pola paling umum (gradien ungu, Inter, hero tengah, tiga kartu, sudut sama di mana-mana). | Dilarang: gradien dekoratif, kartu tiga serangkai, lencana berlebih, ikon berwarna di latar bulat, bayangan tebal. Dipakai: hierarki tipografi, tabel padat, garis halus, satu aksen. |
| UX writing ([panduan label tombol](https://github.com/akashsoti/claude-skills/blob/main/ux-writing/references/component-guidelines.md)) | Label tombol 1–4 kata tanpa kata pengisi. | "Simpan kejadian", "Tambah pengukuran", "Lihat sumber". |

Hasil UI UX Pro Max (CLI lokal): density 8 (padat, dasbor), motion 2 (halus), tabel responsif = gulir horizontal atau tata letak kartu, keadaan kosong wajib punya pesan + aksi. Rekomendasi gaya "OLED dark + Orbitron" ditolak: tidak cocok untuk dapur siang hari dan bergaya cyberpunk.

## 2. Identitas visual

- Kanvas hangat netral (`#f7f6f2`), teks tinta hijau-gelap (`#1a2520`), satu aksen hijau dapur (`#1f6b50`). Amber hanya untuk "perlu perhatian", merah hanya untuk "ditahan/ditolak/galat". Warna tidak pernah menjadi satu-satunya penanda status (selalu ada teks atau ikon).
- Tipografi: tumpukan font sistem (tanpa permintaan jaringan), skala tegas (judul 22/600, bagian 15/600, isi 14, data 13 dengan angka tabular, ID mono 12).
- Kepadatan menengah-tinggi, spasi 4/8, sudut 6 px seragam kecil, garis 1 px lembut, tanpa bayangan kecuali panel melayang.
- Tidak ada bagan dekoratif. Satu-satunya visual data: batang komposisi status observasi (angka nyata dari server) dan batang per basis massa.

## 3. Arsitektur presentasi

Satu proyek, satu aplikasi. Lapisan presentasi baru berada di `frontend/src/product/`, terpisah dari klien backend `frontend/src/backend/` (tidak diubah).

```
product/
  tokens.css        token desain + gaya dasar, tercakup di .fx
  lib/              vocab.ts (istilah Indonesia), format.ts (angka/tanggal tanpa konversi zona)
  adapters/         hook baca data -> view model (event, kualitas, rekomendasi); fungsi murni dapat diuji
  ui/               primitif: Button, Badge, Notice, EmptyState, PageHeader, DataTable (TanStack), Drawer
  shell/            ProductShell (rel + bilah bawah seluler), ProductGate (sesi)
  screens/          Ringkasan, Riwayat, Catat, MutuData, Rekomendasi, ...
```

- Klien backend, otentikasi, otorisasi site, jurnal intent dan penanganan UNKNOWN **dipakai ulang**, tidak ditulis ulang.
- Halaman lama tetap ada di rute lama sebagai jaring regresi (strangler). Halaman tulis yang kompleks (bukti privat, tinjauan, operasional) dipindahkan ke IA baru dan disamakan tampilannya; logika integritasnya tidak diubah.
- Layar dirancang menurut tugas pengguna, bukan skema: istilah teknis (`at_risk_surplus`, `as_served`, UUID) dipetakan di `lib/vocab.ts`. UUID tidak diketik: pengguna memilih rekaman dari daftar.

## 4. Yang diimplementasikan (keputusan desain nyata)

| Area | Keputusan | Lokasi |
|---|---|---|
| Navigasi | Rel kiri tenang berkelompok menurut tugas (Kerja harian, Pemeriksaan, Analisis, Operasional, Lainnya). Ponsel: bilah bawah 4 tujuan + Menu (dialog asli, fokus terkurung, Escape menutup). | `product/shell/ProductShell.tsx` |
| Masuk | Satu layar: pesan nilai produk, galat berbahasa biasa (bukan "HTTP 401"), kredensial dikosongkan seperti aturan keamanan lama. | `shell/LoginScreen.tsx` |
| Sesi | Perilaku keamanan identik dengan batas lama: data ditutup saat jendela kehilangan fokus, sesi diverifikasi ulang, intent UNKNOWN dipulihkan lewat GET sebelum data dibuka. | `shell/useSessionGate.ts` |
| Ringkasan | Antrean "Perlu ditindaklanjuti" (kejadian tanpa angka berat + rekomendasi terbuka, dengan nama rekaman yang dituju), lalu kejadian terbaru, kondisi data nyata dari server. Tanpa kartu angka dekoratif. | `screens/Ringkasan.tsx` |
| Catat kejadian | Dua langkah. Pilihan dengan petunjuk, bukan ID. Waktu = tanggal + jam + zona WIB/WITA/WIT (offset eksplisit dibuat otomatis). Petunjuk total − wadah = pangan memakai desimal eksak (BigInt), server tetap penentu. Missing/tidak ditimbang mengosongkan angka, tidak pernah nol. Pengukuran ulang dipilih dari daftar kejadian. | `screens/Catat.tsx`, `lib/decimal.ts`, `ui/TimeField.tsx` |
| Riwayat | Tabel TanStack, saringan di URL, panel rincian berdampingan (laptop) atau halaman penuh (ponsel). Pengukuran tampil satu per satu, terbaru dahulu, tidak dijumlahkan. | `screens/Riwayat.tsx`, `EventDetail.tsx` |
| Mutu data | Temuan per kejadian dengan alasan dan tindakan; angka dari server; "belum ada penilaian validasi" tidak dibaca sebagai lolos. | `screens/MutuData.tsx` |
| Rekomendasi & Copilot | Daftar + rincian. Copilot deterministik dahulu, sumber dan bukti dikelompokkan, tinjauan wajib beralasan. Panel terverifikasi dipakai ulang tanpa perubahan logika. | `screens/Rekomendasi.tsx` |
| Analitik | Cakupan per keadaan pangan dan pengiriman (dikirim vs diterima terpisah). Tidak ada total berat, rasio, atau persentase karena kebijakan metodologi masih terbuka. | `screens/Analitik.tsx` |
| Bukti, Tinjauan, Operasional, Laporan, Pengaturan | Dipindahkan ke navigasi baru dan diselaraskan gayanya. Logika integritas (satu kali kirim, kunci UNKNOWN, berkas privat) tidak diubah. Istilah teknis di judul dan teks (FR-xxx, HTTP 409, assessed_safe, UUID event) diganti bahasa biasa. | `screens/Hosts.tsx`, `tokens.css` |

Arsitektur: lapisan presentasi (`frontend/src/product/`) memakai klien backend yang sama tanpa mengubahnya; adapter murni (`adapters/`) menerjemahkan kontrak API menjadi view model dan dapat diuji tanpa DOM. Halaman lama tetap di rute lama sebagai jaring regresi.

Temuan teknis saat membangun (dan perbaikannya): (1) CSS dasar di luar `@layer` mengalahkan utilitas Tailwind v4 sehingga tombol utama tak terlihat; dipindah ke `@layer base/components`. (2) Penamaan aksesibel radio tertelan teks petunjuk; diganti `aria-labelledby/describedby`. (3) Klik ganda cepat setelah simpan berhasil dapat mengirim ulang draf; dijaga `saved` ref. (4) Galat inline menggandakan pengumuman alert; hanya ringkasan galat yang berperan `alert`. (5) Header tabel disembunyikan secara visual di ponsel tetapi masih dapat difokus; diganti pilihan "Urutkan".

## 5. Verifikasi (angka nyata, semua dijalankan pada sesi ini)

| Pemeriksaan | Hasil |
|---|---|
| Vitest penuh | 43 file, 665 tes lulus (629 lama + 36 baru: logika murni 22, layar 14) |
| `npm run typecheck` / `npm run build` | exit 0 / exit 0; satu peringatan chunk >500 kB (746 kB, lihat batas) |
| Backend pytest penuh (PostgreSQL 18, `FWI_REQUIRE_POSTGRES=1`) | 818 lulus, 6 subtes, kode tidak berubah |
| W-25 `npm run test:proxy` (TLS) | 4 lulus, 0 gagal, 0 skip |
| Rendering browser Chrome, 15 halaman × 1440/1280/768/390 px | 60 tampilan: tanpa luapan horizontal, satu `h1`, tanpa galat konsol/halaman; ditinjau visual satu per satu pada sampel utama |
| Probe aksesibilitas heuristik (bukan klaim WCAG) | semua kontrol bernama, tanpa ID ganda, satu `main`, `lang=id`; Tab pertama = tautan lompat, cincin fokus terlihat pada 14/14 pemberhentian di 1440 dan 390 px. Temuan: area sentuh tautan teks/ringkasan 26–39 px pada 390 px (di atas minimum WCAG 2.2 24 px, di bawah target 44 px). |
| Gladi alur UI (13 langkah) terhadap API sintetis dalam peramban | 13/13 lulus: masuk, antrean, riwayat, nol terukur vs tanpa pengukuran, pengukuran ulang, rekomendasi/Copilot, pencatatan, menu ponsel, keluar |

**Belum terverifikasi pada sesi ini (blokir nyata):** jurnal Chromium terhadap tumpukan nyata (`e2e/product-journey.spec.mjs`, 2 jurnal) dan seluruh 27 jurnal Chromium lama. Origin `https://127.0.0.1:5173` dan backend `:8000` dikunci oleh desain keamanan (`security.py`, harness, proxy), dan keduanya dipakai preview Owner milik proses Codex yang berjalan sejak 22:54. Preview itu tidak dimatikan dan batas keamanan tidak dilonggarkan. Spec baru hanya lolos pemeriksaan sintaks dan gladi UI di atas; asersi basis data (snapshot: jumlah event tetap, pengukuran +1, Copilot tidak menulis) belum dijalankan. Perintah menjalankannya ada di bagian 8.

## 6. Pemanfaatan toolchain (bukti)

| Alat | Pemakaian nyata |
|---|---|
| UI UX Pro Max (CLI lokal) | `--design-system` (density 8, motion 2) dan pencarian `ux` (tabel responsif, keadaan kosong). Gaya "OLED dark + Orbitron" yang disarankan ditolak (tidak cocok dapur siang hari). Diterapkan: kepadatan tinggi, tabel menjadi blok berlabel di ponsel, keadaan kosong dengan alasan + aksi. |
| Lucide | `lucide-react` untuk semua ikon; emoji pada komponen status bersama diganti. |
| TanStack Table | v9 (`useTable`, `rowSortingFeature`) pada semua tabel baru; API diperiksa dari skill bawaan paket. |
| Playwright | Harness visual di luar repo (rute jaringan menyajikan build + API sintetis), probe aksesibilitas, gladi alur, serta 2 jurnal e2e baru di repo. |
| Graphify 0.9.130 | Pilot sesuai aturan (4 berkas salinan, tanpa LLM, tanpa watch): 38 simpul, 51 sisi; dipakai untuk navigasi. |
| RTK 1.3.0 | Dipanggil eksplisit; pada `git diff` penuh hemat 8% (23.840 → 21.882 karakter), pada keluaran kecil 0%. Manfaatnya di sini kecil. |
| Superpowers | Disiplin verifikasi-sebelum-klaim diaktifkan (skill dimuat); mendorong gladi UI dan pernyataan blokir di atas. |
| Context7 | Tidak dipakai: butuh OAuth Owner yang belum ada. API TanStack dibaca dari dokumentasi paket lokal. |
| Tidak dipakai | shadcn/ui (butuh Radix; pola varian sudah ada lewat `cva`+`tailwind-merge`), Tremor dan React Flow (tidak ada deret waktu atau graf yang bermakna; bagan dekoratif dihindari; inspektor lineage Codex dipakai ulang), Anthropic Frontend Design dan Figma MCP (tidak tersedia/tidak diizinkan di sesi ini), ECC (hanya referensi), Caveman (mengubah gaya komunikasi, bukan hasil produk), Repomix (SECURITY_HOLD). Biaya eksternal USD 0. |

## 7. Batas yang masih ada

- Jurnal Chromium nyata belum dijalankan (bagian 5). Ini syarat sebelum penerimaan Owner.
- Halaman tulis yang di-host (Bukti, Tinjauan, Penerimaan, Produksi, Distribusi, Laporan, Pengaturan) baru diselaraskan gaya dan istilahnya; formulirnya masih bentuk lama (masih ada pengisian ID di bagian lanjutan, tabel lebar di ponsel digulir). Penyederhanaan lanjutan layak sebagai pekerjaan berikut.
- Bundel 746 kB: halaman lama diimpor statis agar tes sinkron lama tetap valid, sehingga pemisahan kode hanya menghemat sedikit.
- Daftar tahap kegiatan (Penyiapan, Pemasakan, dst.) bersifat sementara; backend menyimpan teks bebas dan belum ada kosakata tahap yang disetujui.
- Area sentuh 26–39 px untuk tautan teks dan ringkasan pada 390 px; tabel tersusun sebagai blok tidak mempertahankan semantik kolom bagi pembaca layar.
- Teks aturan rekomendasi dari sistem tetap berbahasa Inggris (dikutip apa adanya, diberi label).
- Hanya Chrome yang diuji; tidak ada klaim WCAG; tidak ada uji pembaca layar.
- Tidak ada perubahan backend, migrasi, metodologi, atau KPI. OP-08, FI-02, NI-03 tetap HELD tanpa angka. Data sintetis saja; tidak ada penyedia AI.

## 8. Cara menjalankan ulang

```powershell
# unit + typecheck + build
cd frontend; npm run typecheck; npx vitest run; npm run build
# jurnal nyata (setelah port 5173/8000 bebas), dengan TLS sementara milik run
$env:PLAYWRIGHT_HTML_OPEN='never'; $env:FWI_BROWSER_MEMBERSHIP_ADMIN='site_a_writer'
npx playwright test e2e/product-journey.spec.mjs --reporter=list
```

Bukti visual: `docs/product/evidence/sebelum-sesudah/` (10 lembar banding 1440/390), `docs/product/evidence/sesudah/` (28 tampilan 1440/1280/768/390), `docs/product/evidence/alat/` (alat tinjau + `a11y-report.json`). Itu tangkapan asli dari build ini terhadap data skenario sintetis yang sama, bukan mockup.

## 9. Integrasi akhir dan verifikasi tumpukan nyata (menggantikan butir "belum terverifikasi" pada bagian 5)

**Konflik port diselesaikan tanpa melonggarkan keamanan.** Origin `https://127.0.0.1:5173` dan backend `:8000` tetap dikunci
(`security.py`, aplikasi, proxy, harness tidak diubah). Hanya port *dengar* yang dapat dipindah, dan hanya bila
`FWI_LOCAL_SYNTHETIC_DEMO=1` disertai token isolasi per-run. Terowongan CONNECT khusus uji (`e2e/loopback-tunnel.mjs`, daftar izin
tepat dua tujuan) membawa `127.0.0.1:5173/8000` ke port privat; TLS tetap ujung-ke-ujung sehingga sertifikat tetap diverifikasi.
`e2e/isolation-setup.mjs` membuktikan sebelum tes pertama bahwa navigasi peramban *dan* permintaan API sampai ke Vite run ini
(header token), dan menghentikan seluruh run bila tidak. Preview Owner (pid 17248/2152) tetap melayani selama semua run.
Lalu lintas latar Chrome ke domain Google ditolak oleh daftar izin.

**Temuan yang harus diketahui:** pembungkus TLS lama menetapkan `PYTHONPATH` ke worktree lain (`fwi-t3-http-01`), sehingga backend
yang berjalan bukan kode repositori ini. Ini terungkap saat `/ready` menjawab 404. Tidak ada kode backend yang berubah sebelum
`/ready`, tetapi hasil lama tidak dipakai sebagai bukti: semua run akhir memakai `deploy/run-isolated.ps1`, yang menetapkan
`PYTHONPATH` ke `src` repositori ini dan mencetak jalurnya.

| Pemeriksaan pada pohon akhir | Hasil |
|---|---|
| Chromium tumpukan nyata (FastAPI + PostgreSQL, port terisolasi) | **31/31 lulus**, 0 gagal/skip/flaky, 10,4 menit (29 skenario lama + 2 jurnal produk) |
| Run penuh pertama (sebelum perbaikan spek) | 26 lulus, 5 gagal: 2 karena spek saya (cara mengisi kata sandi, asumsi "2,00" padahal data tersimpan "2,0"), 2 habis waktu 60 dtk di terowongan, 1 `FileNotFoundError` harness pada W-24 yang lulus saat diulang. Tidak ada cacat produk; dicatat karena tidak dapat dijelaskan sepenuhnya, dan run penuh berikutnya dua kali 31/31 |
| Backend pytest penuh, PostgreSQL 18 | **823 lulus**, 6 subtes, 0 skip (818 + 5 tes `/ready`) |
| Vitest | 44 file, 677 tes lulus |
| Typecheck, build (`npm run ...`) | exit 0, exit 0; entri 487 kB (sebelumnya 746 kB), tanpa peringatan ukuran |
| W-25 proxy TLS | 4 lulus, 0 gagal, 0 skip |
| Latihan operasi terisolasi | 13/13 langkah lulus; lihat `docs/ops/DEPLOYMENT-READINESS.md` |
| Tampilan Chrome 17 halaman × 4 lebar (penulis) dan 2 lebar (pembaca) | 102 tampilan: tanpa luapan, satu `h1`, tanpa galat konsol |
| Probe aksesibilitas (heuristik, bukan klaim WCAG), build akhir | 34 halaman: 0 temuan pada 390 px; Tab pertama = tautan lompat dan 14/14 cincin fokus terlihat pada 1440 dan 390 px; 6 halaman 1440 px berisi tautan teks 26-28 px (di atas minimum WCAG 2.2 24 px, di bawah target 44 px yang hanya berlaku di bawah 1024 px) |

Perbaikan pada fase ini: rekonsiliasi komit Codex `588d3a8` (pemilih kejadian, penjaga sibuk, panel sekunder; bukti duplikatnya tidak
dibawa), `LotPicker` pengganti tempel ID lot (dimuat hanya saat dibuka), rute malas (entri 746 → 487 kB; halaman yang dipasang
sinkron oleh tes lama tetap statis), area sentuh 44 px di bawah 1024 px, intro ganda dihapus dan diterjemahkan, pemberitahuan
"hanya dapat membaca" pada Distribusi, `h1` untuk pengguna tanpa izin akses, palet tab dan keadaan awal diselaraskan.

**Batas yang tersisa:** tidak ada daftar API untuk batch, resep, dan pengiriman, sehingga ID-nya hanya dapat dipilih dari rekaman yang
baru dibuat dalam alur yang sama (tidak ada endpoint yang saya karang). Ringkasan di dokumen ini adalah bukti terisolasi; bukan
persetujuan Owner dan bukan kesiapan produksi.