/** Existing procurement/execution APIs. Decimal quantities stay strings; UNKNOWN never replays. */
import {authSnapshot,subscribeAuth,assertCurrent,protectedJson,readIntents} from './auth';
import {isUUID} from './contract';
import {p1PostOnce,SYNTHETIC_ORG_ID} from './p1';
export type Row=Record<string,unknown>;
export type Snapshot=Row&{organization_id:string;site_id:string;operation_date:string;revision:number;provenance:string};
export type Module='procurement'|'execution';
export type Attempt={module:Module;action:string;subject:string;lookupSubject?:string;path:string;date:string;reference:string;identity:string;id?:string;intentId?:string};
const roots={procurement:'/p1/v0.1/procurement/orders',execution:'/p1/v0.1/executions'};
export function requireValue(v:unknown):asserts v{if(!v)throw new Error('Respons atau identitas operasi tidak sesuai konteks.');}
export function row(v:unknown):Row{requireValue(v&&typeof v==='object'&&!Array.isArray(v));return v as Row;}
export function rows(v:unknown):Row[]{requireValue(Array.isArray(v));return v.map(row);}
export const text=(v:unknown)=>v===null||v===undefined?'Belum tersedia (missing)':String(v);
export function quantity(v:string):string|null{if(!v.trim())return null;requireValue(/^\+?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v));return v;}
export function portions(v:string):number|null{if(!v.trim())return null;requireValue(/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)<=2147483647);return Number(v);}
export function uuid(v:unknown):string{requireValue(typeof v==='string'&&isUUID(v));return v.toLowerCase();}
// Pydantic/Rust strip_whitespace uses Unicode White_Space; preserve case, interior spaces and FEFF.
export function reference(v:unknown,max=120):string{requireValue(typeof v==='string');const normalized=v.replace(/^\p{White_Space}+|\p{White_Space}+$/gu,'');requireValue([...normalized].length>0&&[...normalized].length<=max);return normalized;}
const referenceFields=new Set(['business_operation_ref','order_ref','supplier_ref','source_status','line_ref','item_code','original_unit','mass_basis','recipient_ref']);
const uuidFields=new Set(['batch_id','plan_id','lot_id','line_id','leftover_event_id']);
function payload(value:unknown,key=''):unknown{if(value===null)return null;if(key==='provenance')return reference(value,1000);if(referenceFields.has(key))return reference(value);if(uuidFields.has(key))return uuid(value);if(Array.isArray(value))return value.map(v=>payload(v));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,payload(v,k)]));return value;}
const actions={procurement:['create','add_line','line','finalize','cancel','receive'],execution:['create','inputs','portions','dispatch','observe','finalize']};
export function commandPath(m:Module,a:string,id?:string,subject=''){
 requireValue(actions[m].includes(a));if(a==='create'){requireValue(!id);return roots[m];}id=uuid(id);
 if(m==='procurement')return roots[m]+'/'+id+(a==='line'?'/lines/'+uuid(subject):a==='add_line'?'/lines':a==='receive'?'/receipts':'/'+a);
 return roots[m]+'/'+id+(a==='observe'||a==='finalize'?'/dispatches/'+uuid(subject)+(a==='observe'?'/observations':'/finalize'):a==='dispatch'?'/dispatches':'/'+a);
}
function validateAttempt(raw:Attempt):Attempt{
 requireValue(raw.module==='procurement'||raw.module==='execution');requireValue(actions[raw.module].includes(raw.action));
 const a={...raw,identity:raw.module==='procurement'?reference(raw.identity):uuid(raw.identity),reference:reference(raw.reference),...(raw.id?{id:uuid(raw.id)}:{}),...(raw.intentId?{intentId:uuid(raw.intentId)}:{})};
 if(a.module==='procurement'&&a.action==='line'||a.module==='execution'&&['observe','finalize'].includes(a.action))a.subject=uuid(a.subject);
 else if(a.module==='procurement'&&['add_line','receive'].includes(a.action))a.subject=reference(a.subject);
 else requireValue(a.subject==='');
 if(a.lookupSubject!==undefined)a.lookupSubject=reference(a.lookupSubject);
 const canonicalPath=a.path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,v=>v.toLowerCase());
 requireValue(canonicalPath===commandPath(a.module,a.action,a.id,a.subject)&&/^\d{4}-\d{2}-\d{2}$/.test(a.date));return a;
}
const key=()=>{const c=authSnapshot();assertCurrent(c);return 'fwi-operation-pending:'+c.session!.principal_id+':'+c.site;};
type Resolution={attempt:Attempt;snapshot:Snapshot};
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
export async function writeOperation(a:Attempt,data:Row){const c=authSnapshot();assertCurrent(c);Object.assign(a,validateAttempt(a));const dataBody=payload(data) as Row;requireValue(!pendingOperation()&&!operationJournal().busy);const k=key();sessionStorage.setItem(k,JSON.stringify(a));publishJournal({busy:true});
 try{
 const result=await p1PostOnce(a.path,a.module==='procurement'?'receipt.create':'batch.create',{...dataBody,organization_id:SYNTHETIC_ORG_ID,site_id:c.site,operation_date:a.date,business_operation_ref:a.reference},raw=>{const op=row(raw);uuid(op.operation_id);requireValue(typeof op.deduplicated==='boolean');const snapshot=parseSnapshot(a.module,op[a.module==='procurement'?'order':'execution'],c.site,a.date,a.id);requireValue(snapshot[a.module==='procurement'?'order_ref':'batch_id']===a.identity);return {snapshot,deduplicated:op.deduplicated};},null,[200,201],intentId=>{a.intentId=intentId;sessionStorage.setItem(k,JSON.stringify(a));publishJournal();});
 assertCurrent(c);if(result.kind!=='unknown')sessionStorage.removeItem(k);publishJournal();return result;
 }finally{try{assertCurrent(c);publishJournal({busy:false});}catch{/* Old sessions cannot publish into a new scope. */}}
}
export async function recoverOperation(a:Attempt){const c=authSnapshot();assertCurrent(c);a=validateAttempt(a);requireValue(JSON.stringify(pendingOperation())===JSON.stringify(a));if(!a.intentId)throw new Error('UNKNOWN: intent belum diketahui; jangan kirim ulang.');requireValue(!operationJournal().busy);publishJournal({busy:true});
 try{
 const intents=await readIntents();assertCurrent(c);const intent=intents.find(i=>i.intent_id===a.intentId&&i.site_id===c.site&&i.kind==='p1'&&i.state==='committed');requireValue(intent?.result_id);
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
