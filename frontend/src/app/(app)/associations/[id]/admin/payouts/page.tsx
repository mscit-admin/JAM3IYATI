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

/** Screens 34/35 overview: payout state per round (admin). */
export default function AdminPayoutsPage() {
  const { id } = useAssociation();
  const { data, error, loading, reload } = useApi<{ rounds: PayoutState[]; proposals: Proposal[] }>(`/associations/${id}/payouts`);
  return (
    <div>
      <PageHeader title="الصرف والتسويات" subtitle="المتوقع والمحصّل والمتاح لكل دورة" back={`/associations/${id}/more`} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : !data!.rounds.length ? (
        <EmptyState icon={<HandCoins className="h-6 w-6" />} title="لا توجد دورات بعد" />
      ) : (
        <ul className="space-y-2.5">
          {data!.rounds.map((r) => {
            const props = data!.proposals.filter((p) => p.roundNo === r.roundNo);
            const needsAction = props.some((p) => p.status === 'accepted') ? 'جاهز للصرف' : props.some((p) => p.disbursement && ['disputed', 'partially_confirmed'].includes(p.disbursement.status)) ? 'اعتراض' : null;
            return (
              <li key={r.roundNo}>
                <Link href={`/associations/${id}/admin/payouts/${r.roundNo}`} className="block rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold">الدورة {r.roundNo} <span className="text-sm font-semibold text-slate-500">— {r.recipientName ?? 'لم يُحدد'}</span></span>
                    <span className="flex gap-1.5">{needsAction && <Badge tone={needsAction === 'اعتراض' ? 'danger' : 'info'}>{needsAction}</Badge>}<StatusBadge kind="round" status={r.status} /></span>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <ProgressBar size="sm" value={percent(safeMinor(r.collected), safeMinor(r.expected))} label={`محصّل ${formatMoney(r.collected)}`} />
                    <ProgressBar size="sm" tone="success" value={percent(safeMinor(r.disbursed), safeMinor(r.expected))} label={`مصروف ${formatMoney(r.disbursed)}`} />
                  </div>
                  <div className="mt-2 text-xs text-slate-500">المتاح للصرف: <b dir="ltr">{formatMoney(r.available)}</b> · المتبقي للمستحق: <b dir="ltr">{formatMoney(r.remainingEntitlement)}</b></div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
