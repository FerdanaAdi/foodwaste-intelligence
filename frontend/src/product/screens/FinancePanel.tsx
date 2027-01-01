import {useSyncExternalStore,type ReactNode} from 'react';
import {authSnapshot,subscribeAuth,permits} from '@/backend/auth';
import {FINANCE_CATEGORIES,FINANCE_TARGETS,InputError,instant,quantity,reference as canonicalReference,row,rows,signedDecimal,text,uuid,type Row} from '@/backend/operations';
import {Button,Facts,Notice,Section} from '../ui/primitives';
import {Field,inputClass} from './ProcurementPanel';
import {Actor,Opener,RecordControls,recordId,useRecords,type Records} from './RecordControls';
type Category=typeof FINANCE_CATEGORIES[number];
const CATEGORY:Record<Category,string>={ACTUAL:'Aktual',ESTIMATE:'Estimasi',BUDGET:'Anggaran',COMMITMENT:'Komitmen',PAYMENT:'Pembayaran'};
const TARGET:Record<string,string>={order_line:'Line pesanan',receipt_line:'Line penerimaan',lot:'Lot penerimaan',input:'Input produksi'};
const KIND:Record<string,string>={nominal:'Nominal',binding:'Ikatan sumber',review:'Tinjauan'};
/** Exact server text plus currency code. Missing is never shown as zero; no grouping or arithmetic. */
export const nominal=(amount:unknown,currency:unknown)=>amount===null||amount===undefined?'Nominal belum tersedia (missing) — bukan Rp0':String(amount)+' '+String(currency);
function Select({label,value,onChange,children}:{label:string;value:string;onChange:(v:string)=>void;children:ReactNode}){return <label className="block min-w-0 text-[14px]">{label}<select aria-label={label} className={inputClass} value={value} onChange={e=>onChange(e.target.value)}>{children}</select></label>;}
const target=(type:string,id:string)=>{if(!(FINANCE_TARGETS as readonly string[]).includes(type))throw new InputError('Jenis target ikatan: pilih line pesanan, line penerimaan, lot atau input produksi.');return {target_type:type,target_id:uuid(id,'ID target ikatan')};};
export default function FinancePanel({operationDate}:{operationDate:string}){const a=useSyncExternalStore(subscribeAuth,authSnapshot);if(a.phase!=='ready'||!permits('costref.read'))return <Notice>Fakta biaya memerlukan sesi dan izin baca referensi biaya.</Notice>;return <FinanceEditor key={a.generation+':'+a.site+':'+a.session!.auth_context_id} operationDate={operationDate}/>;}
function FinanceEditor({operationDate}:{operationDate:string}){
 const op=useRecords('finance',operationDate),write=permits('costref.create'),me=authSnapshot().session!.principal_id;
 const facts=op.opened.fact;
 return <Section id="biaya" title="Fakta biaya sumber" description="Lima kategori dicatat terpisah. Tidak ada total lintas kategori, valuasi, jurnal, alokasi, biaya per porsi atau biaya waste.">
  <Notice className="mb-3">Nominal adalah teks desimal persis dari dokumen sumber. Kosong berarti missing, bukan Rp0. Revisi memilih nominal terkini; revisi lama tidak dijumlahkan. Akses keuangan memerlukan grant eksplisit di server; penolakan HTTP 403 menutup sesi sesuai kebijakan yang berlaku.</Notice>
  <RecordControls op={op} label="biaya"/>
  <Opener op={op} kind="fact" label="fakta biaya"/>
  <CreateFact op={op} write={write}/>
  <ActOnFact op={op} write={write} me={me}/>
  <div className="mt-5 space-y-4">{FINANCE_CATEGORIES.map(c=>{const list=facts.filter(f=>f.category===c);return <section key={c} aria-labelledby={'biaya-'+c} className="min-w-0 border-t border-fx-line pt-3">
   <h3 id={'biaya-'+c} className="text-[16px] font-semibold">{CATEGORY[c]} <code className="text-[13px]">{c}</code></h3>
   {!list.length?<p className="py-2 text-[14px] text-fx-ink3">Belum ada fakta {c} dibuka pada sesi ini; bukan Rp0.</p>:<div className="grid gap-3 lg:grid-cols-2">{list.map(f=><FactCard key={String(f.fact_id)} fact={f}/>)}</div>}
  </section>;})}</div>
 </Section>;
}
function CreateFact({op,write}:{op:Records;write:boolean}){
 const d=op.useDraft;
 const [ref,setRef]=d('create.ref'),[origin,setOrigin]=d('create.origin'),[category,setCategory]=d('create.category'),[doc,setDoc]=d('create.doc'),[line,setLine]=d('create.line'),[currency,setCurrency]=d('create.currency'),[amount,setAmount]=d('create.amount'),[qty,setQty]=d('create.qty'),[unit,setUnit]=d('create.unit'),[basis,setBasis]=d('create.basis'),[at,setAt]=d('create.at'),[type,setType]=d('create.type'),[targetId,setTargetId]=d('create.target');
 const run=()=>{try{for(const [v,label] of [[ref,'Referensi fakta'],[origin,'Asal biaya'],[doc,'Dokumen sumber'],[line,'Line dokumen sumber']])if(!v.trim())throw new InputError(label+': wajib diisi.');
  if(!(FINANCE_CATEGORIES as readonly string[]).includes(category))throw new InputError('Kategori: pilih satu dari lima kategori; tidak ada kategori bawaan.');
  if(!/^[A-Z]{3}$/.test(currency))throw new InputError('Mata uang: tulis kode tiga huruf kapital persis, mis. IDR; tidak diisi otomatis.');
  void op.send('create',{fact_ref:ref,cost_origin_ref:origin,category,source_document_ref:doc,source_line_ref:line,currency,amount:signedDecimal(amount,'Nominal sumber'),quantity:quantity(qty,'Kuantitas sumber'),original_unit:unit.trim()?unit:null,mass_basis:basis.trim()?basis:null,occurred_at:instant(at,'Waktu dokumen sumber'),bindings:type||targetId.trim()?[target(type,targetId)]:[]},canonicalReference(ref));}catch(e){op.report(e);}};
 return <fieldset disabled={op.locked||!write} className="mt-4 min-w-0 space-y-3"><legend className="font-semibold">Catat fakta biaya baru</legend>
  <div className="grid gap-3 sm:grid-cols-3"><Field label="Referensi fakta" value={ref} onChange={setRef}/><Field label="Asal biaya" value={origin} onChange={setOrigin}/><Select label="Kategori fakta" value={category} onChange={setCategory}><option value="">Pilih kategori</option>{FINANCE_CATEGORIES.map(c=><option key={c} value={c}>{c} — {CATEGORY[c]}</option>)}</Select><Field label="Dokumen sumber" value={doc} onChange={setDoc}/><Field label="Line dokumen sumber" value={line} onChange={setLine}/><Field label="Mata uang (kode ISO)" value={currency} onChange={setCurrency}/><Field label="Nominal sumber (kosong = missing)" value={amount} onChange={setAmount}/><Field label="Kuantitas sumber (kosong = missing)" value={qty} onChange={setQty}/><Field label="Satuan asli sumber (opsional)" value={unit} onChange={setUnit}/><Field label="Basis massa sumber (opsional)" value={basis} onChange={setBasis}/><Field label="Waktu dokumen sumber dengan offset" value={at} onChange={setAt}/></div>
  <div className="grid gap-3 sm:grid-cols-2"><Select label="Ikatan awal: jenis target (opsional)" value={type} onChange={setType}><option value="">Tanpa ikatan awal</option>{FINANCE_TARGETS.map(t=><option key={t} value={t}>{TARGET[t]}</option>)}</Select><Field label="Ikatan awal: ID target" value={targetId} onChange={setTargetId}/></div>
  <Button disabled={op.blocked} onClick={run}>Catat fakta biaya</Button>
 </fieldset>;
}
function ActOnFact({op,write,me}:{op:Records;write:boolean;me:string}){
 const f=op.current.fact,fid=recordId('fact',f);
 const d=op.useDraft;
 const [amount,setAmount]=d('act.amount'),[qty,setQty]=d('act.qty'),[at,setAt]=d('act.at'),[reason,setReason]=d('act.reason'),[type,setType]=d('act.type'),[targetId,setTargetId]=d('act.target');
 if(!f)return <p className="mt-4 text-[14px]">Buka atau catat fakta biaya untuk merevisi nominal, menambah ikatan sumber atau mencatat tinjauan.</p>;
 const authors=new Set([String(f.actor_principal_id),...rows(f.history).filter(e=>e.kind!=='review').map(e=>String(e.actor_principal_id))]),selfReview=authors.has(me);
 const need=()=>{if(!reason.trim())throw new InputError('Alasan: wajib diisi.');};
 const revise=()=>{try{need();void op.send('revise',{expected_revision:f.revision,reason,amount:signedDecimal(amount,'Nominal revisi'),quantity:quantity(qty,'Kuantitas revisi'),occurred_at:instant(at,'Waktu revisi sumber')},fid,fid);}catch(e){op.report(e);}};
 const bind=()=>{try{need();void op.send('bind',{expected_revision:f.revision,reason,bindings:[target(type,targetId)]},fid,fid);}catch(e){op.report(e);}};
 const review=()=>{try{need();if(selfReview)return;void op.send('review',{expected_revision:f.revision,reason},fid,fid);}catch(e){op.report(e);}};
 return <fieldset disabled={op.locked||!write} className="mt-4 min-w-0 space-y-3" aria-describedby="biaya-aktif"><legend className="font-semibold">Tindakan pada fakta {String(f.fact_ref)} (revisi diharapkan {String(f.revision)})</legend>
  <p id="biaya-aktif" className="break-all text-[14px]">{String(f.category)} · {nominal(f.amount,f.currency)} · ID {fid}</p>
  <div className="grid gap-3 sm:grid-cols-3"><Field label="Nominal revisi (kosong = missing)" value={amount} onChange={setAmount}/><Field label="Kuantitas revisi (kosong = missing)" value={qty} onChange={setQty}/><Field label="Waktu revisi sumber dengan offset" value={at} onChange={setAt}/><Field label="Alasan perubahan/tinjauan" value={reason} onChange={setReason}/><Select label="Jenis target ikatan" value={type} onChange={setType}><option value="">Pilih jenis target</option>{FINANCE_TARGETS.map(t=><option key={t} value={t}>{TARGET[t]}</option>)}</Select><Field label="ID target ikatan" value={targetId} onChange={setTargetId}/></div>
  <div className="flex flex-wrap gap-2"><Button disabled={op.blocked} onClick={revise}>Catat revisi nominal</Button><Button disabled={op.blocked} onClick={bind}>Tambah ikatan sumber</Button><Button disabled={op.blocked||selfReview} onClick={review}>Catat tinjauan terpisah</Button></div>
  {selfReview&&<p className="text-[14px]">Tinjauan harus oleh akun selain pencatat fakta dan revisinya.</p>}
  <p className="text-[13px]">Revisi nominal mencatat nominal dan kuantitas sumber bersama: kolom kosong tercatat missing pada revisi itu, tidak disalin dari revisi sebelumnya.</p>
  <p className="text-[13px]">Revisi nominal menggantikan nilai terkini tanpa penjumlahan. Ikatan tidak menduplikasi nominal dan tidak memotong stok. Tinjauan bukan persetujuan atau posting akuntansi.</p>
 </fieldset>;
}
function Chain({binding:b}:{binding:Row}){
 const c=row(b.context),steps=([['Line pesanan',c.order_line_id],['Line penerimaan',c.receipt_line_id],['Lot penerimaan',c.lot_id],['Input produksi',c.io_id]] as const).filter(([,v])=>v!==undefined&&v!==null);
 return <li className="min-w-0 border-b border-fx-line py-2"><p>{TARGET[String(b.target_type)]} <span className="break-all">{String(b.target_id)}</span></p>
  <ol aria-label={'Rantai sumber '+String(b.target_id)} className="mt-1 flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-[13px]">{steps.map(([label,v],i)=><li key={label} className="min-w-0 break-all">{i>0&&<span aria-hidden="true">→ </span>}{label} {String(v)}</li>)}</ol>
  <p className="text-[13px] text-fx-ink3">Satuan asli: line {text(c.original_unit)} · penerimaan {text(c.receipt_unit)} · lot {text(c.lot_unit)} {text(c.lot_mass_basis)}; tidak dikonversi.</p></li>;
}
function FactCard({fact:f}:{fact:Row}){
 const history=rows(f.history),bindings=rows(f.bindings);
 return <article className="min-w-0 rounded border border-fx-line p-3 break-words" aria-label={'Fakta '+String(f.fact_ref)}>
  <h4 className="font-semibold">{String(f.fact_ref)} · <code>{String(f.category)}</code></h4>
  <Facts rows={[['Nominal terkini',nominal(f.amount,f.currency)],['Dari revisi nominal',String(f.current_nominal_revision)+' (revisi fakta '+String(f.revision)+')'],['Kuantitas sumber',f.quantity===null?'Belum tersedia (missing)':String(f.quantity)+' '+text(f.original_unit)],['Basis massa',text(f.mass_basis)],['Dokumen · line',String(f.source_document_ref)+' · '+String(f.source_line_ref)],['Asal biaya',String(f.cost_origin_ref)],['Waktu sumber',String(f.occurred_at)+' (offset asli '+String(f.occurred_offset)+')'],['Tinjauan',f.review_status==='review_recorded'?'Tinjauan tercatat (bukan persetujuan/posting)':'Belum ditinjau'],['Pencatat',<Actor who={f.actor_principal_id} recorded={f.recorded_at}/>],['ID fakta',<span className="break-all">{String(f.fact_id)}</span>]]}/>
  <h5 className="mt-3 font-semibold">Ikatan dokumen/order-line → receipt-lot → input ({bindings.length})</h5>
  {!bindings.length?<p className="py-1 text-[14px]">Belum ada ikatan sumber.</p>:<ul>{bindings.map(b=><Chain key={String(b.binding_id)} binding={b}/>)}</ul>}
  <details className="mt-2"><summary>Histori revisi ({history.length}) — tidak dijumlahkan</summary><ol className="space-y-2 py-2 text-[14px]">{history.map(e=><li key={String(e.entry_id)} className="break-words border-b border-fx-line py-2">Revisi {String(e.revision)} · {KIND[String(e.kind)]}{e.kind==='nominal'?' · '+nominal(e.amount,f.currency)+' · kuantitas '+text(e.quantity):''}{e.reviewed_revision!==null&&e.reviewed_revision!==undefined?' · meninjau revisi '+String(e.reviewed_revision):''}<br/>{String(e.reason)}<br/><Actor who={e.actor_principal_id} at={e.occurred_at} offset={e.occurred_offset} recorded={e.recorded_at}/></li>)}</ol></details>
 </article>;
}
