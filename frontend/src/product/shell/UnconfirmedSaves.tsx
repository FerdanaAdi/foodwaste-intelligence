import { useState } from 'react';
import { Link } from 'react-router';
import { protectedJson, readIntents, type Intent } from '@/backend/auth';
import { formatDateTime } from '../lib/format';
import { Button, Notice } from '../ui/primitives';

const KIND: Record<Intent['kind'], string> = { event: 'kejadian', measurement: 'pengukuran', p1: 'operasional' };

/**
 * LOCAL_OPERATOR (ADR-005): the single operator has no second person to ask, so they close an unconfirmed save
 * themselves after checking the history. Closing never sends the record again: it only frees the forms, and the
 * server refuses any late request that still carries the closed save. The server decides when closing is allowed.
 */
export default function UnconfirmedSaves({ intents }: { intents: Intent[] }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  async function close(intent: Intent) {
    if (busy) return;
    setBusy(intent.intent_id); setMessage('');
    try {
      const { response } = await protectedJson(`/local/v0.1/intents/${intent.intent_id}/close`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checked_history: true }) });
      if (response.ok) {
        setMessage('Penyimpanan ditutup. Bila catatan itu belum ada di Riwayat, catat ulang secara manual.');
        await readIntents();
      } else setMessage(response.status === 409
        ? 'Belum dapat ditutup. Tunggu 2 menit sejak penyimpanan dimulai, lalu coba lagi.'
        : `Belum dapat ditutup (HTTP ${response.status}).`);
    } catch { setMessage('Hasil penutupan belum pasti. Muat ulang halaman untuk memeriksa.'); }
    finally { setBusy(''); }
  }
  return <Notice tone="warn" title="Ada penyimpanan yang hasilnya belum pasti" className="mb-4">
    <p>Jangan kirim ulang catatan yang sama. Periksa <Link to="/riwayat">Riwayat</Link> lebih dulu. Bila catatan itu tidak ada, tutup
      penyimpanan yang belum pasti, lalu catat ulang secara manual. Penyimpanan yang ditutup tidak akan pernah tersimpan.</p>
    <ul className="mt-2 space-y-2">{intents.map(intent => <li key={intent.intent_id} className="flex flex-wrap items-center gap-3">
      <span>Penyimpanan {KIND[intent.kind]} dimulai {formatDateTime(intent.registered_at)}</span>
      <Button busy={busy === intent.intent_id} disabled={!!busy} onClick={() => void close(intent)}>Sudah saya periksa, tutup</Button>
    </li>)}</ul>
    <p role="status" aria-live="polite" className="mt-2">{message}</p>
  </Notice>;
}
