/** Display formatting. Mass is treated as decimal text; there is no float arithmetic and no timezone conversion. */

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** "2026-11-07" -> "7 Nov 2026". Returns the original text when it is not an ISO date. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return 'Belum dicatat';
  const m = ISO.exec(value);
  return m ? `${Number(m[3])} ${MONTH[Number(m[2]) - 1]} ${m[1]}` : value;
}

/** Wall-clock time exactly as recorded, with its own offset. "2026-11-07T12:00:00+08:00" -> "7 Nov 2026, 12.00 (UTC+08:00)". */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Belum dicatat';
  const m = ISO.exec(value);
  if (!m || m[4] === undefined) return formatDate(value);
  const offset = m[6] === undefined ? '' : m[6] === 'Z' ? ' (UTC)' : ` (UTC${m[6]})`;
  return `${Number(m[3])} ${MONTH[Number(m[2]) - 1]} ${m[1]}, ${m[4]}.${m[5]}${offset}`;
}

/** Date part of an instant as recorded, for grouping. */
export const dayKey = (value: string): string => value.slice(0, 10);

/** Decimal text -> "2,40 kg". Digits are never re-rounded. null -> an explicit non-number. */
export function formatKg(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const text = value.replace(/^\+/, '');
  return `${text.replace('.', ',')} kg`;
}

export const plural = (n: number, one: string): string => `${n.toLocaleString('id-ID')} ${one}`;

/** Short, stable reference for a UUID, for display only ("a1b2c3d4"). Never used as an identity. */
export const shortRef = (id: string): string => id.slice(0, 8);
