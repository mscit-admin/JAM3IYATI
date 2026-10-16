/**
 * Exact money helpers. The backend sends amounts as decimal strings with 3 decimals ("1000.000").
 * We never use floating point for arithmetic: amounts are converted to bigint minor units.
 */
export const SCALE = 1000n;
const MONEY_RE = /^(\d{1,12})(?:\.(\d{1,3}))?$/;

const AR_DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '٫': '.', '،': ',' };

/** Normalises Arabic-Indic digits and separators typed on Arabic keyboards. */
export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩٫،]/g, (c) => AR_DIGITS[c] ?? c);
}

export function isValidMoney(s: string): boolean {
  return MONEY_RE.test(normalizeDigits(s).replace(/,/g, '').trim());
}

/** "1,234.5" → 1234500n. Throws on invalid input. Negative values are accepted with a leading "-". */
export function toMinor(s: string | null | undefined): bigint {
  if (s === null || s === undefined || s === '') return 0n;
  let v = normalizeDigits(String(s)).replace(/,/g, '').trim();
  const neg = v.startsWith('-');
  if (neg) v = v.slice(1);
  const m = MONEY_RE.exec(v);
  if (!m) throw new Error(`Invalid money: ${s}`);
  const minor = BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(3, '0'));
  return neg ? -minor : minor;
}

export function safeMinor(s: string | null | undefined): bigint {
  try { return toMinor(s); } catch { return 0n; }
}

/** 1234500n → "1234.500" (wire format). */
export function fromMinor(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? '-' : ''}${a / SCALE}.${(a % SCALE).toString().padStart(3, '0')}`;
}

/** Normalises user input to the wire format "1234.500". */
export function normalizeMoney(s: string): string {
  return fromMinor(toMinor(s));
}

/** Display: "1,234.500" (Latin digits, thousands separators, exact 3 decimals). */
export function formatAmount(s: string | bigint | null | undefined): string {
  if (s === null || s === undefined || s === '') return '—';
  const str = typeof s === 'bigint' ? fromMinor(s) : fromMinor(safeMinor(s));
  const neg = str.startsWith('-');
  const [int, frac] = (neg ? str.slice(1) : str).split('.');
  return `${neg ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

export const CURRENCY = 'د.ل';
export function formatMoney(s: string | bigint | null | undefined): string {
  if (s === null || s === undefined || s === '') return '—';
  // RTL isolate: number on the right, currency on the left, regardless of the surrounding direction.
  return `\u2067${formatAmount(s)} ${CURRENCY}\u2069`;
}

/** Integer percentage (0-100, two decimals) computed with bigint math. */
export function percent(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  const bp = (part * 10000n) / whole;
  return Math.max(0, Math.min(100, Number(bp) / 100));
}
