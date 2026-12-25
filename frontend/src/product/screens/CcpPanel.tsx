import {useEffect,useSyncExternalStore,type ReactNode} from 'react';
import {authSnapshot,subscribeAuth,permits} from '@/backend/auth';
import {CCP_STAGES,InputError,calendarDate,instant,portions,reference as canonicalReference,rows,signedDecimal,text,uuid,type Row} from '@/backend/operations';
import {Button,Facts,Notice,Section} from '../ui/primitives';
import {Field,inputClass} from './ProcurementPanel';
import {Actor,Opener,RecordControls,recordId,useRecords,type Records} from './RecordControls';
type Stage=typeof CCP_STAGES[number];
export const STAGE_LABEL:Record<Stage,string>={receiving:'Penerimaan',storage:'Penyimpanan',preparation:'Persiapan',cooking:'Pemasakan',holding:'Holding',distribution:'Distribusi',consumption:'Konsumsi'};
// Server assessment codes are shown verbatim with a neutral meaning; FWI adds no release or regulatory verdict.
const ASSESSMENT:Record<string,string>={
 needs_validation:'Belum dinilai: SOP tidak dirujuk atau belum memiliki keputusan persetujuan; tidak ada pembanding batas.',
 missing:'Nilai suhu tidak tercatat (missing), bukan 0; tidak dinilai.',
 within_validated_limits:'Angka berada di dalam batas tercatat pada SOP yang disetujui. Ini perbandingan angka, bukan keputusan rilis pangan.',
 outside_validated_limits:'Angka berada di luar batas tercatat pada SOP yang disetujui. Catat deviasi, koreksi lalu verifikasi oleh petugas lain.'};
const KIND:Record<string,string>={deviation:'Deviasi',correction:'Koreksi',verification:'Verifikasi'};
const optionalRef=(v:string)=>v.trim()?v:null;
const optionalId=(v:string,label:string)=>v.trim()?uuid(v,label):null;
const optionalInstant=(v:string,label:string)=>v.trim()?instant(v,label):null;
function Select({label,value,onChange,children}:{label:string;value:string;onChange:(v:string)=>void;children:ReactNode}){return <label className="block min-w-0 text-[14px]">{label}<select aria-label={label} className={inputClass} value={value} onChange={e=>onChange(e.target.value)}>{children}</select></label>;}
const limit=(v:unknown,unit:unknown)=>v===null||v===undefined?'tidak dicantumkan sumber (missing)':String(v)+' '+String(unit);
export default function CcpPanel({operationDate}:{operationDate:string}){const a=useSyncExternalStore(subscribeAuth,authSnapshot);if(a.phase!=='ready'||!permits('service.read'))return <Notice>Observasi CCP memerlukan sesi dan izin baca layanan.</Notice>;return <CcpEditor key={a.generation+':'+a.site+':'+a.session!.auth_context_id} operationDate={operationDate}/>;}
function CcpEditor({operationDate}:{operationDate:string}){
 const op=useRecords('ccp',operationDate),me=authSnapshot().session!.principal_id,write=permits('service.create');
 const [rawStage,setRawStage]=op.useDraft('ccp.stage','receiving'),stage=rawStage as Stage,setStage=(s:Stage)=>setRawStage(s);
 const observations=op.opened.observation,shown=op.current.observation;
 // An opened/recovered observation selects its own stage so headings never mislabel it.
 useEffect(()=>{if(shown)setStage(shown.stage as Stage);},[shown]);
 return <Section id="ccp" title="Observasi CCP & SOP berversi" description="Tujuh tahap adalah lokasi observasi, bukan CCP yang otomatis tervalidasi. Suhu, satuan dan waktu dicatat apa adanya; tidak ada ambang bawaan atau konversi.">
  <RecordControls op={op} label="CCP"/>
  <fieldset className="min-w-0"><legend className="mb-2 font-semibold">Tahap observasi (urutan alur)</legend>
   <ol className="grid min-w-0 gap-2 sm:grid-cols-4 lg:grid-cols-7">{CCP_STAGES.map((s,i)=><li key={s} className="min-w-0"><label className={'flex min-h-11 cursor-pointer items-start gap-2 rounded border px-2 py-2 text-[14px] '+(stage===s?'border-fx-accent bg-fx-accent-soft':'border-fx-line')}><input type="radio" name="ccp-stage" className="mt-1" style={{width:16,height:16,flex:'0 0 16px'}} value={s} checked={stage===s} onChange={()=>setStage(s)}/><span className="min-w-0"><span className="block font-medium">{i+1}. {STAGE_LABEL[s]}</span><span className="block text-[13px] text-fx-ink3">{observations.filter(o=>o.stage===s).length} observasi dibuka</span></span></label></li>)}</ol>
  </fieldset>
  <SopSection op={op} stage={stage} me={me} write={write}/>
  <ObservationSection op={op} stage={stage} me={me} write={write} operationDate={operationDate}/>
 </Section>;
}
function SopSection({op,stage,me,write}:{op:Records;stage:Stage;me:string;write:boolean}){
 const d=op.useDraft;
 const [sopRef,setSopRef]=d('sop.ref'),[version,setVersion]=d('sop.version'),[sourceRef,setSourceRef]=d('sop.source'),[service,setService]=d('sop.service'),[unit,setUnit]=d('sop.unit'),[from,setFrom]=d('sop.from'),[until,setUntil]=d('sop.until'),[status,setStatus]=d('sop.status','needs_validation'),[lower,setLower]=d('sop.lower'),[upper,setUpper]=d('sop.upper'),[evidence,setEvidence]=d('sop.evidence');
 const sop=op.current.sop,sopId=recordId('sop',sop),approval=sop?.approval as Row|null|undefined;
 const create=()=>{try{for(const [v,label] of [[sopRef,'Referensi SOP'],[sourceRef,'Dokumen sumber SOP'],[service,'Layanan SOP'],[unit,'Satuan asli SOP']])if(!v.trim())throw new InputError(label+': wajib diisi.');const v=portions(version,'Versi SOP');if(v===null||v<1)throw new InputError('Versi SOP: isi nomor versi berikutnya (1 atau lebih).');const start=calendarDate(from,'Berlaku mulai');const end=until.trim()?calendarDate(until,'Berlaku sampai'):null;if(end&&end<start)throw new InputError('Berlaku sampai: tidak boleh sebelum tanggal mulai.');
  void op.send('sop',{sop_ref:sopRef,version:v,source_ref:sourceRef,stage,service_ref:service,original_unit:unit,effective_from:start,effective_until:end,validation_status:status,lower_limit:signedDecimal(lower,'Batas bawah dari dokumen SOP'),upper_limit:signedDecimal(upper,'Batas atas dari dokumen SOP')},canonicalReference(sopRef));}catch(e){op.report(e);}};
 const blockers=!sop?['Buka atau catat versi SOP terlebih dahulu.']:[...(approval?['Keputusan persetujuan sudah tercatat untuk versi ini.']:[]),...(sop.validation_status!=='needs_validation'?['Status awal invalid tidak dapat disetujui.']:[]),...(sop.lower_limit===null&&sop.upper_limit===null?['Versi ini tidak memuat batas dari dokumen sumber.']:[]),...(sop.actor_principal_id===me?['Penulis versi tidak dapat menyetujui versinya sendiri.']:[])];
 const approve=()=>{if(blockers.length)return;void op.send('approve_sop',{expected_revision:1,validation_evidence:evidence},sopId,sopId);};
 const versions=sop?op.opened.sop.filter(s=>s.sop_ref===sop.sop_ref).sort((a,b)=>Number(a.version)-Number(b.version)):[];
 return <section aria-labelledby="ccp-sop-h" className="mt-5 border-t border-fx-line pt-4"><h3 id="ccp-sop-h" className="text-[16px] font-semibold">SOP berversi — {STAGE_LABEL[stage]}</h3>
  <p className="my-2 text-[14px] text-fx-ink3">Batas hanya dari dokumen SOP sumber yang Anda rujuk; FWI tidak menyediakan ambang. Status awal versi berbeda dari keputusan persetujuan.</p>
  <Opener op={op} kind="sop" label="versi SOP"/>
  <fieldset disabled={op.locked||!write} className="mt-3 min-w-0 space-y-3"><legend className="font-semibold">Catat versi SOP baru</legend>
   <div className="grid gap-3 sm:grid-cols-3"><Field label="Referensi SOP" value={sopRef} onChange={setSopRef}/><Field label="Versi SOP (berikutnya)" value={version} onChange={setVersion}/><Field label="Dokumen sumber SOP" value={sourceRef} onChange={setSourceRef}/><Field label="Layanan SOP" value={service} onChange={setService}/><Field label="Satuan asli SOP" value={unit} onChange={setUnit}/><Select label="Status awal versi" value={status} onChange={setStatus}><option value="needs_validation">needs_validation — menunggu keputusan</option><option value="invalid">invalid — tidak dapat disetujui</option></Select><Field label="Berlaku mulai (YYYY-MM-DD)" value={from} onChange={setFrom}/><Field label="Berlaku sampai (opsional)" value={until} onChange={setUntil}/><Field label="Batas bawah dari dokumen SOP (kosong = tidak dicantumkan)" value={lower} onChange={setLower}/><Field label="Batas atas dari dokumen SOP (kosong = tidak dicantumkan)" value={upper} onChange={setUpper}/></div>
   <Button disabled={op.blocked} onClick={create}>Catat versi SOP</Button></fieldset>
  {sop&&<article className="mt-4 min-w-0 rounded border border-fx-line p-3 break-words" aria-label={'Versi SOP '+String(sop.sop_ref)+' v'+String(sop.version)}>
   <h4 className="font-semibold">{String(sop.sop_ref)} · versi {String(sop.version)} · {STAGE_LABEL[sop.stage as Stage]}</h4>
   <Facts rows={[['ID versi',<span className="break-all">{sopId}</span>],['Status awal versi',String(sop.validation_status)+' (status saat dicatat, bukan keputusan)'],['Keputusan persetujuan',approval?'Persetujuan tercatat':'Belum ada keputusan persetujuan'],['Batas bawah',limit(sop.lower_limit,sop.original_unit)],['Batas atas',limit(sop.upper_limit,sop.original_unit)],['Layanan · satuan',String(sop.service_ref)+' · '+String(sop.original_unit)],['Periode berlaku',String(sop.effective_from)+' s.d. '+(sop.effective_until===null?'tanpa tanggal akhir':String(sop.effective_until))],['Sumber',String(sop.source_ref)],['Penulis versi',<Actor who={sop.actor_principal_id} recorded={sop.recorded_at}/>],['Provenance',String(sop.provenance)]]}/>
   <h5 className="mt-3 font-semibold">Histori keputusan</h5>
   <ol className="space-y-2 py-2 text-[14px]"><li className="border-b border-fx-line py-2">Versi dicatat · status awal {String(sop.validation_status)} · <Actor who={sop.actor_principal_id} recorded={sop.recorded_at}/></li>{approval&&<li className="border-b border-fx-line py-2">Persetujuan tercatat · bukti {String(approval.detail)} · <Actor who={approval.actor_principal_id} at={approval.occurred_at} recorded={approval.recorded_at}/> · provenance {String(approval.provenance)}</li>}</ol>
   {versions.length>1&&<details><summary>Versi {String(sop.sop_ref)} yang dibuka sesi ini ({versions.length})</summary><ol className="py-2 text-[14px]">{versions.map(v=><li key={String(v.sop_version_id)} className="break-all border-b border-fx-line py-1">v{String(v.version)} · {String(v.validation_status)} · {v.approval?'persetujuan tercatat':'belum ada keputusan'} · dicatat {String(v.recorded_at)}</li>)}</ol><p className="text-[13px]">Hanya versi yang dibuka dengan GET; server tidak menyediakan daftar versi.</p></details>}
   <fieldset disabled={op.locked||!write||!!blockers.length} className="mt-3 min-w-0 space-y-3"><legend className="font-semibold">Keputusan persetujuan (aktor lain berwenang)</legend>
    <Field label="Bukti validasi SOP" value={evidence} onChange={setEvidence}/>
    <Button disabled={op.blocked} onClick={approve}>Catat persetujuan versi</Button></fieldset>
   {!!blockers.length&&<ul className="mt-2 list-disc pl-5 text-[14px]">{blockers.map(b=><li key={b}>{b}</li>)}</ul>}
   <Notice tone="warn" className="mt-3">Persetujuan memerlukan grant CCP eksplisit di server yang tidak terlihat di klien. Penolakan HTTP 403 menutup sesi sesuai kebijakan autentikasi yang berlaku. Persetujuan bukan label pangan atau rilis.</Notice>
  </article>}
 </section>;
}
function ObservationSection({op,stage,me,write,operationDate}:{op:Records;stage:Stage;me:string;write:boolean;operationDate:string}){
 const d=op.useDraft;
 const [ref,setRef]=d('obs.ref'),[date,setDate]=d('obs.date',operationDate),[service,setService]=d('obs.service'),[value,setValue]=d('obs.value'),[unit,setUnit]=d('obs.unit'),[at,setAt]=d('obs.at'),[instrument,setInstrument]=d('obs.instrument'),[calibration,setCalibration]=d('obs.calibration'),[calibratedAt,setCalibratedAt]=d('obs.calibratedAt'),[validUntil,setValidUntil]=d('obs.validUntil'),[lot,setLot]=d('obs.lot'),[batch,setBatch]=d('obs.batch'),[dispatch,setDispatch]=d('obs.dispatch'),[sopVersion,setSopVersion]=d('obs.sop');
 const [detail,setDetail]=d('follow.detail'),[occurred,setOccurred]=d('follow.at'),[deviationParent,setDeviationParent]=d('follow.deviation'),[correctionParent,setCorrectionParent]=d('follow.correction');
 const o=op.current.observation,oid=recordId('observation',o),history=o?rows(o.history):[];
 const record=()=>{try{for(const [v,label] of [[ref,'Referensi observasi'],[service,'Layanan observasi'],[unit,'Satuan asli observasi']])if(!v.trim())throw new InputError(label+': wajib diisi; satuan tidak diisi otomatis.');const day=calendarDate(date,'Tanggal operasi observasi');const observed=instant(at,'Waktu observasi');if(observed.slice(0,10)!==day)throw new InputError('Waktu observasi: tanggal lokal pada offset asli harus sama dengan tanggal operasi.');
  void op.send('observation',{observation_ref:ref,operation_date:day,service_ref:service,stage,value:signedDecimal(value,'Suhu terukur'),original_unit:unit,observed_at:observed,instrument_ref:optionalRef(instrument),calibration_ref:optionalRef(calibration),calibrated_at:optionalInstant(calibratedAt,'Waktu kalibrasi'),calibration_valid_until:optionalInstant(validUntil,'Kalibrasi berlaku sampai'),lot_id:optionalId(lot,'ID lot'),batch_id:optionalId(batch,'ID batch'),dispatch_id:optionalId(dispatch,'ID dispatch'),sop_version_id:optionalId(sopVersion,'ID versi SOP')},canonicalReference(ref));}catch(e){op.report(e);}};
 const follow=(action:'deviation'|'correction'|'verification',parent:string|null)=>{try{if(!o)return;if(!detail.trim())throw new InputError('Uraian tindak lanjut: wajib diisi.');void op.send(action,{expected_revision:o.revision,parent_entry_id:parent,detail,occurred_at:instant(occurred,'Waktu tindak lanjut')},oid,oid);}catch(e){op.report(e);}};
 const deviations=history.filter(e=>e.kind==='deviation'),corrections=history.filter(e=>e.kind==='correction');
 const parentCorrection=corrections.find(e=>e.entry_id===correctionParent),selfVerify=!!o&&(o.actor_principal_id===me||parentCorrection?.actor_principal_id===me);
 const outside=o?.assessment_status==='outside_validated_limits',followLocked=op.locked||!write||!outside;
 return <section aria-labelledby="ccp-obs-h" className="mt-5 border-t border-fx-line pt-4"><h3 id="ccp-obs-h" className="text-[16px] font-semibold">Observasi suhu — {STAGE_LABEL[stage]}</h3>
  <p className="my-2 text-[14px] text-fx-ink3">Petugas adalah akun sesi yang mencatat (ditetapkan server). Lot, batch dan dispatch hanya dirujuk bila memang terkait; tidak ada mutasi stok, waste atau biaya.</p>
  <Opener op={op} kind="observation" label="observasi"/>
  <fieldset disabled={op.locked||!write} className="mt-3 min-w-0 space-y-3"><legend className="font-semibold">Catat observasi</legend>
   <div className="grid gap-3 sm:grid-cols-3"><Field label="Referensi observasi" value={ref} onChange={setRef}/><Field label="Tanggal operasi observasi" value={date} onChange={setDate}/><Field label="Layanan observasi" value={service} onChange={setService}/><Field label="Suhu terukur (kosong = missing)" value={value} onChange={setValue}/><Field label="Satuan asli observasi" value={unit} onChange={setUnit}/><Field label="Waktu observasi dengan offset" value={at} onChange={setAt}/><Field label="Alat ukur (opsional)" value={instrument} onChange={setInstrument}/><Field label="Referensi kalibrasi (opsional)" value={calibration} onChange={setCalibration}/><Field label="Waktu kalibrasi (opsional)" value={calibratedAt} onChange={setCalibratedAt}/><Field label="Kalibrasi berlaku sampai (opsional)" value={validUntil} onChange={setValidUntil}/><Field label="ID lot terkait (opsional)" value={lot} onChange={setLot}/><Field label="ID batch terkait (opsional)" value={batch} onChange={setBatch}/><Field label="ID dispatch terkait (opsional)" value={dispatch} onChange={setDispatch}/><Field label="ID versi SOP dirujuk (opsional)" value={sopVersion} onChange={setSopVersion}/></div>
   <div className="flex flex-wrap gap-2">{op.current.sop&&<Button onClick={()=>setSopVersion(recordId('sop',op.current.sop))}>Rujuk versi SOP yang dibuka</Button>}<Button disabled={op.blocked} onClick={record}>Catat observasi suhu</Button></div>
   <p className="text-[13px]">Satuan harus sama persis dengan satuan SOP yang dirujuk; tidak ada konversi. Metadata kalibrasi bukan validasi kalibrasi.</p></fieldset>
  {o&&<article className="mt-4 min-w-0 rounded border border-fx-line p-3 break-words" aria-label={'Observasi '+String(o.observation_ref)}>
   <h4 className="font-semibold">{String(o.observation_ref)} · {STAGE_LABEL[o.stage as Stage]} · revisi {String(o.revision)}</h4>
   <Facts rows={[['ID observasi',<span className="break-all">{oid}</span>],['Suhu',o.value===null?'Tidak tercatat (missing), bukan 0':String(o.value)+' '+String(o.original_unit)],['Waktu observasi',String(o.observed_at)+' (offset asli '+String(o.observed_offset)+')'],['Penilaian server',<><code>{String(o.assessment_status)}</code> — {ASSESSMENT[String(o.assessment_status)]}</>],['Alat ukur',text(o.instrument_ref)],['Kalibrasi',text(o.calibration_ref)+' · '+text(o.calibrated_at)+' s.d. '+text(o.calibration_valid_until)],['Lot · batch · dispatch',<span className="break-all">{text(o.lot_id)} · {text(o.batch_id)} · {text(o.dispatch_id)}</span>],['Versi SOP',<span className="break-all">{text(o.sop_version_id)}</span>],['Petugas pencatat',<Actor who={o.actor_principal_id} recorded={o.recorded_at}/>],['Provenance',String(o.provenance)]]}/>
   <h5 className="mt-3 font-semibold">Deviasi → koreksi → verifikasi ({history.length})</h5>
   {!history.length?<p className="py-2 text-[14px]">Belum ada tindak lanjut tercatat.</p>:<ol className="space-y-2 py-2 text-[14px]">{history.map(e=><li key={String(e.entry_id)} className="break-words border-b border-fx-line py-2"><strong>{KIND[String(e.kind)]}</strong> · revisi {String(e.revision)}{e.parent_entry_id?<> · induk <span className="break-all">{String(e.parent_entry_id)}</span></>:null}<br/>{String(e.detail)}<br/><Actor who={e.actor_principal_id} at={e.occurred_at} recorded={e.recorded_at}/> · provenance {String(e.provenance)}</li>)}</ol>}
   {!outside&&<p className="text-[14px]">Tindak lanjut hanya untuk observasi <code>outside_validated_limits</code> dengan SOP yang disetujui; observasi lain tidak ditafsirkan ulang.</p>}
   <fieldset disabled={followLocked} className="mt-3 min-w-0 space-y-3"><legend className="font-semibold">Tindak lanjut (revisi diharapkan {String(o.revision)})</legend>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Uraian tindak lanjut" value={detail} onChange={setDetail}/><Field label="Waktu tindak lanjut dengan offset" value={occurred} onChange={setOccurred}/>
     <Select label="Deviasi induk untuk koreksi" value={deviationParent} onChange={setDeviationParent}><option value="">Pilih deviasi</option>{deviations.map(e=><option key={String(e.entry_id)} value={String(e.entry_id)}>Revisi {String(e.revision)} · {String(e.detail)}</option>)}</Select>
     <Select label="Koreksi induk untuk verifikasi" value={correctionParent} onChange={setCorrectionParent}><option value="">Pilih koreksi</option>{corrections.map(e=><option key={String(e.entry_id)} value={String(e.entry_id)}>Revisi {String(e.revision)} · {String(e.detail)}</option>)}</Select></div>
    <div className="flex flex-wrap gap-2"><Button disabled={op.blocked} onClick={()=>follow('deviation',null)}>Catat deviasi</Button><Button disabled={op.blocked||!deviationParent} onClick={()=>follow('correction',deviationParent)}>Catat koreksi</Button><Button disabled={op.blocked||!correctionParent||selfVerify} onClick={()=>follow('verification',correctionParent)}>Catat verifikasi</Button></div>
    {selfVerify&&<p className="text-[14px]">Verifikasi harus oleh petugas selain pencatat observasi dan pencatat koreksi.</p>}
   </fieldset>
  </article>}
 </section>;
}
