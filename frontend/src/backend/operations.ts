/** Existing procurement/execution APIs. Decimal quantities stay strings; UNKNOWN never replays. */
import {authSnapshot,subscribeAuth,assertCurrent,protectedJson,readIntents} from './auth';
import {isUUID} from './contract';
import {p1PostOnce,SYNTHETIC_ORG_ID} from './p1';
export type Row=Record<string,unknown>;
export type Snapshot=Row&{organization_id:string;site_id:string;operation_date:string;revision:number;provenance:string};
export type Module='procurement'|'execution'|'ccp'|'finance';
export type RecordModule='ccp'|'finance';
export type RecordKind='sop'|'observation'|'fact';
export type Attempt={module:Module;action:string;subject:string;lookupSubject?:string;path:string;date:string;reference:string;identity:string;id?:string;intentId?:string};
const roots={procurement:'/p1/v0.1/procurement/orders',execution:'/p1/v0.1/executions',ccp:'/p1/v0.1/ccp',finance:'/p2/v0.1/finance'};
export function requireValue(v:unknown):asserts v{if(!v)throw new Error('Respons atau identitas operasi tidak sesuai konteks.');}
/** Operator input problem, named by field; distinct from an untrusted server response mismatch. */
export class InputError extends Error{}
function check(ok:unknown,label:string|undefined,hint:string){if(ok)return;if(label)throw new InputError(label+': '+hint);requireValue(ok);}
export function row(v:unknown):Row{requireValue(v&&typeof v==='object'&&!Array.isArray(v));return v as Row;}
export function rows(v:unknown):Row[]{requireValue(Array.isArray(v));return v.map(row);}
export const text=(v:unknown)=>v===null||v===undefined?'Belum tersedia (missing)':String(v);
export function quantity(v:string,label?:string):string|null{if(!v.trim())return null;check(/^\+?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v),label,'gunakan angka desimal tidak negatif tanpa spasi, mis. 2.5; kosong berarti missing.');return v;}
/** Signed exact decimal text (temperature, nominal). Empty means missing, never zero. */
export function signedDecimal(v:string,label?:string):string|null{if(!v.trim())return null;check(/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v),label,'gunakan angka desimal bertanda tanpa spasi/pemisah ribuan, mis. -2.5 atau 125000.50; kosong berarti missing.');return v;}
export function portions(v:string,label?:string):number|null{if(!v.trim())return null;check(/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)<=2147483647,label,'gunakan bilangan bulat 0 atau lebih; kosong berarti missing.');return Number(v);}
export function uuid(v:unknown,label?:string):string{check(typeof v==='string'&&isUUID(v),label,'gunakan UUID tersimpan yang lengkap.');return (v as string).toLowerCase();}
const ISO_INSTANT=/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
/** Exact ISO-8601 instant with explicit offset; the original text (and offset) is sent unchanged. */
export function instant(v:string,label:string):string{const m=ISO_INSTANT.exec(v);const valid=!!m&&Number(m[2])>=1&&Number(m[2])<=12&&Number(m[3])>=1&&new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))).getUTCDate()===Number(m[3])&&Number.isFinite(Date.parse(v));check(valid,label,'gunakan format ISO 8601 dengan offset eksplisit, mis. 2026-12-03T07:30:00+08:00.');return v;}
export function calendarDate(v:string,label:string):string{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v);check(!!m&&Number(m[2])>=1&&Number(m[2])<=12&&Number(m[3])>=1&&new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))).getUTCDate()===Number(m[3]),label,'gunakan tanggal YYYY-MM-DD yang valid.');return v;}
// Pydantic/Rust strip_whitespace uses Unicode White_Space; preserve case, interior spaces and FEFF.
export function reference(v:unknown,max=120):string{requireValue(typeof v==='string');const normalized=v.replace(/^\p{White_Space}+|\p{White_Space}+$/gu,'');requireValue([...normalized].length>0&&[...normalized].length<=max);return normalized;}
const referenceFields=new Set(['business_operation_ref','order_ref','supplier_ref','source_status','line_ref','item_code','original_unit','mass_basis','recipient_ref',
 'sop_ref','service_ref','observation_ref','instrument_ref','fact_ref','cost_origin_ref','source_line_ref']);
// Backend Source fields (max 1000) use the same Unicode White_Space trim as references.
const sourceFields=new Set(['provenance','source_ref','validation_evidence','calibration_ref','detail','source_document_ref','reason']);
const uuidFields=new Set(['batch_id','plan_id','lot_id','line_id','leftover_event_id','dispatch_id','sop_version_id','parent_entry_id','target_id']);
function payload(value:unknown,key=''):unknown{if(value===null)return null;if(sourceFields.has(key))return reference(value,1000);if(referenceFields.has(key))return reference(value);if(uuidFields.has(key))return uuid(value);if(Array.isArray(value))return value.map(v=>payload(v));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,payload(v,k)]));return value;}
const actions={procurement:['create','add_line','line','finalize','cancel','receive'],execution:['create','inputs','portions','dispatch','observe','finalize'],
 ccp:['sop','approve_sop','observation','deviation','correction','verification'],finance:['create','revise','bind','review']};
export const isRecordModule=(m:Module):m is RecordModule=>m==='ccp'||m==='finance';
/** Record creates are identified by their business ref; follow-ups by the stored entity UUID. */
export const isRecordCreate=(m:RecordModule,a:string)=>m==='ccp'?a==='sop'||a==='observation':a==='create';
export const recordKind=(m:RecordModule,a:string):RecordKind=>m==='finance'?'fact':a==='sop'||a==='approve_sop'?'sop':'observation';
const recordSuffix:Record<string,string>={approve_sop:'approval',deviation:'deviations',correction:'corrections',verification:'verifications',revise:'revisions',bind:'bindings',review:'reviews'};
export function commandPath(m:Module,a:string,id?:string,subject=''){
 requireValue(actions[m].includes(a));
 if(isRecordModule(m)){requireValue(subject==='');const base=roots[m]+(m==='finance'?'/facts':recordKind(m,a)==='sop'?'/sops':'/observations');if(isRecordCreate(m,a)){requireValue(!id);return base;}return base+'/'+uuid(id)+'/'+recordSuffix[a];}
 if(a==='create'){requireValue(!id);return roots[m];}id=uuid(id);
 if(m==='procurement')return roots[m]+'/'+id+(a==='line'?'/lines/'+uuid(subject):a==='add_line'?'/lines':a==='receive'?'/receipts':'/'+a);
 return roots[m]+'/'+id+(a==='observe'||a==='finalize'?'/dispatches/'+uuid(subject)+(a==='observe'?'/observations':'/finalize'):a==='dispatch'?'/dispatches':'/'+a);
}
function validateAttempt(raw:Attempt):Attempt{
 requireValue(raw&&Object.hasOwn(actions,raw.module));requireValue(actions[raw.module].includes(raw.action));
 const byReference=raw.module==='procurement'||isRecordModule(raw.module)&&isRecordCreate(raw.module,raw.action);
 const a={...raw,identity:byReference?reference(raw.identity):uuid(raw.identity),reference:reference(raw.reference),...(raw.id?{id:uuid(raw.id)}:{}),...(raw.intentId?{intentId:uuid(raw.intentId)}:{})};
 if(isRecordModule(a.module)&&!isRecordCreate(a.module,a.action))requireValue(a.identity===a.id);
 if(a.module==='procurement'&&a.action==='line'||a.module==='execution'&&['observe','finalize'].includes(a.action))a.subject=uuid(a.subject);
 else if(a.module==='procurement'&&['add_line','receive'].includes(a.action))a.subject=reference(a.subject);
 else requireValue(a.subject==='');
 if(a.lookupSubject!==undefined)a.lookupSubject=reference(a.lookupSubject);
 const canonicalPath=a.path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,v=>v.toLowerCase());
 requireValue(canonicalPath===commandPath(a.module,a.action,a.id,a.subject)&&/^\d{4}-\d{2}-\d{2}$/.test(a.date));return a;
}
const key=()=>{const c=authSnapshot();assertCurrent(c);return 'fwi-operation-pending:'+c.session!.principal_id+':'+c.site;};
// Snapshot is module-specific: Snapshot for procurement/execution, parsed record for CCP/finance.
type Resolution={attempt:Attempt;snapshot:Row};
type Journal={pending:Attempt|null;busy:boolean;invalid:boolean;resolution:Resolution|null};
const unavailable:Journal={pending:null,busy:false,invalid:true,resolution:null};
let journalScope='',journalRaw:string|null=null,journal:Journal=unavailable;
const journalListeners=new Set<()=>void>();
// sessionStorage persists metadata only. This scoped observable is the sole mounted-editor state.
export function operationJournal():Journal{
 const c=authSnapshot();try{assertCurrent(c);const scope=key()+':'+c.generation+':'+c.session!.auth_context_id,raw=sessionStorage.getItem(key());
  if(scope!==journalScope||raw!==journalRaw){const sameScope=scope===journalScope;journalScope=scope;journalRaw=raw;try{journal={pending:raw?validateAttempt(JSON.parse(raw)):null,busy:sameScope&&journal.busy,invalid:false,resolution:sameScope?journal.resolution:null};}catch{journal={pending:null,busy:false,invalid:true,resolution:null};}}
  return journal;
 }catch{journalScope='';journalRaw=null;journal=unavailable;return unavailable;}
}
export function subscribeOperations(listener:()=>void){journalListeners.add(listener);const stop=subscribeAuth(listener);return()=>{journalListeners.delete(listener);stop();};}
function publishJournal(patch:Partial<Journal>={}){journal={...operationJournal(),...patch};for(const listener of journalListeners)listener();}
export function pendingOperation():Attempt|null{const j=operationJournal();requireValue(!j.invalid);return j.pending;}

export function parseSnapshot(m:Module,v:unknown,site:string,date:string,id?:string):Snapshot{
 const s=row(v),pk=m==='procurement'?'order_id':'execution_id';uuid(s[pk]);requireValue(s.site_id===site&&s.organization_id===SYNTHETIC_ORG_ID&&s.operation_date===date&&(!id||s[pk]===uuid(id))&&Number.isSafeInteger(s.revision)&&Number(s.revision)>0&&typeof s.provenance==='string');
 if(m==='procurement'){
  requireValue(['draft','finalized','cancelled'].includes(String(s.status))&&typeof s.order_ref==='string');
  for(const l of rows(s.lines)){uuid(l.line_id);requireValue(typeof l.original_unit==='string');for(const f of ['ordered_quantity','received_quantity','remaining_quantity','variance_quantity'])requireValue(l[f]===null||typeof l[f]==='string'&&/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(l[f] as string));rows(l.allocations);rows(l.receipts);for(const lot of rows(l.lots)){uuid(lot.lot_id);requireValue(typeof lot.quantity==='string');}}
 }else{
  uuid(s.batch_id);uuid(s.plan_id);for(const i of rows(s.inputs)){uuid(i.io_id);uuid(i.movement_id);uuid(i.lot_id);requireValue(typeof i.quantity==='string'&&typeof i.original_unit==='string'&&typeof i.mass_basis==='string');}for(const r of rows(s.recipients))requireValue(typeof r.recipient_ref==='string');
  for(const f of ['actual_portions','served_portions','dispatched_portions'])requireValue(s[f]===null||Number.isSafeInteger(s[f])&&Number(s[f])>=0);
  for(const d of rows(s.dispatches)){uuid(d.dispatch_id);requireValue(['open','finalized'].includes(String(d.status))&&typeof d.recipient_ref==='string'&&Number.isSafeInteger(d.dispatch_revision)&&Number(d.dispatch_revision)>=0);for(const f of ['served_portions','dispatched_portions','original_served_portions'])requireValue(d[f]===null||Number.isSafeInteger(d[f])&&Number(d[f])>=0);rows(d.observations);requireValue(Array.isArray(d.leftover_event_ids)&&d.leftover_event_ids.every(isUUID));}
  requireValue(s.waste_mass===null&&s.reportable_mass===null);
 }
 return s as Snapshot;
}
export async function readOperation(m:Module,id:string,date:string){const c=authSnapshot();assertCurrent(c);id=uuid(id);const q=new URLSearchParams({site_id:c.site,operation_date:date});const {response,value}=await protectedJson(roots[m]+'/'+id+'?'+q);assertCurrent(c);requireValue(response.ok);return parseSnapshot(m,value,c.site,date,id);}
export const CCP_STAGES=['receiving','storage','preparation','cooking','holding','distribution','consumption'] as const;
export const CCP_ASSESSMENTS=['needs_validation','missing','within_validated_limits','outside_validated_limits'] as const;
export const FINANCE_CATEGORIES=['ACTUAL','ESTIMATE','BUDGET','COMMITMENT','PAYMENT'] as const;
export const FINANCE_TARGETS=['order_line','receipt_line','lot','input'] as const;
const signedText=(v:unknown)=>v===null||typeof v==='string'&&/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v);
const unsignedText=(v:unknown)=>v===null||typeof v==='string'&&/^\+?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v);
const isId=(v:unknown)=>typeof v==='string'&&isUUID(v);
const optionalUUID=(v:unknown)=>v===null||isId(v);
const instantText=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const revisionOf=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=1;
function entry(e:Row){requireValue(isId(e.actor_principal_id)&&instantText(e.recorded_at)&&typeof e.provenance==='string');}
/** Site/org-scoped CCP or finance entity. Numbers stay strings; computed totals/valuations are rejected. */
export function parseRecord(kind:RecordKind,v:unknown,site:string,id?:string):Row{
 const s=row(v),pk=kind==='sop'?'sop_version_id':kind==='observation'?'observation_id':'fact_id';uuid(s[pk]);
 requireValue(s.site_id===site&&s.organization_id===SYNTHETIC_ORG_ID&&(!id||s[pk]===uuid(id)));entry(s);
 if(kind==='sop'){
  requireValue(typeof s.sop_ref==='string'&&revisionOf(s.version)&&(CCP_STAGES as readonly unknown[]).includes(s.stage)&&['needs_validation','invalid'].includes(String(s.validation_status))&&signedText(s.lower_limit)&&signedText(s.upper_limit)&&typeof s.original_unit==='string'&&typeof s.service_ref==='string'&&typeof s.source_ref==='string'&&typeof s.effective_from==='string'&&(s.effective_until===null||typeof s.effective_until==='string'));
  if(s.approval!==undefined&&s.approval!==null){const e=row(s.approval);entry(e);requireValue(e.kind==='sop_approval'&&e.sop_version_id===s.sop_version_id&&typeof e.detail==='string');}
 }else if(kind==='observation'){
  requireValue(typeof s.observation_ref==='string'&&(CCP_STAGES as readonly unknown[]).includes(s.stage)&&signedText(s.value)&&typeof s.original_unit==='string'&&instantText(s.observed_at)&&typeof s.observed_offset==='string'&&(CCP_ASSESSMENTS as readonly unknown[]).includes(s.assessment_status)&&revisionOf(s.revision)&&['lot_id','batch_id','dispatch_id','sop_version_id'].every(f=>optionalUUID(s[f])));
  for(const e of rows(s.history)){entry(e);requireValue(['deviation','correction','verification'].includes(String(e.kind))&&e.observation_id===s.observation_id&&revisionOf(e.revision)&&optionalUUID(e.parent_entry_id)&&instantText(e.occurred_at));}
 }else{
  requireValue((FINANCE_CATEGORIES as readonly unknown[]).includes(s.category)&&typeof s.fact_ref==='string'&&typeof s.cost_origin_ref==='string'&&signedText(s.amount)&&unsignedText(s.quantity)&&typeof s.currency==='string'&&/^[A-Z]{3}$/.test(s.currency)&&revisionOf(s.revision)&&revisionOf(s.current_nominal_revision)&&['review_recorded','not_reviewed'].includes(String(s.review_status)));
  for(const e of rows(s.history)){entry(e);requireValue(['nominal','binding','review'].includes(String(e.kind))&&e.fact_id===s.fact_id&&revisionOf(e.revision)&&signedText(e.amount)&&unsignedText(e.quantity));}
  for(const b of rows(s.bindings)){requireValue((FINANCE_TARGETS as readonly unknown[]).includes(b.target_type)&&isId(b.target_id)&&b.fact_id===s.fact_id);row(b.context);}
  for(const forbidden of ['total','total_amount','valuation','journal','cost_per_portion','waste_cost'])requireValue(!(forbidden in s));
 }
 return s;
}
const recordPath=(kind:RecordKind,id:string)=>kind==='fact'?roots.finance+'/facts/'+uuid(id):roots.ccp+(kind==='sop'?'/sops/':'/observations/')+uuid(id);
export async function readRecord(kind:RecordKind,id:string){const c=authSnapshot();assertCurrent(c);const q=new URLSearchParams({site_id:c.site});const {response,value}=await protectedJson(recordPath(kind,id)+'?'+q);assertCurrent(c);if(response.status===404)throw new Error('Catatan tidak ditemukan pada site aktif (HTTP 404); bukan bukti kegagalan write.');requireValue(response.ok);return parseRecord(kind,value,c.site,id);}
export type RecordReceipt={operationId:string;entityId:string;deduplicated:boolean};
/** Commit result identity only; the latest entity state always comes from a fresh GET. */
export function parseRecordResult(a:Attempt,raw:unknown,site:string):RecordReceipt{
 requireValue(isRecordModule(a.module));const op=row(raw);uuid(op.operation_id);requireValue(typeof op.deduplicated==='boolean');let entityId:string,identity:string;
 if(a.module==='finance'){const f=parseRecord('fact',op.fact,site);entityId=String(f.fact_id);identity=a.action==='create'?String(f.fact_ref):entityId;}
 else {const r=row(op.record);
  if(a.action==='sop'){requireValue(r.site_id===site&&isId(r.sop_version_id));entityId=String(r.sop_version_id);identity=String(r.sop_ref);}
  else if(a.action==='observation'){const o=parseRecord('observation',r,site);entityId=String(o.observation_id);identity=String(o.observation_ref);}
  else {requireValue(r.kind===(a.action==='approve_sop'?'sop_approval':a.action));const target=a.action==='approve_sop'?r.sop_version_id:r.observation_id;requireValue(isId(target));entityId=String(target);identity=entityId;}}
 requireValue(identity===a.identity&&(isRecordCreate(a.module,a.action)||entityId===a.id));
 return {operationId:String(op.operation_id),entityId,deduplicated:op.deduplicated};
}
const writePermission:Record<Module,string>={procurement:'receipt.create',execution:'batch.create',ccp:'service.create',finance:'costref.create'};
/** Called after both journals are cleared for a definitive no-commit outcome; status 403 means auth closes. */
export type DefinitiveRejection=(status:number|undefined)=>void;
async function journaledWrite<T>(a:Attempt,data:Row,parse:(raw:unknown,site:string)=>T,onDefinitive?:DefinitiveRejection){const c=authSnapshot();assertCurrent(c);Object.assign(a,validateAttempt(a));const dataBody=payload(data) as Row;requireValue(!pendingOperation()&&!operationJournal().busy);const k=key();sessionStorage.setItem(k,JSON.stringify(a));publishJournal({busy:true});
 // CCP/finance schemas forbid extra fields; only procurement/execution carry the operation day in every command.
 const body=isRecordModule(a.module)?{...dataBody,organization_id:SYNTHETIC_ORG_ID,site_id:c.site,business_operation_ref:a.reference}:{...dataBody,organization_id:SYNTHETIC_ORG_ID,site_id:c.site,operation_date:a.date,business_operation_ref:a.reference};
 try{
 // k is bound to the original principal/site, so a definitive rejection clears exactly this attempt even if auth closes.
 const result=await p1PostOnce(a.path,writePermission[a.module],body,raw=>parse(raw,c.site),null,[200,201],intentId=>{a.intentId=intentId;sessionStorage.setItem(k,JSON.stringify(a));publishJournal();},
  status=>{sessionStorage.removeItem(k);try{publishJournal({busy:false});}catch{/* Closed scope: next read re-derives from storage. */}onDefinitive?.(status);});
 assertCurrent(c);if(result.kind!=='unknown')sessionStorage.removeItem(k);publishJournal();return result;
 }finally{try{assertCurrent(c);publishJournal({busy:false});}catch{/* Old sessions cannot publish into a new scope. */}}
}
export async function writeOperation(a:Attempt,data:Row){requireValue(!isRecordModule(a.module));return journaledWrite(a,data,(raw,site)=>{const op=row(raw);uuid(op.operation_id);requireValue(typeof op.deduplicated==='boolean');const snapshot=parseSnapshot(a.module,op[a.module==='procurement'?'order':'execution'],site,a.date,a.id);requireValue(snapshot[a.module==='procurement'?'order_ref':'batch_id']===a.identity);return {snapshot,deduplicated:op.deduplicated};});}
export async function writeRecord(a:Attempt,data:Row,onDefinitive?:DefinitiveRejection){requireValue(isRecordModule(a.module));return journaledWrite(a,data,(raw,site)=>parseRecordResult(a,raw,site),onDefinitive);}
export async function recoverOperation(a:Attempt):Promise<Row>{const c=authSnapshot();assertCurrent(c);a=validateAttempt(a);requireValue(JSON.stringify(pendingOperation())===JSON.stringify(a));if(!a.intentId)throw new Error('UNKNOWN: intent belum diketahui; jangan kirim ulang.');requireValue(!operationJournal().busy);publishJournal({busy:true});
 try{
 const intents=await readIntents();assertCurrent(c);const intent=intents.find(i=>i.intent_id===a.intentId&&i.site_id===c.site&&i.kind==='p1'&&i.state==='committed');requireValue(intent?.result_id);
 if(isRecordModule(a.module)){
  // Lookup proves this actor's committed intent only; its result is historical. Latest state comes from entity GET.
  const q=new URLSearchParams({site_id:c.site,business_operation_ref:a.reference,intent_id:a.intentId});
  const {response,value}=await protectedJson(roots[a.module]+'/lookup?'+q);assertCurrent(c);requireValue(response.ok);const receipt=row(value);requireValue(receipt.intent_id===a.intentId&&receipt.operation_id===intent.result_id);
  const committed=parseRecordResult(a,receipt.historical_result,c.site);requireValue(committed.operationId===receipt.operation_id);
  const s=await readRecord(recordKind(a.module,a.action),committed.entityId);assertCurrent(c);
  sessionStorage.removeItem('fwi-p1-pending:'+c.session!.principal_id+':'+c.site+':'+a.path);sessionStorage.removeItem(key());publishJournal({resolution:{attempt:a,snapshot:s}});return s;
 }
 // Existing journals used path UUID as subject. Resolve its immutable line_ref with an authorized GET only.
 let lookupSubject=a.subject;
 if(a.module==='procurement'&&a.action==='line'){
  if(a.lookupSubject!==undefined)lookupSubject=a.lookupSubject;
  else {requireValue(a.id);const current=await readOperation('procurement',a.id,a.date);assertCurrent(c);const line=rows(current.lines).find(l=>l.line_id===a.subject);requireValue(line);lookupSubject=reference(line.line_ref);}
 }
 const q=new URLSearchParams(a.module==='procurement'?{site_id:c.site,order_ref:a.identity,business_operation_ref:a.reference,intent_id:a.intentId,action:a.action,subject_ref:lookupSubject}:{site_id:c.site,batch_id:a.identity,business_operation_ref:a.reference,intent_id:a.intentId});
 const {response,value}=await protectedJson(roots[a.module]+'/lookup?'+q);assertCurrent(c);requireValue(response.ok);const receipt=row(value);requireValue(receipt.intent_id===a.intentId&&receipt.operation_id===intent.result_id);if(a.module==='procurement')requireValue(receipt.action===a.action&&receipt.subject_ref===lookupSubject&&receipt.business_operation_ref===a.reference);
 const s=parseSnapshot(a.module,receipt[a.module==='procurement'?'order':'execution'],c.site,a.date,a.id);requireValue(s[a.module==='procurement'?'order_ref':'batch_id']===a.identity);
 sessionStorage.removeItem('fwi-p1-pending:'+c.session!.principal_id+':'+c.site+':'+a.path);sessionStorage.removeItem(key());publishJournal({resolution:{attempt:a,snapshot:s}});return s;
 }finally{try{assertCurrent(c);publishJournal({busy:false});}catch{/* Preserve the new session's journal. */}}
}
