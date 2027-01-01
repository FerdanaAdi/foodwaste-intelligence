import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {authResponse,prepareSession,sessionA} from './backend-auth-fixture';
import {invalidateAuth} from '@/backend/auth';
import {parseServicePlan,writeServicePlan,reconcileServicePlan,type ServicePlan} from '@/backend/service-plans';
import ServicePlanPanel from '@/product/screens/ServicePlanPanel';
const P='11111111-aaaa-4111-8111-111111111111',M='33333333-3333-4333-8333-333333333333',O='44444444-4444-4444-8444-444444444444',A='55555555-5555-4555-8555-555555555555';
const DAY='2026-12-03',TIME='2026-12-03T01:00:00Z',BASE='/p1/v0.1/service-plans';
const owner={...sessionA,sites:[{...sessionA.sites[0],permissions:['service.read','service.create','menu.read']}]};
function initial():ServicePlan{return {plan_id:P,organization_id:'11111111-1111-4111-8111-111111111111',site_id:owner.sites[0].site_id,operation_date:DAY,service_ref:'lunch',menu_id:M,total_portions:10,allocated_portions:null,missing_allocations:0,status:'draft',revision:1,provenance:'Synthetic initial',recorded_at:TIME,finalized_at:null,allocations:[]};}
function setup(intercept?:(path:string,body:Record<string,unknown>,state:ServicePlan)=>Promise<Response|undefined>|Response|undefined){
 let plan=initial(),lastIntent='',committed=false;let receipt:unknown;
 const f=vi.fn(async(path:string,options?:RequestInit)=>{
  const body=options?.body?JSON.parse(String(options.body)):{};
  if(path==='/auth/session')return authResponse(owner,200,owner);
  if(path==='/auth/intents'){
   if(options?.method==='POST'){lastIntent=crypto.randomUUID();committed=false;return authResponse({intent_id:lastIntent,state:'registered'},201,owner);}
   return authResponse(lastIntent?[{intent_id:lastIntent,site_id:owner.sites[0].site_id,kind:'p1',event_id:null,result_id:committed?O:null,state:committed?'committed':'registered',registered_at:TIME}]:[],200,owner);
  }
  const custom=await intercept?.(path,body,plan);if(custom)return custom;
  if(path.startsWith('/p1/v0.1/menus?'))return authResponse([{menu_id:M,organization_id:plan.organization_id,site_id:plan.site_id,menu_code:'SYN-MENU',name:'Synthetic menu',recorded_at:TIME}],200,owner);
  if(path.startsWith(BASE+'/lookup?'))return authResponse({intent_id:lastIntent,operation_id:O,business_operation_ref:new URLSearchParams(path.split('?')[1]).get('business_operation_ref'),plan},200,owner);
  if(options?.method==='POST'){
   if(path===BASE&&receipt)return authResponse({...receipt as object,deduplicated:true},200,owner);
   if(path===BASE){plan={...initial(),service_ref:body.service_ref,menu_id:body.menu_id,total_portions:body.total_portions,provenance:body.provenance};}
   if(path.endsWith('/total'))plan={...plan,total_portions:body.total_portions,revision:plan.revision+1};
   if(path.endsWith('/allocations')){plan={...plan,revision:plan.revision+1,allocations:[{allocation_id:A,recipient_ref:body.recipient_ref,allocated_portions:body.allocated_portions,provenance:body.provenance,recorded_at:TIME}]};}
   plan.missing_allocations=plan.allocations.filter(x=>x.allocated_portions===null).length;
   plan.allocated_portions=plan.allocations.length&&!plan.missing_allocations?plan.allocations.reduce((s,a)=>s+a.allocated_portions!,0):null;
   if(path.endsWith('/finalize'))plan={...plan,revision:plan.revision+1,status:'finalized',finalized_at:TIME};
   committed=true;const result={operation_id:O,deduplicated:false,plan:structuredClone(plan)};if(path===BASE)receipt=result;
   return authResponse(result,201,owner);
  }
  if(path.startsWith(BASE+'/'))return authResponse(plan,200,owner);
  return authResponse({detail:'unexpected'},404,owner);
 });
 vi.stubGlobal('fetch',f);return {f,get:()=>plan,set:(p:ServicePlan)=>{plan=p;},commit:()=>{committed=true;},posts:()=>f.mock.calls.filter(c=>c[1]?.method==='POST'&&c[0].startsWith(BASE))};
}
async function fillCommon(){fireEvent.change(screen.getByLabelText('Referensi operasi bisnis'),{target:{value:'SYN-source-1'}});fireEvent.change(screen.getByLabelText('Provenance operasi'),{target:{value:'Synthetic operator input'}});}
async function open(){fireEvent.change(screen.getByLabelText('ID rencana tersimpan'),{target:{value:P}});fireEvent.click(screen.getByRole('button',{name:'Buka snapshot rencana'}));await screen.findByText(/revisi 1/);}
beforeEach(async()=>{sessionStorage.clear();await prepareSession(owner);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();});
it('creates incomplete draft with explicit provenance and never copies public totals',async()=>{
 const api=setup();render(<ServicePlanPanel/>);await fillCommon();
 expect(screen.getByLabelText('Total porsi usulan')).toHaveValue('');
 fireEvent.change(screen.getByLabelText('Kode layanan'),{target:{value:'lunch'}});
 await screen.findByRole('option',{name:/SYN-MENU/});fireEvent.change(screen.getByLabelText('Menu tersimpan'),{target:{value:M}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan draft rencana'}));
 await screen.findByText(/Tersimpan di server/);
 expect(api.posts()).toHaveLength(1);expect(JSON.parse(String(api.posts()[0][1]?.body))).toMatchObject({site_id:owner.sites[0].site_id,total_portions:null,business_operation_ref:'SYN-source-1'});
 expect(screen.getByRole('button',{name:'Finalisasi rencana seimbang'})).toBeDisabled();
});
it.each(['','0','10'])('preserves missing versus zero and gates finalization for allocation %s',async value=>{
 const api=setup();render(<ServicePlanPanel/>);await open();await fillCommon();
 fireEvent.change(screen.getByLabelText('Referensi penerima eksternal'),{target:{value:'SYN-recipient'}});
 fireEvent.change(screen.getByLabelText('Alokasi porsi usulan'),{target:{value}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan alokasi penerima'}));
 await screen.findByText(/Tersimpan di server/);
 expect(api.get().allocations[0].allocated_portions).toBe(value===''?null:Number(value));
 const final=screen.getByRole('button',{name:'Finalisasi rencana seimbang'});
 if(value==='10'){expect(final).toBeEnabled();fireEvent.change(screen.getByLabelText('Referensi operasi bisnis'),{target:{value:'SYN-final'}});fireEvent.click(final);await screen.findByText(/· FINAL/);expect(final).toBeDisabled();}
 else expect(final).toBeDisabled();
});
it('keeps proposal on 409, fetches current revision and requires explicit acknowledgement',async()=>{
 let conflict=true;const api=setup((path,_body,plan)=>{if(path.endsWith('/allocations')&&conflict){conflict=false;plan.revision=2;return authResponse({detail:'revision'},409,owner);}});
 render(<ServicePlanPanel/>);await open();await fillCommon();
 fireEvent.change(screen.getByLabelText('Referensi penerima eksternal'),{target:{value:'SYN-recipient'}});
 fireEvent.change(screen.getByLabelText('Alokasi porsi usulan'),{target:{value:'7'}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan alokasi penerima'}));await screen.findByText(/Konflik revisi\/referensi/);
 expect(screen.getByLabelText('Alokasi porsi usulan')).toHaveValue('7');expect(api.posts()).toHaveLength(1);
 expect(screen.getByRole('button',{name:'Simpan alokasi penerima'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Buka snapshot rencana'}));
 await screen.findByText(/Snapshot rencana dibaca/);
 expect(screen.getByRole('button',{name:'Simpan alokasi penerima'})).toBeDisabled();
 expect(screen.getByLabelText('Alokasi porsi usulan')).toHaveValue('7');
 fireEvent.click(screen.getByRole('button',{name:'Saya sudah meninjau revisi terbaru'}));
 fireEvent.click(screen.getByRole('button',{name:'Simpan alokasi penerima'}));await screen.findByText(/Tersimpan di server/);
 expect(JSON.parse(String(api.posts()[1][1]?.body)).expected_revision).toBe(2);
});
it('reconciles committed UNKNOWN by exact intent and GET without another POST',async()=>{
 let lost=true;const api=setup((path,_body,plan)=>{if(path.endsWith('/allocations')&&lost){lost=false;plan.revision=2;api.commit();throw new TypeError('synthetic lost response');}return undefined;});
 render(<ServicePlanPanel/>);await open();await fillCommon();
 fireEvent.change(screen.getByLabelText('Referensi penerima eksternal'),{target:{value:'SYN-recipient'}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan alokasi penerima'}));await screen.findByText(/^UNKNOWN —/);
 expect(screen.getByRole('button',{name:'Simpan alokasi penerima'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Rekonsiliasi dengan GET saja'}));await screen.findByText(/Commit intent terkonfirmasi/);
 expect(api.posts()).toHaveLength(1);expect(screen.getByRole('button',{name:'Saya sudah meninjau revisi terbaru'})).toBeEnabled();
});
it('recovers create UNKNOWN by exact business identity with GET only after remount',async()=>{
 const api=setup(path=>{if(path===BASE){api.commit();throw new TypeError('synthetic lost create response');}return undefined;});
 const view=render(<ServicePlanPanel/>);await fillCommon();fireEvent.change(screen.getByLabelText('Kode layanan'),{target:{value:'lunch'}});await screen.findByRole('option',{name:/SYN-MENU/});fireEvent.change(screen.getByLabelText('Menu tersimpan'),{target:{value:M}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan draft rencana'}));await screen.findByText(/^UNKNOWN —/);
 view.unmount();render(<ServicePlanPanel/>);
 fireEvent.click(screen.getByRole('button',{name:'Rekonsiliasi dengan GET saja'}));await screen.findByText(/Commit intent terkonfirmasi/);
 expect(api.posts()).toHaveLength(1);expect(screen.getByText(/revisi 1/)).toBeVisible();
 const request=api.f.mock.calls.find(c=>c[0].includes('/lookup?'))![0];
 const query=new URLSearchParams(request.split('?')[1]);
 expect(query.get('service_ref')).toBe('lunch');expect(query.get('menu_id')).toBe(M);expect(query.get('business_operation_ref')).toBe('SYN-source-1');
});
it('accepts a 200 deduplicated receipt without treating it as UNKNOWN',async()=>{
 setup();const body={service_ref:'lunch',menu_id:M,total_portions:10,business_operation_ref:'same-ref',provenance:'Synthetic'};
 expect((await writeServicePlan('create',DAY,body)).kind).toBe('saved');
 const replay=await writeServicePlan('create',DAY,body);expect(replay.kind).toBe('saved');if(replay.kind==='saved')expect(replay.value.deduplicated).toBe(true);
});
it('rejects foreign scope and duplicate JOIN rows; empty allocations stay missing',()=>{
 const plan=initial();expect(parseServicePlan(plan,owner.sites[0].site_id,DAY).allocated_portions).toBeNull();
 expect(()=>parseServicePlan({...plan,site_id:crypto.randomUUID()},owner.sites[0].site_id,DAY)).toThrow();
 const row={allocation_id:A,recipient_ref:'SYN',allocated_portions:0,provenance:'Synthetic',recorded_at:TIME};
 expect(()=>parseServicePlan({...plan,allocations:[row,row],allocated_portions:0},owner.sites[0].site_id,DAY)).toThrow();
 expect(()=>parseServicePlan({...plan,allocations:[{...row,allocated_portions:20}],allocated_portions:20},owner.sites[0].site_id,DAY)).toThrow();
});
it('rejects negative/fractional proposals locally without POST',async()=>{
 const api=setup();render(<ServicePlanPanel/>);await open();await fillCommon();
 for(const value of ['-1','1.5']){fireEvent.change(screen.getByLabelText('Total porsi usulan'),{target:{value}});fireEvent.click(screen.getByRole('button',{name:'Simpan total porsi'}));await screen.findByText(/Porsi harus bilangan bulat/);}
 expect(api.posts()).toHaveLength(0);
});
it('late GET after logout cannot restore private plan details',async()=>{
 let release!:(response:Response)=>void;setup(path=>path.startsWith(BASE+'/')?new Promise<Response>(resolve=>{release=resolve;}):undefined);
 render(<ServicePlanPanel/>);fireEvent.change(screen.getByLabelText('ID rencana tersimpan'),{target:{value:P}});fireEvent.click(screen.getByRole('button',{name:'Buka snapshot rencana'}));
 await waitFor(()=>expect(release).toBeTypeOf('function'));invalidateAuth();
 release(authResponse(initial(),200,owner));await screen.findByText(/Rencana layanan memerlukan sesi/);
 expect(screen.queryByText(/revisi 1/)).toBeNull();
});

it('restores the exact UNKNOWN intent after remount and never persists CSRF or draft data',async()=>{
 let lost=true;const api=setup((path,_body,plan)=>{if(path.endsWith('/allocations')&&lost){lost=false;plan.revision=2;api.commit();throw new TypeError('synthetic lost response');}return undefined;});
 const view=render(<ServicePlanPanel/>);await open();await fillCommon();
 fireEvent.change(screen.getByLabelText('Referensi penerima eksternal'),{target:{value:'SYN-recipient'}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan alokasi penerima'}));await screen.findByText(/^UNKNOWN —/);
 const key=Object.keys(sessionStorage).find(k=>k.startsWith('fwi-service-plan-attempt:'))!;
 const metadata=JSON.parse(sessionStorage.getItem(key)!);
 expect(metadata.intentId).toMatch(/^[0-9a-f-]{36}$/);expect(metadata.planId).toBe(P);
 expect(metadata).not.toHaveProperty('context');expect(metadata).not.toHaveProperty('provenance');
 expect(JSON.stringify(metadata)).not.toContain(owner.csrf_token);
 view.unmount();render(<ServicePlanPanel/>);
 expect(screen.getByRole('button',{name:'Simpan draft rencana'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Rekonsiliasi dengan GET saja'}));await screen.findByText(/Commit intent terkonfirmasi/);
 expect(api.posts()).toHaveLength(1);expect(sessionStorage.getItem(key)).toBeNull();
});

it('failed refresh during conflict cannot acknowledge an unverified snapshot or switch to create',async()=>{
 let conflict=true,failRead=false;
 setup((path,_body,plan)=>{
  if(path.endsWith('/allocations')&&conflict){conflict=false;plan.revision=2;return authResponse({detail:'revision'},409,owner);}
  if(failRead&&path.includes('?site_id='))return authResponse({detail:'synthetic unavailable'},503,owner);
  return undefined;
 });
 render(<ServicePlanPanel/>);await open();await fillCommon();
 fireEvent.change(screen.getByLabelText('Referensi penerima eksternal'),{target:{value:'SYN-recipient'}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan alokasi penerima'}));await screen.findByText(/Konflik revisi\/referensi/);
 expect(screen.getByRole('button',{name:'Saya sudah meninjau revisi terbaru'})).toBeEnabled();
 failRead=true;fireEvent.click(screen.getByRole('button',{name:'Buka snapshot rencana'}));
 await screen.findByText(/Snapshot terbaru belum terverifikasi/);
 expect(screen.getByRole('button',{name:'Saya sudah meninjau revisi terbaru'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Simpan alokasi penerima'})).toBeDisabled();
 expect(screen.queryByRole('button',{name:'Simpan draft rencana'})).toBeNull();
 failRead=false;fireEvent.click(screen.getByRole('button',{name:'Buka snapshot rencana'}));
 await screen.findByText(/Snapshot rencana dibaca/);
 expect(screen.getByRole('button',{name:'Saya sudah meninjau revisi terbaru'})).toBeEnabled();
});

it.each(['unavailable','foreign','wrong-receipt'])('keeps create UNKNOWN locked for insufficient %s evidence',async mode=>{
 const api=setup(path=>{
  if(path===BASE){api.commit();throw new TypeError('synthetic lost response');}
  if(path.includes('/lookup?')){
   if(mode==='unavailable')return authResponse({detail:'not found'},404,owner);
   return authResponse({intent_id:new URLSearchParams(path.split('?')[1]).get('intent_id'),operation_id:mode==='wrong-receipt'?A:O,business_operation_ref:'SYN-source-1',plan:{...initial(),site_id:mode==='foreign'?A:owner.sites[0].site_id}},200,owner);
  }
  return undefined;
 });
 render(<ServicePlanPanel/>);await fillCommon();fireEvent.change(screen.getByLabelText('Kode layanan'),{target:{value:'lunch'}});
 await screen.findByRole('option',{name:/SYN-MENU/});fireEvent.change(screen.getByLabelText('Menu tersimpan'),{target:{value:M}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan draft rencana'}));await screen.findByText(/^UNKNOWN —/);
 fireEvent.click(screen.getByRole('button',{name:'Rekonsiliasi dengan GET saja'}));
 await screen.findByText(mode==='unavailable'?/Bukti identitas bisnis belum terkonfirmasi/:/Rekonsiliasi belum berhasil/);
 expect(api.posts()).toHaveLength(1);expect(screen.getByRole('button',{name:'Simpan draft rencana'})).toBeDisabled();
});
it('rejects foreign menu catalogue and keeps create disabled',async()=>{
 const api=setup(path=>path.startsWith('/p1/v0.1/menus?')?authResponse([{menu_id:M,organization_id:initial().organization_id,site_id:A,menu_code:'FOREIGN',name:'Foreign private menu',recorded_at:TIME}],200,owner):undefined);
 render(<ServicePlanPanel/>);await screen.findByRole('alert');
 expect(screen.queryByRole('option',{name:/Foreign private/})).toBeNull();
 expect(screen.getByRole('button',{name:'Simpan draft rencana'})).toBeDisabled();expect(api.posts()).toHaveLength(0);
});

it('encodes Unicode business identity exactly for create UNKNOWN lookup',async()=>{
 const service='é'.repeat(120),reference='🍚'.repeat(120);
 const api=setup((path,_body,plan)=>{if(path===BASE){plan.service_ref=service;api.commit();throw new TypeError('synthetic lost response');}return undefined;});
 const result=await writeServicePlan('create',DAY,{service_ref:service,menu_id:M,total_portions:10,business_operation_ref:reference,provenance:'Synthetic'});
 expect(result.kind).toBe('unknown');
 const recovered=await reconcileServicePlan(result.attempt);
 expect(recovered.confirmed).toBe(true);
 const query=new URLSearchParams(api.f.mock.calls.find(c=>c[0].includes('/lookup?'))![0].split('?')[1]);
 expect(query.get('service_ref')).toBe(service);expect(query.get('business_operation_ref')).toBe(reference);expect(api.posts()).toHaveLength(1);
});

it('old UNKNOWN metadata without business identity stays locked without replay',async()=>{
 const api=setup(path=>{if(path===BASE){api.commit();throw new TypeError('lost');}return undefined;});
 const result=await writeServicePlan('create',DAY,{service_ref:'lunch',menu_id:M,total_portions:10,business_operation_ref:'SYN-old',provenance:'Synthetic'});
 const legacy={...result.attempt,identity:undefined};
 const recovered=await reconcileServicePlan(legacy);
 expect(recovered.confirmed).toBe(false);expect(recovered.message).toMatch(/Identitas bisnis belum tersedia/);
 expect(api.posts()).toHaveLength(1);expect(api.f.mock.calls.some(c=>c[0].includes('/lookup?'))).toBe(false);
 expect(Object.keys(sessionStorage).some(k=>k.startsWith('fwi-service-plan-attempt:'))).toBe(true);
});
it('late catalogue after logout cannot display previous site menu',async()=>{
 let release!:(r:Response)=>void;
 setup(path=>path.startsWith('/p1/v0.1/menus?')?new Promise<Response>(resolve=>{release=resolve;}):undefined);
 render(<ServicePlanPanel/>);await waitFor(()=>expect(release).toBeTypeOf('function'));invalidateAuth();
 release(authResponse([{menu_id:M,site_id:owner.sites[0].site_id,organization_id:initial().organization_id,menu_code:'PRIVATE',name:'Previous site menu',recorded_at:TIME}],200,owner));
 await screen.findByText(/Rencana layanan memerlukan sesi/);expect(screen.queryByRole('option',{name:/PRIVATE/})).toBeNull();
});
it('late lookup after logout cannot confirm or clear pending operation',async()=>{
 let release!:(r:Response)=>void;let query!:URLSearchParams;
 const api=setup(path=>{
  if(path===BASE){api.commit();throw new TypeError('lost');}
  if(path.includes('/lookup?')){query=new URLSearchParams(path.split('?')[1]);return new Promise<Response>(resolve=>{release=resolve;});}
  return undefined;
 });
 const result=await writeServicePlan('create',DAY,{service_ref:'lunch',menu_id:M,total_portions:10,business_operation_ref:'SYN-late',provenance:'Synthetic'});
 const pending=reconcileServicePlan(result.attempt);
 const rejected=expect(pending).rejects.toThrow();
 await waitFor(()=>expect(release).toBeTypeOf('function'));invalidateAuth();
 release(authResponse({intent_id:query.get('intent_id'),operation_id:O,business_operation_ref:'SYN-late',plan:initial()},200,owner));
 await rejected;expect(api.posts()).toHaveLength(1);
 expect(Object.keys(sessionStorage).some(k=>k.startsWith('fwi-service-plan-attempt:'))).toBe(true);
});
