'use client';
import { ArrowLeftRight, CalendarDays } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import type { Round } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { fmtDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { cn } from '@/components/ui/cn';

export default function SchedulePage() {
  const { id, dash } = useAssociation();
  const { data, error, loading, reload } = useApi<{ rounds: Round[] }>(`/associations/${id}/rounds`);
  const current = dash?.currentRound?.roundNo;
  return (
    <div>
      <PageHeader title="جدول الاستلام" subtitle="ترتيب استلام المبلغ لكل دورة" back={`/associations/${id}/draws`}
        actions={<LinkButton href={`/associations/${id}/swaps`} variant="outline" size="sm" icon={<ArrowLeftRight className="h-4 w-4" />}>طلب تبديل</LinkButton>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        data.rounds.length === 0 ? <EmptyState icon={<CalendarDays className="h-6 w-6" />} title="لم تُنشأ الدورات بعد" description="تظهر الدورات بعد تفعيل الجمعية." /> : (
          <ol className="relative space-y-2.5" data-testid="rounds">
            {data.rounds.map((r) => (
              <li key={r.roundNo} className={cn('flex items-center gap-3 rounded-2xl border bg-white p-3.5 shadow-card dark:bg-slate-900',
                r.roundNo === current ? 'border-brand-400 ring-2 ring-brand-100 dark:border-brand-600 dark:ring-brand-900' : 'border-slate-200/80 dark:border-slate-800')}>
                <div className={cn('flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl text-sm font-extrabold',
                  r.status === 'settled' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200')}>
                  {r.roundNo}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-bold">{r.recipientName ?? 'لم يُحدد بعد'}</span>
                    {r.changedBySwap && <Badge tone="violet">تغيّر بالتبديل</Badge>}
                    {r.roundNo === current && <Badge tone="brand">الحالية</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">{fmtDate(r.dueDate)}{r.slotNo ? ` · الحصة ${r.slotNo}` : ''} · <span dir="ltr">{formatMoney(r.expectedPayout)}</span></div>
                </div>
                <StatusBadge kind="round" status={r.status} />
              </li>
            ))}
          </ol>
        )
      )}
    </div>
  );
}
