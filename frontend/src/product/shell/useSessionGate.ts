import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { authSnapshot, checkSession, invalidateAuth, listenForAuthChanges, readIntents, subscribeAuth } from '@/backend/auth';
import { CAPTURE_JOURNAL_KEY } from '@/backend/write';
import { isUUID } from '@/backend/contract';

/**
 * Session gate for the product shell. Preserves the security behaviour of the legacy BackendAuthBoundary exactly:
 * - private content is hidden and the session re-verified when the window loses focus / the page is hidden,
 * - credentials never survive a context change,
 * - a legacy capture journal without an actor binding blocks access,
 * - private intents (UNKNOWN write outcomes) are recovered by GET only before data is shown.
 */
export function useSessionGate() {
  const auth = useSyncExternalStore(subscribeAuth, authSnapshot);
  const privateRoot = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [legacyBlocked] = useState(() => {
    try { const value = sessionStorage.getItem(CAPTURE_JOURNAL_KEY); return !!value && !isUUID(value); }
    catch { return true; }
  });

  function recover() {
    const generation = authSnapshot().generation;
    setRecoveryError('');
    void readIntents().catch(() => {
      if (authSnapshot().generation === generation) setRecoveryError('Catatan penyimpanan tertunda belum dapat diperiksa. Data ditutup sampai berhasil.');
    });
  }

  useEffect(() => {
    if (legacyBlocked) return;
    const close = listenForAuthChanges();
    if (authSnapshot().phase !== 'ready') void checkSession();
    const hide = () => {
      if (authSnapshot().phase !== 'ready') setNotice('Isian login dikosongkan saat Anda berpindah jendela. Isi ulang lalu klik Masuk tanpa berpindah jendela.');
      if (privateRoot.current) privateRoot.current.hidden = true;
      invalidateAuth('Data privat ditutup sampai sesi diverifikasi kembali.', 'checking');
    };
    const focus = () => { hide(); void checkSession(); };
    const visibility = () => { if (document.hidden) hide(); else focus(); };
    window.addEventListener('blur', hide);
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', focus);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      close();
      window.removeEventListener('blur', hide); window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', focus);
      document.removeEventListener('visibilitychange', visibility);
      invalidateAuth();
    };
  }, [legacyBlocked]);

  useEffect(() => {
    setRecoveryError('');
    if (legacyBlocked || auth.phase !== 'ready') return;
    let active = true;
    void readIntents().catch(() => { if (active) setRecoveryError('Catatan penyimpanan tertunda belum dapat diperiksa. Data ditutup sampai berhasil.'); });
    return () => { active = false; };
  }, [auth.generation, auth.phase, legacyBlocked]);

  return { auth, privateRoot, notice, recoveryError, legacyBlocked, recover };
}
