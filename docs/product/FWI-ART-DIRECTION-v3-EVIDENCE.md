# FWI Art Direction v3, "Field Ledger": bukti implementasi

Prototipe riset, data sintetis saja. Bukan sistem resmi BGN. Tidak ada perubahan backend, metodologi, atau semantik data.

## Yang berubah (frontend/src/product)
- Token: kertas dingin `#EFF0EC`, tinta `#17191C`, aksi kobalt `#244F82`, perhatian vermilion `#8F3622`, KPI tertahan plum `#62556E`. Radius 2-4 px, tanpa bayangan.
- Tipe: Source Sans 3 (UI/data) dan Source Serif 4 (judul halaman dan judul catatan), dilayani lokal dari paket `@fontsource-variable` (OFL-1.1), hanya dua berkas WOFF2 latin. Tanpa permintaan font runtime.
- Rail bukti: garis status 3 px pada baris tabel (Ringkasan, Riwayat), antrean tugas, linimasa pengukuran (EventDetail), dan daftar pengukuran di Catat. Status selalu juga ditulis sebagai teks.
- Navigasi sebagai indeks tipografis (tanpa ikon, tanpa pil, hanya item aktif bergaris kobalt). Merek daun hijau dihapus.
- Dihapus: label KAPITAL berspasi, string meta bertitik tengah, banner "prototipe riset, bukan produksi", tautan berpanah, kartu berbayang. Ukuran teks minimum 13 px.

## Verifikasi (perintah dan hasil nyata)
| Pemeriksaan | Hasil |
|---|---|
| `npx tsc --noEmit -p .` | bersih |
| `npx vitest run` | 44 berkas, 677 tes lulus |
| `npx vite build` | berhasil, entri 486 kB |
| Playwright real-stack Chromium via `deploy/run-isolated.ps1 -IsolatedPorts` | 32 lulus (termasuk W-25 dan penangkapan layar). Satu proses penuh sebelumnya: W-22 gagal sekali, lulus saat diulang sendiri dan pada proses penuh berikutnya (flake pada halaman legacy yang tidak memakai gaya `.fx`) |
| Probe a11y heuristik (`a11y.mjs`) | tanpa nama kontrol kosong, satu `main`, satu `h1`, `lang=id`; tautan merek diperbesar setelah probe menandainya 22 px |
| pytest backend | tidak dijalankan ulang: tidak ada berkas backend yang berubah (baseline sebelumnya 823 lulus) |

Tangkapan layar real-stack: `docs/product/evidence/art-direction-v3/` (1440 dan 390 px).

## Status per alat
| Alat | Status | Catatan |
|---|---|---|
| UI UX Pro Max (uipro CLI 2.15.0, README, quick-reference, SKILL) | USED | design-system dan pencarian domain dijalankan; palet/font CLI ditolak sebagian (Fira Code, Roboto, Google Fonts) |
| Anthropic frontend-design SKILL.md | USED | dibaca dari sumber upstream; menentukan penolakan krem+serif+terakota dan keputusan rail |
| Playwright 1.65.0 | USED | e2e real-stack, tangkapan layar |
| Lucide 1.94.0, TanStack Table 9.3.1 | USED | ikon navigasi bawah dan tabel; prop `rail` ditambahkan |
| RTK 1.3.0, Graphify 0.9.130, Superpowers | USED (fase sebelumnya) | tidak dijalankan ulang di langkah ini |
| shadcn/ui | REFERENCE_ONLY | tanpa generator, tanpa Radix |
| Tremor, React Flow | NOT_NEEDED | tidak ada kebutuhan yang terbukti |
| Context7 | UNAVAILABLE | butuh OAuth Owner |
| Figma MCP | UNAVAILABLE | tidak tersedia di sesi ini |
| ECC | REFERENCE_ONLY | |
| Caveman | NOT_NEEDED | |
| Repomix | SECURITY_HOLD | tidak digunakan |
