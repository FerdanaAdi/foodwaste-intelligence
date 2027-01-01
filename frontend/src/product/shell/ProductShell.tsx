import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { BarChart3, ClipboardList, FileDown, FileSearch, LayoutDashboard, Menu, PackageOpen, Plus, ShieldCheck,
  Settings, Sparkles, Truck, UtensilsCrossed, X, ClipboardCheck, LogOut } from 'lucide-react';
import { logout, selectSite } from '@/backend/auth';
import { DEMO_BANNER, LOCAL_BANNER } from '@/domain/types';
import { HELD_NOTE } from '../lib/vocab';
import { Button, Loading, Notice } from '../ui/primitives';
import LoginScreen from './LoginScreen';
import UnconfirmedSaves from './UnconfirmedSaves';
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
    { to: '/operasional/hari', label: 'Hari operasi', icon: ClipboardList },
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
  'flex items-center border-l-2 py-1 pl-3 pr-2 text-[15px] no-underline min-h-11 lg:min-h-8',
  isActive ? 'border-fx-accent font-semibold text-fx-ink' : 'border-transparent text-fx-ink2 hover:border-fx-line2 hover:text-fx-ink',
].join(' ');

const LOCAL_GROUP = { title: 'Operator lokal', items: [{ to: '/lokal', label: 'Data & lokasi lokal', icon: Settings }] };

function NavList({ onNavigate, local }: { onNavigate?: () => void; local?: boolean }) {
  return <nav aria-label="Navigasi utama" className="space-y-4">
    {(local ? [...GROUPS, LOCAL_GROUP] : GROUPS).map(g => <div key={g.title}>
      <p className="mb-1 pl-3 text-[13px] font-semibold text-fx-ink3">{g.title}</p>
      <ul>{g.items.map(i => <li key={i.to}>
        <NavLink to={i.to} className={linkClass} onClick={onNavigate}>{i.label}</NavLink>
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
  const local = auth.session!.runtime_mode === 'local_operator';
  const unconfirmed = (auth.intents ?? []).filter(i => i.state === 'registered');
  const openMenu = () => { menu.current?.showModal?.(); setMenuOpen(true); };
  const closeMenu = () => { menu.current?.close?.(); setMenuOpen(false); };

  return <div className="fx grid h-dvh min-h-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden lg:block lg:h-auto lg:min-h-screen lg:overflow-visible" ref={privateRoot}>
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-sm focus:border focus:border-fx-ink focus:bg-fx-surface focus:px-3 focus:py-2">Lompat ke konten utama</a>

    <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-fx-line bg-fx-surface px-4 py-6 lg:flex">
      <Link to="/ringkasan" className="fx-serif mb-4 block py-1 pl-3 text-[22px] font-semibold leading-none text-fx-ink no-underline hover:text-fx-ink">FWI</Link>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1"><NavList /></div>
      <div className="mt-4 space-y-2 border-t border-fx-line pt-4">
        <SiteSwitcher sites={sites} value={auth.site} />
        {/* LOCAL_OPERATOR: the local data page sits where "Keluar" would be, so it stays visible without scrolling. */}
        {local ? <nav aria-label="Operator lokal"><NavLink to="/lokal" className={linkClass}>Data & lokasi lokal</NavLink>
          <p className="pl-3 text-[13px] text-fx-ink3">Operator lokal · tanpa akun</p></nav>
          : <Button variant="ghost" className="w-full justify-start" onClick={() => { navigate('/ringkasan', { replace: true }); void logout(); }}><LogOut aria-hidden size={15} />Keluar</Button>}
      </div>
    </aside>

    <div className="min-h-0 overflow-y-auto scroll-pb-2 lg:overflow-visible lg:scroll-pb-0 lg:pl-60">
      <p role="note" aria-label={local ? 'Status data operator lokal' : 'Peringatan data demo'} className="border-b border-fx-line bg-fx-sunken px-5 py-1.5 text-[13px] text-fx-ink3 lg:px-8">{local ? LOCAL_BANNER : DEMO_BANNER}</p>
      <header className="flex items-center justify-between border-b border-fx-line bg-fx-surface px-5 py-2 lg:hidden">
        <Link to="/ringkasan" className="fx-serif text-[20px] font-semibold text-fx-ink no-underline">FWI</Link>
        <SiteSwitcher sites={sites} value={auth.site} compact />
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1180px] px-5 py-6 pb-28 outline-none lg:px-8 lg:pb-10">
        {recoveryError && <Notice tone="danger" className="mb-4">{recoveryError} <Button className="ml-2" onClick={recover}>Coba lagi</Button></Notice>}
        {unconfirmed.length > 0 && (local ? <UnconfirmedSaves intents={unconfirmed} />
          : <Notice tone="warn" title="Ada penyimpanan yang hasilnya belum pasti" className="mb-4">
          Jangan kirim ulang catatan yang sama. Periksa Riwayat untuk memastikan apakah catatan sudah tersimpan, atau minta bantuan petugas berwenang.
        </Notice>)}
        {auth.intents === null ? <div><Loading label="Memeriksa catatan tertunda sebelum membuka data…" /><Button onClick={recover}>Coba lagi</Button></div>
          : <div key={`${auth.session!.auth_context_id}:${auth.generation}:${auth.site}`}><Suspense fallback={<Loading label="Memuat halaman…" />}><Outlet /></Suspense></div>}
        <p className="mt-10 border-t border-fx-line pt-4 text-[13px] text-fx-ink3">{HELD_NOTE} Pengukuran ulang tidak membuat kejadian baru. FWI bukan sistem resmi BGN.</p>
      </main>
    </div>

    <nav aria-label="Navigasi cepat" className="z-30 grid grid-cols-5 border-t border-fx-line bg-fx-surface pb-[env(safe-area-inset-bottom,0px)] lg:hidden">
      {MOBILE.map(i => <NavLink key={i.to} to={i.to} aria-label={i.label} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-2 text-[13px] no-underline ${isActive ? 'border-fx-accent font-semibold text-fx-accent' : 'border-transparent text-fx-ink2'}`}>
        <i.icon aria-hidden size={19} /><span className="whitespace-nowrap">{i.label === 'Catat kejadian' ? 'Catat' : i.label}</span></NavLink>)}
      <button type="button" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={openMenu} className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-fx-ink2">
        <Menu aria-hidden size={19} />Menu</button>
    </nav>

    <dialog ref={menu} aria-labelledby="menu-h" onClose={() => setMenuOpen(false)} className="fx m-0 h-full max-h-none w-full max-w-none overflow-y-auto bg-fx-surface p-0 backdrop:bg-black/30 lg:hidden">
      <div className="flex items-center justify-between border-b border-fx-line px-5 py-3">
        <h2 id="menu-h" className="text-[15px] font-semibold">Menu</h2>
        <Button variant="ghost" aria-label="Tutup menu" onClick={closeMenu}><X aria-hidden size={18} /></Button>
      </div>
      <div className="space-y-6 px-5 py-5">
        <NavList onNavigate={closeMenu} local={local} />
        {!local && <div className="space-y-2 border-t border-fx-line pt-4">
          <Button className="w-full" onClick={() => { closeMenu(); navigate('/ringkasan', { replace: true }); void logout(); }}><LogOut aria-hidden size={15} />Keluar</Button>
        </div>}
      </div>
    </dialog>
  </div>;
}

function SiteSwitcher({ sites, value, compact }: { sites: Array<{ site_id: string }>; value: string; compact?: boolean }) {
  const id = compact ? 'site-compact' : 'site-rail';
  return <div className={compact ? 'w-40' : ''}>
    {compact
      ? <label htmlFor={id} className="sr-only">Lokasi dapur</label>
      : <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-fx-ink3">Lokasi dapur yang dapat diakses</label>}
    <select id={id} value={value} onChange={e => selectSite(e.target.value)} disabled={sites.length < 2}>
      {sites.map((s, i) => <option key={s.site_id} value={s.site_id}>Lokasi dapur {i + 1}</option>)}
    </select>
  </div>;
}