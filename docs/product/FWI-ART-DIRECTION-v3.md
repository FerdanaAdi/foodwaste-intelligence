# FWI art direction v3: Contemporary Operational Workspace (Field Ledger)

Menggantikan arah visual hijau-krem pada `FWI-PRODUCT-EXPERIENCE-v1.md` §2. Model produk (Operational Evidence Workspace) dan
semua invarian domain tidak berubah. Dokumen ini adalah rencana desain dua-lintasan yang diminta SKILL Anthropic `frontend-design`:
rencana, kritik terhadap bawaan generik, lalu implementasi.

## 1. Subjek (dari domain, bukan dari tren)

Pekerjaan FWI adalah **mencatat, mengukur, dan menelusuri**: tiket kerja dapur, lembar timbang, buku catatan lapangan, ledger,
cap waktu, bukti, dan status pengukuran. Dari sinilah bahasa visualnya diambil. Bukan dari warna "ramah lingkungan".

## 2. Rencana (lintasan pertama)

| Sumbu | Keputusan | Peran |
|---|---|---|
| Warna | kertas `#EFF0EC` (abu-hijau dingin, bukan krem), permukaan `#F8F8F5`, tinta `#17191C`, aksi kobalt `#244F82`, perhatian vermilion `#B84A32`, HELD plum `#62556E`, garis `#C6C8C2` | kobalt = satu-satunya warna aksi; vermilion hanya untuk "perlu perhatian"; hijau hanya status "ada hasil timbang" |
| Tipe | **Source Sans 3** (UI, data, label), **Source Serif 4** (judul halaman dan judul rekaman saja) | serif memberi suara catatan lapangan; angka dan cap waktu bertabulasi |
| Tata letak | buku besar: baris datar 56-64 px dengan garis horizontal nyata; tanpa kartu; satu **rel bukti** vertikal | rel = penanda tunggal yang berani, dipakai ulang bermakna |
| Geometri | radius 2-4 px, tanpa bayangan (kecuali dialog), garis 1 px | struktur disandikan oleh garis dan jarak |
| Navigasi | indeks tipografis (bukan kumpulan tombol); hanya item aktif bergaris/berlatar | tenang agar area kerja dominan |
| Gerak | tidak ada animasi masuk; hanya respons tindakan (buka/tutup, simpan) | sesuai SKILL: gerak non-pemicu dihindari |

## 3. Kritik terhadap bawaan generik (lintasan kedua)

SKILL Anthropic mencantumkan klaster bawaan buatan AI. Pemeriksaan jujur terhadap rencana ini:

| Bawaan generik | Status di rencana | Tindakan |
|---|---|---|
| krem hangat `~#F4F1EA` + serif tampilan + terakota `~#D97757` | **Dekat** (audit memakai kertas `#F3F0E8` + serif + vermilion) | kertas diganti abu-hijau dingin `#EFF0EC`; vermilion bukan warna merek dan tidak muncul sebagai aksen interaktif; serif dibatasi pada judul, bukan tubuh |
| latar hampir-hitam + aksen hijau asam/vermilion | tidak dipakai | n/a |
| gaya surat kabar: garis rambut, radius nol, kolom padat | **Sebagian** (garis datar, radius kecil) | radius 2-4 px (bukan 0); ritme baris lega 56-64 px; bukan kolom koran |
| kit kartu SaaS: kartu identik, satu radius, bayangan abu, gradien | dihapus | tanpa kartu; satu pengecualian terdokumentasi: panel formulir Catat bergaris, bukan berbayang |
| ciri templat: label ALL-CAPS di atas tiap judul, string bertitik tengah, "KATA - fragmen", fon mono untuk label kecil, tanda panah di tautan | **ada di build saat ini** (`KERJA HARIAN`, `PEMERIKSAAN`, breadcrumb `OPERASIONAL · PENERIMAAN`, banner `... · prototipe riset ...`) | label grup navigasi menjadi huruf kecil biasa tanpa tracking; hapus jejak `A · B`; mono hanya ID teknis dalam "Rincian teknis" |
| penanda bernomor 01/02/03 | langkah Catat memang berurutan (1 Kejadian, 2 Pengukuran) | dipertahankan karena kontennya memang urutan |

Perubahan yang berasal dari kritik ini: kertas dingin, tanpa label huruf-besar, tanpa kartu, tanpa tautan berpanah, mono terbatas.

## 4. Elemen karakteristik: rel bukti

Satu garis vertikal 2 px di tepi kiri daftar kerja dan rincian, mengikat cap waktu, status, dan riwayat tindakan. Warna rel
mengikuti **status pengukuran** (kobalt = ada hasil timbang, vermilion = perlu perhatian, grafit = belum diketahui, plum = HELD)
dan selalu disertai teks status, sehingga warna tidak pernah menjadi satu-satunya penanda. Dipakai di: antrean Ringkasan,
timeline pengukuran di Riwayat, dan langkah Catat. Tempat lain tetap tenang ("spend your boldness in one place").

## 5. Penulisan

Kalimat aktif, kata kerja + objek ("Simpan kejadian", "Tambah pengukuran", "Lihat sumber"), huruf kecil di awal kalimat, tanpa
ALL-CAPS. Galat: apa yang salah + apa yang dilakukan. Keadaan kosong menjadi ajakan bertindak.

## 6. Yang dipertahankan dari riset v2.0 (struktur, bukan visual)

Ringkasan = antrean tindakan dahulu; Catat = peristiwa tersimpan dahulu, pengukuran terpisah; Riwayat = daftar + inspektor;
Rekomendasi = temuan, bukti, alasan, tindakan; navigasi ponsel 4 tujuan; kriteria penerimaan (320/360/390/430 px, target 44 px,
tangkapan layar emas). Angka OP-08, FI-02, NI-03 tidak pernah tampil: "Belum tersedia".
