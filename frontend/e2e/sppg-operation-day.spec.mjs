import {expect} from '@playwright/test';
import {test,login,SITE_B} from './backend-fixture.mjs';
import {join} from 'node:path';
// Existing HTTPS/UUID PostgreSQL harness. Never imports public facts as transactional data.
test.use({launchOptions:{chromiumSandbox:true}});
test('SPPG vertical: public context, explicit synthetic writes, audit and site isolation',async({page,backend},testInfo)=>{
 test.setTimeout(180000);
 page.setDefaultTimeout(10000);
 const evidencePath=name=>process.env.FWI_SPPG_EVIDENCE_DIR
  ? join(process.env.FWI_SPPG_EVIDENCE_DIR,name) : testInfo.outputPath(name);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await login(page,backend,'site_a_writer');
 await page.goto('/operasional/hari');
 await expect(page.getByRole('heading',{name:'Hari operasi SPPG'})).toBeVisible();
 await expect(page.locator('[data-fact-id]')).toHaveCount(30);
 await expect(page.locator('[data-fact-id="GK_PORTIONS"]')).toContainText('DIKLAIM');
 await expect(page.locator('[data-fact-id="GK_PORTIONS"]')).toContainText('1.321');
 const readOnly=await backend.snapshot();
 expect(readOnly.sha256).toBe(backend.baseline.sha256);
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:evidencePath('hari-operasi-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:evidencePath('hari-operasi-mobile.png'),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Distribusi penerima',exact:true}).click();
 await expect(page.getByText('SMKN 2 Samarinda',{exact:true})).toBeVisible();
 await expect(page.getByText('Alokasi porsi: belum tersedia (missing), bukan 0.',{exact:true})).toHaveCount(4);
 await expect(page.getByLabel('Jumlah dikirim (kg)',{exact:true})).toHaveValue('');
 // Test-only measured dispatch, not a claimed allocation to any public institution.
 await page.getByText('Gunakan referensi tersimpan',{exact:true}).first().click();
 await page.getByLabel('UUID site tujuan',{exact:true}).fill(SITE_B);
 await page.getByLabel('Jumlah dikirim (kg)',{exact:true}).fill('2.5');
 await page.getByLabel('Waktu pengiriman: tanggal',{exact:true}).fill('2026-12-03');
 await page.getByLabel('Waktu pengiriman: jam',{exact:true}).fill('08:30');
 await page.getByLabel('Waktu pengiriman: offset',{exact:true}).fill('+08:00');
 const dispatched=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/p1/v0.1/deliveries');
 await page.getByRole('button',{name:'Simpan pengiriman',exact:true}).click();
 const deliveryResponse=await dispatched;expect(deliveryResponse.status()).toBe(201);
 const delivery=await deliveryResponse.json();expect(Number(delivery.dispatch_quantity)).toBe(2.5);
 await page.getByRole('button',{name:'Pencatatan sisa',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Catat kejadian',exact:true})).toBeVisible();
 await expect(page.getByLabel('Tanggal kegiatan dapur',{exact:true})).toHaveValue('2026-12-03');
 await page.locator('input[type=radio][value=actual_loss_discard]').check();
 await page.getByLabel('Kapan terjadi?, tanggal',{exact:true}).fill('2026-12-03');
 await page.getByLabel('Kapan terjadi?, jam',{exact:true}).fill('12:05');
 await page.getByLabel('Kapan terjadi?, zona waktu',{exact:true}).selectOption('+08:00');
 const created=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/demo/v0.1/events');
 await page.getByRole('button',{name:'Simpan kejadian',exact:true}).click();
 const eventResponse=await created;expect(eventResponse.status()).toBe(201);
 const event=await eventResponse.json();
 expect(event.operation_date).toBe('2026-12-03');
 await expect(page).toHaveURL(new RegExp('/operasional/hari\\?langkah=sisa&kejadian='+event.event_id));
 for(const [status,gross,tare,net] of [['missing',null,null,null],['measured_zero','0','0','0'],['observed','0.35','0.10','0.25']]){
  await expect(page.getByRole('heading',{name:'Tambah pengukuran',exact:true})).toBeVisible();
  await page.locator('input[type=radio][value='+status+']').check();
  await page.getByLabel('Pangan dalam keadaan apa saat ditimbang?',{exact:true}).selectOption('as_served');
  if(gross!==null){
   await page.getByLabel('Berat total (kg)',{exact:true}).fill(gross);
   await page.getByLabel('Berat wadah (kg)',{exact:true}).fill(tare);
   await page.getByLabel('Berat pangan (kg)',{exact:true}).fill(net);
  }
  await page.getByLabel('Cara berat diperoleh',{exact:true}).fill('Timbangan sintetis terisolasi');
  await page.getByLabel('Asal data',{exact:true}).fill('FWI-SPPG-VERTICAL-01 fixture uji; bukan realisasi Gunung Kelua');
  await page.getByLabel('Kapan diukur?, tanggal',{exact:true}).fill('2026-12-03');
  await page.getByLabel('Kapan diukur?, jam',{exact:true}).fill('12:10');
  await page.getByLabel('Kapan diukur?, zona waktu',{exact:true}).selectOption('+08:00');
  const added=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/demo/v0.1/events/'+event.event_id+'/measurements');
  await page.getByRole('button',{name:'Simpan pengukuran',exact:true}).click();
  const response=await added;expect(response.status()).toBe(201);
  const m=await response.json();expect(m.event_id).toBe(event.event_id);
  expect(m.observation_status).toBe(status);expect(m.original_unit).toBe('kg');
  if(net===null)expect(m.net).toBeNull();else expect(Number(m.net)).toBe(Number(net));
  await expect(page.getByText('Pengukuran tersimpan pada kejadian yang sama.',{exact:true})).toBeVisible();
 }
 await page.getByRole('button',{name:'Audit',exact:true}).click();
 const detail=page.getByRole('article',{name:'Rincian kejadian'});
 await expect(detail).toContainText('3 pengukuran pada kejadian ini.');
 await expect(detail).toContainText('tidak dijumlahkan');
 await expect(detail).toContainText('Belum ada angka berat');
 await expect(detail).toContainText('Ditimbang, hasil nol');
 await page.screenshot({path:evidencePath('audit-pengukuran.png'),fullPage:true});
 const snap=await backend.snapshot();
 expect(snap.counts.waste_events).toBe(backend.baseline.counts.waste_events+1);
 expect(snap.counts.measurements).toBe(backend.baseline.counts.measurements+3);
 const audits=snap.data.audit_events.filter(a=>a.event_id===event.event_id);
 expect(audits).toHaveLength(4);
 expect(audits.every(a=>a.actor_principal_id&&a.actor===a.actor_principal_id&&a.recorded_at)).toBe(true);
 // Separate browser contexts: no copying session cookies or tokens.
 const reader=await page.context().browser().newContext({baseURL:'https://127.0.0.1:5173',ignoreHTTPSErrors:process.env.FWI_TEST_TEMPORARY_TLS==='1'});
 const foreign=await page.context().browser().newContext({baseURL:'https://127.0.0.1:5173',ignoreHTTPSErrors:process.env.FWI_TEST_TEMPORARY_TLS==='1'});
 try{
  const rp=await reader.newPage();await login(rp,backend,'site_a_reader');await rp.goto('/operasional/hari?langkah=sisa');
  await expect(rp.getByText('Akun ini hanya dapat membaca',{exact:true})).toBeVisible();
  await expect(rp.getByRole('button',{name:'Simpan kejadian',exact:true})).toHaveCount(0);
  const fp=await foreign.newPage();await login(fp,backend,'site_b_writer');
  const forbidden=await fp.request.get('/demo/v0.1/events/'+event.event_id);
  expect([403,404]).toContain(forbidden.status());
  const privateMarker='FWI-SPPG-VERTICAL-01 fixture uji; bukan realisasi Gunung Kelua';
  // Remember even a transient disclosure during loading, not just the final DOM.
  await fp.addInitScript(marker=>{
   window.__fwiPrivateLeak=false;
   new MutationObserver(()=>{
    if(document.body?.textContent?.includes(marker))window.__fwiPrivateLeak=true;
   }).observe(document,{childList:true,subtree:true,characterData:true});
  },privateMarker);
  // Either private read can finish first; a denied sibling may be aborted by auth invalidation.
  const deniedRead=fp.waitForResponse(r=>r.request().method()==='GET'&&
   ['/demo/v0.1/events/'+event.event_id,'/demo/v0.1/events/'+event.event_id+'/measurements'].includes(new URL(r.url()).pathname));
  await fp.goto('/operasional/hari?langkah=audit&kejadian='+event.event_id);
  expect([403,404]).toContain((await deniedRead).status());
  const loginFinal=fp.getByRole('heading',{name:'Masuk',exact:true});
  const denialFinal=fp.getByRole('alert').filter({hasText:'Kejadian tidak dapat dibuka'});
  await expect(loginFinal.or(denialFinal)).toBeVisible();
  await expect(fp.getByRole('status').filter({hasText:/Memuat|Memeriksa sesi/})).toHaveCount(0);
  expect(await fp.evaluate(()=>window.__fwiPrivateLeak)).toBe(false);
  await expect(fp.getByText(privateMarker,{exact:false})).toHaveCount(0);
 }finally{await reader.close();await foreign.close();}
 await testInfo.attach('vertical-summary',{body:JSON.stringify({event_id:event.event_id,delivery_id:delivery.delivery_id,measurements:3,audit_records:4,public_fixture_imported:false,site_isolation:true,errors}),contentType:'application/json'});
 expect(errors).toEqual([]);
});
