'use client';
import Link from 'next/link';
import { cn } from './cn';

type Tab<T extends string> = { value: T; label: string; count?: number; href?: string };

/** Segmented tabs (buttons or links). Scrolls horizontally inside itself on narrow screens. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: Tab<T>[]; value: T; onChange?: (v: T) => void; label: string }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
      <div role="tablist" aria-label={label} className="inline-flex min-w-full gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/70 sm:min-w-0">
        {tabs.map((t) => {
          const active = t.value === value;
          const cls = cn('inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
            active ? 'bg-white text-brand-800 shadow-sm dark:bg-slate-900 dark:text-brand-200' : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white');
          const inner = <>{t.label}{t.count !== undefined && <span className={cn('rounded-full px-1.5 text-[11px]', active ? 'bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-100' : 'bg-slate-200 dark:bg-slate-700')}>{t.count}</span>}</>;
          return t.href
            ? <Link key={t.value} href={t.href} role="tab" aria-selected={active} className={cls}>{inner}</Link>
            : <button key={t.value} type="button" role="tab" aria-selected={active} className={cls} onClick={() => onChange?.(t.value)}>{inner}</button>;
        })}
      </div>
    </div>
  );
}

/** Filter chips (single-select). */
export function FilterChips<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]" role="radiogroup" aria-label={label}>
      <div className="flex gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
            className={cn('min-h-[40px] whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
              value === o.value ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
