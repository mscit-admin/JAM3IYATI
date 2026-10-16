/**
 * Advertising duration & pricing calculations. Pure functions, exact integer arithmetic.
 *
 * Billable quantity is expressed in thousandths of a pricing unit ("milli-units").
 * Calendar-aware: months and years are counted on the Africa/Tripoli calendar using
 * whole calendar months from the start timestamp, then the remainder is measured
 * against the length of the following calendar month/year.
 *
 * Partial-period policies:
 *   round_up – any started unit is billed in full (default)
 *   prorate  – the remainder is billed proportionally (rounded to 1/1000 unit, half-up)
 */
export type PricingUnit = 'hour' | 'day' | 'month' | 'year';
export type PartialPolicy = 'round_up' | 'prorate';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TZ = 'Africa/Tripoli';

type Parts = { y: number; m: number; d: number; hh: number; mm: number; ss: number };

function partsInTz(t: Date): Parts {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(t)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, hh: o.hour, mm: o.minute, ss: o.second };
}

/** Converts wall-clock parts in Africa/Tripoli to an instant (handles any offset). */
function fromTzParts(p: Parts): Date {
  const guess = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  const back = partsInTz(new Date(guess));
  const diff = Date.UTC(back.y, back.m - 1, back.d, back.hh, back.mm, back.ss) - guess;
  return new Date(guess - diff);
}

function daysInMonth(y: number, m: number) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

/** Adds calendar months in Tripoli time, clamping the day to the end of shorter months. */
export function addCalendarMonths(t: Date, months: number): Date {
  const p = partsInTz(t);
  const total = p.m - 1 + months;
  const y = p.y + Math.floor(total / 12);
  const m = (total % 12 + 12) % 12 + 1;
  return fromTzParts({ ...p, y, m, d: Math.min(p.d, daysInMonth(y, m)) });
}

function divRound(n: bigint, d: bigint, policy: PartialPolicy): bigint {
  // returns milli-units for the fraction n/d of one unit
  if (n === 0n) return 0n;
  if (policy === 'round_up') return 1000n;
  return (n * 1000n + d / 2n) / d;
}

export function billableQuantityMilli(start: Date, end: Date, unit: PricingUnit, policy: PartialPolicy = 'round_up'): bigint {
  const ms = end.getTime() - start.getTime();
  if (!(ms > 0)) throw new Error('END_BEFORE_START');
  if (unit === 'hour' || unit === 'day') {
    const size = BigInt(unit === 'hour' ? HOUR : DAY);
    const total = BigInt(ms);
    const whole = total / size;
    return whole * 1000n + divRound(total % size, size, policy);
  }
  const step = unit === 'month' ? 1 : 12;
  let whole = 0;
  let cursor = start;
  for (;;) {
    const next = addCalendarMonths(start, (whole + 1) * step);
    if (next.getTime() > end.getTime()) break;
    whole++;
    cursor = next;
    if (whole > 1200) throw new Error('PERIOD_TOO_LONG');
  }
  const rem = BigInt(end.getTime() - cursor.getTime());
  const periodLen = BigInt(addCalendarMonths(start, (whole + 1) * step).getTime() - cursor.getTime());
  return BigInt(whole) * 1000n + divRound(rem, periodLen, policy);
}

export function durationBreakdown(start: Date, end: Date) {
  const ms = end.getTime() - start.getTime();
  const totalHours = Math.floor(ms / HOUR);
  return { days: Math.floor(ms / DAY), hours: totalHours % 24, totalHours, totalMinutes: Math.floor(ms / 60000) };
}

export type PriceInput = { unitPriceMinor: bigint; qtyMilli: bigint; discountMinor: bigint; chargesMinor: bigint };

export function computePrice(i: PriceInput) {
  // Gross = quantity × unit price (rounded half-up to the minor unit).
  const gross = (i.unitPriceMinor * i.qtyMilli + 500n) / 1000n;
  if (i.discountMinor < 0n || i.chargesMinor < 0n) throw new Error('NEGATIVE');
  if (i.discountMinor > gross + i.chargesMinor) throw new Error('DISCOUNT_TOO_LARGE');
  const total = gross - i.discountMinor + i.chargesMinor;
  return { grossMinor: gross, totalMinor: total };
}

export function formatQty(milli: bigint) {
  const whole = milli / 1000n, frac = milli % 1000n;
  return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(3, '0').replace(/0+$/, '')}`;
}
