import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { cn } from './cn';
import { formatAmount, CURRENCY } from '@/lib/money';

export function Card({ children, className, title, action, padded = true, as: Tag = 'section' }: {
  children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; padded?: boolean; as?: 'section' | 'div' | 'article';
}) {
  return (
    <Tag className={cn('rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-slate-800 dark:bg-slate-900', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          {title && <h2 className="text-[15px] font-bold text-slate-900 dark:text-slate-50">{title}</h2>}
          {action}
        </header>
      )}
      <div className={cn(padded && 'p-4')}>{children}</div>
    </Tag>
  );
}

export function LinkCard({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn('group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition hover:border-brand-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-brand-700', className)}>
      <div className="min-w-0 flex-1">{children}</div>
      <ChevronLeft className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:-translate-x-0.5" aria-hidden />
    </Link>
  );
}

export function StatCard({ label, value, money, icon, tone = 'neutral', hint, href }: {
  label: string; value: ReactNode; money?: boolean; icon?: ReactNode; tone?: 'neutral' | 'brand' | 'warning' | 'danger' | 'success'; hint?: ReactNode; href?: string;
}) {
  const tones = {
    neutral: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300', brand: 'bg-brand-100 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200',
    warning: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200', danger: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200',
    success: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200',
  };
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</span>
        {icon && <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', tones[tone])} aria-hidden>{icon}</span>}
      </div>
      <div className="mt-2 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white" dir={money ? 'ltr' : undefined} style={money ? { textAlign: 'right' } : undefined}>
        {money && typeof value === 'string' ? <>{formatAmount(value)} <span className="text-sm font-semibold text-slate-500">{CURRENCY}</span></> : value}
      </div>
      {hint && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </>
  );
  const cls = 'block rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-slate-800 dark:bg-slate-900';
  return href ? <Link href={href} className={cn(cls, 'transition hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500')}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

export type SummaryRow = { label: ReactNode; value: string | null | undefined; money?: boolean; emphasis?: boolean; tone?: 'danger' | 'success' | 'warning'; hint?: ReactNode };

/** Vertical list of financial figures (label ↔ exact amount). */
export function FinancialSummary({ rows, className }: { rows: SummaryRow[]; className?: string }) {
  return (
    <dl className={cn('divide-y divide-slate-100 dark:divide-slate-800', className)}>
      {rows.map((r, i) => (
        <div key={i} className={cn('flex items-start justify-between gap-4 py-2.5', r.emphasis && 'rounded-xl bg-brand-50 px-3 dark:bg-brand-900/30')}>
          <dt className="text-sm text-slate-600 dark:text-slate-300">
            {r.label}
            {r.hint && <span className="block text-xs text-slate-400">{r.hint}</span>}
          </dt>
          <dd className={cn('text-left tabular-nums', r.emphasis ? 'text-base font-extrabold' : 'text-sm font-bold',
            r.tone === 'danger' ? 'text-rose-600 dark:text-rose-400' : r.tone === 'success' ? 'text-emerald-600 dark:text-emerald-400' : r.tone === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white')} dir="ltr">
            {r.money === false ? r.value ?? '—' : <>{formatAmount(r.value)} <span className="text-xs font-semibold text-slate-500">{CURRENCY}</span></>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ProgressBar({ value, label, tone = 'brand', showValue = true, size = 'md' }: { value: number; label?: string; tone?: 'brand' | 'warning' | 'danger' | 'success'; showValue?: boolean; size?: 'sm' | 'md' }) {
  const v = Math.max(0, Math.min(100, value));
  const tones = { brand: 'bg-brand-600', warning: 'bg-amber-500', danger: 'bg-rose-600', success: 'bg-emerald-600' };
  return (
    <div>
      {(label || showValue) && (
        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>{label}</span>{showValue && <span className="tabular-nums" dir="ltr">{v.toFixed(v % 1 ? 1 : 0)}%</span>}
        </div>
      )}
      <div className={cn('w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800', size === 'sm' ? 'h-1.5' : 'h-2.5')} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={cn('h-full rounded-full transition-[width] duration-700', tones[tone])} style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}

export function KeyValue({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2', className)}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">{it.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
