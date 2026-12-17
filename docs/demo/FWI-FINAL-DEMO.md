# FWI-FINAL-DEMO: skenario demonstrasi sintetis yang dapat diulang

Prototipe riset independen dengan data sintetis. Bukan sistem resmi BGN, belum divalidasi di lapangan, bukan
layanan produksi. Setelah login, halaman **Mulai (panduan demo)** di aplikasi memuat langkah yang sama dengan
dokumen ini.

## 1. Menjalankan (lokal, loopback, HTTPS terisolasi)
Prasyarat dan batas keamanan sama dengan [synthetic-demo-walkthrough](../backend/synthetic-demo-walkthrough.md):
Python 3.14, PostgreSQL 18, akun `fwi_test` pada `fwi_demo_test` (password hanya lewat pgpass), Chrome terpasang,
file TLS yang sudah diotorisasi (`FWI_TLS_CERTFILE`, `FWI_TLS_KEYFILE`, `FWI_BACKEND_CA_FILE`). Password akun demo
diberikan lewat variabel lingkungan privat `FWI_BROWSER_SITE_A_WRITER`, `FWI_BROWSER_SITE_A_READER`,
`FWI_BROWSER_SITE_B_WRITER` (jangan disimpan di repositori).

```powershell
$env:FWI_LOCAL_SYNTHETIC_DEMO = '1'
$env:FWI_DEMO_SCENARIO = '1'          # mengisi skenario di bawah; tanpa ini aplikasi mulai kosong
$env:FWI_TEST_DATABASE_URL = 'postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test'
$env:FWI_BROWSER_RUN_TOKEN = [guid]::NewGuid().ToString('N')
.venv/Scripts/python.exe -u scripts/browser_e2e_harness.py serve
# terminal kedua:
npm --prefix frontend run dev -- --port 15173
```
Skenario dibuat sekali per schema terisolasi lewat fungsi aplikasi sendiri (validasi dan audit berlaku) dan lewat
evaluasi rekomendasi yang nyata. Menghentikan harness menghapus schema itu; tidak ada data yang tersisa.

## 2. Skenario "hari layanan sintetik 7 Nov 2026" (site A)
| Objek | Isi | Yang ditunjukkan |
|---|---|---|
| Kejadian 1 | surplus berisiko, dua pengukuran: net 2,0 kg lalu 1,9 kg (`as_served`) | pengukuran ulang bukan kejadian baru; dua observasi terpisah, tidak dijumlahkan |
| Kejadian 2 | pembuangan, nol terukur (net 0) | nol terukur berbeda dari missing |
| Kejadian 3 | pengukuran tidak dilakukan (`not_measured`, basis `raw`) | missing bukan nol; memicu rekomendasi |
| Kejadian 4 | tanpa pengukuran sama sekali | celah bukti; memicu rekomendasi |
| Pengiriman | kirim 100,00 kg ke site B, terima 95,00 kg | selisih ditandai untuk ditinjau, tidak dihitung dan tidak dikaitkan sebagai waste; memicu rekomendasi |
| Rekomendasi | 3 alert hasil evaluasi aturan deterministik | alur Insight dan Copilot |

## 3. Alur presentasi (sekitar 8 menit)
1. Login `site_a_writer`, buka **Mulai**. Baca batas yang berlaku (KPI OP-08, FI-02, NI-03 tetap HELD).
2. **Riwayat kejadian**: empat kejadian; kejadian 1 punya dua pengukuran.
3. **Mutu data**: satu kejadian tanpa pengukuran; missing, nol terukur, dan tanpa pengukuran terpisah.
4. **Insight**: tiga alert. Pilih alert pengiriman, **Lihat sumber**, lalu tanya Copilot "Apa kuantitas pengiriman ini?".
   Jawaban menampilkan kirim 100,00 kg dan terima 95,00 kg terpisah dengan basis massa dan asal data; selisih tidak dihitung.
5. Pilih alert kejadian 3, tanya "Apa kuantitas pengukuran?": "belum dicatat (missing); bukan nol".
6. Pilih alert kejadian 4, tanya "Mengapa rekomendasi ini muncul?": teks tersimpan dikutip sebagai data, batasan ditampilkan.
7. Ganti ke `site_b_writer`: alert site A tidak terlihat (konsealmen lintas site).
8. Tampilan ponsel (lebar 390 px) tetap terbaca tanpa gulir horizontal.

## 4. Verifikasi otomatis
`frontend/e2e/final-demo.spec.mjs` menjalankan alur ini pada Chrome nyata, proxy TLS, API dan PostgreSQL terisolasi,
dan memeriksa bahwa pertanyaan Copilot tidak menulis apa pun (jumlah kejadian, pengukuran, audit tidak berubah).

## 5. Batas yang harus disampaikan
- Copilot adalah aturan tetap lokal yang memilih dan mengurutkan bukti terverifikasi. Bukan model AI, tidak ada penyedia
  eksternal, tidak ada jawaban generatif, tidak ada yang disimpan.
- Kuantitas Copilot hanya dari kejadian atau pengiriman yang ditunjuk rekomendasi pada site yang sama; maksimal lima
  pengukuran terbaru; tidak dijumlahkan, tidak dikonversi, estimasi tidak ditampilkan.
- Evaluasi aturan bersifat struktural; tidak ada angka KPI, nilai biaya, klaim penyebab, dampak gizi, atau prediksi.
- Bukan validasi lapangan dan bukan kesiapan produksi. Pemeriksaan aksesibilitas otomatis (axe) belum ada.
