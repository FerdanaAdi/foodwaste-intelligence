# Handoff untuk tinjauan independen Codex: FWI-FINAL-DESIGN-CLOSURE

Repo `FerdanaAdi/foodwaste-intelligence`, cabang `kiro/fwi-product-transformation`, baseline `00a2680`. Commit penutupan: lihat `MANIFEST.txt`. Tidak ada push, merge, atau deploy.

## Ruang lingkup perubahan (hanya frontend produk, tanpa backend)
- `frontend/src/product/screens/{MutuData,Rekomendasi,Analitik}.tsx`: komposisi dan interaksi baru (triase, konteks pembeda, hierarki analitik + "Belum tersedia" + sumber).
- `frontend/src/product/screens/Hosts.tsx`, `shell/{ProductShell,LoginScreen}.tsx`, `tokens.css`: identitas dan komposisi halaman alur lama lewat gaya `.fx-legacy` (utilitas + stylesheet lama tidak berlapis, sehingga memakai `!important`).
- `frontend/src/product/adapters/recommendations.ts`: hanya `recAbout` diekspor.
- `frontend/e2e/capture-final-screens.spec.mjs`: tambahan halaman dan lebar (tanpa asersi baru, tidak menulis data).
- `docs/product/FWI-ART-DIRECTION-v3-EVIDENCE.md` dan paket bukti ini.

## Yang perlu ditinjau secara khusus
1. Invarian: tidak ada angka yang dijumlahkan; "belum ada", "tidak ditimbang", "nol terukur" tetap terpisah di Mutu data dan Analitik; OP-08/FI-02/NI-03 hanya muncul sebagai "Ditahan" tanpa nilai.
2. `MutuData.tsx`: tindakan "Tambah pengukuran" hanya bila `permits('measurement.create')`; tautan Bukti/Tinjauan memakai `?kejadian=`.
3. `Rekomendasi.tsx`: urutan detail (Apa yang ditemukan, Mengapa muncul, Bukti, Copilot, Tindakan) tidak mengubah panggilan API; tidak ada POST selain tinjauan/evaluasi yang sudah ada. Satu pembacaan tambahan `GET` daftar kejadian (sudah dipakai di Ringkasan) untuk menamai target.
4. `tokens.css`: penimpaan `!important` pada panel alur lama; periksa bahwa kontrol formulir tetap berbingkai (aturan `:is(input,select,...).rounded.border:not(#x)`).
5. W-22: penyebab akar belum terbukti (bagian 4 dokumen bukti).

## Perintah verifikasi (jalankan dari akar repo)
- `cd frontend; npx tsc --noEmit -p .` lalu `npx vitest run` (harapan: 44 berkas, 677 tes).
- `powershell -NoProfile -File deploy/run-isolated.ps1 -IsolatedPorts -Command 'npx playwright test --reporter=list' -WorkDir <repo>\frontend -LogPath <log>` (harapan: 32 lulus dengan `FWI_FINAL_SCREENSHOTS_DIR`, 31 lulus + 1 dilewati tanpa).
- Backend: tidak berubah; jalankan pytest bila ingin konfirmasi (baseline 823).

## Batasan
Lihat bagian 6 dokumen bukti. Tangkapan layar masuk dan tiga lebar `rekomendasi-detail` berasal dari harness mock; sisanya real-stack.
