import {act,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router';
import {beforeEach,expect,it,vi} from 'vitest';
import BackendOperationsPage from '@/pages/BackendOperationsPage';
import {TaskNavigation,ReferenceField} from '@/components/workspace/TaskNavigation';
const mocks=vi.hoisted(()=>({read:vi.fn(),write:vi.fn(),auth:{phase:'ready',site:'22222222-2222-4222-8222-222222222222',generation:1}}));
vi.mock('@/backend/auth',()=>({authSnapshot:()=>mocks.auth,subscribeAuth:()=>()=>{},permits:()=>true}));
vi.mock('@/backend/p1',async()=>({...await vi.importActual<typeof import('@/backend/p1')>('@/backend/p1'),readReceipts:async()=>[],readKpiCatalogue:async()=>[],readDispositions:(...args:unknown[])=>mocks.read(...args),createBackendDisposition:(...args:unknown[])=>mocks.write(...args)}));
vi.mock('@/components/workspace/EventPicker',()=>({EventPicker:({onSelect}:{onSelect:(event:{event_id:string})=>void})=><button onClick={()=>onSelect({event_id:'33333333-3333-4333-8333-333333333332'})}>Pilih kejadian B</button>}));
beforeEach(()=>{mocks.read.mockReset();mocks.write.mockReset();});
it('uses named keyboard-operable task buttons without submitting a surrounding form',()=>{const changed=vi.fn(),submit=vi.fn(e=>e.preventDefault());render(<form onSubmit={submit}><TaskNavigation label="Pekerjaan" tasks={[{id:'a',title:'Terima',description:'Catat bahan'},{id:'b',title:'Periksa',description:'Baca sumber'}]} value="a" onChange={changed}/></form>);fireEvent.click(screen.getByRole('button',{name:'Periksa'}));expect(changed).toHaveBeenCalledWith('b');expect(submit).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Terima'})).toHaveAttribute('aria-pressed','true')});
it('names each task button by its whole visible text and describes it with the task description (WCAG 2.5.3)',()=>{render(<TaskNavigation label="Pekerjaan" tasks={[{id:'a',title:'Terima',description:'Catat bahan'},{id:'b',title:'Periksa',description:'Baca sumber'}]} value="a" onChange={()=>{}}/>);const button=screen.getByRole('button',{name:'Periksa'});expect(button).toHaveTextContent(/^Periksa$/);expect(button).toHaveAccessibleDescription('Baca sumber');expect(screen.getByRole('button',{name:'Terima'})).toHaveAccessibleDescription('Catat bahan');expect(screen.getByText('Catat bahan',{selector:'p'})).toBeVisible();expect(screen.queryByText('Baca sumber',{selector:'p'})).toBeNull()});
it('keeps source identities secondary while exposing a labelled manual fallback',()=>{const changed=vi.fn();render(<ReferenceField label="UUID sumber" value="reference" selectedLabel="Resep berizin v1" onChange={changed} help="Baca sumber yang diizinkan"/>);expect(screen.getByText('Resep berizin v1')).toBeVisible();expect(screen.getByLabelText('UUID sumber')).not.toBeVisible();fireEvent.click(screen.getByText('Lihat atau ganti referensi'));expect(screen.getByLabelText('UUID sumber')).toBeVisible();fireEvent.change(screen.getByLabelText('UUID sumber'),{target:{value:'changed'}});expect(changed).toHaveBeenCalledWith('changed')});
it.each(['resolve','reject'])('ignores a late disposition GET %s after selecting a different source',async outcome=>{let resolve!:(value:unknown[])=>void,reject!:(reason:Error)=>void;mocks.read.mockImplementation(()=>new Promise((a,b)=>{resolve=a;reject=b}));render(<MemoryRouter initialEntries={['/backend-operations?event=33333333-3333-4333-8333-333333333331']}><BackendOperationsPage/></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:'Baca (GET)'}));expect(mocks.read).toHaveBeenCalledTimes(1);fireEvent.click(screen.getByRole('button',{name:'Pilih kejadian B'}));await act(async()=>{if(outcome==='resolve')resolve([{disposition_id:'old',outcome_type:'OLD PRIVATE'}]);else reject(new Error('OLD PRIVATE'))});expect(screen.queryByText(/OLD PRIVATE/)).not.toBeInTheDocument();expect(screen.getByLabelText('UUID event sumber')).toHaveValue('33333333-3333-4333-8333-333333333332');expect(mocks.read).toHaveBeenCalledTimes(1)});

it('invalidates a pre-write history read and locks source selection while a disposition POST is pending',async()=>{
 let readDone!:(value:unknown[])=>void,writeDone!:(value:unknown)=>void;
 mocks.read.mockImplementation(()=>new Promise(resolve=>{readDone=resolve}));mocks.write.mockImplementation(()=>new Promise(resolve=>{writeDone=resolve}));
 render(<MemoryRouter initialEntries={['/backend-operations?event=33333333-3333-4333-8333-333333333331']}><BackendOperationsPage/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'Baca (GET)'}));
 fireEvent.change(screen.getByLabelText('Jenis penanganan'),{target:{value:'compost'}});
 fireEvent.change(screen.getByLabelText('Status keamanan pangan'),{target:{value:'not_assessed'}});
 fireEvent.change(screen.getByLabelText('Jumlah (kg)',{selector:'input'}),{target:{value:'1'}});
 fireEvent.change(screen.getByLabelText('Basis massa'),{target:{value:'as_served'}});
 fireEvent.change(screen.getByLabelText('Waktu (ISO+offset)'),{target:{value:'2026-11-13T10:00:00+08:00'}});
 fireEvent.click(screen.getByRole('button',{name:'Catat disposisi'}));
 expect(mocks.write).toHaveBeenCalledTimes(1);expect(screen.getByLabelText('UUID event sumber')).toBeDisabled();expect(screen.getByLabelText('Baca disposisi event')).toBeDisabled();fireEvent.change(screen.getByLabelText('Baca disposisi event'),{target:{value:'33333333-3333-4333-8333-333333333332'}});
 fireEvent.click(screen.getByRole('button',{name:'Pilih kejadian B'}));
 expect(screen.getByLabelText('UUID event sumber')).toHaveValue('33333333-3333-4333-8333-333333333331');
 await act(async()=>writeDone({kind:'saved',value:{allocation_status:'reference_unresolved'}}));
 await screen.findByText(/Disposition tersimpan/);
 await act(async()=>readDone([{disposition_id:'old',outcome_type:'PRE-WRITE HISTORY'}]));
 expect(screen.queryByText(/PRE-WRITE HISTORY/)).not.toBeInTheDocument();expect(mocks.write).toHaveBeenCalledTimes(1);
});
it('exposes reference validation errors without hiding them inside the technical disclosure',()=>{render(<ReferenceField label="Referensi" value="" onChange={()=>{}} help="Gunakan sumber berizin" error="Pilih sumber"/>);expect(screen.getByRole('alert')).toHaveTextContent('Pilih sumber');expect(screen.getByLabelText('Referensi')).toHaveAttribute('aria-invalid','true')});

it('invalidates a pending history read through the alternate lookup input',async()=>{let finish!:(value:unknown[])=>void;mocks.read.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));render(<MemoryRouter initialEntries={['/backend-operations?event=33333333-3333-4333-8333-333333333331']}><BackendOperationsPage/></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:'Baca (GET)'}));fireEvent.change(screen.getByLabelText('Baca disposisi event'),{target:{value:'33333333-3333-4333-8333-333333333332'}});await act(async()=>finish([{disposition_id:'old',outcome_type:'ALTERNATE STALE'}]));expect(screen.queryByText(/ALTERNATE STALE/)).not.toBeInTheDocument();expect(screen.getByLabelText('UUID event sumber')).toHaveValue('33333333-3333-4333-8333-333333333332')});
