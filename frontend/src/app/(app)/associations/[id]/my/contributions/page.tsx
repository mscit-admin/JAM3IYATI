'use client';
import { Wallet } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import type { Contribution } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary, ProgressBar } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { fmtDate } from '@/lib/format';
import { formatMoney, percent, safeMinor } from '@/lib/money';
import { cn } from '@/components/ui/cn';

export default function MyContributionsPage() {
  const { id } = useAssociation();
  const { data, error, loading, reload } = useApi<{ contributions: Contribution[]; totals: { due: string; paid: string; remaining: string } }>(`/associations/${id}/my-contributions`);
  return (
    <div>
      <PageHeader title="أقساطي" subtitle="التزاماتك الشهرية وحالة كل قسط" back={`/associations/${id}`}
        actions={<LinkButton href={`/associations/${id}/my/payments`} variant="outline" size="sm">سجل الدفعات</LinkButton>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        data.contributions.length === 0 ? (
          <EmptyState icon={<Wallet className="h-6 w-6" />} title="لا توجد أقساط بعد" description="تُنشأ الأقساط بعد تفعيل الجمعية وقفل قائمة الأعضاء." />
        ) : (
          <div className="space-y-4">
            <Card>
              <ProgressBar value={percent(safeMinor(data.totals.paid), safeMinor(data.totals.due))} label="نسبة ما سددته من إجمالي التزاماتك" />
              <FinancialSummary className="mt-3" rows={[
                { label: 'إجمالي الالتزامات', value: data.totals.due },
                { label: 'المدفوع', value: data.totals.paid, tone: 'success' },
                { label: 'المتبقي', value: data.totals.remaining, emphasis: true },
              ]} />
            </Card>
            <ul className="space-y-2.5" data-testid="contributions">
              {data.contributions.map((c) => {
                const open = safeMinor(c.amountRemaining) > 0n;
                const canPay = open && !['payment_submitted', 'under_review'].includes(c.status);
                return (
                  <li key={c.id}>
                    <div className={cn('rounded-2xl border bg-white p-4 shadow-card dark:bg-slate-900', c.status === 'overdue' ? 'border-rose-200 dark:border-rose-900' : 'border-slate-200/80 dark:border-slate-800')}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-extrabold">الدورة {c.roundNo} <span className="text-xs font-semibold text-slate-500">· الحصة {c.slotNo}</span></div>
                          <div className="text-xs text-slate-500">الاستحقاق: {fmtDate(c.dueDate)}</div>
                        </div>
                        <StatusBadge kind="contribution" status={c.status} />
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-slate-500">المستحق</div><div className="font-bold tabular-nums" dir="ltr">{formatMoney(c.amountDue)}</div></div>
                        <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-slate-500">المدفوع</div><div className="font-bold tabular-nums" dir="ltr">{formatMoney(c.amountPaid)}</div></div>
                        <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-slate-500">المتبقي</div><div className="font-bold tabular-nums" dir="ltr">{formatMoney(c.amountRemaining)}</div></div>
                      </div>
                      {canPay && <LinkButton href={`/associations/${id}/pay/${c.id}`} block className="mt-3" icon={<Wallet className="h-4 w-4" />}>دفع وإرفاق الإيصال</LinkButton>}
                      {open && !canPay && <p className="mt-3 text-xs text-slate-500">لديك دفعة قيد المراجعة لهذا القسط.</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      )}
    </div>
  );
}
