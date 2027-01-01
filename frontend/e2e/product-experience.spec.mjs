import { expect } from '@playwright/test';
import { test, login } from './backend-fixture.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const pages=[['start','/backend-start'],['ledger','/backend-demo/ledger'],['capture','/backend-demo/capture'],['evidence','/backend-demo/evidence'],['review','/backend-demo/review'],['quality','/backend-demo/data-quality'],['export','/backend-demo/export'],['operations','/backend-operations'],['production','/backend-production'],['distribution','/backend-distribution'],['insights','/backend-insights'],['membership','/backend-demo/memberships'],['master','/backend-demo/master']];
test('DEMO scenario: product experience actual authenticated pages at four viewport widths',async({page,backend})=>{
 test.setTimeout(180000);
 await login(page,backend,'site_a_writer');
 const faults=[];page.on('pageerror',e=>faults.push(e.message));
 const before=await backend.snapshot();
 const dir=process.env.FWI_PRODUCT_SCREENSHOTS_DIR;if(dir)mkdirSync(dir,{recursive:true});
 for(const width of [1440,1280,768,390]){
  await page.setViewportSize({width,height:900});
  for(const [name,path] of pages){await page.goto(path);await page.waitForLoadState('networkidle');await expect(page.locator('#main-content').getByRole('heading').first()).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),`${name} ${width}`).toBeLessThanOrEqual(1);if(dir)await page.screenshot({path:join(dir,`${width}-${name}.png`),fullPage:true});}
  if(width===390){await page.getByRole('button',{name:'Buka navigasi'}).click();await expect(page.getByRole('link',{name:'Lihat Riwayat',exact:true})).toBeVisible();await page.getByRole('link',{name:'Lihat Riwayat',exact:true}).click();await expect(page.getByRole('button',{name:'Buka navigasi'})).toHaveAttribute('aria-expanded','false');}
 }
 await page.setViewportSize({width:1440,height:900});await page.getByRole('button',{name:'Cari halaman'}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByLabel('Nama halaman').fill('Produksi');await page.getByRole('dialog').getByRole('button',{name:'Produksi',exact:true}).click();await expect(page).toHaveURL(/backend-production/);await expect(page.getByRole('dialog')).not.toBeVisible();
 expect(faults).toEqual([]);const after=await backend.snapshot();expect(after.counts).toEqual(before.counts);expect(after.data.audit_events.length).toBe(before.data.audit_events.length);expect(after.data).toEqual(before.data);
});
