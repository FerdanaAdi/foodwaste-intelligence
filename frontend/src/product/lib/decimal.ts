/** Exact decimal text arithmetic for an early consistency hint. The backend remains the authority; no float is used. */
const DECIMAL = /^\d+(?:\.\d+)?$/;

type Scaled = { n: bigint; scale: number };
function scaled(value: string): Scaled | null {
  if (!DECIMAL.test(value)) return null;
  const [whole, frac = ''] = value.split('.');
  return { n: BigInt(whole + frac), scale: frac.length };
}
function align(a: Scaled, b: Scaled): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [a.n * 10n ** BigInt(scale - a.scale), b.n * 10n ** BigInt(scale - b.scale), scale];
}
function render(n: bigint, scale: number): string {
  const negative = n < 0n;
  const digits = (negative ? -n : n).toString().padStart(scale + 1, '0');
  const body = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return negative ? `-${body}` : body;
}

export const isDecimalText = (v: string): boolean => DECIMAL.test(v);

/** a − b as decimal text, or null if either is not a plain non-negative decimal. */
export function subtractDecimal(a: string, b: string): string | null {
  const x = scaled(a), y = scaled(b);
  if (!x || !y) return null;
  const [p, q, scale] = align(x, y);
  return render(p - q, scale);
}

export function equalDecimal(a: string, b: string): boolean | null {
  const x = scaled(a), y = scaled(b);
  if (!x || !y) return null;
  const [p, q] = align(x, y);
  return p === q;
}
