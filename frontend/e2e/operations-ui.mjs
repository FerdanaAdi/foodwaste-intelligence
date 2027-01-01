/** Browser UI regression over the actual production bundle, synthetic API fixtures only.
 * No listener, TLS exception, backend, migration, password or outbound network.
 * Run after build: node frontend/e2e/operations-ui.mjs
 */
import {chromium,expect} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dist=resolve(dirname(fileURLToPath(import.meta.url)),'../dist');
const evidence=process.env.FWI_SPPG_EVIDENCE_DIR||resolve(dirname(fileURLToPath(import.meta.url)),'../test-results/stage3c-ui');
await mkdir(evidence,{recursive:true});
const W='abababab-abab-4bab-8bab-abababababab'; // Pre-existing synthetic same-site waste event, never created by this UI journey.
const O='11111111-1111-4111-8111-111111111111',A='22222222-2222-4222-8222-222222222222',B='22222222-2222-4222-8222-222222222223',P='33333333-3333-4333-8333-333333333333',L='44444444-4444-4444-8444-444444444444',E='55555555-5555-4555-8555-555555555555',D='66666666-6666-4666-8666-666666666666',R='77777777-7777-4777-8777-777777777777',I='88888888-8888-4888-8888-888888888888',T='2026-12-03T00:00:00Z';
const session={principal_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth_context_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',csrf_token:'a'.repeat(64),sites:[A,B].map(site_id=>({site_id,permissions:['receipt.read','receipt.create','batch.read','batch.create','movement.create','service.read','service.create','delivery.create','event.read','menu.read']}))};
const headers={'content-type':'application/json','cache-control':'no-store','X-FWI-Principal':session.principal_id,'X-FWI-Auth-Context':session.auth_context_id};
let order=null,execution=null,serial=0,intents=[],posts=[],unknownNext=false,conflictNext=false;
const checks=[],errors=[],network=[],expectedConsole=[],journal=new Map();let expected409=0,expectedAbort=0,expected404=0;
const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true});
const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,ignoreHTTPSErrors:false});
const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()!=='error')return;const t=m.text();if(t==='Failed to load resource: the server responded with a status of 409 (Conflict)'&&expected409>0){expected409--;expectedConsole.push(t);}else if(t==='Failed to load resource: the server responded with a status of 404 (Not Found)'&&expected404>0){expected404--;expectedConsole.push(t);}else if(t.includes('net::ERR_FAILED')&&expectedAbort>0){expectedAbort--;expectedConsole.push(t);}else errors.push(t);});
const id=()=>`99999999-9999-4999-8999-${String(++serial).padStart(12,'0')}`;
const fulfill=(route,value,status=200)=>route.fulfill({status,headers,body:JSON.stringify(value)});
await page.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url()),path=url.pathname;
 if(url.origin!=='https://127.0.0.1:5173'){network.push(req.url());await route.abort();return;}
 if(path==='/auth/session')return fulfill(route,session);
 if(path==='/auth/intents'){
  if(req.method()==='POST'){const intent={intent_id:id(),kind:'p1',site_id:req.postDataJSON().site_id,state:'registered',result_id:null,event_id:null,registered_at:T};intents.push(intent);return fulfill(route,intent,201);}
  return fulfill(route,intents);
 }
 if(path.startsWith('/p1/')||path.startsWith('/demo/')||path.startsWith('/p2/')){
  const procurement=path.startsWith('/p1/v0.1/procurement/orders'),exec=path.startsWith('/p1/v0.1/executions');
  if(!procurement&&!exec){if(path==='/p1/v0.1/menus')return fulfill(route,[]);return fulfill(route,{detail:'No fixture'},404);}
  let snapshot=procurement?order:execution;
  if(req.method()==='GET'){
   if(url.searchParams.get('site_id')!==A||!snapshot)return fulfill(route,{detail:'not found'},404);
   if(path.endsWith('/lookup')){
    const q=url.searchParams,intent=intents.find(i=>i.intent_id===q.get('intent_id')),stored=intent?journal.get(intent.result_id):undefined;
    if(!intent||intent.state!=='committed'||!stored||stored.module!==(procurement?'procurement':'execution')||stored.reference!==q.get('business_operation_ref')||stored.identity!==q.get(procurement?'order_ref':'batch_id')||(procurement&&(stored.action!==q.get('action')||stored.subject!==q.get('subject_ref'))))return fulfill(route,{detail:'operation identity not found'},404);
    return fulfill(route,{intent_id:intent.intent_id,operation_id:stored.operation_id,...(procurement?{business_operation_ref:stored.reference,action:stored.action,subject_ref:stored.subject}:{}),[procurement?'order':'execution']:snapshot});
   }
   return fulfill(route,snapshot);
  }
  assert.equal(req.method(),'POST');const b=req.postDataJSON();posts.push({path,body:b});assert.equal(b.site_id,A);assert.equal(b.business_operation_ref,b.business_operation_ref.trim());
  const module=procurement?'procurement':'execution';
  const action=procurement?(path==='/p1/v0.1/procurement/orders'?'create':/\/lines\/[0-9a-f-]+$/.test(path)?'line':path.endsWith('/lines')?'add_line':path.endsWith('/receipts')?'receive':path.endsWith('/finalize')?'finalize':'cancel'):(path==='/p1/v0.1/executions'?'create':path.endsWith('/observations')?'observe':path.endsWith('/finalize')?'finalize':path.endsWith('/inputs')?'inputs':path.endsWith('/portions')?'portions':'dispatch');
  const targetLine=procurement&&action==='line'?order?.lines.find(l=>l.line_id===path.split('/').at(-1)):null;
  if(action==='line')assert.ok(targetLine);
  const subject=procurement?(action==='line'?targetLine.line_ref:action==='add_line'?b.line_ref:action==='receive'?b.receipt_ref:''):'';
  const identity=procurement?(order?.order_ref??b.order_ref):(execution?.batch_id??b.batch_id);
  const intent=intents.find(i=>i.intent_id===req.headers()['x-fwi-intent']);assert.ok(intent);
  const previous=[...journal.values()].find(o=>o.module===module&&o.identity===identity&&o.reference===b.business_operation_ref);
  if(previous){if(previous.action!==action||previous.subject!==subject||JSON.stringify(previous.payload)!==JSON.stringify(b)){expected409++;return fulfill(route,{detail:'business operation conflict'},409);}intent.state='committed';intent.result_id=previous.operation_id;return fulfill(route,{operation_id:previous.operation_id,deduplicated:true,[procurement?'order':'execution']:structuredClone(previous.result)},200);}

  if(conflictNext){conflictNext=false;expected409++;if(snapshot)snapshot.revision++;return fulfill(route,{detail:'revision conflict'},409);}
  if(procurement){
   if(!order){assert.equal(b.order_ref,b.order_ref.trim());assert.equal(b.supplier_ref,b.supplier_ref.trim());order={order_id:P,organization_id:O,site_id:A,operation_date:'2026-12-03',order_ref:b.order_ref,supplier_ref:b.supplier_ref,status:'draft',revision:1,provenance:b.provenance,source_status:b.source_status,recorded_at:T,lines:b.lines.map(l=>({...l,line_id:L,received_quantity:null,remaining_quantity:null,variance_quantity:null,reconciliation_status:'no_receipt_record',allocations:l.allocations.map(a=>({...a,allocation_id:I})),receipts:[],lots:[]}))};}
   else if(action==='line'){assert.equal(b.expected_revision,order.revision);targetLine.ordered_quantity=b.ordered_quantity;order.revision++;}
   else if(path.endsWith('/finalize')){order.status='finalized';order.revision++;}
   else if(path.endsWith('/receipts')){const l=order.lines[0];l.received_quantity='1';l.remaining_quantity='2';l.variance_quantity='-2';l.reconciliation_status='under';const measured=b.lines[0].lots[0];assert.equal(b.lines[0].original_unit,'box');assert.equal(measured.original_unit,'kg');assert.equal(measured.mass_basis,'raw');l.lots=[{lot_id:L,receipt_id:R,quantity:measured.quantity,original_unit:measured.original_unit,mass_basis:measured.mass_basis}];l.receipts=[{receipt_line_id:I,receipt_ref:b.receipt_ref,received_quantity:b.lines[0].received_quantity,provenance:b.provenance}];order.revision++;}
   else {throw new Error('Unexpected procurement action '+path);}
   snapshot=order;
  }else{
   if(!execution)execution={execution_id:E,batch_id:b.batch_id,plan_id:b.plan_id,plan_revision:b.plan_revision,current_plan_revision:b.plan_revision,organization_id:O,site_id:A,operation_date:'2026-12-03',menu_id:P,service_ref:'lunch',revision:1,provenance:b.provenance,actual_portions:null,dispatched_portions:null,served_portions:null,dispatch_variance_portions:null,reconciliation_status:'missing',waste_mass:null,reportable_mass:null,inputs:[],dispatches:[],recipients:[{recipient_ref:'SYN-RECIPIENT',allocated_portions:10}]};
   else if(path.endsWith('/inputs')){assert.equal(execution.inputs.length,0,'fixture permits single deduction');execution.inputs=b.items.map(i=>({...i,io_id:I,movement_id:R}));execution.revision++;}
   else if(path.endsWith('/portions')){execution.actual_portions=b.actual_portions;execution.revision++;}
   else if(path.endsWith('/dispatches')){execution.dispatches.push({dispatch_id:D,recipient_ref:b.recipient_ref,dispatched_portions:b.dispatched_portions,served_portions:null,original_served_portions:null,leftover_event_id:null,leftover_event_ids:[],dispatch_revision:0,status:'open',observations:[],provenance:b.provenance,finalized_at:null,leftover_recording_status:'not_recorded',serving_variance_portions:null,serving_reconciliation_status:'missing'});execution.dispatched_portions=b.dispatched_portions;execution.dispatch_variance_portions=0;execution.reconciliation_status='matched';execution.revision++;}
   else {const d=execution.dispatches[0];assert.equal(b.expected_dispatch_revision,d.dispatch_revision);assert.equal(d.status,'open');d.dispatch_revision++;execution.revision++;
    if(path.endsWith('/observations')){if(b.served_portions!==null)d.served_portions=b.served_portions;if(b.leftover_event_id){assert.equal(b.leftover_event_id,W);if(!d.leftover_event_ids.includes(b.leftover_event_id))d.leftover_event_ids.push(b.leftover_event_id);}d.leftover_recording_status=d.leftover_event_ids.length?'referenced':'not_recorded';d.serving_variance_portions=d.served_portions===null?null:d.served_portions-d.dispatched_portions;d.serving_reconciliation_status=d.serving_variance_portions===null?'missing':d.serving_variance_portions<0?'under':d.serving_variance_portions>0?'over':'matched';d.observations.push({observation_id:id(),dispatch_revision:d.dispatch_revision,served_portions:b.served_portions,leftover_event_id:b.leftover_event_id,provenance:b.provenance,occurred_at:b.occurred_at});execution.served_portions=d.served_portions;}
    else if(path.endsWith('/finalize')){d.status='finalized';d.finalized_at=T;d.finalization_provenance=b.provenance;}else throw new Error('Unexpected execution action');
   }snapshot=execution;
  }
  const operation=id();journal.set(operation,{operation_id:operation,module,action,subject,reference:b.business_operation_ref,identity,payload:structuredClone(b),result:structuredClone(snapshot)});intent.state='committed';intent.result_id=operation;
  if(unknownNext){unknownNext=false;expectedAbort++;await route.abort('failed');return;}
  return fulfill(route,{operation_id:operation,deduplicated:false,[procurement?'order':'execution']:snapshot},201);
 }
 const file=(path.startsWith('/assets/')||path.startsWith('/product-icons/'))?resolve(dist,'.'+path):resolve(dist,'index.html');assert.ok(file.startsWith(dist+sep));
 try{const body=await readFile(file);const types={'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.html':'text/html'};await route.fulfill({status:200,contentType:types[extname(file)]||'application/octet-stream',body});}catch{await route.fulfill({status:404,body:'Not found'});}
});
async function fill(label,value,scope=page){await scope.getByLabel(label,{exact:true}).fill(value);}
async function common(label,reference){await fill('Referensi operasi '+label,reference);await fill('Provenance '+label,'Synthetic isolated UI fixture');}
async function geometry(button){await button.scrollIntoViewIfNeeded();await button.focus();await expect(button).toBeFocused();await button.click({trial:true});const b=await button.boundingBox();assert.ok(b);const nav=page.getByRole('navigation',{name:'Navigasi cepat'});if(await nav.isVisible()){const n=await nav.boundingBox();const vv=await page.evaluate(()=>({y:visualViewport.offsetTop,height:visualViewport.height}));assert.ok(n.y>=vv.y&&n.y+n.height<=vv.y+vv.height);assert.ok(b.y+b.height<=n.y);}assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
async function shot(name){if(page.viewportSize().width>=1024)await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:resolve(evidence,name+'.png'),fullPage:true});}
try{
 await page.goto('https://127.0.0.1:5173/operasional/hari?langkah=pengadaan');
 await expect(page.getByRole('region',{name:'Pengadaan & penerimaan parsial'})).toBeVisible();
 await common('pengadaan',' SYN-order-create ');for(const [label,value] of [['Referensi pesanan',' SYN-ORDER '],['Pemasok eksternal',' SYN-SUPPLIER '],['Status sumber pengadaan','operator_recorded'],['Referensi line','SYN-LINE'],['Kode item','SYN-RICE'],['Satuan asli pesanan','box'],['Basis massa pesanan',''],['Kuantitas dipesan (kosong = missing)','3']])await fill(label,value);
 await page.getByText('Alokasi konteks rencana (opsional, bukan tambahan porsi)',{exact:true}).click();await fill('ID rencana alokasi',P);await fill('Revisi rencana alokasi','1');await fill('Kuantitas alokasi','3');
 await page.getByRole('button',{name:'Buat draft pesanan',exact:true}).click();await expect(page.getByText(/^SYN-ORDER · draft · revisi 1 ·/)).toBeVisible();
 await page.getByLabel('Line tersimpan',{exact:true}).selectOption(L);await common('pengadaan',' SYN-line-edit ');unknownNext=true;
 await page.getByRole('button',{name:'Ubah line terpilih',exact:true}).click();await expect(page.getByText(/UNKNOWN — hasil belum terkonfirmasi/)).toBeVisible();
 const lineAttempt=await page.evaluate(()=>JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('fwi-operation-pending:')))));
 assert.equal(lineAttempt.lookupSubject,'SYN-LINE');assert.equal(lineAttempt.reference,'SYN-line-edit');assert.equal(lineAttempt.identity,'SYN-ORDER');
 const wrong=new URLSearchParams({site_id:A,order_ref:lineAttempt.identity,business_operation_ref:lineAttempt.reference,intent_id:lineAttempt.intentId,action:'line',subject_ref:L});expected404++;
 assert.equal(await page.evaluate(async q=>(await fetch('/p1/v0.1/procurement/orders/lookup?'+q)).status,wrong.toString()),404);
 // FIX02: a late-mounted sibling reconciles; the original editor and draft stay mounted.
 const procurementDraft=await page.getByLabel('Kode item',{exact:true}).elementHandle();const procurementValue=await procurementDraft.inputValue();const crossCount=posts.length;
 await page.getByRole('button',{name:'Pelaksanaan',exact:true}).click();await page.getByRole('button',{name:'Rekonsiliasi pelaksanaan GET saja'}).click();await expect(page.getByRole('region',{name:'Produksi & distribusi penerima'}).getByText(/Commit terkonfirmasi dengan GET/)).toBeVisible();
 await page.getByRole('button',{name:'Pengadaan',exact:true}).click();await expect(page.getByRole('button',{name:'Buka pengadaan dengan GET'})).toBeEnabled();assert.equal(posts.length,crossCount);assert.ok(await procurementDraft.evaluate(el=>el.isConnected));assert.equal(await procurementDraft.inputValue(),procurementValue);await expect(page.getByRole('button',{name:'Rekonsiliasi pengadaan GET saja'})).toHaveCount(0);await page.getByRole('button',{name:'Buka pengadaan dengan GET'}).click();await expect(page.getByText(/^SYN-ORDER · draft · revisi 2 ·/)).toBeVisible();await page.getByRole('button',{name:'Saya meninjau snapshot pengadaan'}).click();checks.push('FIX02 procurement-to-execution-GET-recovery-original-DOM-draft-retained-no-replay');
 // A separate UNKNOWN retains the pre-fix journal compatibility regression below.
 await common('pengadaan','SYN-line-legacy');unknownNext=true;await page.getByRole('button',{name:'Ubah line terpilih',exact:true}).click();await expect(page.getByText(/UNKNOWN — hasil belum terkonfirmasi/)).toBeVisible();
 // Exercise a pre-fix journal, keeping the same committed business identity. No replay.
 await page.evaluate(()=>{const key=Object.keys(sessionStorage).find(k=>k.startsWith('fwi-operation-pending:'));const old=JSON.parse(sessionStorage.getItem(key));delete old.lookupSubject;old.identity=' '+old.identity+' ';old.reference=' '+old.reference+' ';sessionStorage.setItem(key,JSON.stringify(old));});
 const beforeRecovery=posts.length;await page.reload();await page.getByRole('button',{name:'Rekonsiliasi pengadaan GET saja'}).click();await expect(page.getByRole('region',{name:'Pengadaan & penerimaan parsial'}).getByText(/Commit terkonfirmasi dengan GET/)).toBeVisible();assert.equal(posts.length,beforeRecovery);await page.getByRole('button',{name:'Saya meninjau snapshot pengadaan'}).click();checks.push('FIX01-line-ref-not-UUID-lookup-404-negative-legacy-journal-GET-only');
 await common('pengadaan','SYN-order-final');await page.getByRole('button',{name:'Finalisasi pesanan',exact:true}).click();await expect(page.getByText(/finalized · revisi 4/)).toBeVisible();
 await page.getByLabel('Line tersimpan',{exact:true}).selectOption(L);await common('pengadaan','SYN-receive');for(const [label,value] of [['Status sumber pengadaan','operator_recorded'],['Referensi penerimaan','SYN-RECEIPT'],['Waktu penerimaan dengan offset','2026-12-03T07:00:00+08:00'],['Kuantitas diterima (kosong = missing)','1'],['Referensi lot (opsional)','SYN-LOT'],['Kuantitas lot','2.40000000000000000000000000001']])await fill(label,value);
 await page.getByLabel('Satuan asli lot',{exact:true}).selectOption('kg');await page.getByLabel('Basis massa lot',{exact:true}).selectOption('raw');
 await page.getByRole('button',{name:'Catat penerimaan parsial',exact:true}).click();await expect(page.getByText('Selisih -2 · under · Belum tersedia (missing)',{exact:true})).toBeVisible();await expect(page.getByText('Dipesan 3 / diterima 1 / tersisa 2 box',{exact:true})).toBeVisible();await shot('A-procurement-desktop');await page.setViewportSize({width:390,height:640});await geometry(page.getByRole('button',{name:'Catat penerimaan parsial',exact:true}));await shot('A-procurement-mobile');checks.push('A order-line-allocation-final-partial-lot-server-reconciliation');
 await page.getByRole('button',{name:'Pelaksanaan',exact:true}).click();await common('pelaksanaan','SYN-execution');await fill('ID batch produksi tersimpan',E);await fill('ID rencana layanan tersimpan',P);await fill('Revisi rencana tersimpan','1');await page.getByRole('button',{name:'Ikat pelaksanaan produksi',exact:true}).click();await expect(page.getByText(/Batch .*layanan lunch/)).toBeVisible();
 await common('pelaksanaan','SYN-input');await fill('ID lot tersimpan',L);await fill('Kuantitas input lot','0.10000000000000000000000000001');await fill('Satuan asli input','kg');await fill('Basis massa input','raw');await fill('Waktu input/distribusi dengan offset','2026-12-03T08:00:00+08:00');await page.getByRole('button',{name:'Catat pemakaian lot sekali',exact:true}).click();await expect(page.getByText(/Lot .*0.10000000000000000000000000001 kg/)).toBeVisible();
 await common('pelaksanaan','SYN-portions');await fill('Porsi aktual terukur (kosong = missing)','10');await page.getByRole('button',{name:'Catat porsi aktual',exact:true}).click();await expect(page.getByText(/^Batch .* · layanan lunch · revisi 3 ·/)).toBeVisible();
 await common('pelaksanaan','SYN-dispatch');await page.getByLabel('Penerima eksternal rencana',{exact:true}).selectOption('SYN-RECIPIENT');await fill('Porsi distribusi (kosong = missing)','10');await page.getByRole('button',{name:'Catat distribusi tanpa deduction stok',exact:true}).click();await expect(page.getByRole('region',{name:'Observasi SYN-RECIPIENT'})).toBeVisible();await shot('B-execution-mobile');await page.setViewportSize({width:1440,height:900});await shot('B-execution-desktop');checks.push('B exact-string-input-once-actual-portions-external-recipient-no-second-deduction');
 await common('pelaksanaan','SYN-observe');await fill('Pelayanan kumulatif SYN-RECIPIENT (kosong = missing)','0');await fill('Waktu observasi SYN-RECIPIENT dengan offset','2026-12-03T10:00:00+08:00');unknownNext=true;
 const observe=page.getByRole('button',{name:'Simpan observasi SYN-RECIPIENT',exact:true});await observe.click();await expect(page.getByText(/UNKNOWN — hasil belum terkonfirmasi/)).toBeVisible();const count=posts.length;const executionDraft=await page.getByLabel('Pelayanan kumulatif SYN-RECIPIENT (kosong = missing)',{exact:true}).elementHandle();await page.setViewportSize({width:390,height:640});await page.getByRole('button',{name:'Pengadaan',exact:true}).click();await page.getByRole('button',{name:'Rekonsiliasi pengadaan GET saja'}).click();await expect(page.getByRole('region',{name:'Pengadaan & penerimaan parsial'}).getByText(/Commit terkonfirmasi dengan GET/)).toBeVisible();await page.getByRole('button',{name:'Pelaksanaan',exact:true}).click();await expect(page.getByRole('button',{name:'Buka pelaksanaan dengan GET'})).toBeEnabled();assert.ok(await executionDraft.evaluate(el=>el.isConnected));assert.equal(await executionDraft.inputValue(),'0');assert.equal(posts.length,count);await expect(page.getByRole('button',{name:'Rekonsiliasi pelaksanaan GET saja'})).toHaveCount(0);await page.getByRole('button',{name:'Saya meninjau snapshot pelaksanaan'}).click();checks.push('FIX02 execution-to-mounted-procurement-mobile-GET-recovery-original-DOM-zero-draft-retained-no-replay');
 await expect(page.getByText(/pelayanan terakhir 0/)).toBeVisible();await common('pelaksanaan','SYN-observe-eight');await fill('Pelayanan kumulatif SYN-RECIPIENT (kosong = missing)','8');await fill('ID kejadian sisa tersimpan SYN-RECIPIENT',W);await fill('Waktu observasi SYN-RECIPIENT dengan offset','2026-12-03T11:00:00+08:00');await observe.click();await expect(page.getByText(/pelayanan terakhir 8/)).toBeVisible();
 await common('pelaksanaan','SYN-conflict');conflictNext=true;await fill('Pelayanan kumulatif SYN-RECIPIENT (kosong = missing)','9');await observe.click();await expect(page.getByRole('button',{name:'Saya meninjau snapshot pelaksanaan'})).toBeVisible();await expect(page.getByLabel('Pelayanan kumulatif SYN-RECIPIENT (kosong = missing)',{exact:true})).toHaveValue('9');await expect(observe).toBeDisabled();await page.getByRole('button',{name:'Saya meninjau snapshot pelaksanaan'}).click();
 await common('pelaksanaan','SYN-final-dispatch');await page.getByRole('checkbox').check();const final=page.getByRole('button',{name:'Finalisasi dispatch SYN-RECIPIENT',exact:true});await page.setViewportSize({width:390,height:520});await geometry(final);await final.press('Enter');await expect(page.getByText(/FINAL — mutasi dispatch ditutup/)).toBeVisible();await expect(final).toBeDisabled();await shot('C-final-mobile');await page.setViewportSize({width:1440,height:900});await shot('C-final-desktop');checks.push('C zero-cumulative-eight-UNKNOWN-cross-module-GET-only-conflict-preserved-keyboard-final-lock');
 assert.equal(execution.inputs.length,1);assert.equal(execution.served_portions,8);assert.equal(execution.dispatches[0].observations.length,2);assert.deepEqual(execution.dispatches[0].leftover_event_ids,[W]);assert.equal(posts.filter(p=>p.path.endsWith('/inputs')).length,1);assert.ok(!posts.some(p=>p.path.startsWith('/demo/')||p.path.includes('/movements')));
 const switcher=page.getByLabel('Lokasi dapur yang dapat diakses',{exact:true});await switcher.selectOption(B);await expect(page.getByLabel('ID pelaksanaan tersimpan',{exact:true})).toHaveValue('');await expect(page.getByText(/Batch .*layanan lunch/)).toHaveCount(0);checks.push('site-switch-clears-private-snapshot');
 assert.deepEqual(network,[]);assert.deepEqual(errors,[]);assert.equal(expected409,0);assert.equal(expectedAbort,0);assert.equal(expected404,0);console.log(JSON.stringify({status:'PASS',checks,screenshots:6,posts:posts.length,backend:'MOCK_ONLY',TLS:'No TLS handshake or exception; all resources fulfilled in isolated browser context',axe:'NOT_RUN'},null,2));
 await writeFile(resolve(evidence,'browser-results.json'),JSON.stringify({status:'PASS',checks,errors,expectedConsole,unexpectedNetwork:network,posts:posts.map(p=>p.path),backend:'MOCK_ONLY',screenshots:6},null,2));
}catch(error){await page.screenshot({path:resolve(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(resolve(evidence,'browser-results.json'),JSON.stringify({status:'FAIL',checks,error:String(error),errors,backend:'MOCK_ONLY'},null,2));throw error;}
finally{await context.close();await browser.close();}
