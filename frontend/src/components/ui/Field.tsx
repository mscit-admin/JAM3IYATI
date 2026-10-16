'use client';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from './cn';

const control = 'block w-full rounded-xl border bg-white px-3.5 py-2.5 text-[15px] text-slate-900 placeholder:text-slate-400 min-h-[44px] transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-600 disabled:bg-slate-100 disabled:text-slate-500 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:disabled:bg-slate-800';
const border = (err?: string) => (err ? 'border-rose-500 dark:border-rose-500' : 'border-slate-300 dark:border-slate-700');

type FieldProps = { label?: ReactNode; error?: string; hint?: ReactNode; required?: boolean; id: string; children: ReactNode; className?: string };

export function Field({ label, error, hint, required, id, children, className }: FieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <label htmlFor={id} className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
          {label}{required && <span className="text-rose-600" aria-hidden> *</span>}
        </label>
      )}
      {children}
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}

type Common = { label?: ReactNode; error?: string; hint?: ReactNode; wrapperClassName?: string };

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & Common & { suffix?: ReactNode }>(function Input(
  { label, error, hint, wrapperClassName, className, id, required, suffix, ...rest }, ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} error={error} hint={hint} required={required} className={wrapperClassName}>
      <div className="relative">
        <input ref={ref} id={fid} required={required} aria-invalid={!!error || undefined}
          aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
          className={cn(control, border(error), suffix ? 'pl-14' : '', className)} {...rest} />
        {suffix && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-slate-500">{suffix}</span>}
      </div>
    </Field>
  );
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & Common>(function TextArea(
  { label, error, hint, wrapperClassName, className, id, required, rows = 3, ...rest }, ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} error={error} hint={hint} required={required} className={wrapperClassName}>
      <textarea ref={ref} id={fid} rows={rows} required={required} aria-invalid={!!error || undefined}
        aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
        className={cn(control, border(error), 'leading-relaxed', className)} {...rest} />
    </Field>
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & Common & { options: { value: string; label: string }[]; placeholder?: string }>(function Select(
  { label, error, hint, wrapperClassName, className, id, required, options, placeholder, ...rest }, ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} error={error} hint={hint} required={required} className={wrapperClassName}>
      <select ref={ref} id={fid} required={required} aria-invalid={!!error || undefined} className={cn(control, border(error), 'pe-3', className)} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );
});

export function Switch({ checked, onChange, label, hint, id, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; id?: string; disabled?: boolean }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-4">
      <label htmlFor={fid} className="text-sm">
        <span className="block font-semibold text-slate-800 dark:text-slate-100">{label}</span>
        {hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </label>
      <button id={fid} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50',
          checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-600')}>
        <span className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? '-translate-x-6' : '-translate-x-1')} />
      </button>
    </div>
  );
}

export function RadioCards<T extends string>({ value, onChange, options, name, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[]; name: string; label?: string }) {
  return (
    <fieldset className="space-y-2">
      {label && <legend className="mb-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</legend>}
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o.value} className={cn('flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
            value === o.value ? 'border-brand-600 bg-brand-50 dark:border-brand-500 dark:bg-brand-900/30' : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800')}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-1 h-4 w-4 accent-brand-700" />
            <span>
              <span className="block text-sm font-semibold">{o.label}</span>
              {o.hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
