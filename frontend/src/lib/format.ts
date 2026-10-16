/** Date/time display helpers. All business times are shown in Africa/Tripoli with Latin digits. */
export const TZ = 'Africa/Tripoli';
const LOCALE = 'ar-LY-u-nu-latn';

const dateOnly = /^\d{4}-\d{2}-\d{2}$/;

export function fmtDate(v: string | null | undefined): string {
  if (!v) return '—';
  if (dateOnly.test(v)) {
    // Calendar date (no time): format in UTC to avoid any day shift.
    return new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(`${v}T12:00:00Z`));
  }
  return new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(v));
}

export function fmtDateTime(v: string | null | undefined): string {
  if (!v) return '—';
  return new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(v));
}

export function fmtTime(v: string | Date): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(v));
}

export function fmtNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(n);
}

export function fmtRelative(v: string): string {
  const diff = Date.now() - new Date(v).getTime();
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
  const min = Math.round(diff / 60000);
  if (Math.abs(min) < 1) return 'الآن';
  if (Math.abs(min) < 60) return rtf.format(-min, 'minute');
  const h = Math.round(min / 60);
  if (Math.abs(h) < 24) return rtf.format(-h, 'hour');
  const d = Math.round(h / 24);
  if (Math.abs(d) < 30) return rtf.format(-d, 'day');
  return fmtDate(v);
}

type Parts = { y: number; m: number; d: number; hh: number; mm: number; ss: number };
function partsInTz(t: Date): Parts {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(t)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, hh: o.hour === 24 ? 0 : o.hour, mm: o.minute, ss: o.second };
}

/** Today's calendar date in Tripoli as YYYY-MM-DD. */
export function todayTripoli(): string {
  const p = partsInTz(new Date());
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** "2026-05-01T09:30" interpreted as Tripoli wall-clock → ISO instant (UTC). */
export function tripoliLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const p = { y: +m[1], m: +m[2], d: +m[3], hh: +m[4], mm: +m[5], ss: 0 };
  const guess = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, 0);
  const back = partsInTz(new Date(guess));
  const diff = Date.UTC(back.y, back.m - 1, back.d, back.hh, back.mm, back.ss) - guess;
  return new Date(guess - diff).toISOString();
}

/** ISO instant → "YYYY-MM-DDTHH:mm" Tripoli wall-clock for <input type="datetime-local">. */
export function isoToTripoliLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = partsInTz(new Date(iso));
  const z = (n: number) => String(n).padStart(2, '0');
  return `${p.y}-${z(p.m)}-${z(p.d)}T${z(p.hh)}:${z(p.mm)}`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
