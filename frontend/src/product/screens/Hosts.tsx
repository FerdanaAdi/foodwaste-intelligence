import type { ReactNode } from 'react';
import { Link, Navigate, NavLink, useSearchParams } from 'react-router';
import BackendEvidencePage from '@/pages/BackendEvidencePage';
import BackendReviewPage from '@/pages/BackendReviewPage';
import BackendOperationsPage from '@/pages/BackendOperationsPage';
import BackendProductionPage from '@/pages/BackendProductionPage';
import BackendDistributionPage from '@/pages/BackendDistributionPage';
import BackendExportLivePage from '@/pages/BackendExportLivePage';
import BackendMasterPage from '@/pages/BackendMasterPage';
import BackendMembershipPage from '@/pages/BackendMembershipPage';
import { permits } from '@/backend/auth';
import { Notice } from '../ui/primitives';

/**
 * Hosts an existing write-heavy workflow inside the product navigation. The inner page keeps its own integrity logic
 * (single-flight writes, UNKNOWN locks, private evidence handling) and its own page heading, so the frame adds only
 * orientation: where you are, and a plain-language intro. Scoped styles in tokens.css align its controls with the product.
 */
function Frame({ trail, intro, children }: { trail: string; intro: string; children: ReactNode }) {
  return <div className="fx-legacy">
    <p className="mb-1 text-[12px] font-semibold uppercase tracking-[0.06em] text-fx-ink3">{trail}</p>
    <p className="mb-4 max-w-2xl text-[13.5px] text-fx-ink2">{intro}</p>
    {children}
  </div>;
}

/** Old and new deep links carry the event as ?kejadian=; the hosted pages read ?event=. */
function Remap({ to, children }: { to: string; children: ReactNode }) {
  const [params] = useSearchParams();
  const id = params.get('kejadian');
  if (id && !params.get('event')) return <Navigate to={`${to}?event=${encodeURIComponent(id)}`} replace />;
  return <>{children}</>;
}

export const Bukti = () => <Remap to="/bukti"><Frame trail="Pemeriksaan" intro="Catat dan lihat bukti pendukung pengukuran, seperti foto atau lembar timbang. Bukti hanya melengkapi catatan; tidak mengubah angkanya."><BackendEvidencePage /></Frame></Remap>;
export const Tinjauan = () => <Remap to="/tinjauan"><Frame trail="Pemeriksaan" intro="Ajukan usulan koreksi atau tinjauan. Catatan asli tidak pernah ditimpa; usulan dan keputusan tersimpan terpisah."><BackendReviewPage /></Frame></Remap>;
export const Penerimaan = () => <Frame trail="Operasional · Penerimaan & stok" intro="Catat bahan yang diterima, stok per lot, dan penanganan akhir pangan, dengan pemeriksaan keamanan pangan."><BackendOperationsPage /></Frame>;
export const Produksi = () => <Frame trail="Operasional · Produksi" intro="Menu, resep, batch masak, dan penelusuran asal-usul bahan sampai hidangan."><BackendProductionPage /></Frame>;
export const Distribusi = () => <Frame trail="Operasional · Distribusi" intro="Pengiriman dan penerimaan dicatat terpisah, lalu layanan makan. Selisih jumlah ditandai untuk ditinjau, bukan dihitung sebagai sisa."><BackendDistributionPage /></Frame>;
export const Laporan = () => <Frame trail="Laporan" intro="Unduh data sumber berformat CSV sesuai izin dan saringan yang sama dengan layar. XLSX belum didukung."><BackendExportLivePage /></Frame>;

const SETTINGS = [{ to: '/pengaturan/akses', label: 'Akses lokasi' }, { to: '/pengaturan/referensi', label: 'Katalog referensi' }];
export function PengaturanLayout({ children }: { children: ReactNode }) {
  return <div>
    <nav aria-label="Pengaturan" className="mb-4 flex gap-1 border-b border-fx-line">
      {SETTINGS.map(s => <NavLink key={s.to} to={s.to} className={({ isActive }) => `-mb-px min-h-11 border-b-2 px-3 py-2.5 text-[13.5px] no-underline lg:min-h-10 ${isActive ? 'border-fx-accent font-semibold text-fx-ink' : 'border-transparent text-fx-ink3 hover:text-fx-ink'}`}>{s.label}</NavLink>)}
    </nav>
    {children}
  </div>;
}
export const Akses = () => <PengaturanLayout><Frame trail="Pengaturan · Akses lokasi" intro="Siapa yang boleh membaca atau mencatat di lokasi ini. Setiap perubahan tercatat beserta alasannya.">
  {permits('membership.manage') ? <BackendMembershipPage /> : <Notice tone="info" title="Hanya pengelola akses yang dapat membuka bagian ini">Akun Anda tidak punya izin mengelola akses lokasi. Hubungi pengelola. <Link to="/ringkasan">Kembali ke ringkasan</Link></Notice>}
</Frame></PengaturanLayout>;
export const Referensi = () => <PengaturanLayout><Frame trail="Pengaturan · Katalog referensi" intro="Daftar kode yang dipakai pada catatan (tahap, alasan, metode). Hanya dibaca; setiap kode punya versi dan riwayat."><BackendMasterPage /></Frame></PengaturanLayout>;
