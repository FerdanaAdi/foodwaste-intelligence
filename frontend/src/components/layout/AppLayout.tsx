import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { DEMO_BANNER, HELD_KPIS } from '@/domain/types';
import { Button } from '@/components/ui/Button';
import '@/product-experience.css';
const PRIMARY=[
 {to:'/backend-start',label:'Ringkasan dapur',icon:'layout-dashboard',group:'Ruang kerja'},
 {to:'/backend-demo/ledger',label:'Lihat Riwayat',icon:'clipboard-list',group:'Ruang kerja'},
 {to:'/backend-demo/capture',label:'Catat Kejadian',icon:'plus',group:'Ruang kerja'},
 {to:'/backend-demo/data-quality',label:'Mutu Data',icon:'shield-check',group:'Ruang kerja'},
 {to:'/backend-insights',label:'Insight & Copilot',icon:'sparkles',group:'Ruang kerja'},
 {to:'/backend-operations',label:'Penerimaan & stok',icon:'git-branch',group:'Operasional'},
 {to:'/backend-production',label:'Produksi',icon:'scale',group:'Operasional'},
 {to:'/backend-distribution',label:'Distribusi & pelayanan',icon:'git-branch',group:'Operasional'},
 {to:'/backend-demo/evidence',label:'Bukti metadata',icon:'files',group:'Pemeriksaan'},
 {to:'/backend-demo/review',label:'Ajukan Pemeriksaan',icon:'shield-check',group:'Pemeriksaan'},
 {to:'/backend-demo/export',label:'Laporan & ekspor',icon:'file-down',group:'Pemeriksaan'},
];
const OTHER=[{to:'/backend-demo/memberships',label:'Administrasi Akses Lokasi'},{to:'/backend-demo/master',label:'Katalog referensi'},{to:'/backend-demo',label:'Detail Backend (read-only)'},{to:'/contoh',label:'Dashboard contoh (DemoStore)',end:true},{to:'/events',label:'Ledger Event'},{to:'/capture',label:'Capture Cepat'},{to:'/review',label:'Pratinjau Review & Audit'},{to:'/export',label:'Pratinjau Ekspor CSV'},{to:'/demo/data-quality',label:'Mutu Data (fixture)'},{to:'/demo/master-data',label:'Master Data (fixture)'},{to:'/demo/evidence',label:'Bukti (fixture)'},{to:'/demo/export',label:'Ekspor (belum tersedia)'}];
const icon=(name:string)=><img src={`/product-icons/${name}.svg`} alt="" aria-hidden="true" width="18" height="18"/>;
export default function AppLayout(){
 const {pathname,search:routeSearch}=useLocation(); const navigate=useNavigate(); const [mobile,setMobile]=useState(false); const [search,setSearch]=useState(''); const modal=useRef<HTMLDialogElement>(null); const searchButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!mobile)return;const opener=document.querySelector<HTMLButtonElement>('.product-mobile-toggle');const nav=document.querySelector<HTMLElement>('#product-navigation');const visibleControls=()=>Array.from(nav?.querySelectorAll<HTMLElement>('a[href],button,summary')??[]).filter(el=>el.getClientRects().length>0&&!el.hasAttribute('disabled')&&(!el.closest('details:not([open])')||el.tagName==='SUMMARY'));visibleControls()[0]?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setMobile(false);opener?.focus()}if(e.key==='Tab'){const controls=visibleControls();if(!controls.length)return;if(e.shiftKey&&document.activeElement===controls[0]){e.preventDefault();controls.at(-1)?.focus()}else if(!e.shiftKey&&document.activeElement===controls.at(-1)){e.preventDefault();controls[0]?.focus()}}};document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);if(opener?.isConnected)opener.focus()}},[mobile]);
 const contextHref=(to:string)=>{if(!['/backend-start','/backend-demo/ledger','/backend-demo/data-quality','/backend-demo/export'].includes(to))return to;const current=new URLSearchParams(routeSearch),next=new URLSearchParams();for(const key of ['operation_date_from','operation_date_to','stage_code']){const value=current.get(key);if(value)next.set(key,value)}return next.size?`${to}?${next}`:to};
 const backendMode=pathname.startsWith('/backend-demo')||['/backend-start','/backend-operations','/backend-production','/backend-distribution','/backend-insights'].includes(pathname);
 const fixtureMode=pathname.startsWith('/demo/'); const current=PRIMARY.find(i=>i.to===pathname)?.label??OTHER.find(i=>i.to===pathname)?.label??'Rincian kejadian';
 useEffect(()=>{setMobile(false);modal.current?.close?.();setSearch('')},[pathname]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();modal.current?.showModal()}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
 return <div className="fwi-app product-app">
 <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Lompat ke konten utama</a>
 <aside className={`fwi-sidebar ${mobile?'product-nav-open':''}`} id="product-navigation">
  <div className="product-brand"><span className="product-mark">f</span><div><strong>FoodWaste</strong><small>Intelligence</small></div><button className="product-mobile-close" onClick={()=>setMobile(false)} aria-label="Tutup navigasi">{icon('x')}</button></div>
  <div className="product-workspace"><span className="product-workspace-dot"/> Workspace sintetis <span className="product-preview-tag">v0.1</span></div>
  <nav aria-label="Navigasi utama">{['Ruang kerja','Operasional','Pemeriksaan'].map(group=><div className="product-nav-group" key={group}><p>{group}</p>{PRIMARY.filter(i=>i.group===group).map(i=><NavLink to={contextHref(i.to)} onClick={()=>setMobile(false)} key={i.to}>{icon(i.icon)}<span>{i.label}</span></NavLink>)}</div>)}</nav>
  <details className="product-secondary"><summary>Referensi & demonstrasi</summary><nav aria-label="Modul lainnya">{OTHER.map(i=><NavLink key={i.to} to={contextHref(i.to)} onClick={()=>setMobile(false)} end={'end'in i&&i.end}>{i.label}</NavLink>)}</nav></details>
  <div className="product-sidebar-foot"><span className="product-avatar">S</span><div><b>Lingkungan sintetis</b><small>Prototipe riset independen</small></div></div>
 </aside>
 {mobile&&<button className="product-scrim" onClick={()=>setMobile(false)} aria-label="Tutup menu navigasi"/>}
 <div className="fwi-shell"><header className="fwi-topbar"><button className="product-mobile-toggle" aria-label="Buka navigasi" aria-expanded={mobile} aria-controls="product-navigation" onClick={()=>setMobile(!mobile)}>{icon('menu')}</button><div className="product-breadcrumb"><span>Workspace</span>{icon('chevron-right')}<strong>{current}</strong></div><button className="product-command" aria-label="Cari halaman" ref={searchButton} onClick={()=>modal.current?.showModal()}>{icon('search')}<span>Cari halaman</span><kbd>Ctrl K</kbd></button></header>
 <p role="note" aria-label="Peringatan data demo" className="fwi-banner"><span className="product-indicator"/>{DEMO_BANNER}<span className="fwi-source">{backendMode?'API backend sintetis':fixtureMode?'Fixture sintetis · read-only':'DemoStore · sementara'}</span></p>
 <main id="main-content" className="fwi-main" tabIndex={-1}><Outlet/></main>
 <footer className="fwi-footer"><span>{backendMode?'Data backend berizin · site dan sesi dikelola oleh kontrol akses aplikasi. Tidak ada fallback ke DemoStore.':fixtureMode?'Fixture sintetis bukan data backend tersimpan. Filter bukan otorisasi.':'Data sementara DemoStore, direset saat reload; tidak disimpan ke backend.'}</span><details><summary>Batas metodologi & sumber data</summary><p>KPI {HELD_KPIS.join(', ')} tetap HELD tanpa angka. Pengukuran ulang tidak menjadi kejadian baru. Usulan pemeriksaan tidak otomatis menerapkan koreksi. FWI bukan sistem resmi BGN.</p></details></footer>
 </div>
 <dialog ref={modal} className="product-command-dialog" onClose={()=>searchButton.current?.focus()} onClick={e=>{if(e.target===modal.current)modal.current?.close?.()}} aria-labelledby="command-title"><div className="product-command-head">{icon('search')}<h2 id="command-title">Cari halaman kerja</h2><button aria-label="Tutup pencarian" onClick={()=>modal.current?.close?.()}>{icon('x')}</button></div><label className="sr-only" htmlFor="page-search">Nama halaman</label><input id="page-search" autoFocus value={search} onChange={e=>setSearch(e.target.value)} placeholder="Kejadian, pengukuran, produksi…"/><div className="product-command-results">{PRIMARY.filter(i=>i.label.toLowerCase().includes(search.toLowerCase())).map(i=><button key={i.to} onClick={()=>{modal.current?.close?.();navigate(contextHref(i.to))}}>{icon(i.icon)}<span>{i.label}</span>{icon('chevron-right')}</button>)}{PRIMARY.every(i=>!i.label.toLowerCase().includes(search.toLowerCase()))&&<p role="status">Halaman tidak ditemukan. Coba kata lain.</p>}</div><Button variant="secondary" onClick={()=>modal.current?.close?.()}>Tutup</Button></dialog>
 </div>
}
