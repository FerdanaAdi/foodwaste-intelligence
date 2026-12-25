/** Stage4C browser UI regression over the actual production bundle, synthetic API fixtures only.
 * No listener, TLS exception, backend, migration, password or outbound network.
 * Run after build: node frontend/e2e/ccp-finance-ui.mjs
 */
import {chromium,expect} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dist=resolve(dirname(fileURLToPath(import.meta.url)),'../dist');
const evidence=process.env.FWI_SPPG_EVIDENCE_DIR||resolve(dirname(fileURLToPath(import.meta.url)),'../test-results/stage4c-ui');
await mkdir(evidence,{recursive:true});
const O='11111111-1111-4111-8111-111111111111',A='22222222-2222-4222-8222-222222222222',B='22222222-2222-4222-8222-222222222223',SOP='33333333-3333-4333-8333-333333333333',L='44444444-4444-4444-8444-444444444444',OTHER='dddddddd-dddd-4ddd-8ddd-dddddddddddd',T='2026-12-03T01:00:00+00:00';
const session={principal_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth_context_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',csrf_token:'a'.repeat(64),sites:[A,B].map(site_id=>({site_id,permissions:['service.read','service.create','costref.read','costref.create','event.read','menu.read']}))};
const ME=session.principal_id,headers={'content-type':'application/json','cache-control':'no-store','X-FWI-Principal':ME,'X-FWI-Auth-Context':session.auth_context_id};
let serial=0;const id=()=>`99999999-9999-4999-8999-${String(++serial).padStart(12,'0')}`;
const sops=new Map(),approvals=new Map(),observations=new Map(),entries=new Map(),facts=new Map(),ops=new Map(),intents=[],posts=[],gets=[];let unknownNext=false,conflictNext=false;
const SOP2='33333333-3333-4333-8333-333333333334';let denyNext=false;
sops.set(SOP2,{sop_version_id:SOP2,organization_id:O,site_id:A,sop_ref:'SYN-SOP-COOK',version:1,source_ref:'Synthetic SOP document v2 (fixture only)',service_ref:'lunch',stage:'cooking',original_unit:'C',effective_from:'2026-12-01',effective_until:null,validation_status:'needs_validation',lower_limit:'70',upper_limit:null,actor_principal_id:OTHER,provenance:'Synthetic author fixture',recorded_at:T});
sops.set(SOP,{sop_version_id:SOP,organization_id:O,site_id:A,sop_ref:'SYN-SOP-HOLD',version:1,source_ref:'Synthetic SOP document v1 (fixture only)',service_ref:'lunch',stage:'holding',original_unit:'C',effective_from:'2026-12-01',effective_until:null,validation_status:'needs_validation',lower_limit:'-5',upper_limit:'5',actor_principal_id:OTHER,provenance:'Synthetic author fixture',recorded_at:T});
const sopView=k=>({...sops.get(k),approval:approvals.get(k)??null,note:'n'});
const obsView=k=>{const h=entries.get(k)??[];return {...observations.get(k),revision:h.length?h.at(-1).revision:1,history:h,note:'n'};};
const factView=k=>{const f=facts.get(k),h=f.history,n=[...h].reverse().find(e=>e.kind==='nominal');return {...f,revision:h.length,amount:n.amount,quantity:n.quantity,current_nominal_revision:n.revision,occurred_at:n.occurred_at,occurred_offset:'+08:00',review_status:h.at(-1).kind==='review'?'review_recorded':'not_reviewed',history:h,note:'n'};};
const checks=[],errors=[],network=[],expectedConsole=[];let expected409=0,expectedAbort=0,expected403=0;
const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true});
const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,ignoreHTTPSErrors:false});
const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()!=='error')return;const t=m.text();if(t.includes('status of 409')&&expected409>0){expected409--;expectedConsole.push(t);}else if(t.includes('status of 403')&&expected403>0){expected403--;expectedConsole.push(t);}else if(t.includes('net::ERR_FAILED')&&expectedAbort>0){expectedAbort--;expectedConsole.push(t);}else errors.push(t);});
const fulfill=(route,value,status=200)=>route.fulfill({status,headers,body:JSON.stringify(value)});
await page.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url()),path=url.pathname;
 if(url.origin!=='https://127.0.0.1:5173'){network.push(req.url());await route.abort();return;}
 if(path==='/auth/session')return fulfill(route,session);
 if(path==='/auth/intents'){if(req.method()==='POST'){const intent={intent_id:id(),kind:'p1',site_id:req.postDataJSON().site_id,state:'registered',result_id:null,event_id:null,registered_at:T};intents.push(intent);return fulfill(route,intent,201);}return fulfill(route,intents);}
 if(path.startsWith('/p1/')||path.startsWith('/p2/')||path.startsWith('/demo/')){
  if(!path.startsWith('/p1/v0.1/ccp/')&&!path.startsWith('/p2/v0.1/finance/'))return fulfill(route,{detail:'No fixture'},404);
  if(req.method()==='GET'){gets.push(path+url.search);
   if(url.searchParams.get('site_id')!==A)return fulfill(route,{detail:'not found'},404);
   if(path.endsWith('/lookup')){const intent=intents.find(i=>i.intent_id===url.searchParams.get('intent_id')),op=ops.get(url.searchParams.get('business_operation_ref'));if(!intent||intent.state!=='committed'||!op||op.operation_id!==intent.result_id)return fulfill(route,{detail:'not found'},404);return fulfill(route,{operation_id:op.operation_id,intent_id:intent.intent_id,historical_result:op.result,note:'historical'});}
   const k=path.split('/').at(-1);
   if(path.startsWith('/p1/v0.1/ccp/sops/')&&sops.has(k))return fulfill(route,sopView(k));
   if(path.startsWith('/p1/v0.1/ccp/observations/')&&observations.has(k))return fulfill(route,obsView(k));
   if(path.startsWith('/p2/v0.1/finance/facts/')&&facts.has(k))return fulfill(route,factView(k));
   return fulfill(route,{detail:'not found'},404);
  }
  assert.equal(req.method(),'POST');const b=req.postDataJSON();posts.push({path,body:b});assert.equal(b.site_id,A);assert.equal(b.organization_id,O);assert.equal(b.business_operation_ref,b.business_operation_ref.trim());
  const intent=intents.find(i=>i.intent_id===req.headers()['x-fwi-intent']);assert.ok(intent);const target=path.split('/').at(-2);
  const action=path==='/p1/v0.1/ccp/sops'?'sop':path.endsWith('/approval')?'approve_sop':path==='/p1/v0.1/ccp/observations'?'observation':path.endsWith('/deviations')?'deviation':path.endsWith('/corrections')?'correction':path.endsWith('/verifications')?'verification':path==='/p2/v0.1/finance/facts'?'create':path.endsWith('/revisions')?'revise':path.endsWith('/bindings')?'bind':'review';
  if(action!=='observation')assert.ok(!('operation_date' in b),'forbidden extra field');
  const fingerprint=JSON.stringify({b,action,target}),old=ops.get(b.business_operation_ref);
  if(old){if(old.payload!==fingerprint){expected409++;return fulfill(route,{detail:'business operation conflict'},409);}intent.state='committed';intent.result_id=old.operation_id;return fulfill(route,{...old.result,deduplicated:true});}
  if(conflictNext){conflictNext=false;expected409++;return fulfill(route,{detail:'revision conflict'},409);}
  // Grant check precedes any commit: no intent consumption, no record, no operation journal entry.
  if(denyNext){denyNext=false;expected403++;return fulfill(route,{detail:'Forbidden'},403);}
  if(action==='create'&&[...facts.values()].some(f=>f.fact_ref===b.fact_ref)){expected409++;return fulfill(route,{detail:'Finance fact identity already recorded'},409);}
  let result;
  if(action==='approve_sop'){assert.equal(b.expected_revision,1);const e={entry_id:id(),sop_version_id:target,observation_id:null,parent_entry_id:null,kind:'sop_approval',revision:1,detail:b.validation_evidence,actor_principal_id:ME,provenance:b.provenance,occurred_at:T,recorded_at:T};approvals.set(target,e);result={record:{...e,note:'n'}};}
  else if(action==='observation'){const k=id(),sop=b.sop_version_id?sops.get(b.sop_version_id):null,ok=sop&&approvals.has(b.sop_version_id),v=b.value===null?null:Number(b.value);assert.equal(typeof b.value==='string'||b.value===null,true);
   observations.set(k,{observation_id:k,organization_id:O,site_id:A,observation_ref:b.observation_ref,operation_date:b.operation_date,service_ref:b.service_ref,stage:b.stage,value:b.value,original_unit:b.original_unit,observed_at:'2026-12-03T02:00:00+00:00',observed_offset:'+08:00',instrument_ref:b.instrument_ref,calibration_ref:b.calibration_ref,calibrated_at:b.calibrated_at,calibration_valid_until:b.calibration_valid_until,lot_id:b.lot_id,batch_id:b.batch_id,dispatch_id:b.dispatch_id,sop_version_id:b.sop_version_id,assessment_status:!ok?'needs_validation':v===null?'missing':v<Number(sop.lower_limit)||v>Number(sop.upper_limit)?'outside_validated_limits':'within_validated_limits',actor_principal_id:ME,provenance:b.provenance,recorded_at:T});result={record:obsView(k)};}
  else if(['deviation','correction','verification'].includes(action)){const h=entries.get(target)??[],revision=h.length?h.at(-1).revision:1;if(b.expected_revision!==revision){expected409++;return fulfill(route,{detail:'stale'},409);}const e={entry_id:id(),sop_version_id:null,observation_id:target,parent_entry_id:b.parent_entry_id,kind:action,revision:revision+1,detail:b.detail,actor_principal_id:ME,provenance:b.provenance,occurred_at:b.occurred_at,recorded_at:T};entries.set(target,[...h,e]);result={record:{...e,note:'n'}};}
  else if(action==='create'){const k=id();facts.set(k,{fact_id:k,organization_id:O,site_id:A,fact_ref:b.fact_ref,cost_origin_ref:b.cost_origin_ref,category:b.category,source_document_ref:b.source_document_ref,source_line_ref:b.source_line_ref,source_identity_sha256:'0'.repeat(64),currency:b.currency,original_unit:b.original_unit,mass_basis:b.mass_basis,actor_principal_id:ME,provenance:b.provenance,recorded_at:T,
    history:[{entry_id:id(),fact_id:k,revision:1,kind:'nominal',amount:b.amount,quantity:b.quantity,reviewed_revision:null,reason:'Original source nominal',occurred_at:T,occurred_offset:'+08:00',actor_principal_id:ME,provenance:b.provenance,recorded_at:T}],
    bindings:b.bindings.map(t=>({binding_id:id(),fact_id:k,target_type:t.target_type,target_id:t.target_id,root_ref:'order_line:'+SOP,context:{root_ref:'order_line:'+SOP,order_id:SOP,order_line_id:SOP,receipt_line_id:OTHER,receipt_id:OTHER,lot_id:t.target_id,original_unit:'box',receipt_unit:'box',lot_unit:'kg',lot_mass_basis:'raw'}}))});result={fact:factView(k)};}
  else if(action==='revise'){const f=facts.get(target);assert.equal(b.expected_revision,f.history.length);f.history.push({entry_id:id(),fact_id:target,revision:f.history.length+1,kind:'nominal',amount:b.amount,quantity:b.quantity,reviewed_revision:null,reason:b.reason,occurred_at:b.occurred_at,occurred_offset:'+08:00',actor_principal_id:ME,provenance:b.provenance,recorded_at:T});result={fact:factView(target)};}
  else throw new Error('Unexpected Stage4C action '+action);
  const operation=id(),full={operation_id:operation,deduplicated:false,...result};ops.set(b.business_operation_ref,{operation_id:operation,payload:fingerprint,result:full});intent.state='committed';intent.result_id=operation;
  if(unknownNext){unknownNext=false;expectedAbort++;await route.abort('failed');return;}
  return fulfill(route,full,201);
 }
 const file=(path.startsWith('/assets/')||path.startsWith('/product-icons/'))?resolve(dist,'.'+path):resolve(dist,'index.html');assert.ok(file.startsWith(dist+sep));
 try{const body=await readFile(file);const types={'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.html':'text/html'};await route.fulfill({status:200,contentType:types[extname(file)]||'application/octet-stream',body});}catch{await route.fulfill({status:404,body:'Not found'});}
});
const ccpRegion=()=>page.getByRole('region',{name:'Observasi CCP & SOP berversi'});
async function fill(label,value){await page.getByLabel(label,{exact:true}).fill(value);}
async function common(label,reference){await fill('Referensi operasi '+label,reference);await fill('Provenance '+label,'Synthetic isolated UI fixture');}
async function geometry(button){await button.scrollIntoViewIfNeeded();await button.focus();await expect(button).toBeFocused();await button.click({trial:true});const b=await button.boundingBox();assert.ok(b);const nav=page.getByRole('navigation',{name:'Navigasi cepat'});if(await nav.isVisible()){const n=await nav.boundingBox();const vv=await page.evaluate(()=>({y:visualViewport.offsetTop,height:visualViewport.height}));assert.ok(n.y>=vv.y&&n.y+n.height<=vv.y+vv.height);assert.ok(b.y+b.height<=n.y,'button hidden by bottom nav');}assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');}
async function noVerdict(){const t=await page.locator('main').innerText();assert.ok(!/\bAMAN\b|\bSAFE\b|kepatuhan|compliant/i.test(t),'forbidden verdict label');const total=/.{0,60}\btotal\b.{0,60}/i.exec(t.replace(/Tidak ada total lintas kategori|tanpa total/g,''));assert.equal(total,null,'cross-category total rendered: '+total?.[0]);}
async function shot(name){if(page.viewportSize().width>=1024)await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:resolve(evidence,name+'.png'),fullPage:true});}
try{
 await page.goto('https://127.0.0.1:5173/operasional/hari?langkah=ccp');await expect(ccpRegion()).toBeVisible();
 await fill('ID versi SOP tersimpan',SOP);await page.getByRole('button',{name:'Buka versi SOP dengan GET',exact:true}).click();
 await expect(page.getByText('needs_validation (status saat dicatat, bukan keputusan)',{exact:true})).toBeVisible();await expect(page.getByText('Belum ada keputusan persetujuan',{exact:true})).toBeVisible();
 await common('CCP','SYN-approve');await fill('Bukti validasi SOP','Synthetic validation evidence (fixture)');await page.getByRole('button',{name:'Catat persetujuan versi',exact:true}).click();
 await expect(page.getByText('Persetujuan tercatat',{exact:true})).toBeVisible();await expect(page.getByText(/^Persetujuan tercatat · bukti Synthetic validation evidence/)).toBeVisible();checks.push('SOP initial needs_validation distinct from recorded approval decision with actor/time history');
 // Keyboard: native radio arrows move across the seven ordered stages.
 const first=page.getByRole('radio',{name:/Penerimaan/});await first.focus();for(let i=0;i<4;i++)await page.keyboard.press('ArrowRight');await expect(page.getByRole('radio',{name:/Holding/})).toBeChecked();
 assert.deepEqual(await page.getByRole('radio').evaluateAll(r=>r.map(x=>x.value)),['receiving','storage','preparation','cooking','holding','distribution','consumption']);checks.push('seven ordered CCP stages keyboard radio navigation');
 await common('CCP','SYN-observe');for(const [l,v] of [['Referensi observasi','SYN-OBS-1'],['Layanan observasi','lunch'],['Suhu terukur (kosong = missing)','-7.50'],['Satuan asli observasi','C'],['Waktu observasi dengan offset','2026-12-03T10:00:00+08:00'],['Alat ukur (opsional)','SYN-THERMO-1'],['Referensi kalibrasi (opsional)','SYN-CAL-1'],['ID lot terkait (opsional)',L]])await fill(l,v);
 await page.getByRole('button',{name:'Rujuk versi SOP yang dibuka',exact:true}).click();await expect(page.getByLabel('ID versi SOP dirujuk (opsional)',{exact:true})).toHaveValue(SOP);
 const record=page.getByRole('button',{name:'Catat observasi suhu',exact:true});await record.focus();await page.keyboard.press('Enter');
 const article=page.getByRole('article',{name:'Observasi SYN-OBS-1'});await expect(article.getByText('outside_validated_limits',{exact:true})).toBeVisible();await expect(article.getByText('-7.50 C',{exact:true})).toBeVisible();
 assert.equal(posts.at(-1).body.value,'-7.50');assert.equal(posts.at(-1).body.lot_id,L);
 await common('CCP','SYN-deviation');await fill('Uraian tindak lanjut','Synthetic outside-limit deviation');await fill('Waktu tindak lanjut dengan offset','2026-12-03T10:05:00+08:00');await page.getByRole('button',{name:'Catat deviasi',exact:true}).click();
 await expect(article.getByText('Deviasi',{exact:true})).toBeVisible();const devId=entries.get(posts.at(-1).path.split('/').at(-2)).at(-1).entry_id;
 await page.getByLabel('Deviasi induk untuk koreksi',{exact:true}).selectOption(devId);await common('CCP','SYN-correction');await fill('Uraian tindak lanjut','Synthetic correction');unknownNext=true;
 await page.getByRole('button',{name:'Catat koreksi',exact:true}).click();await expect(page.getByText(/UNKNOWN — hasil belum terkonfirmasi/)).toBeVisible();
 const count=posts.length;await page.reload();const recover=page.getByRole('button',{name:'Rekonsiliasi CCP GET saja',exact:true});await expect(recover).toBeVisible();await expect(page.getByRole('button',{name:'Catat observasi suhu',exact:true})).toBeDisabled();
 await recover.click();await expect(ccpRegion().getByText(/Commit terkonfirmasi dengan GET/)).toBeVisible();assert.equal(posts.length,count);
 await expect(article.getByText('Koreksi',{exact:true})).toBeVisible();await expect(page.getByRole('radio',{name:/Holding/})).toBeChecked();await expect(page.getByRole('heading',{name:'Observasi suhu — Holding'})).toBeVisible();await page.getByRole('button',{name:'Saya meninjau snapshot CCP',exact:true}).click();
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('fwi-operation-pending:')||k.startsWith('fwi-p1-pending:')).length),0);checks.push('UNKNOWN correction reload GET-only lookup recovery without POST replay');
 const corrId=[...entries.values()].flat().find(e=>e.kind==='correction').entry_id;await page.getByLabel('Koreksi induk untuk verifikasi',{exact:true}).selectOption(corrId);await expect(page.getByRole('button',{name:'Catat verifikasi',exact:true})).toBeDisabled();await expect(page.getByText(/Verifikasi harus oleh petugas selain/)).toBeVisible();checks.push('deviation-correction chain; self-verification blocked before POST');
 await noVerdict();await shot('D-ccp-desktop');
 await page.setViewportSize({width:390,height:640});await geometry(page.getByRole('button',{name:'Catat deviasi',exact:true}));await geometry(page.getByRole('radio',{name:/Konsumsi/}));await shot('D-ccp-mobile');checks.push('CCP mobile geometry/no-overflow/bottom-nav clearance');
 // Finance
 await page.setViewportSize({width:1440,height:900});await page.getByRole('button',{name:'Fakta biaya',exact:true}).click();const fin=page.getByRole('region',{name:'Fakta biaya sumber'});await expect(fin).toBeVisible();
 for(const c of ['ACTUAL','ESTIMATE','BUDGET','COMMITMENT','PAYMENT'])await expect(fin.getByText('Belum ada fakta '+c+' dibuka pada sesi ini; bukan Rp0.',{exact:true})).toBeVisible();
 await common('biaya','SYN-fin-create');for(const [l,v] of [['Referensi fakta','SYN-FACT-1'],['Asal biaya','SYN-ORIGIN-1'],['Dokumen sumber','Synthetic invoice 1 (fixture)'],['Line dokumen sumber','line-1'],['Mata uang (kode ISO)','IDR'],['Kuantitas sumber (kosong = missing)','2.500'],['Satuan asli sumber (opsional)','kg'],['Waktu dokumen sumber dengan offset','2026-12-03T07:00:00+08:00'],['Ikatan awal: ID target',L]])await fill(l,v);
 await page.getByLabel('Kategori fakta',{exact:true}).selectOption('ACTUAL');await page.getByLabel('Ikatan awal: jenis target (opsional)',{exact:true}).selectOption('lot');
 const create=page.getByRole('button',{name:'Catat fakta biaya',exact:true});await create.focus();await page.keyboard.press('Enter');
 const card=page.getByRole('article',{name:'Fakta SYN-FACT-1'});await expect(card.getByText('Nominal belum tersedia (missing) — bukan Rp0',{exact:true})).toBeVisible();await expect(card.getByRole('list',{name:'Rantai sumber '+L})).toHaveText('Line pesanan '+SOP+'→ Line penerimaan '+OTHER+'→ Lot penerimaan '+L);
 await common('biaya','SYN-fin-revise');await fill('Nominal revisi (kosong = missing)','125000.50');await fill('Waktu revisi sumber dengan offset','2026-12-03T08:00:00+08:00');await fill('Alasan perubahan/tinjauan','Synthetic corrected invoice');await page.getByRole('button',{name:'Catat revisi nominal',exact:true}).click();
 await expect(card.getByText('125000.50 IDR',{exact:true})).toBeVisible();await expect(card.getByText('2 (revisi fakta 2)',{exact:true})).toBeVisible();
 conflictNext=true;await common('biaya','SYN-fin-stale');await fill('Nominal revisi (kosong = missing)','999');await page.getByRole('button',{name:'Catat revisi nominal',exact:true}).click();
 const ack=page.getByRole('button',{name:'Saya meninjau snapshot biaya',exact:true});await expect(ack).toBeEnabled();await expect(page.getByLabel('Nominal revisi (kosong = missing)',{exact:true})).toHaveValue('999');await expect(page.getByRole('button',{name:'Catat revisi nominal',exact:true})).toBeDisabled();await ack.click();checks.push('finance 409 preserves draft and locks until fresh GET acknowledgement');
 await common('biaya','SYN-fin-zero');for(const [l,v] of [['Referensi fakta','SYN-FACT-2'],['Asal biaya','SYN-ORIGIN-2'],['Dokumen sumber','Synthetic estimate 2 (fixture)'],['Line dokumen sumber','line-2'],['Kuantitas sumber (kosong = missing)',''],['Satuan asli sumber (opsional)',''],['Ikatan awal: ID target',''],['Nominal sumber (kosong = missing)','0']])await fill(l,v);
 await page.getByLabel('Kategori fakta',{exact:true}).selectOption('ESTIMATE');await page.getByLabel('Ikatan awal: jenis target (opsional)',{exact:true}).selectOption('');await create.click();
 const zero=page.getByRole('article',{name:'Fakta SYN-FACT-2'});await expect(zero.getByText('0 IDR',{exact:true})).toBeVisible();await expect(fin.getByText('Belum ada fakta BUDGET dibuka pada sesi ini; bukan Rp0.',{exact:true})).toBeVisible();
 assert.equal(posts.at(-1).body.amount,'0');assert.deepEqual(posts.at(-1).body.bindings,[]);checks.push('five categories separate; explicit zero differs from missing; revisions not summed; binding chain');
 await expect(page.getByRole('button',{name:'Catat tinjauan terpisah',exact:true})).toBeDisabled();
 await noVerdict();await shot('E-finance-desktop');await page.setViewportSize({width:390,height:640});await geometry(page.getByRole('button',{name:'Catat revisi nominal',exact:true}));await geometry(create);await shot('E-finance-mobile');
 await page.setViewportSize({width:390,height:520});await geometry(page.getByRole('button',{name:'Tambah ikatan sumber',exact:true}));checks.push('finance mobile 390x640/520 geometry and keyboard submit');
 // FIX-01 MAJOR2: create409 has no identity; the draft stays editable and the keyboard acknowledgement needs no GET.
 const getsBefore=gets.length;await common('biaya','SYN-fin-dup');await fill('Referensi fakta','SYN-FACT-1');await page.getByLabel('Kategori fakta',{exact:true}).selectOption('ACTUAL');await create.click();
 const dupAck=page.getByRole('button',{name:'Saya meninjau snapshot biaya',exact:true});await expect(dupAck).toBeEnabled();await expect(page.getByText(/Pembuatan ditolak \(409\)/)).toBeVisible();await expect(create).toBeDisabled();
 await fill('Referensi fakta','SYN-FACT-3');await expect(page.getByLabel('Referensi fakta',{exact:true})).toHaveValue('SYN-FACT-3');assert.equal(gets.length,getsBefore,'create409 must not GET without a stored identity');
 await page.setViewportSize({width:390,height:640});await geometry(dupAck);await page.keyboard.press('Enter');await expect(dupAck).toHaveCount(0);await expect(create).toBeEnabled();
 await common('biaya','SYN-fin-dup-fixed');await create.click();await expect(page.getByRole('article',{name:'Fakta SYN-FACT-3'})).toBeVisible();await page.setViewportSize({width:1440,height:900});checks.push('finance create409 editable draft, keyboard acknowledgement, no invented GET, corrected create succeeds');
 // Site switch closes private snapshots in both new panels.
 await page.setViewportSize({width:1440,height:900});const switcher=page.getByLabel('Lokasi dapur yang dapat diakses',{exact:true});await switcher.selectOption(B);
 await expect(page.getByRole('article',{name:'Fakta SYN-FACT-1'})).toHaveCount(0);await page.getByRole('button',{name:'Observasi CCP',exact:true}).click();await expect(page.getByRole('article',{name:'Observasi SYN-OBS-1'})).toHaveCount(0);await expect(page.getByLabel('ID observasi tersimpan',{exact:true})).toHaveValue('');checks.push('site-switch-clears-private-snapshots');
 // FIX-01 MAJOR1: identity-verified 403 is a definitive rejection; journals clear, auth closes per policy, no lock after reload.
 await page.goto('https://127.0.0.1:5173/operasional/hari?langkah=ccp');await page.setViewportSize({width:390,height:640});await expect(ccpRegion()).toBeVisible();
 await fill('ID versi SOP tersimpan',SOP2);await page.getByRole('button',{name:'Buka versi SOP dengan GET',exact:true}).click();await expect(page.getByText('Belum ada keputusan persetujuan',{exact:true})).toBeVisible();
 await common('CCP','SYN-approve-denied');await fill('Bukti validasi SOP','Synthetic evidence without grant');denyNext=true;const deniedCount=posts.length;const approve=page.getByRole('button',{name:'Catat persetujuan versi',exact:true});await geometry(approve);await page.keyboard.press('Enter');
 await expect(ccpRegion()).toHaveCount(0);assert.equal(posts.length,deniedCount+1);assert.equal(approvals.has(SOP2),false);
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('fwi-operation-pending:')||k.startsWith('fwi-p1-pending:')).length),0);await shot('F-403-mobile');
 await page.reload();await expect(ccpRegion()).toBeVisible();await expect(page.getByRole('button',{name:/Rekonsiliasi CCP/})).toHaveCount(0);await expect(page.getByRole('button',{name:'Catat observasi suhu',exact:true})).toBeEnabled();assert.equal(posts.length,deniedCount+1);checks.push('CCP approval 403 definitive: journals cleared, no UNKNOWN lock after reload, no replay');
 assert.deepEqual(network,[]);assert.deepEqual(errors,[]);assert.equal(expected409,0);assert.equal(expectedAbort,0);assert.equal(expected403,0);assert.ok(!posts.some(p=>p.path.startsWith('/demo/')||/movements|valuation|cost-references/.test(p.path)));
 const summary={status:'PASS',checks,screenshots:5,posts:posts.map(p=>p.path),backend:'MOCK_ONLY',TLS:'No TLS handshake or exception; all resources fulfilled in isolated browser context',axe:'NOT_RUN'};console.log(JSON.stringify(summary,null,2));
 await writeFile(resolve(evidence,'browser-results.json'),JSON.stringify({...summary,errors,expectedConsole,unexpectedNetwork:network},null,2));
}catch(error){await page.screenshot({path:resolve(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(resolve(evidence,'browser-results.json'),JSON.stringify({status:'FAIL',checks,error:String(error),errors,backend:'MOCK_ONLY'},null,2));throw error;}
finally{await context.close();await browser.close();}
