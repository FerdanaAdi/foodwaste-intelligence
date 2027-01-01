import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter, useLocation} from 'react-router';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import App from '@/App';
import {publicOperationDay, dayFacts, externalFacts} from '@/product/adapters/publicOperationDay';
import {installDomainFetch, prepareSession, sessionA} from './backend-auth-fixture';
const E='00000000-0000-4000-8000-000000000901';
const event={event_id:E,organization_id:'11111111-1111-4111-8111-111111111111',site_id:sessionA.sites[0].site_id,event_type:'actual_loss_discard',stage_code:'serving',operation_date:'2026-12-03',occurred_at:'2026-12-03T12:00:00+08:00',recorded_at:'2026-12-21T00:00:00Z'};
const measurement=(over:Record<string,unknown>={})=>({measurement_id:'00000000-0000-4000-8000-000000000902',event_id:E,gross:null,tare:null,net:null,original_unit:'kg',mass_basis:'as_served',observation_status:'missing',measurement_method:'Timbangan uji',provenance:'Input sintetis terisolasi',measured_at:'2026-12-03T12:05:00+08:00',recorded_at:'2026-12-21T00:00:00Z',...over});
const json=(value:unknown,status=200)=>({status,ok:status<300,json:async()=>value}) as Response;
function serve(extra:(path:string,options?:RequestInit)=>Response|undefined=()=>undefined){
 return installDomainFetch(async(path,options)=>{
  const custom=extra(path,options);if(custom)return custom;
  if(path.startsWith('/demo/v0.1/events?'))return json({events:[event],total:1,page:1,page_size:20});
  if(path==='/demo/v0.1/events/'+E)return json(event);
  if(path==='/demo/v0.1/events/'+E+'/measurements')return json([]);
  return json({detail:'not found'},404);
 });
}
function Position(){return <output aria-label="URL">{useLocation().pathname+useLocation().search}</output>}
function mount(query=''){return render(<MemoryRouter initialEntries={['/operasional/hari'+query]}><App/><Position/></MemoryRouter>);}
const writes=(f:ReturnType<typeof serve>)=>f.mock.calls.filter(c=>(c[1] as RequestInit|undefined)?.method==='POST'&&!String(c[0]).startsWith('/auth/'));
beforeEach(async()=>{sessionStorage.clear();await prepareSession();});
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();});
it('renders the unchanged 30 source facts with exact statuses and no inferred operational records',async()=>{
 const f=serve();const view=mount();
 await screen.findByRole('heading',{name:'Hari operasi SPPG'});
 expect(dayFacts).toHaveLength(20);expect(externalFacts).toHaveLength(10);
 expect(publicOperationDay.facts.filter(f=>f.provenance.status==='TERUJI')).toHaveLength(10);
 expect(publicOperationDay.facts.filter(f=>f.provenance.status==='DIKLAIM')).toHaveLength(20);
 expect(view.container.querySelectorAll('[data-fact-id]')).toHaveLength(30);
 expect(view.container.textContent).not.toMatch(/\u00c2|\u00c3|\u00e2\u20ac/);
 const portions=view.container.querySelector('[data-fact-id="GK_PORTIONS"]')!;
 expect(portions).toHaveTextContent('1.321');expect(portions).toHaveTextContent('DIKLAIM');
 expect(portions).toHaveTextContent('Buka sumber publik');expect(screen.getByText(/Metadata artikel Kolaka: 2027/)).toBeInTheDocument();
 expect(writes(f)).toHaveLength(0);
});
it('keeps recipients and missing allocations separate from distribution kg and never prefills 1321',async()=>{
 const f=serve();mount();await screen.findByRole('heading',{name:'Hari operasi SPPG'});
 fireEvent.click(screen.getByRole('button',{name:'Distribusi penerima'}));
 expect(await screen.findByRole('heading',{name:'Penerima yang dilaporkan'})).toBeVisible();
 expect(screen.getByText('SMKN 2 Samarinda')).toBeVisible();
 expect(screen.getAllByText('Alokasi porsi: belum tersedia (missing), bukan 0.')).toHaveLength(4);
 expect(screen.getByText(/Kuantitas distribusi adalah kg/)).toBeVisible();
 expect(screen.queryByDisplayValue('1321')).toBeNull();expect(writes(f)).toHaveLength(0);
});
it('prefills only the operation date; invalid capture is blocked without a request and survives step changes',async()=>{
 const f=serve();mount('?langkah=sisa');
 await screen.findByRole('heading',{name:'Catat kejadian'});
 expect(screen.getByLabelText('Tanggal kegiatan dapur')).toHaveValue('2026-12-03');
 expect(screen.getByLabelText('Kapan terjadi?, tanggal')).toHaveValue('');
 fireEvent.click(screen.getByRole('button',{name:'Simpan kejadian'}));
 expect(await screen.findByText(/Periksa 2 isian/)).toBeVisible();expect(writes(f)).toHaveLength(0);
 fireEvent.change(screen.getByLabelText('Kapan terjadi?, tanggal'),{target:{value:'2026-12-03'}});
 fireEvent.click(screen.getByRole('button',{name:'Hari operasi'}));
 fireEvent.click(screen.getByRole('button',{name:'Pencatatan sisa'}));
 expect(screen.getByLabelText('Kapan terjadi?, tanggal')).toHaveValue('2026-12-03');
});
it('saves an explicit event on the authorized site and preserves the vertical route for measurement',async()=>{
 const user=userEvent.setup();
 let body:Record<string,unknown>={};
 const f=serve((path,options)=>{if(path==='/demo/v0.1/events'&&options?.method==='POST'){body=JSON.parse(String(options.body));return json({...event,...body},201);}});
 mount('?langkah=sisa');await screen.findByRole('heading',{name:'Catat kejadian'});
 fireEvent.click(screen.getAllByRole('radio').find(r=>(r as HTMLInputElement).value==='actual_loss_discard')!);
 fireEvent.change(screen.getByLabelText('Kapan terjadi?, tanggal'),{target:{value:'2026-12-03'}});
 fireEvent.change(screen.getByLabelText('Kapan terjadi?, jam'),{target:{value:'12:00'}});
 fireEvent.change(screen.getByLabelText('Kapan terjadi?, zona waktu'),{target:{value:'+08:00'}});
 await user.click(screen.getByRole('button',{name:'Simpan kejadian'}));
 await screen.findByRole('heading',{name:'Tambah pengukuran'});
 expect(body).toMatchObject({site_id:sessionA.sites[0].site_id,operation_date:'2026-12-03',occurred_at:'2026-12-03T12:00:00+08:00'});
 expect(body).not.toHaveProperty('net');expect(body).not.toHaveProperty('dispatch_quantity');
 expect(screen.getByLabelText('URL')).toHaveTextContent('/operasional/hari?langkah=sisa&kejadian='+E);
 expect(writes(f)).toHaveLength(1);
});
it.each(['missing','measured_zero'] as const)('sends %s with explicit provenance while retaining the same event identity',async status=>{
 const user=userEvent.setup();let body:Record<string,unknown>={};
 const f=serve((path,options)=>{if(path==='/demo/v0.1/events/'+E+'/measurements'&&options?.method==='POST'){body=JSON.parse(String(options.body));return json(measurement(body),201);}});
 mount('?langkah=sisa&kejadian='+E);
 await screen.findByRole('heading',{name:'Tambah pengukuran'});
 const radios=screen.getAllByRole('radio');fireEvent.click(radios.find(r=>(r as HTMLInputElement).value===status)!);
 await user.selectOptions(screen.getByLabelText('Pangan dalam keadaan apa saat ditimbang?'),'as_served');
 if(status==='measured_zero')for(const label of ['Berat total (kg)','Berat wadah (kg)','Berat pangan (kg)'])fireEvent.change(screen.getByLabelText(label),{target:{value:'0'}});
 fireEvent.change(screen.getByLabelText('Cara berat diperoleh'),{target:{value:'Timbangan uji'}});
 fireEvent.change(screen.getByLabelText('Asal data'),{target:{value:'Input sintetis terisolasi'}});
 fireEvent.change(screen.getByLabelText('Kapan diukur?, tanggal'),{target:{value:'2026-12-03'}});
 fireEvent.change(screen.getByLabelText('Kapan diukur?, jam'),{target:{value:'12:05'}});
 fireEvent.change(screen.getByLabelText('Kapan diukur?, zona waktu'),{target:{value:'+08:00'}});
 fireEvent.click(screen.getByRole('button',{name:'Simpan pengukuran'}));
 await screen.findByText('Pengukuran tersimpan pada kejadian yang sama.');
 expect(body).toMatchObject({net:status==='missing'?null:'0',original_unit:'kg',mass_basis:'as_served',observation_status:status,provenance:'Input sintetis terisolasi'});
 expect(writes(f)).toHaveLength(1);expect(String(writes(f)[0][0])).toContain(E+'/measurements');
});
it('reads audit source timestamps and separate measurements without domain writes',async()=>{
 const f=serve(path=>path==='/demo/v0.1/events/'+E+'/measurements'?json([measurement(),measurement({measurement_id:'00000000-0000-4000-8000-000000000903',observation_status:'measured_zero',gross:'0',tare:'0',net:'0'})]):undefined);
 mount('?langkah=audit&kejadian='+E);
 const detail=await screen.findByRole('article',{name:'Rincian kejadian'});
 await waitFor(()=>expect(within(detail).getAllByText(/Input sintetis terisolasi/)).toHaveLength(2));
 expect(detail).toHaveTextContent(/tidak dijumlahkan/i);
 expect(writes(f)).toHaveLength(0);
});
it('fails closed on unauthorized private source instead of using public facts as a fallback',async()=>{
 const f=serve(path=>path.includes(E)?json({detail:'forbidden'},403):undefined);
 mount('?langkah=audit&kejadian='+E);
 await screen.findByRole('heading',{name:'Masuk',level:1});
 expect(screen.queryByRole('article',{name:'Rincian kejadian'})).toBeNull();
 expect(screen.queryByText('Input sintetis terisolasi')).toBeNull();
 expect(writes(f)).toHaveLength(0);
});
