import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { authSnapshot, protectedJson, subscribeAuth } from '@/backend/auth';
import { isUUID } from '@/backend/contract';
import { Button, Facts, Field, Notice, PageHeader, Section } from '../ui/primitives';
import { CSV_HEADER, MAX_ROWS, parsePublicCsv, type PublicRow } from '../lib/publicImport';
import { todayWita } from '../lib/operationDate';

type Setup = { organization_name: string; site_name: string; site_id: string };
type Imported = { import_id: string; events: number; data_origin: string; provenance: string };
const control = 'w-full min-w-0 rounded border border-fx-line bg-white px-3 py-2 text-[15px] text-fx-ink focus-visible:outline-2 focus-visible:outline-offset-2';
const json = (body: unknown, extra: Record<string, string> = {}): RequestInit =>
  ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });

export default function LokalOperator() {
  const auth = useSyncExternalStore(subscribeAuth, authSnapshot);
  const local = auth.session?.runtime_mode === 'local_operator';
  if (!local) return <><PageHeader title="Data & lokasi lokal" /><Notice tone="warn">Halaman ini hanya tersedia pada mode operator lokal.</Notice></>;
  return <>
    <PageHeader title="Data & lokasi lokal" description="Mode operator lokal: satu operator di komputer ini, tanpa akun. Data tersimpan di basis data lokal dan tetap ada setelah aplikasi dijalankan ulang." />
    <Notice tone="warn" title="Hanya data agregat" className="mb-5">Jangan memasukkan nama orang, NIK, NIS, nomor telepon, foto wajah, atau data anak. Penerima diisi sebagai kode sekolah atau lokasi, bukan nama orang.</Notice>
    <SetupSection />
    <ImportSection site={auth.site} />
  </>;
}

function SetupSection() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [draft, setDraft] = useState({ organization_name: '', site_name: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void protectedJson('/local/v0.1/setup').then(({ response, value }) => {
      if (!active) return;
      if (!response.ok) { setMessage('Pengaturan lokasi belum dapat dibaca.'); return; }
      const v = value as Setup; setSetup(v); setDraft({ organization_name: v.organization_name, site_name: v.site_name });
    }).catch(() => { if (active) setMessage('Pengaturan lokasi belum dapat dibaca.'); });
    return () => { active = false; };
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setMessage('');
    try {
      const { response, value } = await protectedJson('/local/v0.1/setup', json({
        organization_name: draft.organization_name.trim(), site_name: draft.site_name.trim() }));
      if (response.ok) { setSetup(value as Setup); setMessage('Nama tersimpan di server.'); }
      else setMessage(response.status === 422 ? 'Nama tidak valid: 1-120 karakter, tanpa tanda |.' : `Belum tersimpan (HTTP ${response.status}).`);
    } catch { setMessage('Hasil penyimpanan belum pasti. Muat ulang halaman untuk memeriksa nama yang tersimpan.'); }
    finally { setBusy(false); }
  }
  return <Section id="lokal-setup" title="Lokasi dapur" description="Nama organisasi dan lokasi yang tampil di aplikasi ini.">
    {setup && <Facts rows={[['Organisasi', setup.organization_name], ['Lokasi', setup.site_name]]} />}
    <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
      <Field id="org-name" label="Nama organisasi">{p => <input {...p} className={control} maxLength={120} value={draft.organization_name} onChange={e => setDraft({ ...draft, organization_name: e.target.value })} />}</Field>
      <Field id="site-name" label="Nama lokasi dapur">{p => <input {...p} className={control} maxLength={120} value={draft.site_name} onChange={e => setDraft({ ...draft, site_name: e.target.value })} />}</Field>
      <div className="sm:col-span-2"><Button type="submit" variant="primary" busy={busy} disabled={!setup}>Simpan nama</Button></div>
    </form>
    <p role="status" aria-live="polite" className="mt-2 text-[14px]">{message}</p>
  </Section>;
}

function ImportSection({ site }: { site: string }) {
  const [source, setSource] = useState({ source_title: '', source_publisher: '', source_url: '', published_on: '', retrieved_on: todayWita() });
  const [csv, setCsv] = useState(CSV_HEADER.join(',') + '\n');
  const [preview, setPreview] = useState<{ rows: PublicRow[]; errors: string[] } | null>(null);
  const [result, setResult] = useState<Imported | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const sourceErrors = [
    !source.source_title.trim() && 'Isi judul sumber.', !source.source_publisher.trim() && 'Isi penerbit sumber.',
    !/^https:\/\/[^\s|<>"]+$/.test(source.source_url) && 'Alamat sumber harus diawali https://.',
    [source.source_title, source.source_publisher].some(v => v.includes('|')) && 'Tanda | tidak boleh dipakai.',
    !/^\d{4}-\d{2}-\d{2}$/.test(source.retrieved_on) && 'Isi tanggal data diambil.',
  ].filter(Boolean) as string[];
  function check() { setResult(null); setMessage(''); setPreview(parsePublicCsv(csv)); }
  async function submit() {
    const parsed = parsePublicCsv(csv); setPreview(parsed);
    if (busy || parsed.errors.length || sourceErrors.length || !isUUID(site)) return;
    setBusy(true); setMessage(''); setResult(null);
    try {
      const registered = await protectedJson('/auth/intents', json({ site_id: site, kind: 'event' }));
      const intent = (registered.value as { intent_id?: string })?.intent_id;
      if (registered.response.status !== 201 || !isUUID(intent ?? '')) { setMessage('Impor belum dimulai: pendaftaran penyimpanan ditolak.'); return; }
      const body = { source_title: source.source_title.trim(), source_publisher: source.source_publisher.trim(), source_url: source.source_url.trim(),
        published_on: source.published_on || null, retrieved_on: source.retrieved_on, rows: parsed.rows };
      const { response, value } = await protectedJson('/local/v0.1/public-imports', json(body, { 'X-FWI-Intent': intent! }));
      if (response.status === 201) { setResult(value as Imported); setMessage('Impor tersimpan di server.'); }
      else setMessage(response.status === 422 ? 'Impor ditolak: periksa sumber dan isi CSV. Tidak ada data yang tersimpan.' : `Impor belum tersimpan (HTTP ${response.status}). Tidak ada pengiriman ulang otomatis.`);
    } catch {
      setMessage('Hasil impor belum pasti. Jangan kirim ulang; periksa Riwayat untuk memastikan apakah data sudah tersimpan.');
    } finally { setBusy(false); }
  }
  const field = (key: keyof typeof source, label: string, type = 'text', hint?: string) =>
    <Field id={`src-${key}`} label={label} hint={hint}>{p => <input {...p} type={type} className={control} value={source[key]} onChange={e => setSource({ ...source, [key]: e.target.value })} />}</Field>;
  return <Section id="lokal-impor" title="Impor data publik agregat" description="Angka dari laporan publik dicatat sebagai PUBLIC dengan sumbernya. Angka disimpan persis seperti di sumber, tidak dikonversi, dan dicatat sebagai tidak ditimbang di dapur ini.">
    <div className="grid gap-3 sm:grid-cols-2">
      {field('source_title', 'Judul sumber')}{field('source_publisher', 'Penerbit sumber')}
      {field('source_url', 'Alamat sumber (https)', 'url')}{field('published_on', 'Tanggal terbit (jika ada)', 'date')}
      {field('retrieved_on', 'Tanggal data diambil', 'date')}
    </div>
    <div className="mt-3">
      <Field id="src-csv" label="Data CSV" hint={`Baris pertama: ${CSV_HEADER.join(',')}. Kosongkan berat bila sumber tidak menyebut angka; kosong bukan 0. Paling banyak ${MAX_ROWS} baris.`}>
        {p => <textarea {...p} rows={8} spellCheck={false} className={`${control} mono`} value={csv} onChange={e => { setCsv(e.target.value); setPreview(null); }} />}
      </Field>
    </div>
    {sourceErrors.length > 0 && <ul className="mt-2 list-disc pl-5 text-[13px] text-fx-danger">{sourceErrors.map(e => <li key={e}>{e}</li>)}</ul>}
    {preview && preview.errors.length > 0 && <Notice tone="danger" title="CSV belum valid" className="mt-3"><ul className="list-disc pl-5">{preview.errors.slice(0, 12).map(e => <li key={e}>{e}</li>)}</ul></Notice>}
    {preview && !preview.errors.length && <p className="mt-3 text-[14px]">{preview.rows.length} baris siap diimpor; {preview.rows.filter(r => r.reported_net_kg === undefined).length} tanpa angka dari sumber.</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <Button onClick={check}>Periksa CSV</Button>
      <Button variant="primary" busy={busy} disabled={sourceErrors.length > 0} onClick={() => void submit()}>Impor sebagai PUBLIC</Button>
    </div>
    <p role="status" aria-live="polite" className="mt-2 text-[14px]">{message}</p>
    {result && <Facts rows={[['Label data', result.data_origin], ['Kejadian dibuat', String(result.events)], ['ID impor', <span className="mono break-all">{result.import_id}</span>], ['Sumber tercatat', <span className="break-words">{result.provenance}</span>]]} />}
  </Section>;
}
