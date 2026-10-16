import type { ReactNode } from 'react';

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-5 text-center text-sm text-slate-600 dark:text-slate-300">{footer}</div>}
    </div>
  );
}

export function DevHint({ label, code }: { label: string; code?: string | null }) {
  if (!code) return null;
  return (
    <div className="mb-4 rounded-2xl border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100" data-testid="dev-code">
      <span className="font-bold">بيئة التطوير — </span>{label}: <span className="font-mono text-base font-extrabold tracking-[0.3em]" dir="ltr">{code}</span>
      <div className="mt-1 text-xs opacity-80">يظهر هذا الرمز فقط لأن خادم التطوير لا يرسل رسائل SMS.</div>
    </div>
  );
}
