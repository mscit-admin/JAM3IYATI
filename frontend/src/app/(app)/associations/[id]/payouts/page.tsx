'use client';
import Link from 'next/link';
import { HandCoins } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import type { PayoutState, Proposal } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/Card';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { formatMoney, percent, safeMinor } from '@/lib/money';

export default function MyPayoutsPage() {
  const { id, isAdmin } = useAssociation();
  const { data, error, loading, reload } = useApi<{ rounds: PayoutState[]; proposals: Proposal[] }>(`/associations/${id}/payouts`);
  // Admins receive every round here; this member view shows only rounds where the viewer is the recipient.
  const { dash } = useAssociation();
  const mine = new Set((dash?.mySlots ?? []).map((s) => s.assignedRound));
  const rounds = (data?.rounds ?? []).filter((r) => !isAdmin || mine.has(r.roundNo));
  return (
    <div>
      <PageHeader title="مستحقاتي" subtitle="الدورات التي تستلم فيها المبلغ وحالة الصرف" back={`/associations/${id}/more`} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : rounds.length === 0 ? (
        <EmptyState icon={<HandCoins className="h-6 w-6" />} title="لا توجد مستحقات لك بعد" description="تظهر هنا دورتك عند تحديدها بالقرعة." />
      ) : (
        <ul className="space-y-2.5">
          {rounds.map((r) => {
            const action = data!.proposals.find((p) => p.roundNo === r.roundNo && (p.status === 'pending_recipient' || (p.disbursement && ['awaiting_confirmation', 'disputed', 'partially_confirmed'].includes(p.disbursement.status))));
            return (
              <li key={r.roundNo}>
                <Link href={`/associations/${id}/payouts/${r.roundNo}`} className="block rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold">الدورة {r.roundNo}</span>
                    <span className="flex gap-1.5">{action && <Badge tone="warning">مطلوب إجراء منك</Badge>}<StatusBadge kind="round" status={r.status} /></span>
                  </div>
                  <div className="mt-3"><ProgressBar value={percent(safeMinor(r.disbursed), safeMinor(r.expected))} label={`تم صرف ${formatMoney(r.disbursed)} من ${formatMoney(r.expected)}`} size="sm" /></div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
