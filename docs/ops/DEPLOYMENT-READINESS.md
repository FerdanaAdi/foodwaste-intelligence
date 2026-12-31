# FWI — kesiapan penerapan (profil lokal terisolasi)

Status: prototipe riset sintetis independen, bukan sistem resmi BGN. Dokumen ini hanya mencakup **profil lokal terisolasi** yang
memang didukung repositori (proses terikat ke `127.0.0.1`, header proxy dimatikan, HTTPS wajib, data sintetis). Penerapan
publik **tidak** tercakup, tidak diuji, dan tidak diizinkan oleh batas proyek. Tidak ada klaim kesiapan produksi.

## 1. Persyaratan lingkungan (terverifikasi pada mesin uji)

| Item | Nilai | Bukti |
|---|---|---|
| Python | 3.14.x, dependensi dipin di `pyproject.toml` | `requires-python >=3.14,<3.15` |
| PostgreSQL | 18.x; peran aplikasi bukan superuser dan tanpa `CREATEDB` | `deploy/fwi-ops.ps1 -Command Preflight` |
| Node | 24.x untuk membangun frontend (`npm ci`, `npm run build`) | build lulus |
| TLS | sertifikat + kunci + CA untuk `127.0.0.1` (`FWI_TLS_CERTFILE`, `FWI_TLS_KEYFILE`, `FWI_BACKEND_CA_FILE`) | proxy W-25 4/0/0 |
| Konfigurasi | `FWI_DATABASE_URL` (tanpa kata sandi; autentikasi lewat pgpass), `FWI_EVIDENCE_ROOT`, `FWI_STORAGE_ACL_PATH` | `Preflight` memeriksa tidak ada kata sandi di lingkungan |
| Mode | `FWI_LOCAL_SYNTHETIC_DEMO=1` untuk harness uji; tidak ada nilai bawaan yang menunjuk ke basis data | `session.py` |
| Origin | `https://127.0.0.1:5173` (frontend) dan `:8000` (backend) dikunci oleh desain keamanan; tidak diubah | `security.py`, proxy |

## 2. Pemeriksaan kesehatan dan kesiapan

- `GET /health`: hidup saja, tidak menyentuh basis data (`connectivity: not_checked`), dikunci oleh tes.
- `GET /ready` (baru): menjalankan `SELECT 1` dan membandingkan revisi Alembic dengan head kode. `200 {ready:true}` bila siap;
  `503` dengan `not_configured`, `unreachable`, atau `migrations_behind`. Tanpa URL, nama skema, atau teks galat. Hanya baca.
  5 tes PostgreSQL nyata lulus (siap, skema tertinggal, tidak terjangkau, tidak dikonfigurasi, tidak menulis).

## 3. Cadangan, pemulihan, pemutaran balik (`deploy/fwi-ops.ps1`)

| Perintah | Perilaku yang dijaga |
|---|---|
| `Backup -Schema s -Out d` (atau `FWI_BACKUP_ROOT`) | tidak ada lokasi bawaan; root wajib direktori yang sudah ada dengan path lokal absolut dalam bentuk kanonik, di luar repositori dan semua worktree-nya, tanpa segmen `.`/`..`, tanpa symlink atau junction pada path, dan pemilik serta aturan Allow hanya pengguna saat ini, SYSTEM dan Administrators; `pg_dump` format kustom satu skema, `.sha256`, arsip diverifikasi dapat dibaca |
| `Restore -Schema baru -File f` | menolak tanpa `.sha256`, menolak checksum berbeda, menolak skema yang sudah ada (tidak menimpa), satu transaksi (`psql -1`) sehingga hasilnya utuh atau tidak ada |
| Pemutaran balik | pulihkan cadangan pra-perubahan ke skema baru lalu arahkan aplikasi ke sana; skema bermasalah tetap utuh untuk diperiksa |
| `Cleanup -Schema s` | satu-satunya `DROP`; menolak skema tanpa penanda rehearsal |
| `Preflight`, `Ready` | pemeriksaan lingkungan dan pemanggilan `/ready` |

Cadangan memuat hash kredensial dan sesi, jadi tidak boleh disimpan di dalam repositori. `.gitignore` mengabaikan `deploy/backups/`, `*.dump` dan `*.dump.sha256` sebagai pertahanan tambahan.

## 4. Latihan terisolasi (bukti)

`deploy/rehearse-ops.ps1` dijalankan lewat `deploy/run-isolated.ps1` (TLS milik run, backend dari repositori **ini**):
**21/21 langkah lulus**, exit 0 (run 31 Desember 2026). Isi: preflight; `/health` 200; `/ready` 200; enam penolakan root cadangan (tanpa `-Out`/`FWI_BACKUP_ROOT`, path relatif, segmen `..`, di dalam repositori, junction, ACL terlalu luas); `git check-ignore` untuk arsip cadangan; cadangan; pemulihan ke skema baru dengan **hitungan dan
digest baris identik** (tabel `waste_events`, `measurements`, `p1_deliveries`, `p2_recommendations`, `audit_events`, `sites`,
`organizations`); penolakan menimpa; penolakan arsip yang diubah; aplikasi siap pada salinan; perubahan buruk terdeteksi `/ready` 503;
pemutaran balik identik dengan aslinya dan siap; cadangan lewat `FWI_BACKUP_ROOT`; skema sumber tidak berubah. Harness menutup dengan `cleanup_verified: true`,
0 skema sisa, direktori TLS dihapus.

## 5. Daftar periksa

| Butir | Status | Catatan |
|---|---|---|
| Build dan tes otomatis lulus | LULUS | lihat laporan akhir |
| Bukti sintetis saja, KPI OP-08/FI-02/NI-03 HELD | LULUS | tidak ada perubahan metodologi |
| Kesiapan basis data dapat diperiksa | LULUS | `/ready` |
| Cadangan terverifikasi dan dapat dipulihkan | LULUS | latihan di atas |
| Pemutaran balik terlatih | LULUS | pemulihan ke skema baru |
| Tidak ada kata sandi di repo, lingkungan, atau log | LULUS | `Preflight`, pgpass |
| Pemantauan, log terpusat, peringatan | **BELUM ADA** | hanya probe |
| Rotasi dan penyimpanan rahasia produksi | **BELUM ADA** | pgpass lokal saja |
| Penyimpanan bukti fisik (ADR-005) | **TERBUKA** | belum diputuskan |
| Pencadangan terjadwal, retensi, enkripsi cadangan | **BELUM ADA** | skrip manual |
| Uji beban, ketersediaan tinggi | **BELUM ADA** | tidak diuji |
| Penerapan publik, domain, reverse proxy | **TIDAK DIIZINKAN** | pengikatan loopback dan tanpa proxy adalah kontrol keamanan |
| Persetujuan Owner dan ulasan independen | **BELUM ADA** | |

Kesimpulan: dapat dijalankan, dipantau secara dasar, dicadangkan, dipulihkan, dan diputar balik dalam lingkungan terisolasi.
**Belum** siap produksi, dan tidak boleh diklaim demikian.

## 6. Cara menjalankan

```powershell
# jurnal nyata di port terisolasi (tidak menyentuh preview lain di 5173/8000)
powershell -NoProfile -File deploy/run-isolated.ps1 -IsolatedPorts -Command 'npx playwright test --reporter=list' -WorkDir frontend -LogPath <log>
# latihan operasi
powershell -NoProfile -File deploy/run-isolated.ps1 -Command 'powershell -NoProfile -File deploy/rehearse-ops.ps1' -WorkDir . -LogPath <log>
```
