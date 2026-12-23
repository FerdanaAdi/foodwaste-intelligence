/** Existing API, explicit intents and GET reconciliation; never POST replay. */
import { authSnapshot, assertCurrent, protectedJson, readIntents } from './auth';
import { isUUID } from './contract';
import { p1PostOnce, SYNTHETIC_ORG_ID, type WriteResult } from './p1';
export type Allocation = {allocation_id:string;recipient_ref:string;allocated_portions:number|null;provenance:string;recorded_at:string};
export type ServicePlan = {plan_id:string;organization_id:string;site_id:string;operation_date:string;service_ref:string;menu_id:string;
 total_portions:number|null;allocated_portions:number|null;missing_allocations:number;status:'draft'|'finalized';revision:number;
 provenance:string;recorded_at:string;finalized_at:string|null;allocations:Allocation[]};
export type PlanOperation = {operation_id:string;deduplicated:boolean;plan:ServicePlan};
export type PlanIdentity = {service_ref:string;menu_id:string;business_operation_ref:string};
export type Menu = {menu_id:string;organization_id:string;site_id:string;menu_code:string;name:string;recorded_at:string};
export type PlanAttempt = {identity?:PlanIdentity;intentId?:string;path:string;planId?:string;date:string;context:ReturnType<typeof authSnapshot>};
export type PlanWrite = WriteResult<PlanOperation> & {attempt:PlanAttempt};
const uuid=(v:unknown):v is string=>typeof v==='string'&&isUUID(v);
const validCount=(v:unknown):v is number|null=>v===null||typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function requireValue(v:unknown):asserts v {if(!v)throw new Error('Respons rencana tidak valid atau berbeda konteks.');}
function object(v:unknown):Record<string,unknown>{requireValue(v&&typeof v==='object'&&!Array.isArray(v));return v as Record<string,unknown>;}
function text(v:unknown):v is string{return typeof v==='string'&&v.trim().length>0;}
function stamp(v:unknown):v is string{return text(v)&&Number.isFinite(Date.parse(v))&&/(Z|[+-]\d{2}:\d{2})$/.test(v);}
export function parseServicePlan(raw:unknown,site:string,date:string,id?:string):ServicePlan {
 const p=object(raw);requireValue(uuid(p.plan_id)&&uuid(p.organization_id)&&uuid(p.menu_id)&&p.site_id===site&&p.operation_date===date&&(!id||p.plan_id===id));
 requireValue(text(p.service_ref)&&text(p.provenance)&&stamp(p.recorded_at)&&Number.isSafeInteger(p.revision)&&Number(p.revision)>0);
 requireValue(['draft','finalized'].includes(String(p.status))&&validCount(p.total_portions)&&validCount(p.allocated_portions)&&Array.isArray(p.allocations));
 const ids=new Set<string>(),recipients=new Set<string>();
 for(const rawRow of p.allocations){const row=object(rawRow);requireValue(uuid(row.allocation_id)&&text(row.recipient_ref)&&text(row.provenance)&&stamp(row.recorded_at)&&validCount(row.allocated_portions));
  requireValue(!ids.has(row.allocation_id)&&!recipients.has(row.recipient_ref));ids.add(row.allocation_id);recipients.add(row.recipient_ref);}
 const rows=p.allocations as Allocation[],missing=rows.filter(a=>a.allocated_portions===null).length;
 const sum=rows.length&&!missing?rows.reduce((a,b)=>a+b.allocated_portions!,0):null;
 requireValue(p.missing_allocations===missing&&p.allocated_portions===sum&&Number.isSafeInteger(sum??0));
 const known=rows.filter(a=>a.allocated_portions!==null).reduce((n,a)=>n+a.allocated_portions!,0);
 requireValue(p.total_portions===null||known<=Number(p.total_portions));
 if(p.status==='finalized')requireValue(stamp(p.finalized_at)&&p.total_portions!==null&&sum===p.total_portions&&rows.length>0&&!missing);
 else requireValue(p.finalized_at===null);
 return p as unknown as ServicePlan;
}
export async function readServicePlan(id:string,date:string,signal?:AbortSignal):Promise<ServicePlan>{
 requireValue(isUUID(id)&&/^\d{4}-\d{2}-\d{2}$/.test(date));const context=authSnapshot();assertCurrent(context);
 const {response,value}=await protectedJson('/p1/v0.1/service-plans/'+id+'?site_id='+encodeURIComponent(context.site)+'&operation_date='+date,{},signal);
 assertCurrent(context);if(!response.ok)throw new Error('Rencana tidak dapat dibaca (HTTP '+response.status+'). Periksa site, tanggal dan izin.');
 return parseServicePlan(value,context.site,date,id);
}
const pendingKey=(context:ReturnType<typeof authSnapshot>)=>'fwi-service-plan-attempt:'+context.session!.principal_id+':'+context.site;
function persistAttempt(attempt:PlanAttempt){
 assertCurrent(attempt.context);
 // Only non-authorizing operation references, never context/session/CSRF or the draft payload.
 sessionStorage.setItem(pendingKey(attempt.context),JSON.stringify({intentId:attempt.intentId,path:attempt.path,planId:attempt.planId,date:attempt.date,identity:attempt.identity}));
}
export function loadPlanAttempt():PlanAttempt|null{
 const context=authSnapshot();assertCurrent(context);const raw=sessionStorage.getItem(pendingKey(context));if(!raw)return null;
 const record=object(JSON.parse(raw));
 requireValue(typeof record.path==='string'&&typeof record.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(record.date));
 requireValue(record.intentId===undefined||uuid(record.intentId));
 requireValue(record.planId===undefined||uuid(record.planId));
 requireValue(record.planId?['total','allocations','finalize'].some(a=>record.path==='/p1/v0.1/service-plans/'+record.planId+'/'+a):record.path==='/p1/v0.1/service-plans');
 if(record.identity!==undefined){const identity=object(record.identity);requireValue(text(identity.service_ref)&&uuid(identity.menu_id)&&text(identity.business_operation_ref));}
 return {identity:record.identity as PlanIdentity|undefined,path:record.path,date:record.date,planId:record.planId as string|undefined,intentId:record.intentId as string|undefined,context};
}
function clearAttempt(attempt:PlanAttempt){
 assertCurrent(attempt.context);const stored=loadPlanAttempt();
 requireValue(stored&&stored.path===attempt.path&&stored.intentId===attempt.intentId&&stored.date===attempt.date);
 sessionStorage.removeItem(pendingKey(attempt.context));
}
export async function writeServicePlan(action:'create'|'total'|'allocations'|'finalize',date:string,data:Record<string,unknown>,plan?:ServicePlan):Promise<PlanWrite>{
 const context=authSnapshot(),path='/p1/v0.1/service-plans'+(plan?'/'+plan.plan_id+'/'+action:'');
 const stored=loadPlanAttempt();if(stored)return {kind:'unknown',message:'Masih ada operasi UNKNOWN; rekonsiliasi GET sebelum write berikutnya.',attempt:stored};
 const attempt:PlanAttempt={path,date,planId:plan?.plan_id,context};
 if(action==='create'&&text(data.service_ref)&&uuid(data.menu_id)&&text(data.business_operation_ref))
  attempt.identity={service_ref:data.service_ref,menu_id:data.menu_id,business_operation_ref:data.business_operation_ref};
 try{persistAttempt(attempt);}catch{return {kind:'unknown',message:'Metadata pengaman tidak dapat disimpan; POST tidak dikirim.',attempt};}
 const result=await p1PostOnce(path,'service.create',{...data,organization_id:SYNTHETIC_ORG_ID,site_id:context.site,operation_date:date,...(plan?{expected_revision:plan.revision}:{})},
  raw=>{const op=object(raw);requireValue(uuid(op.operation_id)&&typeof op.deduplicated==='boolean');
   return {operation_id:op.operation_id,deduplicated:op.deduplicated,plan:parseServicePlan(op.plan,context.site,date,plan?.plan_id)};},
  null,[200,201],id=>{attempt.intentId=id;persistAttempt(attempt);});
 if(result.kind!=='unknown')clearAttempt(attempt);
 return {...result,attempt};
}
export async function reconcileServicePlan(attempt:PlanAttempt):Promise<{message:string;plan?:ServicePlan;confirmed:boolean}>{
 assertCurrent(attempt.context);
 if(!attempt.intentId)return {confirmed:false,message:'ID intent belum diketahui. Hasil UNKNOWN tetap terkunci; jangan kirim ulang.'};
 const intents=await readIntents();assertCurrent(attempt.context);
 const intent=intents.find(i=>i.intent_id===attempt.intentId&&i.site_id===attempt.context.site&&i.kind==='p1');
 if(!intent||intent.state!=='committed'||!intent.result_id)return {confirmed:false,message:'Commit belum terkonfirmasi oleh intent server. Jangan kirim ulang.'};
 let plan:ServicePlan;
 if(attempt.planId)plan=await readServicePlan(attempt.planId,attempt.date);
 else {
  if(!attempt.identity)return {confirmed:false,message:'Identitas bisnis belum tersedia. UNKNOWN tetap terkunci; jangan kirim ulang.'};
  const identity=attempt.identity,query=new URLSearchParams({site_id:attempt.context.site,operation_date:attempt.date,...identity,intent_id:attempt.intentId});
  const {response,value}=await protectedJson('/p1/v0.1/service-plans/lookup?'+query);
  assertCurrent(attempt.context);
  if(!response.ok)return {confirmed:false,message:'Bukti identitas bisnis belum terkonfirmasi (HTTP '+response.status+'). UNKNOWN tetap terkunci; jangan kirim ulang.'};
  const receipt=object(value);
  requireValue(receipt.intent_id===attempt.intentId&&receipt.operation_id===intent.result_id&&receipt.business_operation_ref===identity.business_operation_ref);
  plan=parseServicePlan(receipt.plan,attempt.context.site,attempt.date);
  requireValue(plan.organization_id===SYNTHETIC_ORG_ID&&plan.menu_id===identity.menu_id&&plan.service_ref===identity.service_ref);
 }
 assertCurrent(attempt.context);
 clearAttempt(attempt);
 sessionStorage.removeItem('fwi-p1-pending:'+attempt.context.session!.principal_id+':'+attempt.context.site+':'+attempt.path);
 return {confirmed:true,plan,message:'Commit intent terkonfirmasi. Snapshot terbaru dibaca dengan GET; tidak ada POST ulang.'};
}

export async function readServiceMenus(signal?:AbortSignal):Promise<Menu[]>{
 const context=authSnapshot();assertCurrent(context);
 const {response,value}=await protectedJson('/p1/v0.1/menus?site_id='+encodeURIComponent(context.site),{},signal);
 assertCurrent(context);requireValue(response.ok&&Array.isArray(value));const ids=new Set<string>();
 return value.map(raw=>{const m=object(raw);
  requireValue(uuid(m.menu_id)&&m.organization_id===SYNTHETIC_ORG_ID&&m.site_id===context.site&&text(m.menu_code)&&text(m.name)&&stamp(m.recorded_at)&&!ids.has(m.menu_id));
  ids.add(m.menu_id);return m as unknown as Menu;
 });
}
