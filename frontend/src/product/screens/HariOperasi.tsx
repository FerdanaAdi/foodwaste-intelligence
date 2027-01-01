import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { authSnapshot } from '@/backend/auth';
import { isUUID } from '@/backend/contract';
import { TaskNavigation } from '@/components/workspace/TaskNavigation';
import { EventPicker } from '@/components/workspace/EventPicker';
import BackendDistributionPage from '@/pages/BackendDistributionPage';
import Catat from './Catat';
import EventDetail from './EventDetail';
import ServicePlanPanel from './ServicePlanPanel';
const ProcurementPanel=lazy(()=>import('./ProcurementPanel'));
const ExecutionPanel=lazy(()=>import('./ExecutionPanel'));
const CcpPanel=lazy(()=>import('./CcpPanel'));
const FinancePanel=lazy(()=>import('./FinancePanel'));
import { Badge, Notice, PageHeader, Section } from '../ui/primitives';
import { dayFacts, externalFacts, factText, publicOperationDay as day, type PublicFact } from '../adapters/publicOperationDay';
import { initialOperationDate } from '../lib/operationDate';
const units: Record<string,string> = {ISO_date:'tanggal',site_name:'lokasi',dish_name:'menu',local_time:'jadwal',institution_name:'penerima',percent:'%'};
const labels: Record<string,string> = {GK_DATE:'Tanggal kegiatan',GK_LOCATION:'Lokasi yang dilaporkan',GK_PORTIONS:'Porsi yang dilaporkan',GK_PRODUCTION_END:'Produksi selesai',GK_DISTRIBUTION:'Distribusi',GK_CONSUMPTION_LIMIT:'Batas konsumsi yang dilaporkan'};
const tasks = [
  {id:'hari',title:'Hari operasi',description:'Menu, jadwal & sumber'},
  {id:'pengadaan',title:'Pengadaan',description:'Pesanan, penerimaan & lot'},
  {id:'distribusi',title:'Distribusi penerima',description:'Rencana terpisah dari transaksi'},
  {id:'pelaksanaan',title:'Pelaksanaan',description:'Produksi, porsi & distribusi'},
  {id:'ccp',title:'Observasi CCP',description:'Tujuh tahap, SOP berversi & tindak lanjut'},
  {id:'biaya',title:'Fakta biaya',description:'Lima kategori terpisah, tanpa total'},
  {id:'sisa',title:'Pencatatan sisa',description:'Kejadian & pengukuran terpisah'},
  {id:'audit',title:'Audit',description:'Periksa catatan sumber'},
];
function Fact({fact:f}: {fact: PublicFact}) {
 return <div className="min-w-0 border-b border-fx-line py-2 text-[14px]" data-fact-id={f.id}>
  {labels[f.id]&&<p className="mb-1 text-[13px] text-fx-ink3">{labels[f.id]}</p>}
  <div className="flex flex-wrap items-baseline gap-2"><span className="font-medium">{factText(f)}</span><span className="text-fx-ink3">{units[f.unit]??f.unit}</span><Badge tone={f.provenance.status==='TERUJI'?'accent':'warn'}>{f.provenance.status}</Badge></div>
  <details className="mt-1 text-[13px] text-fx-ink3"><summary>Provenance {f.id}</summary>
   <dl className="mt-2 break-words"><dt>Sumber</dt><dd><a href={f.provenance.url} target="_blank" rel="noreferrer">Buka sumber publik</a> · {f.provenance.source_id}</dd>
    <dt>Tanggal fakta</dt><dd>{f.provenance.date??'Belum diketahui'} · {f.provenance.date_kind}</dd><dt>Tanggal sumber</dt><dd>{JSON.stringify(f.provenance.source_date)}</dd>
    <dt>Lokasi</dt><dd>{f.provenance.location}</dd><dt>Denominator</dt><dd>{f.denominator.value===null?'Belum tersedia / tidak berlaku sebagai rasio':String(f.denominator.value)+' '+(f.denominator.unit??'')} · {f.denominator.meaning}</dd></dl>
   <p>{f.provenance.status_meaning}</p><p>{f.note}</p>
  </details></div>;
}
export default function HariOperasi() {
 const [params,setParams]=useSearchParams();
 const step=tasks.some(t=>t.id===params.get('langkah'))?params.get('langkah')!:'hari';
 // Keep visited forms mounted: switching steps must not discard pending/UNKNOWN state.
 const [visited,setVisited]=useState(()=>new Set([step]));
 const show=(next:string)=>{setVisited(v=>new Set([...v,next]));setParams(p=>{p.set('langkah',next);return p;});};
 const eventId=params.get('audit_event')??params.get('kejadian')??'';
 const recipients=dayFacts.filter(f=>f.id.startsWith('GK_RECIPIENT')||f.id==='GK_POSYANDU');
 return <>
  <PageHeader title="Hari operasi SPPG" description={day.site_label+' · 3 Desember 2026 · WITA'}/>
  <Notice title="Konteks publik, bukan transaksi terverifikasi" className="mb-4">10 TERUJI / 20 DIKLAIM untuk seluruh fixture. TERUJI berarti cocok dengan sumber, bukan validasi lapangan. Tidak ada data 4 Desember. Site sesi berizin terpisah dari nama dapur publik.</Notice>
  <TaskNavigation label="Alur hari operasi" tasks={tasks} value={step} onChange={show}/>
  <div hidden={step!=='hari'} className="mt-5">
   <Section id="hari-fakta" title="Tanggal, porsi yang dilaporkan & jadwal" description="1.321 porsi dilaporkan; alokasi penerima belum tersedia. Jadwal bukan bukti realisasi atau ketentuan keamanan pangan.">
    <div className="grid gap-x-8 sm:grid-cols-2">{dayFacts.filter(f=>['GK_DATE','GK_LOCATION','GK_PORTIONS','GK_PRODUCTION_END','GK_DISTRIBUTION','GK_CONSUMPTION_LIMIT'].includes(f.id)).map(f=><Fact key={f.id} fact={f}/>)}</div></Section>
   <div className="grid gap-x-8 sm:grid-cols-2">
    <Section id="menu-umum" title="Menu umum">{dayFacts.filter(f=>f.id.startsWith('GK_REG')).map(f=><Fact key={f.id} fact={f}/>)}</Section>
    <Section id="menu-balita" title="Menu balita">{dayFacts.filter(f=>f.id.startsWith('GK_BAL')).map(f=><Fact key={f.id} fact={f}/>)}</Section></div>
   <details className="border-y border-fx-line py-3 text-[14px]"><summary>Pembanding eksternal — bukan realisasi Gunung Kelua</summary>
    <Notice tone="warn" className="my-3">Metadata artikel Kolaka: 2027. Ketersediaannya pada 3 Desember 2026 belum diketahui. Persentase Tasikmalaya tidak dikonversi menjadi kg.</Notice>
    {externalFacts.map(f=><Fact key={f.id} fact={f}/>)}</details>
  </div>
  <div hidden={step!=='pengadaan'} className="mt-5">{(visited.has('pengadaan')||step==='pengadaan')&&<Suspense fallback={<p role="status">Memuat pengadaan…</p>}><ProcurementPanel/></Suspense>}</div>
  <div hidden={step!=='distribusi'} className="mt-5">
   {(visited.has('distribusi')||step==='distribusi')&&<ServicePlanPanel/>}
   <Section id="penerima-publik" title="Penerima yang dilaporkan" description="Nama publik belum dipetakan ke site berizin. Tidak ada pembagian otomatis dari 1.321 porsi."><ul>{recipients.map(f=><li key={f.id}><Fact fact={f}/><p className="py-1 text-[13px] text-fx-ink3">Alokasi porsi: belum tersedia (missing), bukan 0.</p></li>)}</ul></Section>
   <Notice className="mb-4">Formulir memakai site sesi, bukan identitas Gunung Kelua. Kuantitas distribusi adalah kg sesuai kontrak existing, bukan porsi. Isi hanya catatan terukur yang sah; tidak ada transaksi dari fixture.</Notice>
   {(visited.has('distribusi')||step==='distribusi')&&<div className="fx-legacy"><BackendDistributionPage/></div>}
  </div>
  <div hidden={step!=='pelaksanaan'} className="mt-5">{(visited.has('pelaksanaan')||step==='pelaksanaan')&&<Suspense fallback={<p role="status">Memuat pelaksanaan…</p>}><ExecutionPanel/></Suspense>}</div>
  <div hidden={step!=='ccp'} className="mt-5">{(visited.has('ccp')||step==='ccp')&&<Suspense fallback={<p role="status">Memuat observasi CCP…</p>}><CcpPanel operationDate={initialOperationDate(day.requested_operation_date)}/></Suspense>}</div>
  <div hidden={step!=='biaya'} className="mt-5">{(visited.has('biaya')||step==='biaya')&&<Suspense fallback={<p role="status">Memuat fakta biaya…</p>}><FinancePanel operationDate={initialOperationDate(day.requested_operation_date)}/></Suspense>}</div>
  <div hidden={step!=='sisa'} className="mt-5">
   <Notice className="mb-4">Berat, stok, harga dan sisa pada sumber publik belum tersedia, bukan nol. Formulir memakai site berizin aktif. Isi waktu aktual, kategori, kondisi massa dan provenance pengukuran sendiri. Tidak ada angka publik yang disalin sebagai pengukuran.</Notice>
   {(visited.has('sisa')||step==='sisa')&&<Catat workflow={{path:'/operasional/hari?langkah=sisa',operationDate:initialOperationDate(day.requested_operation_date)}}/>}
  </div>
  <div hidden={step!=='audit'} className="mt-5">
   <Section id="audit-sumber" title="Audit catatan berizin" description="Waktu pencatatan dan provenance berasal dari server. Pengukuran tetap terpisah, bukan penjumlahan waste. Persetujuan koreksi tidak berarti penerapan numerik.">
    <p className="mb-3 break-all text-[13px]">Site sesi: {authSnapshot().site}. Fixture publik tidak memiliki event atau audit transaksi.</p>
    {(visited.has('audit')||step==='audit')&&<EventPicker title="Kejadian untuk audit" onSelect={e=>setParams(p=>{p.set('audit_event',e.event_id);return p;})}/>}
    {step==='audit'&&isUUID(eventId)?<EventDetail key={eventId} eventId={eventId}/>:<p className="mt-3">Pilih kejadian berizin untuk membaca catatan dan pengukuran. Data sisa Gunung Kelua belum tersedia.</p>}
    {isUUID(eventId)&&<Link to={'/riwayat/'+eventId}>Buka riwayat lengkap kejadian</Link>}
   </Section>
  </div>
 </>;
}
