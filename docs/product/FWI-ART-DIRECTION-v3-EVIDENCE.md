# FWI Art Direction v3, "Field Ledger": bukti dan penutupan desain

Prototipe riset, data sintetis saja. Bukan sistem resmi BGN. Tidak ada perubahan backend, metodologi, kontrak API, atau semantik data. KPI OP-08, FI-02, NI-03 tetap HELD.
Baseline penutupan: `00a2680`. Commit penutupan: lihat `git log` (SHA dicatat di `MANIFEST.txt` pada ZIP).

## 1. Keputusan desain (konkret)

| Area | Keputusan | Alasan |
|---|---|---|
| Kanvas | Kertas dingin `#EFF0EC`, permukaan `#F8F8F5`, tinta `#17191C` | Mengikuti arah "kertas hangat berbeda dari putih SaaS" dari audit, tetapi tidak krem: SKILL frontend-design menyebut krem + serif + terakota sebagai gugus generik. |
| Warna | Kobalt `#244F82` hanya untuk aksi dan "ada hasil timbang". Vermilion `#8F3622` hanya untuk perhatian. Plum `#62556E` hanya untuk ditahan/tidak tersedia. | Satu warna aksi, makna status tidak bercampur dengan merek. Status selalu juga berupa teks. |
| Tipe | Source Sans 3 (UI, data) dan Source Serif 4 (judul halaman dan judul catatan). Angka tabular. Dilayani lokal (OFL-1.1). | Terbaca untuk angka dan label panjang berbahasa Indonesia, tanpa permintaan font runtime. |
| Geometri | Radius 2-4 px, tanpa bayangan, garis tipis sebagai struktur. | Catatan operasional adalah buku besar, bukan kumpulan kartu. |
| Tanda khas | Rail bukti: garis 3 px di awal baris/catatan, warnanya mengikuti status pengukuran. | Mengikat waktu, status, dan riwayat pengukuran pada satu catatan; dipakai di Ringkasan, Riwayat, EventDetail, Catat, Mutu data, Rekomendasi, Analitik (bagian "Belum tersedia"), Login. |
| Navigasi | Indeks tipografis, hanya item aktif bergaris kobalt. Mobile: 4 tujuan + Menu, label "Catat" dipendekkan secara visual dengan `aria-label="Catat kejadian"`. | Lima kolom pada 320 px tidak memuat "Catat kejadian" tanpa membungkus. |

### Penyelesaian komposisi per halaman (commit penutupan)
- **Mutu data.** Dari tabel menjadi triase: saring per jenis temuan (Semua, Belum ada pengukuran, Tanpa angka berat, Hanya perkiraan) dengan hitungan; tiap kelompok menjelaskan artinya dan langkah berikutnya; tiap baris punya tindakan penyelesaian (Tambah pengukuran bila izin `measurement.create`, Bukti pendukung, Ajukan tinjauan) dan status yang tercatat. Panel samping memberi kelengkapan (jumlah kejadian lengkap dari total), angka, komposisi status, validasi.
- **Rekomendasi.** Baris daftar memuat judul, "Tentang <jenis kejadian>, <tahap>" (membedakan dua rekomendasi "Cakupan pengukuran" yang berjudul sama), status, waktu. Kode aturan mentah dipindah ke "Rincian teknis aturan". Detail berurutan: Apa yang ditemukan, Mengapa muncul, Bukti yang dipakai (panel sumber dan konteks terverifikasi yang sudah ada), Copilot lokal deterministik, Tindakan berikut, Catat tinjauan.
- **Analitik.** Hierarki baru: kelengkapan periode (angka utama dan batang, tautan ke Mutu data), per keadaan pangan, pengiriman, lalu "Belum tersedia" yang menyebut total berat laporan, rasio lintas keadaan pangan, OP-08, FI-02, NI-03 beserta alasannya (Badge "Belum tersedia"/"Ditahan"). Setiap bagian punya "Sumber" (kata biasa) dengan jalur teknis terlipat.
- **Bukti, Tinjauan, Penerimaan, Produksi, Distribusi, Laporan, Pengaturan.** Alur tulis lama dipertahankan utuh (single-flight, kunci UNKNOWN, penanganan bukti privat). Komposisinya diubah lewat lapisan gaya `.fx-legacy`: kotak menjadi bagian buku besar, ubin menjadi baris dengan rail, pemberitahuan menjadi rail, tab tugas menjadi tab bergaris bawah, judul serif, catatan pengantar berupa rail, penyesuaian ukuran teks. Ini bukan penulisan ulang alur; lihat batasan.
- **Masuk.** Panel kiri memuat tiga prinsip pencatatan (satu kejadian satu identitas, belum ada berbeda dari nol, sumber selalu terlihat) dengan rail, bukan hanya slogan.

## 2. Pemeriksaan arah visual terhadap dua laporan riset dan arahan "Contemporary Operational Workspace"

Dibandingkan langsung pada tangkapan layar real-stack (lembar kontak 1 dan 3).

Sesuai: model Operational Evidence Workspace; Ringkasan berorientasi tugas; Catat menyimpan kejadian dahulu, pengukuran terpisah; Riwayat daftar + inspektur; Rekomendasi dengan sumber/alasan/tindakan; KPI HELD tampil "Belum tersedia"; status tidak hanya warna; UUID dan enum mentah hanya di "Rincian teknis"; target sentuh 44 px di bawah 1024 px.

Penyimpangan yang disengaja dan alasannya:
1. **Kanvas dingin `#EFF0EC`, bukan krem `#F3F0E8` dari audit.** Krem + serif + aksen terakota adalah gugus yang SKILL frontend-design daftarkan sebagai generik. Kertas dingin tetap membedakan kanvas dari permukaan tanpa memakai putih murni.
2. **Vermilion hanya perhatian, bukan merek.** Audit memasangkan kobalt dan vermilion; merek tidak diberi warna ketiga agar makna status tidak berebut dengan identitas.
3. **Serif hanya untuk judul halaman dan judul catatan (dan kata merek).** Bila dipakai pada label, tabel, atau angka, hasilnya menjadi dokumen cetak, bukan alat kerja.
4. **Radius 2-4 px dan tanpa bayangan, tanpa kartu** (pengecualian: dialog menu mobile). Audit menyarankan hal ini; pengecualian "panel formulir Catat berbingkai" diganti garis atas agar konsisten.
5. **Tidak ada animasi masuk.** Hanya respons terhadap tindakan.

Penilaian jujur terhadap risiko "slop":
- Datar, serif, dan radius kecil saja tidak menjamin identitas. Yang membuat hasil ini spesifik pada FWI adalah rail status yang membawa makna domain (hasil timbang, perhatian, belum diketahui, ditahan), pemisahan "belum ada" dari nol di setiap tempat angka muncul, dan bagian "Belum tersedia" yang menjadi fitur, bukan celah.
- Kelemahan yang masih tersisa: (a) Ringkasan dan Analitik padat teks dan monokrom; tidak ada grafik waktu karena tidak ada metrik valid untuk digambar (jujur, bukan kelalaian). (b) Halaman alur lama bergantung pada penimpaan CSS atas stylesheet lama, jadi komposisinya tidak seketat halaman produk. (c) Prefix kapital "SYNTHETIC / DEMO — NOT OFFICIAL BGN SYSTEM" berasal dari konstanta `DEMO_BANNER` yang tidak diubah (peringatan keselamatan). (d) Tidak ada sorotan fokus bergaya khusus selain cincin standar.
- Apakah terasa kontemporer atau seperti sistem administrasi lama: bagian produk (Ringkasan, Mutu data, Rekomendasi, Riwayat) terasa seperti alat kerja modern dan berbeda dari template SaaS; halaman alur lama sudah koheren tetapi masih berbentuk formulir panjang satu kolom. Ini penilaian saya dari tangkapan layar, bukan hasil uji pengguna.

## 3. Penggunaan alat (bukti nyata)

| Alat | Repo | Terpasang | Dokumen/berkas dibaca | Perintah/kemampuan dipakai | Keputusan yang dipengaruhi | Status |
|---|---|---|---|---|---|---|
| UI UX Pro Max | nextlevelbuilder/ui-ux-pro-max-skill | uipro CLI 2.15.0; skill di `~/.kiro/skills/ui-ux-pro-max` | README, `quick-reference.md`, SKILL.md | `search.py --design-system`, pencarian domain typography/ux/style (fase sebelumnya; keluaran di `D:\Projects\FWI_evidence\art-direction-01\uipro-*.txt`) | Aturan `number-tabular`, satu aksi utama per layar, `color-not-only`, target 44 px, `aria-sort`, bottom-nav ≤5, empty-state; palet/font CLI ditolak sebagian (Fira Code, Roboto, Google Fonts) | USED |
| Anthropic frontend-design | anthropics/skills (frontend-design) | tidak terpasang lokal; dibaca dari sumber upstream | SKILL.md penuh | kritik berbasis tangkapan layar | Menolak krem+serif+terakota, pilihan font berkarakter, satu tanda khas (rail), "buang satu aksesori" | USED |
| shadcn/ui | shadcn-ui/ui | tidak dipasang | pola aksesibilitas dibaca sebagai acuan | tanpa generator, tanpa Radix | Pola `aria-pressed` pada chip saring, `dialog` menu | REFERENCE_ONLY |
| Lucide | lucide-icons/lucide | lucide-react 1.94.0 | n/a | ikon navigasi bawah, Notice, Badge terkunci | Ikon hanya dekoratif; status tertulis | USED |
| TanStack Table | TanStack/table | @tanstack/react-table 9.3.1 | n/a | `DataTable` (urut, `aria-sort`); prop `rail` baru | Rail status di tabel Ringkasan dan Riwayat | USED |
| Playwright | microsoft/playwright | @playwright/test 1.65.0 | n/a | suite real-stack Chromium via `deploy/run-isolated.ps1 -IsolatedPorts`; spesifikasi tangkap-layar diperluas (13 halaman x 7 lebar + detail) | Verifikasi semua perubahan | USED |
| Superpowers | obra/superpowers | skill `sp-*` lokal | `sp-verification-before-completion` | verifikasi sebelum klaim selesai | Setiap angka di dokumen ini berasal dari keluaran perintah | USED |
| RTK | rtk-ai/rtk | 1.3.0 | n/a | tidak dijalankan pada langkah ini; keluaran mentah disimpan di log | tidak ada | NOT_NEEDED (langkah ini) |
| Graphify | Graphify-Labs/graphify | 0.9.130 | n/a | tidak dijalankan pada langkah ini | tidak ada | NOT_NEEDED (langkah ini) |
| Caveman | JuliusBrussee/caveman | skill lokal | n/a | tidak dipakai | tidak ada | NOT_NEEDED |
| Context7 | upstash/context7 | butuh OAuth Owner | n/a | tidak dapat dipakai | tidak ada | UNAVAILABLE |
| Figma MCP | n/a | tidak tersedia di sesi ini | n/a | tidak dapat dipakai | tidak ada | UNAVAILABLE |
| Repomix | n/a | n/a | n/a | tidak dipakai | tidak ada | SECURITY_HOLD |
| Tremor, React Flow | n/a | tidak dipasang | n/a | tidak ada metrik valid untuk grafik; tidak ada graf yang perlu dirender | Analitik memilih tabel dan batang komposisi | NOT_NEEDED |

Tidak ada alat yang dipasang ulang pada langkah ini.

## 4. Verifikasi

Semua angka berasal dari perintah yang dijalankan pada kode final (setelah edit terakhir).

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| Tipe | `npx tsc --noEmit -p .` (di `frontend`) | bersih |
| Unit | `npx vitest run` | 44 berkas, 677 tes lulus |
| Build | `npx vite build` | berhasil |
| Real-stack Chromium | `powershell -NoProfile -File deploy/run-isolated.ps1 -IsolatedPorts -Command 'npx playwright test --reporter=list' -WorkDir frontend` dengan `FWI_FINAL_SCREENSHOTS_DIR` | 32 lulus (termasuk W-25 dan tangkap-layar), log `e2e3.log` |
| Overflow horizontal | `node shoot.mjs <dir> after 320,360,390,430,1440` (harness mock di luar repo) | 85 tampilan, 0 ditandai |
| Probe a11y heuristik | `node a11y.mjs` setelah perbaikan tautan merek | 0 kontrol tanpa nama, 1 `main`, 1 `h1`, `lang=id`, kunci keyboard 0/14 tanpa cincin. Pada 390 px tidak ada target <44 px yang ditandai. Pada 1440 px empat tautan teks 26-28 px (di atas minimum WCAG 2.2 AA 24 px) |
| pytest backend | tidak dijalankan ulang | Tidak ada berkas backend yang berubah sejak baseline (823 lulus pada baseline sebelumnya) |

Pemeriksaan mobile nyata (bukan hanya pernyataan overflow): halaman `ringkasan`, `catat`, `mutu-data`, `rekomendasi-detail`, `analitik`, `bukti` dilihat sebagai tangkapan layar pada 320, 360, 390, 430 px (lembar kontak 5). Temuan yang diperbaiki dari pemeriksaan ini: label "Catat kejadian" pada bilah bawah membungkus tiga baris di 320 px (kini "Catat" dengan nama aksesibel penuh); `summary` "Sumber" dan "Rincian teknis" 28 px di mobile (kini min 44 px).

### Penyelidikan W-22
- Gejala: pada satu dari dua proses penuh, `persistent-capture.spec.mjs:231` gagal di `fillMeasurement` (baris 140): setelah `fill('0.4')`, `toHaveValue('0.4')` membaca `""` selama 10 detik (22 kali percobaan). Tangkapan layar kegagalan menunjukkan halaman legacy `/backend-capture` pada langkah 2 dengan pesan sukses penyimpanan kejadian.
- Fakta: `git diff 2c35b6f -- src/pages src/components src/backend` kosong (diperiksa sebelum edit akhir; satu-satunya berkas `e2e` yang berubah kemudian adalah spesifikasi tangkap-layar yang tidak menyentuh alur W-22); halaman legacy tidak memakai `.fx`, jadi CSS saya tidak menyentuhnya. Nilai input yang hilang berarti state `measurement` diinisialisasi ulang setelah `fill`. Kode halaman membuka kemungkinan itu: hidrasi kejadian dari URL (`useEffect` pada `routeId`, `BackendCapturePage.tsx` baris ~50) dan `setMeasurement({...initialMeasurement})` serta `setAttempt` setelah simpan.
- Reproduksi: 1 gagal dari 3 proses penuh (yang gagal berjalan pertama; dua proses penuh berikutnya lulus 32/32); ulang sendiri 1/1 lulus; `--repeat-each=5` 5/5 lulus.
- Kesimpulan yang dapat dibela: tidak deterministik, berasal dari halaman legacy yang tidak berubah, hanya muncul di bawah beban proses penuh. Penyebab akar belum dibuktikan; hipotesis (penginisialan ulang state setelah hidrasi kejadian) belum diuji dengan instrumentasi. Saya tidak melabelinya "flake" secara final. Langkah berikutnya bila terulang: tambahkan `expect.poll` pada nilai input dengan log `attempt`/`eventId` untuk melihat apakah hidrasi menimpa input.

## 5. Paket bukti
`docs/product/evidence/design-closure/`: `before/` (34 PNG real-stack build hijau-krem), `after/` (98 PNG: 13 halaman x 7 lebar + detail Riwayat/Rekomendasi + masuk; `masuk-*` dan `rekomendasi-detail-{320,360,430}` berasal dari harness mock pada build yang sama, sisanya real-stack), `contact-sheets/` (lima lembar), ZIP di `D:\Projects\FWI_evidence\art-direction-01\FWI-design-closure-review.zip`.

## 6. Batasan yang tersisa
- Halaman Bukti, Tinjauan, Penerimaan, Produksi, Distribusi, Laporan, Pengaturan: komposisi baru lewat gaya, bukan penulisan ulang. Tab tugas sudah berorientasi tugas dari fase sebelumnya; formulir panjang tetap satu kolom.
- Tidak ada uji pengguna. Penilaian "kontemporer" adalah penilaian saya dari tangkapan layar.
- Tangkapan layar masuk dan tiga lebar `rekomendasi-detail` berasal dari harness mock, bukan real-stack.
- pytest tidak dijalankan ulang.
- W-22: lihat bagian 4.
