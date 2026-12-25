import {useState,useSyncExternalStore} from 'react';
import {authSnapshot,subscribeAuth,permits} from '@/backend/auth';
import {rows,text,quantity,portions,uuid,instant,InputError,type Row} from '@/backend/operations';
import DispatchObservationPanel from './DispatchObservationPanel';
import {Button,Notice,Section} from '../ui/primitives';
import {Field,OperationControls,useOperations,inputClass} from './ProcurementPanel';
export default function ExecutionPanel(){const a=useSyncExternalStore(subscribeAuth,authSnapshot);if(a.phase!=='ready'||!permits('batch.read'))return <Notice>Pelaksanaan memerlukan sesi dan izin baca produksi.</Notice>;return <ExecutionEditor key={a.generation+':'+a.site+':'+a.session!.auth_context_id}/>;}
function ExecutionEditor(){
 const op=useOperations('execution'),s=op.snapshot;
 const [batch,setBatch]=useState(''),[plan,setPlan]=useState(''),[revision,setRevision]=useState(''),[lot,setLot]=useState(''),[amount,setAmount]=useState(''),[unit,setUnit]=useState(''),[basis,setBasis]=useState(''),[at,setAt]=useState(''),[actual,setActual]=useState(''),[recipient,setRecipient]=useState(''),[dispatched,setDispatched]=useState('');
 const run=(action:string)=>{try{let data:Row={expected_revision:s?.revision};
  if(action==='create'){const planRevision=portions(revision,'Revisi rencana tersimpan');if(planRevision===null||planRevision<1)throw new InputError('Revisi rencana tersimpan: isi revisi rencana server (1 atau lebih).');data={batch_id:uuid(batch,'ID batch produksi tersimpan'),plan_id:uuid(plan,'ID rencana layanan tersimpan'),plan_revision:planRevision};}
  if(action==='inputs'){const occurred=instant(at,'Waktu input/distribusi');const q=quantity(amount,'Kuantitas input lot');if(q===null)throw new Error('Kuantitas input terukur wajib diisi; 0 berbeda dari missing.');if(!unit.trim()||!basis.trim())throw new InputError('Satuan asli dan basis massa input wajib diisi dari pengukuran; tidak ada konversi atau basis bawaan.');data.items=[{lot_id:uuid(lot,'ID lot tersimpan'),quantity:q,original_unit:unit,mass_basis:basis,occurred_at:occurred,provenance:op.source}];}
  if(action==='portions')data.actual_portions=portions(actual,'Porsi aktual terukur');
  if(action==='dispatch'){const occurred=instant(at,'Waktu input/distribusi');if(!s||!rows(s.recipients).some(r=>r.recipient_ref===recipient))throw new Error('Pilih penerima eksternal dari rencana server.');Object.assign(data,{recipient_ref:recipient,dispatched_portions:portions(dispatched,'Porsi distribusi'),served_portions:null,leftover_event_id:null,occurred_at:occurred});}
  void op.send(action,data,String(s?.batch_id??batch));
 }catch(e){op.report(e);}};
 const write=permits('batch.create');
 return <Section id="pelaksanaan" title="Produksi & distribusi penerima" description="Lot → input produksi → porsi aktual → distribusi. Satu ledger server; distribusi tidak memotong stok lagi.">
 <OperationControls op={op} label="pelaksanaan"/>
 <fieldset disabled={op.locked||!write} className="min-w-0 space-y-3"><legend className="font-semibold">Ikat batch dan rencana tersimpan</legend><div className="grid gap-3 sm:grid-cols-3"><Field label="ID batch produksi tersimpan" value={batch} onChange={setBatch}/><Field label="ID rencana layanan tersimpan" value={plan} onChange={setPlan}/><Field label="Revisi rencana tersimpan" value={revision} onChange={setRevision}/></div><Button disabled={!!s} onClick={()=>run('create')}>Ikat pelaksanaan produksi</Button></fieldset>
 {!s?<p className="my-3">Belum ada snapshot pelaksanaan. Buka ID tersimpan atau ikat batch dan rencana yang sah.</p>:<>
 <p className="my-3 break-all">Batch {text(s.batch_id)} · layanan {text(s.service_ref)} · revisi {s.revision} · {s.provenance}</p>
 <dl className="grid gap-3 border-y border-fx-line py-3 sm:grid-cols-3"><div><dt>Porsi aktual server</dt><dd>{text(s.actual_portions)}</dd></div><div><dt>Distribusi server</dt><dd>{text(s.dispatched_portions)}</dd></div><div><dt>Selisih porsi server</dt><dd>{text(s.dispatch_variance_portions)} · {text(s.reconciliation_status)}</dd></div></dl>
 <Notice className="my-3">Selisih porsi bukan waste terkonfirmasi. Massa waste/reportable belum tersedia; tidak ada konversi, yield atau KPI HELD.</Notice>
 <fieldset disabled={op.locked} className="my-3 min-w-0"><Field label="Waktu input/distribusi dengan offset" value={at} onChange={setAt}/></fieldset>
 <fieldset disabled={op.locked||!write||!permits('movement.create')} className="min-w-0 space-y-3"><legend className="font-semibold">Pemakaian lot (deduction sekali)</legend><div className="grid gap-3 sm:grid-cols-2"><Field label="ID lot tersimpan" value={lot} onChange={setLot}/><Field label="Kuantitas input lot" value={amount} onChange={setAmount}/><Field label="Satuan asli input" value={unit} onChange={setUnit}/><Field label="Basis massa input" value={basis} onChange={setBasis}/></div><Button onClick={()=>run('inputs')}>Catat pemakaian lot sekali</Button></fieldset>
 <ul className="my-3 space-y-2">{rows(s.inputs).map(i=><li className="break-all border-b border-fx-line py-2" key={String(i.io_id)}>Lot {text(i.lot_id)} · {text(i.quantity)} {text(i.original_unit)} · {text(i.mass_basis)} · movement {text(i.movement_id)} · {text(i.provenance)}</li>)}</ul>
 <fieldset disabled={op.locked||!write} className="min-w-0 space-y-3"><legend className="font-semibold">Porsi aktual dan distribusi</legend><Field label="Porsi aktual terukur (kosong = missing)" value={actual} onChange={setActual}/><Button onClick={()=>run('portions')}>Catat porsi aktual</Button>
 <label className="block text-[14px]">Penerima eksternal rencana<select aria-label="Penerima eksternal rencana" className={inputClass} value={recipient} onChange={e=>setRecipient(e.target.value)}><option value="">Pilih penerima server</option>{rows(s.recipients).map(r=><option key={String(r.recipient_ref)} value={String(r.recipient_ref)}>{text(r.recipient_ref)} · alokasi {text(r.allocated_portions)}</option>)}</select></label><Field label="Porsi distribusi (kosong = missing)" value={dispatched} onChange={setDispatched}/><Button disabled={!permits('delivery.create')||!permits('service.create')} onClick={()=>run('dispatch')}>Catat distribusi tanpa deduction stok</Button></fieldset>
 <div className="mt-4 space-y-3">{rows(s.dispatches).map(d=><article className="min-w-0 rounded border border-fx-line p-3 break-words" key={String(d.dispatch_id)}><h3 className="font-semibold">{text(d.recipient_ref)}</h3><p>Distribusi {text(d.dispatched_portions)} · pelayanan kumulatif {text(d.served_portions)} · {text(d.status)}</p><p>Provenance: {text(d.provenance)}</p><DispatchObservationPanel dispatch={d} op={op} batchId={String(s.batch_id)}/></article>)}</div>
 </>}
 </Section>;
}
