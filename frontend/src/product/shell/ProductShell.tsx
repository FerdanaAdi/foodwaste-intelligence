import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { BarChart3, ClipboardList, FileDown, FileSearch, Leaf, LayoutDashboard, Menu, PackageOpen, Plus, ShieldCheck,
  Settings, Sparkles, Truck, UtensilsCrossed, X, ClipboardCheck, LogOut } from 'lucide-react';
import { logout, selectSite } from '@/backend/auth';
import { DEMO_BANNER } from '@/domain/types';
import { HELD_NOTE } from '../lib/vocab';
import { Button, Loading, Notice } from '../ui/primitives';
import LoginScreen from './LoginScreen';
import { useSessionGate } from './useSessionGate';

type Item = { to: string; label: string; icon: typeof Plus };
const GROUPS: Array<{ title: string; items: Item[] }> = [
  { title: 'Kerja harian', items: [
    { to: '/ringkasan', label: 'Ringkasan', icon: LayoutDashboard },
    { to: '/catat', label: 'Catat kejadian', icon: Plus },
    { to: '/riwayat', label: 'Riwayat', icon: ClipboardList },
  ] },
  { title: 'Pemeriksaan', items: [
    { to: '/mutu-data', label: 'Mutu data', icon: ShieldCheck },
    { to: '/bukti', label: 'Bukti', icon: FileSearch },
    { to: '/tinjauan', label: 'Tinjauan', icon: ClipboardCheck },
  ] },
  { title: 'Analisis', items: [
    { to: '/rekomendasi', label: 'Rekomendasi', icon: Sparkles },
    { to: '/analitik', label: 'Analitik', icon: BarChart3 },
  ] },
  { title: 'Operasional', items: [
    { to: '/operasional/penerimaan', label: 'Penerimaan & stok', icon: PackageOpen },
    { to: '/operasional/produksi', label: 'Produksi', icon: UtensilsCrossed },
    { to: '/operasional/distribusi', label: 'Distribusi', icon: Truck },
  ] },
  { title: 'Lainnya', items: [
    { to: '/laporan', label: 'Laporan', icon: FileDown },
    { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
  ] },
];
const MOBILE: Item[] = [GROUPS[0].items[0], GROUPS[0].items[1], GROUPS[0].items[2], GROUPS[2].items[0]];

const linkClass = ({ isActive }: { isActive: boolean }) => [
  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] no-underline min-h-11 lg:min-h-0',
  isActive ? 'bg-fx-accent-soft font-semibold text-fx-accent' : 'text-fx-ink2 hover:bg-fx-sunken hover:text-fx-ink',
].join(' ');

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return <nav aria-label="Navigasi utama" className="space-y-5">
    {GROUPS.map(g => <div key={g.title}>
      <p className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-fx-ink3">{g.title}</p>
      <ul className="space-y-0.5">{g.items.map(i => <li key={i.to}>
        <NavLink to={i.to} className={linkClass} onClick={onNavigate}><i.icon aria-hidden size={16} />{i.label}</NavLink>
      </li>)}</ul>
    </div>)}
  </nav>;
}

export default function ProductShell() {
  const { auth, privateRoot, notice, recoveryError, legacyBlocked, recover } = useSessionGate();
  const menu = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { menu.current?.close?.(); setMenuOpen(false); }, [pathname]);

  if (legacyBlocked) return <div className="fx p-8"><Notice tone="danger" title="Akses ditutup">Catatan penyimpanan lama belum terikat pada akun. Minta petugas berwenang merekonsiliasi; tidak ada data yang dihapus.</Notice></div>;
  if (auth.phase !== 'ready') return <div className="fx"><LoginScreen key={auth.generation} phase={auth.phase} message={auth.message} notice={notice} /></div>;

  const sites = auth.session!.sites;
  const unconfirmed = (auth.intents ?? []).filter(i => i.state === 'registered');
  const openMenu = () => { menu.current?.showModal?.(); setMenuOpen(true); };
  const closeMenu = () => { menu.current?.close?.(); setMenuOpen(false); };

  return <div className="fx" ref={privateRoot}>
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-fx-surface focus:px-3 focus:py-2 focus:shadow">Lompat ke konten utama</a>

    <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-fx-line bg-fx-surface px-3 py-5 lg:flex">
      <Link to="/ringkasan" className="mb-6 flex items-center gap-2 px-2.5 text-[15px] font-semibold text-fx-ink no-underline hover:text-fx-ink">
        <span className="grid size-7 place-items-center rounded-md bg-fx-accent text-white"><Leaf aria-hidden size={15} /></span>FWI
      </Link>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1"><NavList /></div>
      <div className="mt-4 space-y-2 border-t border-fx-line pt-4">
        <SiteSwitcher sites={sites} value={auth.site} />
        <Button variant="ghost" className="w-full justify-start" onClick={() => { navigate('/ringkasan', { replace: true }); void logout(); }}><LogOut aria-hidden size={15} />Keluar</Button>
      </div>
    </aside>

    <div className="lg:pl-60">
      <p role="note" aria-label="Peringatan data demo" className="border-b border-fx-line bg-fx-sunken px-5 py-1.5 text-[11.5px] tracking-wide text-fx-ink3 lg:px-8">{DEMO_BANNER} · prototipe riset, bukan produksi</p>
      <header className="flex items-center justify-between border-b border-fx-line bg-fx-surface px-5 py-2 lg:hidden">
        <Link to="/ringkasan" className="flex items-center gap-2 text-[15px] font-semibold text-fx-ink no-underline"><span className="grid size-6 place-items-center rounded bg-fx-accent text-white"><Leaf aria-hidden size={13} /></span>FWI</Link>
        <SiteSwitcher sites={sites} value={auth.site} compact />
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1180px] px-5 py-6 pb-28 outline-none lg:px-8 lg:pb-10">
        {recoveryError && <Notice tone="danger" className="mb-4">{recoveryError} <Button className="ml-2" onClick={recover}>Coba lagi</Button></Notice>}
        {unconfirmed.length > 0 && <Notice tone="warn" title="Ada penyimpanan yang hasilnya belum pasti" className="mb-4">
          Jangan kirim ulang catatan yang sama. Periksa Riwayat untuk memastikan apakah catatan sudah tersimpan, atau minta bantuan petugas berwenang.
        </Notice>}
        {auth.intents === null ? <div><Loading label="Memeriksa catatan tertunda sebelum membuka data…" /><Button onClick={recover}>Coba lagi</Button></div>
          : <div key={`${auth.session!.auth_context_id}:${auth.generation}:${auth.site}`}><Suspense fallback={<Loading label="Memuat halaman…" />}><Outlet /></Suspense></div>}
        <p className="mt-10 border-t border-fx-line pt-4 text-xs text-fx-ink3">{HELD_NOTE} Pengukuran ulang tidak membuat kejadian baru. FWI bukan sistem resmi BGN.</p>
      </main>
    </div>

    <nav aria-label="Navigasi cepat" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-fx-line bg-fx-surface lg:hidden">
      {MOBILE.map(i => <NavLink key={i.to} to={i.to} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] no-underline ${isActive ? 'font-semibold text-fx-accent' : 'text-fx-ink2'}`}>
        <i.icon aria-hidden size={19} />{i.label}</NavLink>)}
      <button type="button" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={openMenu} className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-fx-ink2">
        <Menu aria-hidden size={19} />Menu</button>
    </nav>

    <dialog ref={menu} aria-labelledby="menu-h" onClose={() => setMenuOpen(false)} className="fx m-0 h-full max-h-none w-full max-w-none overflow-y-auto bg-fx-surface p-0 backdrop:bg-black/30 lg:hidden">
      <div className="flex items-center justify-between border-b border-fx-line px-5 py-3">
        <h2 id="menu-h" className="text-[15px] font-semibold">Menu</h2>
        <Button variant="ghost" aria-label="Tutup menu" onClick={closeMenu}><X aria-hidden size={18} /></Button>
      </div>
      <div className="space-y-6 px-5 py-5">
        <NavList onNavigate={closeMenu} />
        <div className="space-y-2 border-t border-fx-line pt-4">
          <Button className="w-full" onClick={() => { closeMenu(); navigate('/ringkasan', { replace: true }); void logout(); }}><LogOut aria-hidden size={15} />Keluar</Button>
        </div>
      </div>
    </dialog>
  </div>;
}

function SiteSwitcher({ sites, value, compact }: { sites: Array<{ site_id: string }>; value: string; compact?: boolean }) {
  const id = compact ? 'site-compact' : 'site-rail';
  return <div className={compact ? 'w-40' : ''}>
    {compact
      ? <label htmlFor={id} className="sr-only">Lokasi dapur</label>
      : <label htmlFor={id} className="mb-1 block px-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-fx-ink3">Lokasi dapur yang dapat diakses</label>}
    <select id={id} value={value} onChange={e => selectSite(e.target.value)} disabled={sites.length < 2}>
      {sites.map((s, i) => <option key={s.site_id} value={s.site_id}>Lokasi dapur {i + 1}</option>)}
    </select>
  </div>;
}