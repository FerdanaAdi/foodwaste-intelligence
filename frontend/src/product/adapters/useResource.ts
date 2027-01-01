import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthFailure } from '@/backend/auth';

export type Resource<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

/** Plain-language error. Backend/contract detail is not shown to kitchen users. */
export function friendlyError(error: unknown): string {
  if (error instanceof AuthFailure) return 'Sesi Anda berakhir atau tidak punya izin untuk lokasi ini. Masuk kembali.';
  const text = error instanceof Error ? error.message : '';
  if (/jaringan|network/i.test(text)) return 'Koneksi ke server terputus. Periksa jaringan lalu coba lagi.';
  if (/waktu permintaan/i.test(text)) return 'Server terlalu lama menjawab. Coba lagi sebentar lagi.';
  if (/503/.test(text)) return 'Layanan sedang tidak tersedia. Coba lagi sebentar lagi.';
  return 'Data belum dapat dimuat. Coba lagi; catatan Anda tidak berubah.';
}

/** Load once per dependency change; abort on change/unmount. Reads only, never writes. */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): [Resource<T>, () => void] {
  const [state, setState] = useState<Resource<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    loader.current(controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ status: 'ready', data }); },
      error => { if (!controller.signal.aborted) setState({ status: 'error', message: friendlyError(error) }); },
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  const reload = useCallback(() => setAttempt(n => n + 1), []);
  return [state, reload];
}
