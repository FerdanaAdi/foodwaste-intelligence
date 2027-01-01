import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor,within} from '@testing-library/react';
import {authResponse,prepareSession,sessionA} from './backend-auth-fixture';
import {commandPath,instant,calendarDate,signedDecimal,quantity,parseRecord,pendingOperation,recoverOperation,writeRecord,InputError,type Attempt} from '@/backend/operations';
import CcpPanel from '@/product/screens/CcpPanel';
import FinancePanel from '@/product/screens/FinancePanel';
import ProcurementPanel from '@/product/screens/ProcurementPanel';
import ExecutionPanel from '@/product/screens/ExecutionPanel';
const ORG='11111111-1111-4111-8111-111111111111',SITE=sessionA.sites[0].site_id,ME=sessionA.principal_id,OTHER='dddddddd-dddd-4ddd-8ddd-dddddddddddd',SOP='33333333-3333-4333-8333-333333333333',LOT='44444444-4444-4444-8444-444444444444',T='2026-12-03T01:00:00+00:00';
const owner={...sessionA,sites:[{site_id:SITE,permissions:['service.read','service.create','costref.read','costref.create','receipt.read','receipt.create','batch.read','batch.create']}]};
let serial=0;const id=()=>`99999999-9999-4999-8999-${String(++serial).padStart(12,'0')}`;
type Op={operation_id:string;action:string;payload:string;result:Record<string,unknown>};
function backend(){
 const state={sops:new Map<string,Record<string,unknown>>(),approvals:new Map<string,Record<string,unknown>>(),observations:new Map<string,Record<string,unknown>>(),entries:new Map<string,Record<string,unknown>[]>(),facts:new Map<string,Record<string,unknown>>(),
  ops:new Map<string,Op>(),intents:[] as Record<string,unknown>[],posts:[] as {path:string;body:Record<string,unknown>}[],gets:[] as string[],lostNext:false,conflictNext:false,lookupMismatch:false};
 state.sops.set(SOP,{sop_version_id:SOP,organization_id:ORG,site_id:SITE,sop_ref:'SYN-SOP-HOLD',version:1,source_ref:'Synthetic SOP document v1',service_ref:'lunch',stage:'holding',original_unit:'C',effective_from:'2026-12-01',effective_until:null,validation_status:'needs_validation',lower_limit:'-5',upper_limit:'5',actor_principal_id:OTHER,provenance:'Synthetic author',recorded_at:T});
 const sopView=(k:string)=>({...state.sops.get(k)!,approval:state.approvals.get(k)??null,note:'n'});
 const obsView=(k:string)=>{const h=state.entries.get(k)??[];return {...state.observations.get(k)!,revision:h.length?h[h.length-1].revision:1,history:h,note:'n'};};
 const factView=(k:string)=>{const f=state.facts.get(k)!;const h=f.history as Record<string,unknown>[];const nominal=[...h].reverse().find(e=>e.kind==='nominal')!;return {...f,revision:h.length,amount:nominal.amount,quantity:nominal.quantity,current_nominal_revision:nominal.revision,occurred_at:nominal.occurred_at,occurred_offset:'+08:00',review_status:h[h.length-1].kind==='review'?'review_recorded':'not_reviewed',history:h,note:'n'};};
 const fetcher=vi.fn(async(path:string,options?:RequestInit)=>{
  if(path==='/auth/session')return authResponse(owner,200,owner);
  if(path==='/auth/intents'){if(options?.method==='POST'){const intent={intent_id:id(),site_id:SITE,kind:'p1',event_id:null,state:'registered',result_id:null,registered_at:T};state.intents.push(intent);return authResponse({intent_id:intent.intent_id,state:'registered'},201,owner);}return authResponse(state.intents,200,owner);}
  const url=new URL(path,'https://127.0.0.1:5173'),p=url.pathname;
  if(options?.method!=='POST'){state.gets.push(path);
   if(url.searchParams.get('site_id')!==SITE)return authResponse({detail:'not found'},404,owner);
   if(p.endsWith('/lookup')){const intent=state.intents.find(i=>i.intent_id===url.searchParams.get('intent_id'));const op=state.ops.get(url.searchParams.get('business_operation_ref')!);if(!intent||intent.state!=='committed'||!op||op.operation_id!==intent.result_id)return authResponse({detail:'not found'},404,owner);return authResponse({operation_id:state.lookupMismatch?id():op.operation_id,intent_id:intent.intent_id,historical_result:op.result,note:'historical'},200,owner);}
   const k=p.split('/').at(-1)!;
   if(p.startsWith('/p1/v0.1/ccp/sops/')&&state.sops.has(k))return authResponse(sopView(k),200,owner);
   if(p.startsWith('/p1/v0.1/ccp/observations/')&&state.observations.has(k))return authResponse(obsView(k),200,owner);
   if(p.startsWith('/p2/v0.1/finance/facts/')&&state.facts.has(k))return authResponse(factView(k),200,owner);
   return authResponse({detail:'not found'},404,owner);
  }
  const b=JSON.parse(String(options.body));state.posts.push({path:p,body:b});expect(b.site_id).toBe(SITE);expect(b.organization_id).toBe(ORG);
  const intent=state.intents.find(i=>i.intent_id===(options.headers as Record<string,string>)['X-FWI-Intent'])!;
  const parts=p.split('/'),target=parts[parts.length-2];
  const action=p==='/p1/v0.1/ccp/sops'?'sop':p.endsWith('/approval')?'approve_sop':p==='/p1/v0.1/ccp/observations'?'observation':p.endsWith('/deviations')?'deviation':p.endsWith('/corrections')?'correction':p.endsWith('/verifications')?'verification':p==='/p2/v0.1/finance/facts'?'create':p.endsWith('/revisions')?'revise':p.endsWith('/bindings')?'bind':'review';
  const fingerprint=JSON.stringify({b,action,target});const old=state.ops.get(b.business_operation_ref);
  if(old){if(old.payload!==fingerprint||old.action!==action)return authResponse({detail:'conflict'},409,owner);intent.state='committed';intent.result_id=old.operation_id;return authResponse({...old.result,deduplicated:true},200,owner);}
  if(state.conflictNext){state.conflictNext=false;return authResponse({detail:'revision conflict'},409,owner);}
  let result:Record<string,unknown>;const operation=id();
  if(action==='sop'){const k=id();state.sops.set(k,{sop_version_id:k,organization_id:ORG,site_id:SITE,sop_ref:b.sop_ref,version:b.version,source_ref:b.source_ref,service_ref:b.service_ref,stage:b.stage,original_unit:b.original_unit,effective_from:b.effective_from,effective_until:b.effective_until,validation_status:b.validation_status,lower_limit:b.lower_limit,upper_limit:b.upper_limit,actor_principal_id:ME,provenance:b.provenance,recorded_at:T});result={record:{...state.sops.get(k),note:'n'}};}
  else if(action==='approve_sop'){const e={entry_id:id(),sop_version_id:target,observation_id:null,parent_entry_id:null,kind:'sop_approval',revision:1,detail:b.validation_evidence,actor_principal_id:ME,provenance:b.provenance,occurred_at:T,recorded_at:T};state.approvals.set(target,e);result={record:{...e,note:'n'}};}
  else if(action==='observation'){const k=id();const sop=b.sop_version_id?state.sops.get(b.sop_version_id):null;const approved=!!sop&&state.approvals.has(b.sop_version_id);const v=b.value===null?null:Number(b.value);
   state.observations.set(k,{observation_id:k,organization_id:ORG,site_id:SITE,observation_ref:b.observation_ref,operation_date:b.operation_date,service_ref:b.service_ref,stage:b.stage,value:b.value,original_unit:b.original_unit,observed_at:'2026-12-03T02:00:00+00:00',observed_offset:'+08:00',instrument_ref:b.instrument_ref,calibration_ref:b.calibration_ref,calibrated_at:b.calibrated_at,calibration_valid_until:b.calibration_valid_until,lot_id:b.lot_id,batch_id:b.batch_id,dispatch_id:b.dispatch_id,sop_version_id:b.sop_version_id,assessment_status:!approved?'needs_validation':v===null?'missing':v<Number(sop!.lower_limit)||v>Number(sop!.upper_limit)?'outside_validated_limits':'within_validated_limits',actor_principal_id:ME,provenance:b.provenance,recorded_at:T});result={record:obsView(k)};}
  else if(['deviation','correction','verification'].includes(action)){const h=state.entries.get(target)??[];const revision=h.length?Number(h[h.length-1].revision):1;if(b.expected_revision!==revision)return authResponse({detail:'stale'},409,owner);const e={entry_id:id(),sop_version_id:null,observation_id:target,parent_entry_id:b.parent_entry_id,kind:action,revision:revision+1,detail:b.detail,actor_principal_id:ME,provenance:b.provenance,occurred_at:b.occurred_at,recorded_at:T};state.entries.set(target,[...h,e]);result={record:{...e,note:'n'}};}
  else if(action==='create'){const k=id();state.facts.set(k,{fact_id:k,organization_id:ORG,site_id:SITE,fact_ref:b.fact_ref,cost_origin_ref:b.cost_origin_ref,category:b.category,source_document_ref:b.source_document_ref,source_line_ref:b.source_line_ref,source_identity_sha256:'0'.repeat(64),currency:b.currency,original_unit:b.original_unit,mass_basis:b.mass_basis,actor_principal_id:ME,provenance:b.provenance,recorded_at:T,
    history:[{entry_id:id(),fact_id:k,revision:1,kind:'nominal',amount:b.amount,quantity:b.quantity,reviewed_revision:null,reason:'Original source nominal',occurred_at:T,occurred_offset:'+08:00',actor_principal_id:ME,provenance:b.provenance,recorded_at:T}],
    bindings:b.bindings.map((t:Record<string,string>)=>({binding_id:id(),fact_id:k,target_type:t.target_type,target_id:t.target_id,root_ref:'order_line:'+SOP,context:{root_ref:'order_line:'+SOP,order_line_id:SOP,receipt_line_id:OTHER,lot_id:t.target_id,original_unit:'box',receipt_unit:'box',lot_unit:'kg',lot_mass_basis:'raw'}}))});result={fact:factView(k)};}
  else{const f=state.facts.get(target)!;const h=f.history as Record<string,unknown>[];if(b.expected_revision!==h.length)return authResponse({detail:'stale'},409,owner);h.push({entry_id:id(),fact_id:target,revision:h.length+1,kind:action==='revise'?'nominal':action==='bind'?'binding':'review',amount:action==='revise'?b.amount:null,quantity:action==='revise'?b.quantity:null,reviewed_revision:action==='review'?b.expected_revision:null,reason:b.reason,occurred_at:b.occurred_at??T,occurred_offset:'+08:00',actor_principal_id:ME,provenance:b.provenance,recorded_at:T});result={fact:factView(target)};}
  const full={operation_id:operation,deduplicated:false,...result};state.ops.set(b.business_operation_ref,{operation_id:operation,action,payload:fingerprint,result:full});intent.state='committed';intent.result_id=operation;
  if(state.lostNext){state.lostNext=false;throw new TypeError('Synthetic committed response lost');}
  return authResponse(full,201,owner);
 });vi.stubGlobal('fetch',fetcher);return state;
}
const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const common=(label:string,ref:string)=>{change('Referensi operasi '+label,ref);change('Provenance '+label,'Synthetic UI fixture');};
const banned=()=>expect(document.body.textContent).not.toMatch(/\bAMAN\b|\bSAFE\b|kepatuhan|compliant|total biaya/i);
beforeEach(async()=>{sessionStorage.clear();await prepareSession(owner);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();});

it('validates operator input with named field messages, exact text and missing versus zero',()=>{
 expect(instant('2026-12-03T07:30:00+08:00','Waktu')).toBe('2026-12-03T07:30:00+08:00');
 for(const bad of ['2026-02-30T00:00:00Z','2026-12-03 07:30+08:00','Dec 3 2026 07:30 +08:00','2026-12-03T07:30:00','2026-12-03T24:00:00Z'])expect(()=>instant(bad,'Waktu observasi')).toThrow(/^Waktu observasi: gunakan format ISO 8601/);
 expect(()=>calendarDate('2026-02-29','Tanggal')).toThrow(InputError);expect(calendarDate('2028-02-29','Tanggal')).toBe('2028-02-29');
 expect(signedDecimal('-0.000000000000000000001','Suhu')).toBe('-0.000000000000000000001');expect(signedDecimal('','Suhu')).toBeNull();expect(signedDecimal('0','Nominal')).toBe('0');
 expect(()=>signedDecimal('1.000,50','Nominal sumber')).toThrow(/^Nominal sumber:/);expect(()=>quantity('-1','Kuantitas sumber')).toThrow(/^Kuantitas sumber:/);
});
it('maps only existing CCP/finance routes and rejects foreign, totalled or inconsistent records',()=>{
 expect(commandPath('ccp','sop')).toBe('/p1/v0.1/ccp/sops');expect(commandPath('ccp','approve_sop',SOP.toUpperCase())).toBe('/p1/v0.1/ccp/sops/'+SOP+'/approval');expect(commandPath('ccp','verification',SOP)).toBe('/p1/v0.1/ccp/observations/'+SOP+'/verifications');expect(commandPath('finance','bind',SOP)).toBe('/p2/v0.1/finance/facts/'+SOP+'/bindings');
 expect(()=>commandPath('ccp','release',SOP)).toThrow();expect(()=>commandPath('finance','create',SOP)).toThrow();expect(()=>commandPath('ccp','deviation',SOP,'subject')).toThrow();
 const fact={fact_id:SOP,organization_id:ORG,site_id:SITE,fact_ref:'F',cost_origin_ref:'O',category:'ACTUAL',amount:null,quantity:null,currency:'IDR',revision:1,current_nominal_revision:1,review_status:'not_reviewed',actor_principal_id:ME,recorded_at:T,provenance:'p',history:[],bindings:[]};
 expect(parseRecord('fact',fact,SITE).amount).toBeNull();expect(()=>parseRecord('fact',{...fact,total_amount:'5'},SITE)).toThrow();expect(()=>parseRecord('fact',{...fact,site_id:OTHER},SITE)).toThrow();expect(()=>parseRecord('fact',{...fact,amount:12.5},SITE)).toThrow();expect(()=>parseRecord('fact',{...fact,category:'TOTAL'},SITE)).toThrow();
});
it('UNKNOWN CCP write locks every operation editor and recovers by actor lookup plus entity GET without replay',async()=>{
 const api=backend();api.lostNext=true;
 const a:Attempt={module:'ccp',action:'observation',subject:'',date:'2026-12-03',reference:' SYN-obs-lost ',identity:' SYN-OBS ',path:commandPath('ccp','observation')};
 const result=await writeRecord(a,{observation_ref:' SYN-OBS ',operation_date:'2026-12-03',service_ref:'lunch',stage:'holding',value:'-0.50',original_unit:'C',observed_at:'2026-12-03T10:00:00+08:00',instrument_ref:null,calibration_ref:null,calibrated_at:null,calibration_valid_until:null,lot_id:LOT.toUpperCase(),batch_id:null,dispatch_id:null,sop_version_id:null,provenance:' Synthetic '});
 expect(result.kind).toBe('unknown');expect(api.posts).toHaveLength(1);expect(api.posts[0].body).toMatchObject({observation_ref:'SYN-OBS',business_operation_ref:'SYN-obs-lost',value:'-0.50',lot_id:LOT,provenance:'Synthetic'});
 expect(pendingOperation()?.module).toBe('ccp');await expect(writeRecord({...a,reference:'other'},{})).rejects.toThrow();
 render(<ProcurementPanel/>);const recover=await screen.findByRole('button',{name:'Rekonsiliasi pengadaan GET saja'});expect(screen.getByRole('button',{name:'Buat draft pesanan'})).toBeDisabled();
 fireEvent.click(recover);await screen.findByText(/Commit terkonfirmasi dengan GET/);
 expect(api.gets.some(g=>g.startsWith('/p1/v0.1/ccp/lookup?')&&g.includes('business_operation_ref=SYN-obs-lost'))).toBe(true);expect(api.gets.some(g=>g.startsWith('/p1/v0.1/ccp/observations/'))).toBe(true);expect(api.posts).toHaveLength(1);expect(pendingOperation()).toBeNull();
});
it('keeps UNKNOWN when the CCP lookup operation does not match the committed intent',async()=>{
 const api=backend();api.lostNext=true;api.lookupMismatch=true;
 const a:Attempt={module:'finance',action:'create',subject:'',date:'2026-12-03',reference:'SYN-fin-lost',identity:'SYN-F',path:commandPath('finance','create')};
 expect((await writeRecord(a,{fact_ref:'SYN-F',cost_origin_ref:'O',category:'ACTUAL',source_document_ref:'D',source_line_ref:'L',currency:'IDR',amount:null,quantity:null,original_unit:null,mass_basis:null,occurred_at:'2026-12-03T07:00:00+08:00',bindings:[],provenance:'S'})).kind).toBe('unknown');
 expect(api.posts[0].body).not.toHaveProperty('operation_date');await expect(recoverOperation(pendingOperation()!)).rejects.toThrow();expect(pendingOperation()).not.toBeNull();expect(api.posts).toHaveLength(1);
});
it('CCP journey: initial status differs from approval decision, outside limit deviation-correction chain, no self verification',async()=>{
 const api=backend();render(<CcpPanel operationDate="2026-12-03"/>);
 expect(screen.getAllByRole('radio').map(r=>(r as HTMLInputElement).value)).toEqual(['receiving','storage','preparation','cooking','holding','distribution','consumption']);
 change('ID versi SOP tersimpan',SOP);fireEvent.click(screen.getByRole('button',{name:'Buka versi SOP dengan GET'}));
 await screen.findByText('needs_validation (status saat dicatat, bukan keputusan)');expect(screen.getByText('Belum ada keputusan persetujuan')).toBeInTheDocument();expect(screen.getByText('-5 C')).toBeInTheDocument();
 common('CCP','SYN-approve');change('Bukti validasi SOP','Synthetic validation evidence');fireEvent.click(screen.getByRole('button',{name:'Catat persetujuan versi'}));
 await screen.findByText('Persetujuan tercatat');expect(api.posts[0]).toMatchObject({path:'/p1/v0.1/ccp/sops/'+SOP+'/approval',body:{expected_revision:1,validation_evidence:'Synthetic validation evidence'}});expect(api.posts[0].body).not.toHaveProperty('operation_date');
 expect(screen.getByText(/^Persetujuan tercatat · bukti Synthetic validation evidence/)).toBeInTheDocument();expect(screen.getByRole('button',{name:'Catat persetujuan versi'})).toBeDisabled();
 fireEvent.click(screen.getByRole('radio',{name:/Holding/}));common('CCP','SYN-observe');
 for(const [l,v] of [['Referensi observasi','SYN-OBS-1'],['Layanan observasi','lunch'],['Suhu terukur (kosong = missing)','-7.50'],['Satuan asli observasi','C'],['Waktu observasi dengan offset','2026-12-03T10:00:00+08:00'],['Alat ukur (opsional)','SYN-THERMO-1'],['ID lot terkait (opsional)',LOT]])change(l,v);
 fireEvent.click(screen.getByRole('button',{name:'Rujuk versi SOP yang dibuka'}));fireEvent.click(screen.getByRole('button',{name:'Catat observasi suhu'}));
 await screen.findByText('outside_validated_limits');expect(api.posts[1].body).toMatchObject({stage:'holding',value:'-7.50',original_unit:'C',sop_version_id:SOP,lot_id:LOT,instrument_ref:'SYN-THERMO-1',calibration_ref:null,operation_date:'2026-12-03'});
 expect(screen.getByText('-7.50 C')).toBeInTheDocument();expect(screen.getByText(/\(offset asli \+08:00\)/)).toBeInTheDocument();
 common('CCP','SYN-deviation');change('Uraian tindak lanjut','Synthetic outside-limit deviation');change('Waktu tindak lanjut dengan offset','2026-12-03T10:05:00+08:00');fireEvent.click(screen.getByRole('button',{name:'Catat deviasi'}));
 await screen.findByRole('option',{name:/Revisi 2 · Synthetic outside-limit deviation/});expect(api.posts[2].body).toMatchObject({expected_revision:1,parent_entry_id:null,occurred_at:'2026-12-03T10:05:00+08:00'});
 const deviation=screen.getByRole('combobox',{name:'Deviasi induk untuk koreksi'}) as HTMLSelectElement;fireEvent.change(deviation,{target:{value:deviation.options[1].value}});common('CCP','SYN-correction');change('Uraian tindak lanjut','Synthetic correction');fireEvent.click(screen.getByRole('button',{name:'Catat koreksi'}));
 await screen.findByRole('option',{name:/Revisi 3 · Synthetic correction/});expect(api.posts[3].body).toMatchObject({expected_revision:2,parent_entry_id:deviation.options[1].value});
 const correction=screen.getByRole('combobox',{name:'Koreksi induk untuk verifikasi'}) as HTMLSelectElement;fireEvent.change(correction,{target:{value:correction.options[1].value}});
 expect(screen.getByRole('button',{name:'Catat verifikasi'})).toBeDisabled();expect(screen.getByText(/Verifikasi harus oleh petugas selain/)).toBeInTheDocument();expect(api.posts).toHaveLength(4);
 const chain=screen.getByRole('article',{name:'Observasi SYN-OBS-1'});expect(within(chain).getAllByText(/^Deviasi$|^Koreksi$/).map(n=>n.textContent)).toEqual(['Deviasi','Koreksi']);banned();
});
it('CCP author cannot approve own version; missing temperature is not zero and never assessed',async()=>{
 const api=backend();render(<CcpPanel operationDate="2026-12-03"/>);fireEvent.click(screen.getByRole('radio',{name:/Pemasakan/}));common('CCP','SYN-sop');
 for(const [l,v] of [['Referensi SOP','SYN-SOP-COOK'],['Versi SOP (berikutnya)','1'],['Dokumen sumber SOP','Synthetic cook SOP'],['Layanan SOP','lunch'],['Satuan asli SOP','C'],['Berlaku mulai (YYYY-MM-DD)','2026-12-01'],['Batas bawah dari dokumen SOP (kosong = tidak dicantumkan)','']])change(l,v);
 fireEvent.click(screen.getByRole('button',{name:'Catat versi SOP'}));await screen.findByText('Penulis versi tidak dapat menyetujui versinya sendiri.');
 expect(api.posts[0].body).toMatchObject({stage:'cooking',version:1,lower_limit:null,upper_limit:null,validation_status:'needs_validation',effective_until:null});expect(api.posts[0].body).not.toHaveProperty('operation_date');
 expect(screen.getByText('Versi ini tidak memuat batas dari dokumen sumber.')).toBeInTheDocument();expect(screen.getAllByText('tidak dicantumkan sumber (missing)')).toHaveLength(2);expect(screen.getByRole('button',{name:'Catat persetujuan versi'})).toBeDisabled();
 common('CCP','SYN-obs-missing');for(const [l,v] of [['Referensi observasi','SYN-OBS-MISSING'],['Layanan observasi','lunch'],['Satuan asli observasi','C'],['Waktu observasi dengan offset','2026-12-03T11:00:00+08:00']])change(l,v);
 fireEvent.click(screen.getByRole('button',{name:'Catat observasi suhu'}));await screen.findByText('Tidak tercatat (missing), bukan 0');expect(api.posts[1].body.value).toBeNull();expect(screen.getByText('needs_validation')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Catat deviasi'})).toBeDisabled();
 common('CCP','SYN-obs-baddate');change('Referensi observasi','SYN-OBS-2');change('Waktu observasi dengan offset','2026-12-04T00:30:00+08:00');fireEvent.click(screen.getByRole('button',{name:'Catat observasi suhu'}));await screen.findByText(/tanggal lokal pada offset asli harus sama/);expect(api.posts).toHaveLength(2);banned();
});
it('finance keeps five categories separate, missing is not Rp0, revisions are not summed, binding chain is shown',async()=>{
 const api=backend();render(<FinancePanel operationDate="2026-12-03"/>);
 for(const c of ['ACTUAL','ESTIMATE','BUDGET','COMMITMENT','PAYMENT'])expect(screen.getByText('Belum ada fakta '+c+' dibuka pada sesi ini; bukan Rp0.')).toBeInTheDocument();
 common('biaya','SYN-fin-create');for(const [l,v] of [['Referensi fakta','SYN-FACT-1'],['Asal biaya','SYN-ORIGIN-1'],['Dokumen sumber','Synthetic invoice 1'],['Line dokumen sumber','line-1'],['Mata uang (kode ISO)','idr'],['Kuantitas sumber (kosong = missing)','2.500'],['Satuan asli sumber (opsional)','kg'],['Waktu dokumen sumber dengan offset','2026-12-03T07:00:00+08:00'],['Ikatan awal: ID target',LOT]])change(l,v);
 fireEvent.change(screen.getByRole('combobox',{name:'Kategori fakta'}),{target:{value:'ACTUAL'}});fireEvent.change(screen.getByRole('combobox',{name:'Ikatan awal: jenis target (opsional)'}),{target:{value:'lot'}});
 fireEvent.click(screen.getByRole('button',{name:'Catat fakta biaya'}));await screen.findByText(/^Mata uang: tulis kode tiga huruf kapital/);expect(api.posts).toHaveLength(0);
 change('Mata uang (kode ISO)','IDR');fireEvent.click(screen.getByRole('button',{name:'Catat fakta biaya'}));
 const card=await screen.findByRole('article',{name:'Fakta SYN-FACT-1'});expect(api.posts[0].body).toMatchObject({category:'ACTUAL',currency:'IDR',amount:null,quantity:'2.500',bindings:[{target_type:'lot',target_id:LOT}]});expect(api.posts[0].body).not.toHaveProperty('operation_date');
 expect(within(card).getByText('Nominal belum tersedia (missing) — bukan Rp0')).toBeInTheDocument();expect(within(card).getByRole('list',{name:'Rantai sumber '+LOT}).textContent).toBe('Line pesanan '+SOP+'→ Line penerimaan '+OTHER+'→ Lot penerimaan '+LOT);
 expect(screen.getByText('Belum ada fakta ESTIMATE dibuka pada sesi ini; bukan Rp0.')).toBeInTheDocument();
 common('biaya','SYN-fin-revise');change('Nominal revisi (kosong = missing)','125000.50');change('Waktu revisi sumber dengan offset','2026-12-03T08:00:00+08:00');change('Alasan perubahan/tinjauan','Synthetic corrected invoice');fireEvent.click(screen.getByRole('button',{name:'Catat revisi nominal'}));
 await within(card).findByText('125000.50 IDR');expect(api.posts[1]).toMatchObject({body:{expected_revision:1,amount:'125000.50',quantity:null}});expect(within(card).getByText('2 (revisi fakta 2)')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Catat tinjauan terpisah'})).toBeDisabled();expect(screen.getByText('Tinjauan harus oleh akun selain pencatat fakta dan revisinya.')).toBeInTheDocument();
 api.conflictNext=true;common('biaya','SYN-fin-stale');change('Nominal revisi (kosong = missing)','999');fireEvent.click(screen.getByRole('button',{name:'Catat revisi nominal'}));
 const ack=await screen.findByRole('button',{name:'Saya meninjau snapshot biaya'});await waitFor(()=>expect(ack).toBeEnabled());expect(screen.getByLabelText('Nominal revisi (kosong = missing)')).toHaveValue('999');expect(screen.getByRole('button',{name:'Catat revisi nominal'})).toBeDisabled();expect(api.posts).toHaveLength(3);
 fireEvent.click(ack);expect(screen.getByRole('button',{name:'Catat revisi nominal'})).toBeEnabled();expect(document.body.textContent).not.toMatch(/125999|1251000/);banned();
});
it('Stage3C forms reject a missing plan revision and invalid instants before any intent or POST',async()=>{
 const posts:string[]=[];vi.stubGlobal('fetch',vi.fn(async(path:string,options?:RequestInit)=>{if(options?.method==='POST')posts.push(path);return authResponse(path==='/auth/session'?owner:[],200,owner);}));
 render(<ExecutionPanel/>);common('pelaksanaan','SYN-exec');change('ID batch produksi tersimpan',SOP);change('ID rencana layanan tersimpan',LOT);fireEvent.click(screen.getByRole('button',{name:'Ikat pelaksanaan produksi'}));
 await screen.findByText(/^Revisi rencana tersimpan: isi revisi rencana server/);change('Revisi rencana tersimpan','1');change('ID batch produksi tersimpan','not-a-uuid');fireEvent.click(screen.getByRole('button',{name:'Ikat pelaksanaan produksi'}));await screen.findByText(/^ID batch produksi tersimpan: gunakan UUID/);expect(posts).toHaveLength(0);
});
