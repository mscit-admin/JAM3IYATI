'use client';
import type { ReactNode } from 'react';
import { CircleAlert, Inbox, Info, TriangleAlert, CircleCheck, Lock } from 'lucide-react';
import { cn } from './cn';
import { Button } from './Button';
import type { ApiError } from '@/lib/api';

export function EmptyState({ title, description, icon, action }: { title: string; description?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/50 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900/40">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" aria-hidden>{icon ?? <Inbox className="h-6 w-6" />}</div>
      <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title }: { error: ApiError | Error | null; onRetry?: () => void; title?: string }) {
  const status = (error as ApiError | null)?.status;
  const forbidden = status === 403 || status === 404;
  return (
    <div role="alert" className="flex flex-col items-center rounded-2xl border border-rose-200 bg-rose-50/60 px-6 py-10 text-center dark:border-rose-900 dark:bg-rose-950/30" data-testid="error-state">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-300" aria-hidden>
        {forbidden ? <Lock className="h-6 w-6" /> : <CircleAlert className="h-6 w-6" />}
      </div>
      <h3 className="text-base font-bold text-rose-800 dark:text-rose-200">{title ?? (forbidden ? 'لا يمكن الوصول إلى هذه الصفحة' : 'تعذر تحميل البيانات')}</h3>
      <p className="mt-1 max-w-sm text-sm text-rose-700 dark:text-rose-300">{error?.message ?? 'حدث خطأ غير متوقع'}</p>
      {onRetry && !forbidden && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>إعادة المحاولة</Button>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800', className)} aria-hidden />;
}

export function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="جارٍ التحميل">
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-2 gap-3"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
      {Array.from({ length: cards }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
      <span className="sr-only">جارٍ التحميل…</span>
    </div>
  );
}

export function Alert({ tone = 'info', title, children, className, icon }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: ReactNode; children?: ReactNode; className?: string; icon?: ReactNode }) {
  const map = {
    info: ['border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100', <Info key="i" className="h-5 w-5" />],
    warning: ['border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100', <TriangleAlert key="w" className="h-5 w-5" />],
    danger: ['border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100', <CircleAlert key="d" className="h-5 w-5" />],
    success: ['border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100', <CircleCheck key="s" className="h-5 w-5" />],
  } as const;
  const [cls, ic] = map[tone];
  return (
    <div className={cn('flex gap-3 rounded-2xl border p-3.5 text-sm', cls, className)} role={tone === 'danger' ? 'alert' : 'status'}>
      <span className="mt-0.5 shrink-0" aria-hidden>{icon ?? ic}</span>
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className="leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}
