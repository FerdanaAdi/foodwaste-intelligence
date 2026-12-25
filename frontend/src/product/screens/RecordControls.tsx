import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {authSnapshot,assertCurrent,permits} from '@/backend/auth';
import {reference as canonicalReference,commandPath,isRecordCreate,operationJournal,readRecord,recordKind,recoverOperation,subscribeOperations,uuid,writeRecord,type Attempt,type RecordKind,type RecordModule,type Row} from '@/backend/operations';
import {Button,Notice} from '../ui/primitives';
import {Field} from './ProcurementPanel';
const idKey:Record<RecordKind,string>={sop:'sop_version_id',observation:'observation_id',fact:'fact_id'};
export const recordId=(kind:RecordKind,s:Row|undefined)=>s?String(s[idKey[kind]]):'';
/** CCP/finance editor state over the shared scoped UNKNOWN journal. Drafts stay in the calling form. */
// In-memory only (never storage): drafts captured when an identity-verified 403 closes the auth context.
// Restored once for the same principal/site/module; a page reload or another principal never sees them.
const deniedDrafts=new Map<string,Record<string,string>>();
export function useRecords(module:RecordModule,date:string){
 const context=useRef(authSnapshot()).current,alive=useRef(false),seq=useRef(0),gate=useRef(false);
 const scope=context.session?context.session.principal_id+':'+context.site+':'+module:'';
 const restored=useRef<Record<string,string>|null|undefined>(undefined);if(restored.current===undefined)restored.current=scope?deniedDrafts.get(scope)??null:null;
 const values=useRef<Record<string,string>>({});
 /** Operator draft field; survives a definitive 403 auth closure for the same principal/site. */
 function useDraft(name:string,initial=''){const [v,set]=useState(()=>restored.current?.[name]??initial);values.current[name]=v;return [v,set] as const;}
 useEffect(()=>{if(restored.current)deniedDrafts.delete(scope);},[scope]);
 const [current,setCurrent]=useState<Partial<Record<RecordKind,Row>>>({}),[opened,setOpened]=useState<Record<RecordKind,Row[]>>({sop:[],observation:[],fact:[]});
 const [reference,setReference]=useDraft('op.reference'),[source,setSource]=useDraft('op.source'),[busy,setBusy]=useState(false),[message,setMessage]=useState(()=>restored.current?'Draft dipulihkan sesudah penolakan HTTP 403. Server tidak meng-commit operasi itu dan tidak ada POST ulang; periksa grant lalu kirim lagi bila sesuai.':''),[conflict,setConflict]=useState(false),[conflictReady,setConflictReady]=useState(false),[createConflict,setCreateConflict]=useState(false);
 const journal=useSyncExternalStore(subscribeOperations,operationJournal),owned=useRef<Attempt|null>(journal.pending?.module===module?journal.pending:null),seen=useRef(journal.resolution);
 const pending=journal.pending??(journal.invalid?{module,action:'unavailable'} as Attempt:null);
 const resolution=journal.resolution,ownResolution=!!resolution&&resolution!==seen.current&&owned.current?.module===resolution.attempt.module&&owned.current?.path===resolution.attempt.path&&owned.current?.reference===resolution.attempt.reference;
 const permission=module==='ccp'?'service.create':'costref.create';
 const apply=(kind:RecordKind,s:Row)=>{setCurrent(c=>({...c,[kind]:s}));setOpened(o=>({...o,[kind]:[...o[kind].filter(r=>r[idKey[kind]]!==s[idKey[kind]]),s]}));};
 useEffect(()=>{if(!resolution||resolution===seen.current)return;seen.current=resolution;try{assertCurrent(context);}catch{return;}if(ownResolution){apply(recordKind(module,resolution.attempt.action),resolution.snapshot);setConflict(true);setConflictReady(true);setMessage('Commit terkonfirmasi dengan GET. Tinjau snapshot; tidak ada POST ulang.');}},[resolution,ownResolution]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;seq.current++;};},[]);
 const live=(n:number)=>{try{assertCurrent(context);return alive.current&&seq.current===n;}catch{return false;}};
 const report=(e:unknown)=>setMessage(e instanceof Error?e.message:String(e));
 async function open(kind:RecordKind,id:string){if(gate.current||pending||journal.busy||ownResolution)return;try{id=uuid(id,'ID tersimpan');}catch(e){report(e);return;}gate.current=true;setBusy(true);const n=++seq.current;try{const s=await readRecord(kind,id);if(live(n)){apply(kind,s);setMessage('Snapshot server dibaca dengan GET.');if(conflict)setConflictReady(true);}}catch(e){if(live(n))report(e);}finally{if(live(n))setBusy(false);gate.current=false;}}
 async function send(action:string,data:Row,identity:string,id?:string){
  if(gate.current||pending||journal.busy||ownResolution||conflict)return;if(!permits(permission)){setMessage('Tidak ada izin tulis untuk site aktif.');return;}
  const kind=recordKind(module,action);let a:Attempt;
  try{if(!reference.trim()||!source.trim())throw new Error('Isi referensi operasi bisnis dan provenance.');a={module,action,subject:'',date,reference:canonicalReference(reference),identity,id:isRecordCreate(module,action)?undefined:id,path:''};a.path=commandPath(module,action,a.id);setReference(a.reference);setSource(canonicalReference(source,1000));}catch(e){report(e);return;}
  owned.current=a;gate.current=true;setBusy(true);const n=++seq.current;
  try{const result=await writeRecord(a,{...data,provenance:canonicalReference(source,1000)},status=>{if(status===403&&scope)deniedDrafts.set(scope,{...values.current});});if(!live(n))return;
   if(result.kind==='unknown')setMessage('UNKNOWN — hasil belum terkonfirmasi. Rekonsiliasi GET saja; tidak ada replay.');
   else if(result.kind==='rejected'){setMessage(result.message);
    // Create 409 has no stored identity: never invent a UUID or GET; keep the draft editable and acknowledgeable.
    if(result.status===409&&!a.id){setConflict(true);setCreateConflict(true);setConflictReady(true);}
    else if(result.status===409){setConflict(true);setConflictReady(false);if(a.id){try{const latest=await readRecord(kind,a.id);if(live(n)){apply(kind,latest);setConflictReady(true);}}catch{/* Acknowledgement stays locked until a fresh GET succeeds. */}}}}
   else{setReference('');const {entityId,deduplicated}=result.value;
    if(deduplicated){setConflict(true);setConflictReady(false);setMessage('Deduplikasi terkonfirmasi; hasil historis tidak dipakai sebagai keadaan terkini. Membaca GET…');
     try{const latest=await readRecord(kind,entityId);if(live(n)){apply(kind,latest);setConflictReady(true);setMessage('Deduplikasi: snapshot GET terbaru tersedia; tinjau sebelum melanjutkan.');}}catch{if(live(n))setMessage('Deduplikasi terkonfirmasi tetapi GET terbaru gagal; acknowledgement tetap terkunci. Buka catatan dengan GET.');}}
    else{try{const latest=await readRecord(kind,entityId);if(live(n)){apply(kind,latest);setMessage('Tersimpan di server; snapshot GET dibaca. Draft dipertahankan; gunakan referensi operasi berikutnya.');}}catch{if(live(n))setMessage('Tersimpan di server (commit terkonfirmasi) tetapi GET snapshot gagal. Buka ID '+entityId+' dengan GET.');}}
   }
  }catch(e){if(live(n)){setConflict(true);setConflictReady(false);report(e);}}finally{if(live(n))setBusy(false);gate.current=false;}
 }
 async function recover(){if(gate.current||!pending||journal.busy)return;gate.current=true;setBusy(true);const n=++seq.current;try{await recoverOperation(pending);if(live(n))setMessage('Commit terkonfirmasi dengan GET. Tinjau snapshot; tidak ada POST ulang.');}catch(e){if(live(n))report(e);}finally{if(live(n))setBusy(false);gate.current=false;}}
 // locked disables inputs; a create conflict keeps inputs editable, while blocked still disables every write until acknowledged.
 const sharedBusy=busy||journal.busy||ownResolution,locked=sharedBusy||!!pending||conflict&&!createConflict,blocked=locked||conflict;
 return {module,current,opened,open,send,recover,report,useDraft,reference,setReference,source,setSource,busy:sharedBusy,message,conflict,conflictReady,createConflict,pending,locked,blocked,
  acknowledge:()=>{if(!gate.current&&!pending&&conflictReady){setConflict(false);setConflictReady(false);setCreateConflict(false);}}};
}
export type Records=ReturnType<typeof useRecords>;
export function RecordControls({op,label}:{op:Records;label:string}){return <>
 <fieldset disabled={op.busy||!!op.pending} className="grid min-w-0 gap-3 sm:grid-cols-2"><Field label={'Referensi operasi '+label} value={op.reference} onChange={op.setReference}/><Field label={'Provenance '+label} value={op.source} onChange={op.setSource}/></fieldset>
 {op.pending&&<Notice tone="warn" className="my-3">UNKNOWN — write dikunci, termasuk sesudah reload. <Button disabled={op.busy} onClick={()=>void op.recover()}>Rekonsiliasi {label} GET saja</Button></Notice>}
 {op.conflict&&op.createConflict&&<Notice tone="warn" className="my-3">Pembuatan ditolak (409): referensi, versi atau sumber sudah dipakai. Belum ada identitas tersimpan untuk dibaca; draft tetap dapat diubah. <Button disabled={op.busy||!!op.pending} onClick={op.acknowledge}>Saya meninjau snapshot {label}</Button></Notice>}
 {op.conflict&&!op.createConflict&&<Notice tone="warn" className="my-3">Konflik/replay: draft dipertahankan. {!op.conflictReady&&'Snapshot terbaru belum terverifikasi; data sebelumnya bukan bukti keadaan terkini. '}<Button disabled={op.busy||!!op.pending||!op.conflictReady} onClick={op.acknowledge}>Saya meninjau snapshot {label}</Button></Notice>}
 <p role="status" aria-live="polite" className="my-3 break-words text-[14px]">{op.busy?'Memproses…':op.message}</p>
</>;}
export function Opener({op,kind,label}:{op:Records;kind:RecordKind;label:string}){
 const [id,setId]=useState('');
 return <div className="flex min-w-0 flex-wrap items-end gap-2"><div className="min-w-0 flex-1 basis-64"><Field label={'ID '+label+' tersimpan'} value={id} onChange={setId}/></div><Button disabled={op.busy||!!op.pending} onClick={()=>{try{void op.open(kind,id);}catch(e){op.report(e);}}}>Buka {label} dengan GET</Button></div>;
}
/** Server instant with its original offset, actor and recording time; never reformatted into a local verdict. */
export function Actor({who,at,recorded,offset}:{who:unknown;at?:unknown;recorded?:unknown;offset?:unknown}){return <span className="break-all">aktor {String(who)}{at!==undefined&&<> · waktu kejadian {String(at)}{offset?' (offset asli '+String(offset)+')':''}</>}{recorded!==undefined&&<> · dicatat {String(recorded)}</>}</span>;}
