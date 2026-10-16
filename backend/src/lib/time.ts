/** Today's date in Africa/Tripoli as YYYY-MM-DD. */
export function todayTripoli(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Add months to a YYYY-MM-DD date, pinning the day of month (day must be <= 28). */
export function addMonthsDate(date: string, months: number, day: number): string {
  const [y, m] = date.split('-').map(Number);
  const total = (m - 1) + months;
  const yy = y + Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
