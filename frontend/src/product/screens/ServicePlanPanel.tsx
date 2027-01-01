import {useEffect,useRef,useState,useSyncExternalStore,type FormEvent} from 'react';
import {authSnapshot,subscribeAuth,assertCurrent,permits} from '@/backend/auth';
import {isUUID} from '@/backend/contract';
import {readServiceMenus,type Menu,readServicePlan,writeServicePlan,reconcileServicePlan,loadPlanAttempt,type ServicePlan,type PlanAttempt} from '@/backend/service-plans';
import {Section,Notice} from '../ui/primitives';
import {initialOperationDate} from '../lib/operationDate';
const control='w-full rounded border border-fx-line bg-white px-3 py-2 text-[15px] text-fx-ink outline-offset-2 focus-visible:outline-2';
const button='rounded border border-fx-line bg-white px-3 py-2 text-[14px] font-semibold text-fx-ink focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const display=(v:number|null)=>v===null?'Belum tersedia (missing)':v.toLocaleString('id-ID')+' porsi';
export default function ServicePlanPanel(){
 const auth=useSyncExternalStore(subscribeAuth,authSnapshot);
 if(auth.phase!=='ready'||!permits('service.read'))return <Notice>Rencana layanan memerlukan sesi dan izin baca site aktif.</Notice>;
 return <PlanEditor key={auth.generation+':'+auth.site+':'+auth.session!.auth_context_id}/>;
}
function PlanEditor(){
 const context=useRef(authSnapshot()).current,alive=useRef(true),serial=useRef(0);
 const restored=useRef((()=>{try{return loadPlanAttempt();}catch{return {path:'/p1/v0.1/service-plans',date:initialOperationDate('2026-12-03'),context} as PlanAttempt;}})()).current;
 const [date,setDate]=useState(restored?.date??initialOperationDate('2026-12-03')),[id,setId]=useState(restored?.planId??''),[plan,setPlan]=useState<ServicePlan|null>(null);
 const [service,setService]=useState(''),[menu,setMenu]=useState(''),[total,setTotal]=useState('');
 const [menus,setMenus]=useState<Menu[]>([]),[menuLoading,setMenuLoading]=useState(true),[menuError,setMenuError]=useState('');
 const [recipient,setRecipient]=useState(''),[allocation,setAllocation]=useState(''),[reference,setReference]=useState(''),[source,setSource]=useState('');
 const [busy,setBusy]=useState(false),[conflict,setConflict]=useState(false),[conflictReady,setConflictReady]=useState(false);
 const [unknown,setUnknown]=useState<PlanAttempt|null>(restored),[message,setMessage]=useState(restored?'UNKNOWN — operasi sebelumnya harus direkonsiliasi; tidak ada POST ulang.':'');
 const feedback=useRef<HTMLDivElement>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;serial.current++;};},[]);
 const current=(request:number)=>{try{assertCurrent(context);return alive.current&&request===serial.current;}catch{return false;}};
 useEffect(()=>{const controller=new AbortController();let active=true;
  readServiceMenus(controller.signal).then(rows=>{if(active){setMenus(rows);setMenuLoading(false);}})
   .catch(()=>{if(active){setMenuError('Katalog menu belum dapat dibaca. Pembuatan draft dikunci; buka ulang panel setelah akses pulih.');setMenuLoading(false);}});
  return()=>{active=false;controller.abort();};
 },[]);
 const report=(s:string)=>{setMessage(s);requestAnimationFrame(()=>feedback.current?.focus());};
 const count=(value:string)=>{if(value.trim()==='')return null;if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>2147483647)throw new Error('Porsi harus bilangan bulat 0–2147483647, atau kosong untuk missing.');return Number(value);};
 const refresh=async()=>{if(!plan)throw new Error('ID rencana belum diketahui.');return readServicePlan(plan.plan_id,date);};
 async function load(e?:FormEvent){
  e?.preventDefault();if(busy)return;const request=++serial.current;setBusy(true);if(conflict)setConflictReady(false);
  try{const result=await readServicePlan(id,date);if(current(request)){setPlan(result);setConflictReady(conflict);report('Snapshot rencana dibaca. Isian usulan tetap dipertahankan.');}}
  catch(error){if(current(request)){if(plan){setConflict(true);setConflictReady(false);}report((error instanceof Error?error.message:'Rencana belum dapat dibaca.')+' Snapshot terbaru belum terverifikasi; write tetap terkunci bila ada rencana sebelumnya.');}}
  finally{if(current(request))setBusy(false);}
 }
 async function send(action:'create'|'total'|'allocations'|'finalize'){
  if(busy||unknown||conflict||!permits('service.create'))return;
  let data:Record<string,unknown>;
  try{
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!reference.trim()||!source.trim())throw new Error('Lengkapi tanggal, referensi operasi bisnis dan provenance.');
   data={business_operation_ref:reference.trim(),provenance:source.trim()};
   if(action==='create'){if(!service.trim()||menuLoading||menuError||!menus.some(m=>m.menu_id===menu))throw new Error('Pilih menu tersimpan dari katalog site dan isi kode layanan.');Object.assign(data,{service_ref:service.trim(),menu_id:menu,total_portions:count(total)});}
   if(action==='total')data.total_portions=count(total);
   if(action==='allocations'){if(!recipient.trim())throw new Error('Isi referensi penerima eksternal.');Object.assign(data,{recipient_ref:recipient.trim(),allocated_portions:count(allocation)});}
  }catch(error){report((error as Error).message);return;}
  const request=++serial.current;setBusy(true);
  try{
   const result=await writeServicePlan(action,date,data,action==='create'?undefined:plan??undefined);if(!current(request))return;
   if(result.kind==='unknown'){setUnknown(result.attempt);report('UNKNOWN — '+result.message);return;}
   if(result.kind==='rejected'){
    if(result.status===409&&plan){setConflict(true);setConflictReady(false);
     try{const latest=await refresh();if(current(request)){setPlan(latest);setConflictReady(true);}}catch{if(current(request))report('Konflik revisi; snapshot terbaru belum dapat dibaca. Usulan tidak diubah.');}
     if(current(request))report('Konflik revisi/referensi (HTTP 409). Snapshot disegarkan bila tersedia; semua isian usulan dipertahankan. Tinjau sebelum melanjutkan.');
    }else report(result.message);return;
   }
   setPlan(result.value.plan);setId(result.value.plan.plan_id);
   if(result.value.deduplicated){setConflict(true);setConflictReady(false);
    try{const latest=await readServicePlan(result.value.plan.plan_id,date);if(current(request)){setPlan(latest);setConflictReady(true);}}catch{ /* Original receipt is not substituted for a current snapshot. */ }
    if(current(request))report('Operasi sudah tercatat (deduplikasi). Tinjau snapshot terbaru; tidak ada mutasi ulang.');
   }else report('Tersimpan di server. Gunakan referensi sumber operasi berikutnya yang sesuai.');
  }catch(error){if(current(request)){setUnknown({path:'/p1/v0.1/service-plans'+(plan?'/'+plan.plan_id+'/'+action:''),date,planId:plan?.plan_id,context});report('UNKNOWN — hasil belum terkonfirmasi. Jangan kirim ulang.');}}
  finally{if(current(request))setBusy(false);}
 }
 async function reconcile(){
  if(!unknown||busy)return;const request=++serial.current;setBusy(true);
  try{const result=await reconcileServicePlan(unknown);if(current(request)){if(result.plan){setPlan(result.plan);setId(result.plan.plan_id);}if(result.confirmed){setUnknown(null);setConflict(true);setConflictReady(true);}report(result.message);}}
  catch(error){if(current(request))report('Rekonsiliasi belum berhasil. UNKNOWN tetap terkunci. '+(error instanceof Error?error.message:''));}
  finally{if(current(request))setBusy(false);}
 }
 const diff=plan&&plan.total_portions!==null&&plan.allocated_portions!==null?plan.total_portions-plan.allocated_portions:null;
 const ready=!!plan&&plan.status==='draft'&&plan.total_portions!==null&&plan.allocations.length>0&&plan.missing_allocations===0&&diff===0;
 const locked=busy||!!unknown||conflict||!permits('service.create')||plan?.status==='finalized';
 return <Section id="rencana-layanan" title="Rencana layanan & alokasi porsi" description="Catatan operasional site sesi; terpisah dari konteks publik, distribusi kg dan pengukuran sisa.">
  <p className="mb-3 break-all text-[13px] text-fx-ink3">Site berizin: {context.site}. Tidak ada penyalinan otomatis 1.321 porsi, menu atau penerima publik.</p>
  <div ref={feedback} tabIndex={-1} role="status" aria-live="polite" className="mb-3 break-words text-[14px]">{message}</div>
  <form onSubmit={load} className="mb-4 grid gap-3 sm:grid-cols-3">
   <label className="text-[14px]">Tanggal rencana<input className={control} type="date" value={date} disabled={busy||!!plan||!!unknown} onChange={e=>setDate(e.target.value)}/></label>
   <label className="min-w-0 text-[14px] sm:col-span-2">ID rencana tersimpan<input className={control} value={id} onChange={e=>setId(e.target.value)} disabled={busy||!!unknown||!!plan} spellCheck={false}/></label>
   <button className={button} disabled={busy||!!unknown||!isUUID(id)} type="submit">Buka snapshot rencana</button>
   {plan&&<button type="button" className={button} disabled={busy||!!unknown||conflict} onClick={()=>{setPlan(null);setId('');setConflict(false);setConflictReady(false);}}>Ganti konteks rencana</button>}
  </form>
  {plan&&<div className="mb-5 space-y-3">
   <p className="break-all text-[14px]">Rencana {plan.plan_id} · {plan.service_ref} · revisi {plan.revision} · {plan.status==='finalized'?'FINAL':'DRAFT'}</p>
   <dl className="grid grid-cols-1 gap-3 border-y border-fx-line py-3 sm:grid-cols-3">
    <div><dt>Total server</dt><dd className="font-semibold">{display(plan.total_portions)}</dd></div>
    <div><dt>Alokasi server</dt><dd className="font-semibold">{display(plan.allocated_portions)}</dd></div>
    <div><dt>Selisih belum dialokasikan</dt><dd className="font-semibold">{display(diff)}</dd></div>
   </dl>
   <p className="break-words text-[13px]">Provenance rencana: {plan.provenance}</p>
   {!plan.allocations.length?<p>Belum ada alokasi; bukan 0 porsi.</p>:<ul className="divide-y divide-fx-line">{plan.allocations.map(a=><li key={a.allocation_id} className="grid gap-1 py-2 sm:grid-cols-2">
    <span className="break-words font-medium">{a.recipient_ref}</span><span>{display(a.allocated_portions)}</span>
    <span className="break-words text-[13px] text-fx-ink3 sm:col-span-2">Provenance: {a.provenance} · {a.recorded_at}</span>
   </li>)}</ul>}
  </div>}
  {unknown&&<Notice tone="warn" className="mb-3">UNKNOWN: seluruh write dikunci. <button type="button" className={button} disabled={busy} onClick={()=>void reconcile()}>Rekonsiliasi dengan GET saja</button></Notice>}
  {conflict&&<Notice tone="warn" className="mb-3">Bandingkan isian usulan dengan snapshot server. Referensi operasi yang sudah digunakan tidak boleh diubah maknanya.
   <button type="button" className={button} disabled={busy||!conflictReady} onClick={()=>{setConflict(false);setConflictReady(false);report('Revisi terbaru ditinjau; isian usulan tidak diubah.');}}>Saya sudah meninjau revisi terbaru</button></Notice>}
  <fieldset disabled={!!locked} className="space-y-4"><legend className="mb-2 text-[15px] font-semibold">Usulan operator — tidak ditimpa saat refresh</legend>
   {!plan&&<div className="grid gap-3 sm:grid-cols-2">
    <label className="text-[14px]">Kode layanan<input className={control} value={service} onChange={e=>setService(e.target.value)} maxLength={120}/></label>
    <label className="min-w-0 text-[14px]">Menu tersimpan<select className={control} value={menu} onChange={e=>setMenu(e.target.value)} disabled={menuLoading||!!menuError}>
     <option value="">{menuLoading?'Memuat katalog…':'Pilih menu site aktif'}</option>{menus.map(m=><option key={m.menu_id} value={m.menu_id}>{m.menu_code} · {m.name}</option>)}
    </select></label>
    <p role={menuError?'alert':undefined} className="text-[13px] text-fx-ink3 sm:col-span-2">{menuError||(!menuLoading&&!menus.length?'Belum ada menu tersimpan pada site ini. Catat menu melalui Produksi; nama publik tidak otomatis menjadi menu operasional.':'Sumber: katalog menu operasional tersimpan pada site berizin. Tidak ada UUID atau menu publik rekaan.')}</p>
   </div>}
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-[14px]">Total porsi usulan<input className={control} inputMode="numeric" value={total} onChange={e=>setTotal(e.target.value)} aria-describedby="porsi-hint"/></label>
    {plan&&<label className="text-[14px]">Referensi penerima eksternal<input className={control} value={recipient} onChange={e=>setRecipient(e.target.value)} maxLength={120}/></label>}
    {plan&&<label className="text-[14px]">Alokasi porsi usulan<input className={control} inputMode="numeric" value={allocation} onChange={e=>setAllocation(e.target.value)} aria-describedby="porsi-hint"/></label>}
    <label className="text-[14px]">Referensi operasi bisnis<input className={control} value={reference} onChange={e=>setReference(e.target.value)} maxLength={120}/></label>
    <label className="text-[14px] sm:col-span-2">Provenance operasi<textarea className={control} value={source} onChange={e=>setSource(e.target.value)} maxLength={1000}/></label>
   </div>
   <p id="porsi-hint" className="text-[13px] text-fx-ink3">Kosong = missing; 0 = nol yang dinyatakan operator. Bilangan bulat ≥0. Komponen menu bukan tambahan porsi.</p>
   <div className="flex flex-wrap gap-2">{!plan?<button type="button" className={button} disabled={menuLoading||!!menuError||!menus.length} onClick={()=>void send('create')}>Simpan draft rencana</button>:<>
    <button type="button" className={button} onClick={()=>void send('total')}>Simpan total porsi</button>
    <button type="button" className={button} onClick={()=>void send('allocations')}>Simpan alokasi penerima</button>
    <button type="button" className={button} disabled={!ready} onClick={()=>void send('finalize')}>Finalisasi rencana seimbang</button>
   </>}</div>
  </fieldset>
  {plan?.status==='draft'&&!ready&&<p className="mt-3 text-[13px]">Finalisasi belum tersedia: total dan semua alokasi harus lengkap, ada penerima, serta jumlah alokasi = total. Server tetap otoritatif.</p>}
 </Section>;
}
