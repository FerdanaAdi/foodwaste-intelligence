import {useState} from 'react';
import {permits} from '@/backend/auth';
import {rows,text,portions,uuid,type Row} from '@/backend/operations';
import {Button,Notice} from '../ui/primitives';
import {Field,type useOperations} from './ProcurementPanel';
export default function DispatchObservationPanel({dispatch:d,op,batchId}:{dispatch:Row;op:ReturnType<typeof useOperations>;batchId:string}){
 const [served,setServed]=useState(''),[event,setEvent]=useState(''),[at,setAt]=useState(''),[confirm,setConfirm]=useState(false);
 const final=d.status==='finalized';
 const run=(action:'observe'|'finalize')=>{try{const data:Row={recipient_ref:d.recipient_ref,expected_dispatch_revision:d.dispatch_revision};
  if(action==='observe'){const count=portions(served);if(count===null&&!event.trim())throw new Error('Isi snapshot pelayanan atau pilih ID kejadian sisa tersimpan.');if(!/(Z|[+-]\d{2}:\d{2})$/.test(at)||!Number.isFinite(Date.parse(at)))throw new Error('Isi timestamp observasi dengan offset UTC eksplisit.');Object.assign(data,{served_portions:count,leftover_event_id:event.trim()?uuid(event):null,occurred_at:at});}
  if(final||action==='finalize'&&!confirm)return;
  void op.send(action,data,batchId,uuid(d.dispatch_id));
 }catch(e){op.report(e);}};
 return <section aria-label={'Observasi '+String(d.recipient_ref)} className="mt-3 border-t border-fx-line pt-3">
 <p>Revisi dispatch {text(d.dispatch_revision)} · distribusi {text(d.dispatched_portions)} · pelayanan terakhir {text(d.served_portions)}</p>
 <p>Pelayanan awal {text(d.original_served_portions)} · selisih {text(d.serving_variance_portions)} · {text(d.serving_reconciliation_status)}</p>
 <p>Kejadian sisa berbeda: {Array.isArray(d.leftover_event_ids)?d.leftover_event_ids.length:'Belum diketahui'} · {text(d.leftover_recording_status)}</p>
 <Notice className="my-3">Pelayanan adalah snapshot kumulatif, bukan tambahan antar-revisi. Sisa merujuk kejadian existing; bukan waste event atau measurement baru. Final berarti terkunci, bukan lengkap.</Notice>
 {final?<p className="my-3 font-semibold">FINAL — mutasi dispatch ditutup · {text(d.finalized_at)} · {text(d.finalization_provenance)}</p>:null}
 <fieldset disabled={final||op.locked||!permits('batch.create')||!permits('service.create')||!permits('delivery.create')} className="min-w-0 space-y-3">
 <legend className="font-semibold">Pelayanan / sisa bertahap</legend>
 <div className="grid gap-3 sm:grid-cols-2"><Field label={'Pelayanan kumulatif '+String(d.recipient_ref)+' (kosong = missing)'} value={served} onChange={setServed}/><Field label={'ID kejadian sisa tersimpan '+String(d.recipient_ref)} value={event} onChange={setEvent}/><Field label={'Waktu observasi '+String(d.recipient_ref)+' dengan offset'} value={at} onChange={setAt}/></div>
 <Button onClick={()=>run('observe')}>Simpan observasi {String(d.recipient_ref)}</Button>
 <label className="gap-2 text-[14px]" style={{display:'flex',alignItems:'flex-start'}}><input className="mt-1" style={{width:16,height:16,flex:'0 0 16px'}} type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>Saya memahami finalisasi permanen per dispatch; data missing tetap missing.</label>
 <Button disabled={!confirm} onClick={()=>run('finalize')}>Finalisasi dispatch {String(d.recipient_ref)}</Button>
 </fieldset>
 <details className="mt-3"><summary>Riwayat observasi sumber ({rows(d.observations).length})</summary><ol className="space-y-2 py-2">{rows(d.observations).map(o=><li className="break-words border-b border-fx-line py-2" key={String(o.observation_id)}>Revisi {text(o.dispatch_revision)} · pelayanan {text(o.served_portions)} · kejadian {text(o.leftover_event_id)}<br/>{text(o.occurred_at)} · provenance {text(o.provenance)}</li>)}</ol><p>Nilai historis ditampilkan terpisah, tidak dijumlah.</p></details>
 </section>;
}
