'use client';
import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import type { Swap } from '@/lib/types';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { FilterChips } from '@/components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton, Alert } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { SwapCard } from '@/components/SwapCard';

export default function AdminSwapsPage() {
  const { id, dash, reload: reloadDash } = useAssociation();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ swaps: Swap[] }>(`/associations/${id}/swaps`);
  const [filter, setFilter] = useState<'review' | 'all'>('review');
  const p = dash?.association.votingPolicy;
  const list = (data?.swaps ?? []).filter((s) => filter === 'all' || s.status === 'pending_admin');

  const review = (s: Swap, approve: boolean) => confirm.ask(approve ? {
    title: 'الموافقة وفتح التصويت', confirmLabel: 'فتح التصويت',
    description: <>سيُفتح تصويت لمدة {p?.durationHours} ساعة لجميع الأعضاء المؤهلين{p?.excludeSwapParties ? ' (باستثناء طرفي التبديل)' : ''}. النصاب {p?.quorumPct}%، ونسبة الموافقة المطلوبة {p?.approvalPct}%. يُطبّق التبديل تلقائياً عند الموافقة.</>,
  } : { title: 'رفض طلب التبديل', tone: 'danger', confirmLabel: 'رفض الطلب', reason: { label: 'سبب الرفض (يظهر للطرفين)', required: false } }, async (note) => {
    try {
      await api(`/associations/${id}/swaps/${s.id}/review`, { body: { approve, note: note || undefined } });
      toast.success(approve ? 'تم فتح التصويت على التبديل' : 'تم رفض الطلب'); await reload(); void reloadDash();
    } catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div>
      <PageHeader title="مراجعة طلبات التبديل" subtitle="الطلبات التي وافق عليها العضو المعني" back={`/associations/${id}/more`} />
      <Alert tone="info" className="mb-4">بعد موافقتك يُفتح تصويت للأعضاء. لا يمكن تبديل دورة بدأ صرفها، ونتائج القرعة الأصلية تبقى محفوظة.</Alert>
      <div className="mb-4"><FilterChips label="تصفية" value={filter} onChange={setFilter} options={[{ value: 'review', label: 'بانتظار مراجعتي' }, { value: 'all', label: 'جميع الطلبات' }]} /></div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : list.length === 0 ? (
        <EmptyState icon={<ArrowLeftRight className="h-6 w-6" />} title="لا توجد طلبات" />
      ) : (
        <>
          <SectionTitle>{filter === 'review' ? 'بانتظار المراجعة' : 'كل الطلبات'}</SectionTitle>
          <ul className="space-y-2.5">
            {list.map((s) => (
              <li key={s.id}>
                <SwapCard s={s} assocId={id}>
                  {s.status === 'pending_admin' && (<>
                    <Button onClick={() => review(s, true)}>موافقة وفتح التصويت</Button>
                    <Button variant="outline" className="text-rose-700" onClick={() => review(s, false)}>رفض</Button>
                  </>)}
                </SwapCard>
              </li>
            ))}
          </ul>
        </>
      )}
      {confirm.dialog}
    </div>
  );
}
