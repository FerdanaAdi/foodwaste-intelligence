/** FIX-01 regressions: definitive 403/registration rejection versus UNKNOWN; create409 never locks without identity. */
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,act} from '@testing-library/react';
import {authResponse,prepareSession,sessionA} from './backend-auth-fixture';
import {authSnapshot} from '@/backend/auth';
import {commandPath,operationJournal,pendingOperation,recoverOperation,writeRecord,type Attempt} from '@/backend/operations';
import CcpPanel from '@/product/screens/CcpPanel';
import FinancePanel from '@/product/screens/FinancePanel';
import ProcurementPanel from '@/product/screens/ProcurementPanel';
const ORG='11111111-1111-4111-8111-111111111111',SITE=sessionA.sites[0].site_id,INTENT='55555555-5555-4555-8555-555555555555',OP='66666666-6666-4666-8666-666666666666',FACT='77777777-7777-4777-8777-777777777777',T='2026-12-03T01:00:00+00:00';
const owner={...sessionA,sites:[{site_id:SITE,permissions:['service.read','service.create','costref.read','costref.create','receipt.read','receipt.create']}]};
type Mode={register?:number|'lost';domain?:number|'lost';intents?:unknown[];lookup?:unknown};
function api(mode:Mode){
 const posts:{path:string;body:Record<string,unknown>}[]=[],gets:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(path:string,options?:RequestInit)=>{
  if(path==='/auth/session')return authResponse(owner,200,owner);
  if(path==='/auth/intents'){if(options?.method!=='POST')return authResponse(mode.intents??[],200,owner);if(mode.register==='lost')throw new TypeError('registration lost');return authResponse(mode.register?{detail:'denied'}:{intent_id:INTENT,state:'registered'},mode.register??201,owner);}
  if(options?.method==='POST'){posts.push({path,body:JSON.parse(String(options.body))});if(mode.domain==='lost')throw new TypeError('response lost');return authResponse({detail:'server says no'},mode.domain??201,owner);}
  gets.push(path);if(path.includes('/lookup?')&&mode.lookup)return authResponse(mode.lookup,200,owner);
  return authResponse({detail:'not found'},404,owner);
 }));return {posts,gets};
}
const sopAttempt=():Attempt=>({module:'ccp',action:'approve_sop',subject:'',date:'2026-12-03',reference:'SYN-approve',identity:FACT,id:FACT,path:commandPath('ccp','approve_sop',FACT)});
const factAttempt=():Attempt=>({module:'finance',action:'review',subject:'',date:'2026-12-03',reference:'SYN-review',identity:FACT,id:FACT,path:commandPath('finance','review',FACT)});
const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const storageKeys=()=>Object.keys(sessionStorage).filter(k=>k.startsWith('fwi-operation-pending:')||k.startsWith('fwi-p1-pending:'));
beforeEach(async()=>{sessionStorage.clear();await prepareSession(owner);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();});

it.each([['CCP approval',sopAttempt],['finance review',factAttempt]])('%s domain 403 is a definitive rejection: journals cleared, other modules not locked, no replay',async(_,make)=>{
 const wire=api({domain:403});let observed:string[]|null=null;
 const result=await writeRecord(make(),{expected_revision:1,validation_evidence:'e',reason:'r',provenance:'p'},status=>{observed=status===403?storageKeys():null;}).catch(e=>e);
 expect(wire.posts).toHaveLength(1);expect(observed).toEqual([]);expect(storageKeys()).toEqual([]);expect(authSnapshot().phase).toBe('anonymous');void result;
 await prepareSession(owner);expect(pendingOperation()).toBeNull();expect(operationJournal().busy).toBe(false);
 api({});render(<ProcurementPanel/>);expect(screen.queryByRole('button',{name:'Rekonsiliasi pengadaan GET saja'})).toBeNull();expect(screen.getByRole('button',{name:'Buat draft pesanan'})).toBeEnabled();expect(wire.posts).toHaveLength(1);
});
it.each([[403],[422],['lost' as const]])('intent registration %s sends no domain POST and leaves no UNKNOWN lock',async register=>{
 const wire=api({register});await writeRecord(factAttempt(),{expected_revision:1,reason:'r',provenance:'p'}).catch(()=>undefined);
 expect(wire.posts).toHaveLength(0);expect(storageKeys()).toEqual([]);await prepareSession(owner);expect(pendingOperation()).toBeNull();
});
it('domain network loss after a registered intent stays UNKNOWN until GET recovery proves the commit',async()=>{
 api({domain:'lost'});expect((await writeRecord(factAttempt(),{expected_revision:1,reason:'r',provenance:'p'})).kind).toBe('unknown');expect(pendingOperation()?.intentId).toBe(INTENT);
 // A registered-but-uncommitted intent never clears the journal.
 api({intents:[{intent_id:INTENT,site_id:SITE,kind:'p1',event_id:null,state:'registered',result_id:null,registered_at:T}]});await expect(recoverOperation(pendingOperation()!)).rejects.toThrow();expect(pendingOperation()).not.toBeNull();
 const fact={fact_id:FACT,organization_id:ORG,site_id:SITE,fact_ref:'F',cost_origin_ref:'O',category:'ACTUAL',amount:null,quantity:null,currency:'IDR',revision:2,current_nominal_revision:1,review_status:'review_recorded',actor_principal_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',recorded_at:T,provenance:'p',history:[],bindings:[]};
 const committed=api({intents:[{intent_id:INTENT,site_id:SITE,kind:'p1',event_id:null,state:'committed',result_id:OP,registered_at:T}],lookup:{operation_id:OP,intent_id:INTENT,historical_result:{operation_id:OP,deduplicated:false,fact}}});
 vi.mocked(fetch).mockImplementation(async(path:string|URL|Request,options?:RequestInit)=>{const p=String(path);if(p.startsWith('/p2/v0.1/finance/facts/'))return authResponse(fact,200,owner);if(p==='/auth/session')return authResponse(owner,200,owner);if(p==='/auth/intents')return authResponse([{intent_id:INTENT,site_id:SITE,kind:'p1',event_id:null,state:'committed',result_id:OP,registered_at:T}],200,owner);if(p.includes('/lookup?'))return authResponse({operation_id:OP,intent_id:INTENT,historical_result:{operation_id:OP,deduplicated:false,fact}},200,owner);if(options?.method==='POST')committed.posts.push({path:p,body:{}});return authResponse({},404,owner);});
 expect((await recoverOperation(pendingOperation()!)).fact_id).toBe(FACT);expect(pendingOperation()).toBeNull();expect(committed.posts).toHaveLength(0);
});
it('CCP approval 403 restores the operator draft after the same principal signs in again, without resending',async()=>{
 const sop={sop_version_id:FACT,organization_id:ORG,site_id:SITE,sop_ref:'SYN-SOP',version:1,source_ref:'doc',service_ref:'lunch',stage:'holding',original_unit:'C',effective_from:'2026-12-01',effective_until:null,validation_status:'needs_validation',lower_limit:'-5',upper_limit:'5',actor_principal_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',provenance:'p',recorded_at:T,approval:null,note:'n'};
 const wire=api({domain:403});const base=vi.mocked(fetch).getMockImplementation()!;vi.mocked(fetch).mockImplementation(async(path,options)=>String(path).startsWith('/p1/v0.1/ccp/sops/')&&options?.method!=='POST'?authResponse(sop,200,owner):base(path as string,options));
 const view=render(<CcpPanel operationDate="2026-12-03"/>);change('ID versi SOP tersimpan',FACT);fireEvent.click(screen.getByRole('button',{name:'Buka versi SOP dengan GET'}));await screen.findByText('Belum ada keputusan persetujuan');
 change('Referensi operasi CCP','SYN-approve');change('Provenance CCP','Synthetic');change('Bukti validasi SOP','Operator evidence draft');change('Referensi observasi','SYN-OBS-DRAFT');
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Catat persetujuan versi'}));});
 expect(wire.posts).toHaveLength(1);expect(authSnapshot().phase).toBe('anonymous');view.unmount();
 await prepareSession(owner);api({});render(<CcpPanel operationDate="2026-12-03"/>);
 expect(screen.getByLabelText('Referensi observasi')).toHaveValue('SYN-OBS-DRAFT');expect(screen.getByLabelText('Referensi operasi CCP')).toHaveValue('SYN-approve');expect(screen.getByText(/Draft dipulihkan sesudah penolakan HTTP 403/)).toBeInTheDocument();expect(screen.queryByRole('button',{name:/Rekonsiliasi CCP/})).toBeNull();expect(wire.posts).toHaveLength(1);
});
it.each(['finance','sop'])('%s create 409 keeps the draft editable and acknowledgeable without inventing an identity or GET',async kind=>{
 const wire=api({domain:409});
 if(kind==='finance'){render(<FinancePanel operationDate="2026-12-03"/>);change('Referensi operasi biaya','SYN-dup');change('Provenance biaya','Synthetic');for(const [l,v] of [['Referensi fakta','SYN-FACT-DUP'],['Asal biaya','O'],['Dokumen sumber','D'],['Line dokumen sumber','L'],['Mata uang (kode ISO)','IDR'],['Waktu dokumen sumber dengan offset','2026-12-03T07:00:00+08:00']])change(l,v);fireEvent.change(screen.getByRole('combobox',{name:'Kategori fakta'}),{target:{value:'ACTUAL'}});fireEvent.click(screen.getByRole('button',{name:'Catat fakta biaya'}));}
 else {render(<CcpPanel operationDate="2026-12-03"/>);change('Referensi operasi CCP','SYN-dup');change('Provenance CCP','Synthetic');for(const [l,v] of [['Referensi SOP','SYN-SOP'],['Versi SOP (berikutnya)','1'],['Dokumen sumber SOP','doc'],['Layanan SOP','lunch'],['Satuan asli SOP','C'],['Berlaku mulai (YYYY-MM-DD)','2026-12-01']])change(l,v);fireEvent.click(screen.getByRole('button',{name:'Catat versi SOP'}));}
 const label=kind==='finance'?'biaya':'CCP',field=kind==='finance'?'Referensi fakta':'Versi SOP (berikutnya)',submit=kind==='finance'?'Catat fakta biaya':'Catat versi SOP';
 const ack=await screen.findByRole('button',{name:'Saya meninjau snapshot '+label});expect(ack).toBeEnabled();expect(screen.getByText(/HTTP 409/)).toBeInTheDocument();
 expect(screen.getByLabelText(field)).toBeEnabled();change(field,kind==='finance'?'SYN-FACT-NEW':'2');expect(screen.getByLabelText(field)).toHaveValue(kind==='finance'?'SYN-FACT-NEW':'2');expect(screen.getByRole('button',{name:submit})).toBeDisabled();
 expect(wire.gets).toEqual([]);expect(wire.posts).toHaveLength(1);fireEvent.click(ack);expect(screen.getByRole('button',{name:submit})).toBeEnabled();expect(screen.queryByRole('button',{name:'Saya meninjau snapshot '+label})).toBeNull();
});
