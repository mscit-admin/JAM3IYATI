'use client';
import { useId, type ReactNode } from 'react';
import { Field } from './Field';
import { cn } from './cn';
import { isoToTripoliLocal, tripoliLocalToIso } from '@/lib/format';

/**
 * Date + time picker whose value is an ISO instant; the user edits the wall-clock time in Africa/Tripoli
 * (regardless of the device timezone). Separate date and time controls for clarity on phones.
 */
export function DateTimeInput({ label, value, onChange, error, hint, required, min }: {
  label: ReactNode; value: string | null; onChange: (iso: string | null) => void; error?: string; hint?: ReactNode; required?: boolean; min?: string;
}) {
  const id = useId();
  const local = isoToTripoliLocal(value);
  const [d, t] = local ? local.split('T') : ['', ''];
  const update = (nd: string, nt: string) => {
    if (!nd) return onChange(null);
    onChange(tripoliLocalToIso(`${nd}T${nt || '00:00'}`));
  };
  const cls = cn('block w-full rounded-xl border bg-white px-3 py-2.5 text-[15px] min-h-[44px] focus:outline-none focus:ring-2 focus:ring-brand-500/40 dark:bg-slate-900 dark:text-slate-100',
    error ? 'border-rose-500' : 'border-slate-300 dark:border-slate-700');
  return (
    <Field id={`${id}-d`} label={label} error={error} hint={hint ?? 'بتوقيت طرابلس (Africa/Tripoli)'} required={required}>
      <div className="grid grid-cols-[1.4fr_1fr] gap-2" dir="ltr">
        <input id={`${id}-d`} type="date" className={cls} value={d} min={min} required={required} aria-label="التاريخ" onChange={(e) => update(e.target.value, t)} />
        <input type="time" className={cls} value={t} required={required} aria-label="الوقت" onChange={(e) => update(d, e.target.value)} />
      </div>
    </Field>
  );
}

export function DateInput({ label, value, onChange, error, hint, required, max, min }: {
  label: ReactNode; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; required?: boolean; max?: string; min?: string;
}) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error} hint={hint} required={required}>
      <input id={id} type="date" dir="ltr" value={value} max={max} min={min} required={required} onChange={(e) => onChange(e.target.value)}
        className={cn('block w-full rounded-xl border bg-white px-3 py-2.5 text-[15px] min-h-[44px] focus:outline-none focus:ring-2 focus:ring-brand-500/40 dark:bg-slate-900 dark:text-slate-100',
          error ? 'border-rose-500' : 'border-slate-300 dark:border-slate-700')} />
    </Field>
  );
}
