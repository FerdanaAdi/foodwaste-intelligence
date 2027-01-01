import {expect} from '@playwright/test';
import {test,login} from './backend-fixture.mjs';
import {join} from 'node:path';
test.use({launchOptions:{chromiumSandbox:true}});
test('SPPG service plans: drafts, conflicts, UNKNOWN, finalization and site isolation',async({page,backend},testInfo)=>{
 test.setTimeout(180000);page.setDefaultTimeout(10000);
 const evidence=name=>process.env.FWI_SPPG_EVIDENCE_DIR?join(process.env.FWI_SPPG_EVIDENCE_DIR,name):testInfo.outputPath(name);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await login(page,backend,'site_a_writer');
 await page.goto('/operasional/produksi');
 await page.getByRole('button',{name:'Menu & resep',exact:true}).click();
 await page.getByLabel('Kode menu',{exact:true}).fill('SYN-PLAN-UI');
 await page.getByLabel('Nama',{exact:true}).fill('Synthetic complete menu');
 const menuResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/p1/v0.1/menus');
 await page.getByRole('button',{name:'Simpan menu',exact:true}).click();
 const menu=await menuResponse;expect(menu.status()).toBe(201);const menuId=(await menu.json()).menu_id;
 await page.goto('/operasional/hari?langkah=distribusi');
 const panel=page.getByRole('region',{name:'Rencana layanan & alokasi porsi'});
 await expect(panel).toBeVisible();
 await expect(panel.getByLabel('Total porsi usulan',{exact:true})).toHaveValue('');
 await panel.getByLabel('Kode layanan',{exact:true}).fill('lunch');
 await expect(panel.getByRole('option',{name:/SYN-PLAN-UI/})).toHaveCount(1);
 await panel.getByRole('combobox',{name:'Menu tersimpan',exact:true}).selectOption(menuId);
 await panel.screenshot({path:evidence('service-menu-catalogue-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await panel.screenshot({path:evidence('service-menu-catalogue-mobile.png')});
 await page.setViewportSize({width:1440,height:900});
 await panel.getByLabel('Total porsi usulan',{exact:true}).fill('10');
 await panel.getByLabel('Referensi operasi bisnis',{exact:true}).fill('SYN-create');
 await panel.getByLabel('Provenance operasi',{exact:true}).fill('Synthetic isolated planning UI test');
 let createPosts=0;
 const createRoute=url=>url.pathname==='/p1/v0.1/service-plans';
 await page.route(createRoute,async route=>{
  if(route.request().method()==='POST'){createPosts++;const response=await route.fetch();expect(response.status()).toBe(201);await route.abort('failed');}
  else await route.continue();
 });
 const created=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/p1/v0.1/service-plans/lookup');
 await panel.getByRole('button',{name:'Simpan draft rencana',exact:true}).click();
 await expect(panel.getByText(/^UNKNOWN —/)).toBeVisible();
 await page.reload();
 await expect(panel.getByText(/UNKNOWN — operasi sebelumnya/)).toBeVisible();
 await panel.getByRole('button',{name:'Rekonsiliasi dengan GET saja',exact:true}).click();
 const saved=await created;expect(saved.status()).toBe(200);const planId=(await saved.json()).plan.plan_id;
 await expect(panel.getByText(/Commit intent terkonfirmasi/)).toBeVisible();expect(createPosts).toBe(1);
 await panel.getByRole('button',{name:'Saya sudah meninjau revisi terbaru',exact:true}).click();
 await page.unroute(createRoute);
 // Reload restores non-authorizing operation metadata, never the operator draft.
 await expect(panel.getByLabel('Total porsi usulan',{exact:true})).toHaveValue('');
 await expect(panel.getByLabel('Provenance operasi',{exact:true})).toHaveValue('');
 await panel.getByLabel('Total porsi usulan',{exact:true}).fill('10');
 await panel.getByLabel('Provenance operasi',{exact:true}).fill('Synthetic next operation after confirmed create');

 await expect(panel.getByText('Belum ada alokasi; bukan 0 porsi.',{exact:true})).toBeVisible();
 await expect(panel.getByRole('button',{name:'Finalisasi rencana seimbang',exact:true})).toBeDisabled();
 await panel.getByLabel('Referensi penerima eksternal',{exact:true}).fill('SYN-RECIPIENT');
 await panel.getByLabel('Alokasi porsi usulan',{exact:true}).fill('0');
 await panel.getByLabel('Referensi operasi bisnis',{exact:true}).fill('SYN-zero');
 await panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true}).click();
 await expect(panel.getByText(/revisi 2/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Finalisasi rencana seimbang',exact:true})).toBeDisabled();
 // An explicit independent API command advances the server, leaving the displayed revision stale.
 const change=await page.evaluate(async id=>{
  const api=await import('/src/backend/service-plans.ts');const p=await api.readServicePlan(id,'2026-12-03');
  const result=await api.writeServicePlan('total','2026-12-03',{total_portions:10,business_operation_ref:'SYN-concurrent-total',provenance:'Synthetic concurrent operator command'},p);
  return result.kind;
 },planId);expect(change).toBe('saved');
 await panel.getByLabel('Alokasi porsi usulan',{exact:true}).fill('10');
 await panel.getByLabel('Referensi operasi bisnis',{exact:true}).fill('SYN-balanced');
 await panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true}).click();
 await expect(panel.getByText(/Konflik revisi\/referensi/)).toBeVisible();
 await expect(panel.getByLabel('Alokasi porsi usulan',{exact:true})).toHaveValue('10');
 await expect(panel.getByText(/revisi 3/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true})).toBeDisabled();
 const planRead=url=>url.pathname==='/p1/v0.1/service-plans/'+planId;
 // A missing GET response is injected without replaying GET through APIRequest's different ingress metadata.
 await page.route(planRead,route=>route.abort('failed'),{times:1});
 await panel.getByRole('button',{name:'Buka snapshot rencana',exact:true}).click();
 await expect(panel.getByText(/Snapshot terbaru belum terverifikasi/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Saya sudah meninjau revisi terbaru',exact:true})).toBeDisabled();
 await expect(panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true})).toBeDisabled();
 await panel.getByRole('button',{name:'Buka snapshot rencana',exact:true}).click();
 await expect(panel.getByText(/Snapshot rencana dibaca/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true})).toBeDisabled();
 await panel.getByRole('button',{name:'Saya sudah meninjau revisi terbaru',exact:true}).click();
 await panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true}).click();
 await expect(panel.getByText(/revisi 4/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Finalisasi rencana seimbang',exact:true})).toBeEnabled();
 // Lose only the response after the real server commits. No automatic POST retry is allowed.
 let posts=0;
 await page.route('**/p1/v0.1/service-plans/'+planId+'/total',async route=>{
  if(route.request().method()==='POST'){posts++;const response=await route.fetch();expect(response.status()).toBe(201);await route.abort('failed');}
  else await route.continue();
 });
 await panel.getByLabel('Referensi operasi bisnis',{exact:true}).fill('SYN-lost-total');
 await panel.getByRole('button',{name:'Simpan total porsi',exact:true}).click();
 await expect(panel.getByText(/^UNKNOWN —/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Simpan total porsi',exact:true})).toBeDisabled();
 await page.reload();
 await expect(panel.getByText(/UNKNOWN — operasi sebelumnya/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Simpan draft rencana',exact:true})).toBeDisabled();
 await panel.getByRole('button',{name:'Rekonsiliasi dengan GET saja',exact:true}).click();
 await expect(panel.getByText(/Commit intent terkonfirmasi/)).toBeVisible();expect(posts).toBe(1);
 await page.unroute('**/p1/v0.1/service-plans/'+planId+'/total');
 await panel.getByRole('button',{name:'Saya sudah meninjau revisi terbaru',exact:true}).click();
 await expect(panel.getByText(/revisi 5/)).toBeVisible();
 await page.setViewportSize({width:1440,height:900});await panel.scrollIntoViewIfNeeded();
 await page.screenshot({path:evidence('service-plan-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await panel.getByLabel('Alokasi porsi usulan',{exact:true}).focus();await page.keyboard.press('Tab');
 await expect(panel.getByLabel('Referensi operasi bisnis',{exact:true})).toBeFocused();
 await page.screenshot({path:evidence('service-plan-mobile.png'),fullPage:true});
 await panel.getByRole('button',{name:'Finalisasi rencana seimbang',exact:true}).scrollIntoViewIfNeeded();
 await page.screenshot({path:evidence('service-plan-mobile-actions.png')});
 await panel.getByLabel('Referensi operasi bisnis',{exact:true}).fill('SYN-final');
 await panel.getByLabel('Provenance operasi',{exact:true}).fill('Synthetic finalization after confirmed GET reconciliation');
 await panel.getByRole('button',{name:'Finalisasi rencana seimbang',exact:true}).click();
 await expect(panel.getByText(/· FINAL/)).toBeVisible();
 await expect(panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true})).toBeDisabled();
 await page.evaluate(async()=>{const auth=await import('/src/backend/auth.ts');await auth.logout();});
 await login(page,backend,'site_b_writer');
 await page.goto('/operasional/hari?langkah=distribusi');
 await expect(panel.getByRole('combobox',{name:'Menu tersimpan',exact:true})).toBeEnabled();
 await expect(panel.getByRole('option',{name:/SYN-PLAN-UI/})).toHaveCount(0);
 await panel.getByLabel('ID rencana tersimpan',{exact:true}).fill(planId);
 await panel.getByRole('button',{name:'Buka snapshot rencana',exact:true}).click();
 await expect(panel.getByText(/HTTP 404/)).toBeVisible();
 await expect(panel.getByText('SYN-RECIPIENT',{exact:true})).toHaveCount(0);
 expect(errors).toEqual([]);
});


test('service plan mobile clearance without database or migrations',async({page},testInfo)=>{
 const A='22222222-2222-4222-8222-222222222222',P='11111111-aaaa-4111-8111-111111111111',M='33333333-3333-4333-8333-333333333333';
 const session={principal_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth_context_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',csrf_token:'a'.repeat(64),sites:[{site_id:A,permissions:['service.read','service.create','menu.read']}]};
 const stamp='2026-12-03T01:00:00Z';
 const plan={plan_id:P,organization_id:'11111111-1111-4111-8111-111111111111',site_id:A,operation_date:'2026-12-03',service_ref:'SYN-layout',menu_id:M,total_portions:10,allocated_portions:10,missing_allocations:0,status:'draft',revision:1,provenance:'Synthetic HTTP fixture — layout only',recorded_at:stamp,finalized_at:null,allocations:[{allocation_id:'55555555-5555-4555-8555-555555555555',recipient_ref:'SYN-RECIPIENT',allocated_portions:10,provenance:'Synthetic fixture',recorded_at:stamp}]};
 let finalPosts=0;
 await page.route(url=>url.pathname.startsWith('/auth/')||url.pathname.startsWith('/p1/'),async route=>{
  const path=new URL(route.request().url()).pathname;
  if(route.request().method()==='POST'&&path==='/auth/intents'){
   await route.fulfill({status:201,headers:{'content-type':'application/json','X-FWI-Principal':session.principal_id,'X-FWI-Auth-Context':session.auth_context_id},body:JSON.stringify({intent_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',state:'registered'})});return;
  }
  if(route.request().method()==='POST'&&path==='/p1/v0.1/service-plans/'+P+'/finalize'){
   finalPosts++;plan.status='finalized';plan.revision=2;plan.finalized_at=stamp;
   await route.fulfill({status:201,headers:{'content-type':'application/json','X-FWI-Principal':session.principal_id,'X-FWI-Auth-Context':session.auth_context_id},body:JSON.stringify({operation_id:'44444444-4444-4444-8444-444444444444',deduplicated:false,plan})});return;
  }
  let value=path==='/auth/session'?session:path==='/auth/intents'?[]:path==='/p1/v0.1/menus'?[{menu_id:M,organization_id:plan.organization_id,site_id:A,menu_code:'SYN-layout',name:'Synthetic layout menu',recorded_at:stamp}]:path==='/p1/v0.1/service-plans/'+P?plan:null;
  await route.fulfill({status:value?200:404,headers:{'content-type':'application/json','cache-control':'no-store','X-FWI-Principal':session.principal_id,'X-FWI-Auth-Context':session.auth_context_id},body:JSON.stringify(value??{detail:'not found'})});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/operasional/hari?langkah=distribusi');
 const panel=page.getByRole('region',{name:'Rencana layanan & alokasi porsi'});
 await panel.getByLabel('ID rencana tersimpan',{exact:true}).fill(P);
 await panel.getByRole('button',{name:'Buka snapshot rencana',exact:true}).click();
 const final=panel.getByRole('button',{name:'Finalisasi rencana seimbang',exact:true});
 await expect(final).toBeEnabled();
 // Controlled legacy-vh divergence: desktop emulation cannot render mobile browser chrome.
 // Override only the original base-layer minimum; leave dvh and utility cascade intact.
 const legacyMinimum=await page.addStyleTag({content:'@layer base { .fx { min-height: calc(100vh + 120px); } }'});
 for(const {width,height,inset} of [{width:390,height:640,inset:0},{width:360,height:740,inset:24},{width:390,height:520,inset:24},{width:768,height:900,inset:0},{width:1440,height:844,inset:0}]){
  await page.setViewportSize({width,height});
  const nav=page.getByRole('navigation',{name:'Navigasi cepat'});
  if(width<1024)await nav.evaluate((el,inset)=>{el.style.paddingBottom=inset+'px';},inset);
  await page.evaluate(()=>window.scrollTo(0,0));
  if(width<1024){
   const bounds=await nav.boundingBox(),vv=await page.evaluate(()=>({x:visualViewport.offsetLeft,y:visualViewport.offsetTop,width:visualViewport.width,height:visualViewport.height}));
   console.log('INITIAL_NAV_GEOMETRY',JSON.stringify({width,height,inset,nav:bounds,visualViewport:vv}));
   await page.screenshot({path:process.env.FWI_SPPG_EVIDENCE_DIR?join(process.env.FWI_SPPG_EVIDENCE_DIR,'initial-nav-'+width+'-'+height+'.png'):testInfo.outputPath('initial-nav.png')});
   expect(bounds.y+bounds.height).toBeLessThanOrEqual(vv.y+vv.height);
  }
  await final.evaluate(el=>el.scrollIntoView({block:'end'}));
  await final.scrollIntoViewIfNeeded();
  const evidence=process.env.FWI_SPPG_EVIDENCE_DIR?join(process.env.FWI_SPPG_EVIDENCE_DIR,'viewport-'+width+'-'+height+'.png'):testInfo.outputPath('viewport-'+width+'-'+height+'.png');
  await page.screenshot({path:evidence});
  const box=await final.boundingBox();
  expect(box).not.toBeNull();
  if(width<1024){
   const n=await nav.boundingBox(),vv=await page.evaluate(()=>({x:visualViewport.offsetLeft,y:visualViewport.offsetTop,width:visualViewport.width,height:visualViewport.height}));
   expect(n).not.toBeNull();
   console.log('VIEWPORT_GEOMETRY',JSON.stringify({width,height,inset,nav:n,visualViewport:vv,button:box,model:'base-layer legacy-vh +120px'}));
   expect(n.x).toBeGreaterThanOrEqual(vv.x);expect(n.y).toBeGreaterThanOrEqual(vv.y);
   expect(n.x+n.width).toBeLessThanOrEqual(vv.x+vv.width);
   expect(n.y+n.height).toBeLessThanOrEqual(vv.y+vv.height);
   expect(box.y+box.height).toBeLessThanOrEqual(n.y);
  }
  expect(await final.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.bottom-2)===el;})).toBe(true);
  await final.focus();await expect(final).toBeFocused();
  await final.click({trial:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await legacyMinimum.evaluate(el=>el.remove());
 await page.setViewportSize({width:390,height:844});
 await panel.getByLabel('Referensi operasi bisnis',{exact:true}).fill('SYN-layout-final');
 await panel.getByLabel('Provenance operasi',{exact:true}).fill('Synthetic layout keyboard confirmation');
 await panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true}).focus();
 await page.keyboard.press('Tab');await expect(final).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(panel.getByText(/· FINAL/)).toBeVisible();
 expect(finalPosts).toBe(1);
 await expect(panel.getByRole('button',{name:'Simpan alokasi penerima',exact:true})).toBeDisabled();
});
