import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Leaf, ShieldCheck } from 'lucide-react';
import { checkSession, invalidateAuth, login } from '@/backend/auth';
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

/** Sign-in. Credentials are cleared on every submit and whenever the session context changes (existing security rule). */
export default function LoginScreen({ phase, message, notice }: { phase: 'checking' | 'anonymous' | 'blocked'; message: string; notice: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  return <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
    <section aria-label="Tentang FWI" className="hidden bg-fx-ink px-14 py-12 text-[#e8efe9] lg:flex lg:flex-col lg:justify-between">
      <div className="flex items-center gap-2.5 text-[15px] font-semibold tracking-wide"><Leaf aria-hidden size={18} />FoodWaste Intelligence</div>
      <div className="max-w-md">
        <p className="text-[28px] font-semibold leading-snug tracking-[-0.01em]">Catat setiap kejadian pangan terbuang dengan sumber yang jelas.</p>
        <p className="mt-4 text-[14px] leading-relaxed text-[#b8c7be]">Satu kejadian tetap satu kejadian, seberapa pun kali ditimbang ulang. Angka yang belum ada tidak pernah dianggap nol.</p>
      </div>
      <p className="flex items-center gap-2 text-xs text-[#9fb2a7]"><ShieldCheck aria-hidden size={14} />Prototipe riset independen dengan data sintetis. Bukan sistem resmi BGN.</p>
    </section>
    <section aria-labelledby="masuk-h" className="flex items-center px-6 py-10 sm:px-12">
      <div className="mx-auto w-full max-w-sm">
        <p className="mb-6 flex items-center gap-2 text-sm font-semibold lg:hidden"><Leaf aria-hidden size={16} className="text-fx-accent" />FoodWaste Intelligence</p>
        <h1 id="masuk-h" className="text-[22px] font-semibold tracking-[-0.01em]">Masuk</h1>
        <p className="mt-1 text-[13.5px] text-fx-ink2">Gunakan akun sintetis yang diberikan untuk sesi ini.</p>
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
        <details className="mt-6 text-[13px] text-fx-ink3">
          <summary>Sesi tidak muncul setelah berpindah jendela?</summary>
          <p className="mt-2">Demi keamanan, data ditutup saat jendela kehilangan fokus. Isi ulang akun dan kata sandi, atau periksa sesi yang sudah ada.</p>
          <Button className="mt-2" onClick={() => { invalidateAuth('', 'checking'); void checkSession(); }}>Periksa sesi</Button>
        </details>
      </div>
    </section>
  </main>;
}
