// Exact fixed-precision money helpers. Amounts are bigint minor units (3 decimals for LYD).
export const MINOR_DIGITS = 3;
const SCALE = 10n ** BigInt(MINOR_DIGITS);

export function parseMoney(input: string | number): bigint {
  const s = String(input).trim();
  const m = /^(\d{1,12})(?:\.(\d{1,3}))?$/.exec(s);
  if (!m) throw new Error(`Invalid money amount: ${s}`);
  const frac = (m[2] ?? '').padEnd(MINOR_DIGITS, '0');
  return BigInt(m[1]) * SCALE + BigInt(frac);
}

export function formatMoney(minor: bigint | string | number): string {
  const v = BigInt(minor);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const int = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(MINOR_DIGITS, '0');
  return `${neg ? '-' : ''}${int}.${frac}`;
}

export function min(a: bigint, b: bigint) { return a < b ? a : b; }
export function max(a: bigint, b: bigint) { return a > b ? a : b; }

/** Multiply an amount by a quantity expressed in thousandths, rounding half-up to the minor unit. */
export function mulQtyMilli(amountMinor: bigint, qtyMilli: bigint): bigint {
  const p = amountMinor * qtyMilli;
  return (p + 500n) / 1000n;
}
