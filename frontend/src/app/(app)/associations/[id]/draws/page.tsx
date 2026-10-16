'use client';
import Link from 'next/link';
import { CalendarDays, Dices, Plus } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import type { DrawSession } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { fmtDateTime } from '@/lib/format';

export default function DrawsPage() {
  const { id, isAdmin } = useAssociation();
  const { data, error, loading, reload } = useApi<{ sessions: DrawSession[] }>(`/associations/${id}/draws`);
  return (
    <div>
      <PageHeader title="القرعة" subtitle="جلسات القرعة المباشرة ونتائجها" back={`/associations/${id}`}
        actions={isAdmin && <LinkButton href={`/associations/${id}/admin/draws`} size="sm" icon={<Plus className="h-4 w-4" />}>قرعة جديدة</LinkButton>} />
      <LinkButton href={`/associations/${id}/schedule`} variant="outline" block className="mb-4" icon={<CalendarDays className="h-4 w-4" />}>جدول الاستلام الحالي</LinkButton>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        data.sessions.length === 0 ? <EmptyState icon={<Dices className="h-6 w-6" />} title="لا توجد جلسات قرعة بعد" description="سيصلك إشعار عند جدولة القرعة." /> : (
          <ul className="space-y-2.5">
            {data.sessions.map((s) => (
              <li key={s.id}>
                <Link href={`/associations/${id}/draws/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-800 dark:bg-slate-900">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" aria-hidden><Dices className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{s.drawType === 'full' ? 'قرعة ترتيب جميع الدورات' : `قرعة الدورة ${s.roundNo}`}</span>
                    <span className="block text-xs text-slate-500">{s.executedAt ? `نُفذت ${fmtDateTime(s.executedAt)}` : s.scheduledAt ? `موعدها ${fmtDateTime(s.scheduledAt)}` : 'بانتظار بدء المدير'} · {s.participants.length} مشارك</span>
                  </span>
                  <StatusBadge kind="draw" status={s.status} />
                </Link>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
