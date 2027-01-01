import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { checkSession, invalidateAuth, localOperatorSeen, login } from '@/backend/auth';
import { Button, Field, Loading, Notice } from '../ui/primitives';

/** Plain-language login feedback. The neutral "please sign in" prompt is not an error; protocol detail is not shown. */
function loginMessage(raw: string): { tone: 'danger' | 'warn'; text: string } | null {
  if (!raw || /^Silakan masuk/.test(raw)) return null;
  if (/HTTP 401/.test(raw)) return { tone: 'danger', text: 'Akun atau kata sandi belum sesuai. Periksa lalu coba lagi.' };
  if (/HTTP 429/.test(raw)) return { tone: 'danger', text: 'Terlalu banyak percobaan masuk. Tunggu 15 menit, lalu coba lagi.' };
  if (/HTTP 403/.test(raw)) return { tone: 'danger', text: 'Masuk ditolak. Muat ulang halaman ini, lalu coba lagi.' };
  if (/ditutup|diverifikasi kembali/.test(raw)) return { tone: 'warn', text: 'Data ditutup demi keamanan. Masuk atau periksa sesi untuk membukanya lagi.' };
  if (/HTTP|Sesi|sesi/.test(raw)) return { tone: 'danger', text: 'Sesi belum dapat dipastikan. Coba masuk lagi; tidak ada yang dikirim ulang otomatis.' };
  return { tone: 'danger', text: 'Belum berhasil masuk. Coba lagi.' };
}

/** LOCAL_OPERATOR (ADR-005): no account form. The session opens automatically for this computer's browser only. */
function LocalSession({ phase, message }: { phase: 'checking' | 'anonymous' | 'blocked'; message: string }) {
  const closed = /ditutup|diverifikasi kembali/.test(message);
  return <main className="flex min-h-screen items-center px-6 py-10 sm:px-12">
    <section aria-labelledby="lokal-h" className="mx-auto w-full max-w-md">
      <p className="fx-serif mb-6 text-[20px] font-semibold">FoodWaste Intelligence</p>
      <h1 id="lokal-h" className="text-[28px] font-medium">Operator lokal</h1>
      <p className="mt-1.5 text-[15px] text-fx-ink2">Mode ini tidak memakai akun atau kata sandi. Sesi hanya dibuka untuk browser di komputer ini.</p>
      <div className="mt-5 space-y-3">
        {message && !closed && phase !== 'checking' && <Notice tone="danger">{message}</Notice>}
        {phase === 'checking' ? <Loading label="Membuka sesi operator lokal…" />
          : <Button variant="primary" className="w-full" onClick={() => { invalidateAuth('', 'checking'); void checkSession(); }}>Buka sesi lokal</Button>}
      </div>
      <p className="mt-6 flex items-center gap-2 text-[13px] text-fx-ink3"><ShieldCheck aria-hidden size={14} />Prototipe riset independen. Bukan sistem resmi BGN.</p>
    </section>
  </main>;
}

/** Sign-in. Credentials are cleared on every submit and whenever the session context changes (existing security rule). */
export default function LoginScreen({ phase, message, notice }: { phase: 'checking' | 'anonymous' | 'blocked'; message: string; notice: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  if (localOperatorSeen()) return <LocalSession phase={phase} message={message} />;
  return <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
    <section aria-label="Tentang FWI" className="hidden bg-fx-ink px-14 py-12 text-[#e6e8e2] lg:flex lg:flex-col lg:justify-between">
      <div className="fx-serif text-[22px] font-semibold">FoodWaste Intelligence</div>
      <div className="max-w-md">
        <p className="fx-serif text-[32px] font-medium leading-snug">Catat setiap kejadian pangan terbuang dengan sumber yang jelas.</p>
        <p className="mt-4 text-[16px] leading-relaxed text-[#b9bdb6]">Satu kejadian tetap satu kejadian, seberapa pun kali ditimbang ulang. Angka yang belum ada tidak pernah dianggap nol.</p>
        <ul aria-label="Cara FWI mencatat" className="mt-8 space-y-4 text-[15px] text-[#d4d7d1]">
          {[['Satu kejadian, satu identitas', 'Menimbang ulang menambah pengukuran, bukan kejadian baru.'],
            ['Belum ada berbeda dari nol', 'Belum dicatat, tidak ditimbang, dan nol terukur ditulis terpisah.'],
            ['Sumber selalu terlihat', 'Cara menimbang, asal data, dan waktu tersimpan bersama angkanya.']].map(([h, d]) =>
            <li key={h} className="border-l-[3px] border-[#7c9bc2] pl-4"><p className="font-semibold text-[#f1f2ee]">{h}</p><p className="text-[14px] text-[#b9bdb6]">{d}</p></li>)}
        </ul>
      </div>
      <p className="flex items-center gap-2 text-[13px] text-[#a4a9a2]"><ShieldCheck aria-hidden size={14} />Prototipe riset independen dengan data sintetis. Bukan sistem resmi BGN.</p>
    </section>
    <section aria-labelledby="masuk-h" className="flex items-center px-6 py-10 sm:px-12">
      <div className="mx-auto w-full max-w-sm">
        <p className="fx-serif mb-6 text-[20px] font-semibold lg:hidden">FoodWaste Intelligence</p>
        <h1 id="masuk-h" className="text-[28px] font-medium">Masuk</h1>
        <p className="mt-1.5 text-[15px] text-fx-ink2">Gunakan akun sintetis yang diberikan untuk sesi ini.</p>
        <div className="mt-5 space-y-3">
          {loginMessage(message) && <Notice tone={loginMessage(message)!.tone}>{loginMessage(message)!.text}</Notice>}
          {notice && <Notice tone="warn">{notice}</Notice>}
        </div>
        {phase === 'checking' ? <Loading label="Memeriksa sesi…" /> : <form className="mt-5 space-y-4" onSubmit={e => {
          e.preventDefault();
          const credential = password, account = username; setPassword(''); setUsername('');
          void login(account, credential).then(() => navigate('/ringkasan', { replace: true })).catch(() => { /* message comes from auth state */ });
        }}>
          <Field id="akun" label="Akun sintetis">{p => <input {...p} autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required />}</Field>
          <Field id="sandi" label="Kata sandi">{p => <input {...p} type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} required />}</Field>
          <Button type="submit" variant="primary" className="w-full">Masuk</Button>
        </form>}
        <details className="mt-6 text-[14px] text-fx-ink3">
          <summary>Sesi tidak muncul setelah berpindah jendela?</summary>
          <p className="mt-2">Demi keamanan, data ditutup saat jendela kehilangan fokus. Isi ulang akun dan kata sandi, atau periksa sesi yang sudah ada.</p>
          <Button className="mt-2" onClick={() => { invalidateAuth('', 'checking'); void checkSession(); }}>Periksa sesi</Button>
        </details>
      </div>
    </section>
  </main>;
}
