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
