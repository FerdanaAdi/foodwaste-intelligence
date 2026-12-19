import * as eventClient from '@/backend/client';
import { act,render,screen,within,waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installDomainFetch, prepareSession } from './backend-auth-fixture';
import { MemoryRouter } from "react-router";
import App from "@/App";

const EVENT_ID = "33333333-3333-4333-8333-333333333331";
const record = {
  evidence_id: "55555555-5555-4555-8555-555555555551", target_kind: "event", target_id: EVENT_ID,
  kind: "reference", source: "synthetic_note", title: "Catatan kebersihan bin sintetis",
  recorded_by: "99999999-9999-4999-8999-999999999991", recorded_at: "2026-11-04T07:10:00+08:00",
  method: null, provenance: null, verification: "unverified", availability: "unknown",
  note: null, recorded_at_system: "2026-11-09T00:00:00+00:00",
};
function response(value: unknown, status = 200) { return { status, ok: status >= 200 && status < 300, json: async () => value } as Response; }
function mount() { installDomainFetch(fetch); return render(<MemoryRouter initialEntries={["/backend-demo/evidence"]}><App /></MemoryRouter>); }
async function query(user: ReturnType<typeof userEvent.setup>, id = EVENT_ID) {
  await user.type(screen.getByLabelText(/UUID target \(baca\)/), id);
  await user.click(screen.getByRole("button", { name: /Baca daftar bukti/ }));
}
beforeEach(async () => { sessionStorage.clear(); await prepareSession(); });
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); vi.restoreAllMocks(); });

describe("FR-005 backend evidence page", () => {
  it("lists metadata for a queried target without storage fields", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => response([record])));
    mount();
    await query(user);
    expect(await screen.findByText(/Catatan kebersihan bin sintetis/)).toBeInTheDocument();
    expect(screen.getByText(/ketersediaan: Belum diketahui/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/1 metadata bukti/);
  });

  it("empty list states that physical availability stays unknown", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => response([])));
    mount();
    await query(user);
    expect(await screen.findByText(/Ini tidak membuktikan ada atau tidaknya berkas fisik/)).toBeInTheDocument();
  });

  it("cross-site/absent target is denied without leaking details", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => response({ detail: "x" }, 404)));
    mount();
    await query(user);
    expect(await screen.findByText(/tidak ditemukan atau bukan milik site berizin/)).toBeInTheDocument();
  });

  it("unknown POST outcome is shown as UNKNOWN with no retry", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (_url: unknown, options?: { method?: string }) => {
      if (options?.method === "POST") throw new TypeError("network lost");
      return response([]);
    });
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await user.type(screen.getByLabelText(/UUID target \(tulis\)/), EVENT_ID);
    await user.type(screen.getByLabelText(/Sumber bukti/), "synthetic_note");
    await user.type(screen.getByLabelText(/^Judul/), "Catatan uji");
    await user.type(screen.getByLabelText(/Waktu catat/), "2026-11-04T07:10:00+08:00");
    await user.click(screen.getByRole("button", { name: /Simpan metadata bukti/ }));
    expect(await screen.findByText(/Jangan kirim ulang/)).toBeInTheDocument();
  });
});

it('UX02C payload: complete evidence input is identical to the pre-copy contract', async () => {
 const user=userEvent.setup();const fetchMock=vi.fn(async(_url:string,options?:RequestInit)=>response(options?.method==='POST'?record:[],options?.method==='POST'?201:200));vi.stubGlobal('fetch',fetchMock);mount();
 await user.type(screen.getByLabelText(/UUID target \(tulis\)/),EVENT_ID);
 await user.type(screen.getByLabelText(/Sumber bukti/),'synthetic_note');await user.type(screen.getByLabelText(/^Judul/),'Catatan uji');
 await user.type(screen.getByLabelText(/Waktu catat/),'2026-11-04T07:10:00+08:00');
 await user.click(screen.getByRole('button',{name:/Simpan metadata bukti/}));
 const posts=fetchMock.mock.calls.filter(c=>c[1]?.method==='POST');expect(posts).toHaveLength(1);
 expect(JSON.parse(posts[0][1]!.body as string)).toEqual({target_kind:'event',target_id:EVENT_ID,kind:'reference',source:'synthetic_note',title:'Catatan uji',recorded_at:'2026-11-04T07:10:00+08:00',availability:'unknown',verification:'unverified'});
});
it('metadata form does not imply a stored file or turn unknown availability into available', async () => {
 const user=userEvent.setup();vi.stubGlobal('fetch',vi.fn(async()=>response([record])));mount();
 expect(screen.getByRole('heading',{name:'Informasi Bukti Pendukung'})).toBeVisible();
 expect(screen.getByText(/^Formulir metadata menyimpan informasi tentang bukti/)).toBeVisible();
 const availability=screen.getByLabelText('Ketersediaan');expect(availability).toHaveValue('unknown');
 expect(availability.querySelector('option[value="unknown"]')).toHaveTextContent('Belum diketahui');
 await query(user);await user.click(await screen.findByText(record.title));expect(await screen.findByText(/ketersediaan: Belum diketahui/)).toBeVisible();
 expect(screen.getByText(/Kode jenis:/)).not.toBeVisible();
 expect(document.querySelector('input[type="file"]')).toBeNull();expect(screen.queryByRole('link',{name:/unduh|unggah/i})).not.toBeInTheDocument();
});

it('does not label an event reference as selected after the write target switches to measurement',async()=>{
 const user=userEvent.setup();const transport=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>response([record]));vi.stubGlobal('fetch',transport);mount();await query(user);await screen.findByText(record.title);
 const form=screen.getByRole('heading',{name:'Tambah Informasi Bukti Pendukung'}).closest('form')!;
 await user.type(within(form).getByLabelText('UUID target (tulis)'),EVENT_ID);
 expect(screen.getByText('Catatan terpilih dari lokasi aktif')).toBeVisible();
 await user.selectOptions(within(form).getByLabelText('Jenis target'),'measurement');
 expect(screen.queryByText('Catatan terpilih dari lokasi aktif')).not.toBeInTheDocument();
 expect(transport.mock.calls.filter((call)=>String(call[0]).startsWith('/demo/v0.1/evidence')&&(call[1] as RequestInit|undefined)?.method==='POST')).toHaveLength(0);
});

it('keeps the selected evidence source locked while its metadata POST is pending',async()=>{
 const user=userEvent.setup();let complete!:(value:Response)=>void;
 const event=(id:string)=>({event_id:id,event_type:'at_risk_surplus' as const,organization_id:'11111111-1111-4111-8111-111111111111',site_id:'22222222-2222-4222-8222-222222222222',occurred_at:'2026-11-04T07:10:00+08:00',recorded_at:'2026-11-04T07:10:00+08:00'});
 vi.spyOn(eventClient,'listBackendEvents').mockResolvedValue({events:[event(EVENT_ID),event('33333333-3333-4333-8333-333333333332')],total:2,page:1,page_size:20});
 const transport=vi.fn(async(_url:string,options?:RequestInit)=>options?.method==='POST'?await new Promise<Response>(resolve=>{complete=resolve}):response([]));vi.stubGlobal('fetch',transport);mount();
 const picker=await screen.findByRole('region',{name:'Bukti untuk catatan mana?'});await waitFor(()=>expect(within(picker).getAllByRole('button')).toHaveLength(2));
 await user.click(within(picker).getAllByRole('button')[0]);await user.type(screen.getByLabelText(/Sumber bukti/),'synthetic_note');await user.type(screen.getByLabelText(/^Judul/),'Private pending source');await user.type(screen.getByLabelText(/Waktu catat/),'2026-11-04T07:10:00+08:00');await user.click(screen.getByRole('button',{name:'Simpan metadata bukti'}));
 await waitFor(()=>expect(transport.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1));
 expect(within(picker).getAllByRole('button')[1]).toBeDisabled();await user.click(within(picker).getAllByRole('button')[1]);expect(screen.getByLabelText('UUID target (tulis)')).toHaveValue(EVENT_ID);
 await act(async()=>complete(response(record,201)));await screen.findByText(/Metadata bukti tersimpan:/);
 expect(transport.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
});
