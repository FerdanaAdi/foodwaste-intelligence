import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { authSnapshot, permits, subscribeAuth } from '@/backend/auth';
import { listBackendEvents, type LedgerFilters } from '@/backend/client';
import type { BackendEvent } from '@/backend/contract';
import { eventLabels } from '@/components/operational/OperationalUI';
/** A bounded, GET-only selector. It neither guesses target ownership nor grants authority. */
export function EventPicker({title='Pilih catatan',onSelect,linkTo}:{title?:string;onSelect?:(e:BackendEvent)=>void;linkTo?:(e:BackendEvent)=>string}){
 const auth=useSyncExternalStore(subscribeAuth,authSnapshot);const key=`${auth.generation}:${auth.site}`;
 const [view,setView]=useState<{key:string;rows:BackendEvent[];total:number;error:string;loading:boolean}>({key:'',rows:[],total:0,error:'',loading:true});
 const [search,setSearch]=useState(''); const canRead=auth.phase==='ready'&&permits('event.read');
 useEffect(()=>{if(!canRead)return;let live=true;const abort=new AbortController();setView({key,rows:[],total:0,error:'',loading:true});void listBackendEvents({page:1},abort.signal).then(p=>{if(live)setView({key,rows:p.events,total:p.total,error:'',loading:false})}).catch(e=>{if(live&&!abort.signal.aborted)setView({key,rows:[],total:0,error:e instanceof Error?e.message:'Catatan tidak dapat dibaca.',loading:false})});return()=>{live=false;abort.abort()}},[key,canRead]);
 const current=view.key===key;const rows=current?view.rows:[];const filtered=rows.filter(e=>`${eventLabels[e.event_type]} ${e.stage_code??''} ${e.operation_date??''} ${e.event_id}`.toLowerCase().includes(search.toLowerCase()));
 return <section className="work-record-picker" aria-label={title}><header><h2>{title}</h2><span>Catatan lokasi aktif</span></header><label>Cari catatan pada daftar ini<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tahap, tanggal, atau ID…"/></label>{!canRead?<p>Izin membaca catatan belum tersedia.</p>:!current||view.loading?<p role="status">Memuat pilihan catatan…</p>:view.error?<p role="alert">{view.error}</p>:<><p className="work-caption">{filtered.length} pilihan ditampilkan dari {view.total} kejadian. Daftar ini dibatasi halaman pertama; gunakan riwayat untuk seluruh hasil.</p><ul>{filtered.map(e=><li key={e.event_id}>{linkTo?<Link to={linkTo(e)}><b>{eventLabels[e.event_type]}</b><span>{e.stage_code||'Tahap belum dicatat'} · {e.operation_date||'Tanggal belum dicatat'}</span><small>{e.occurred_at}</small></Link>:<button type="button" onClick={()=>onSelect?.(e)}><b>{eventLabels[e.event_type]}</b><span>{e.stage_code||'Tahap belum dicatat'} · {e.operation_date||'Tanggal belum dicatat'}</span><small>{e.occurred_at}</small></button>}</li>)}</ul>{!filtered.length&&<p>Belum ada pilihan yang cocok. Nilai kosong bukan 0 kg.</p>}<Link className="work-text-link" to="/backend-demo/ledger">Buka seluruh riwayat</Link></>}</section>
}
export function periodQuery(filters:LedgerFilters){const q=new URLSearchParams();for(const k of ['operation_date_from','operation_date_to','stage_code'] as const)if(filters[k])q.set(k,filters[k]!);return q.toString()?`?${q}`:''}
