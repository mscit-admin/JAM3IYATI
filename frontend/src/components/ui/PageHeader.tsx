'use client';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';

export function PageHeader({ title, subtitle, back, actions }: { title: ReactNode; subtitle?: ReactNode; back?: string | true; actions?: ReactNode }) {
  const router = useRouter();
  return (
    <div className="mb-5 flex items-start gap-2">
      {back && (
        <button type="button" aria-label="رجوع" onClick={() => (back === true ? router.back() : router.push(back))}
          className="-ms-2 mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-slate-300 dark:hover:bg-slate-800">
          <ArrowRight className="h-5 w-5" />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-extrabold leading-tight text-slate-900 dark:text-white sm:text-2xl">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2.5 mt-6 flex items-center justify-between gap-3">
      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{children}</h2>
      {action}
    </div>
  );
}
