'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Receipt } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { getSocket } from '@/lib/socket';
import type { Payment } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Tabs } from '@/components/ui/Tabs';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { fmtDate, fmtRelative } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { PAYMENT_METHODS } from '@/lib/labels';

type Tab = 'pending' | 'clarification_requested' | 'approved' | 'rejected';

export default function PaymentSubmissionsPage() {
  const { id } = useAssociation();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('pending');
  const { data, error, loading, reload } = useApi<{ payments: Payment[] }>(`/associations/${id}/payments?status=${tab}`);
  useEffect(() => {
    const s = getSocket();
    const on = () => void reload();
    s.on('payments:changed', on);
    return () => { s.off('payments:changed', on); };
  }, [reload]);
  return (
    <div>
      <PageHeader title="مراجعة الدفعات" subtitle="الإيصالات المرسلة من الأعضاء" back={`/associations/${id}/more`} />
      <div className="mb-4">
        <Tabs label="حالة الدفعات" value={tab} onChange={setTab} tabs={[
          { value: 'pending', label: 'بانتظار المراجعة' }, { value: 'clarification_requested', label: 'بانتظار توضيح' },
          { value: 'approved', label: 'المعتمدة' }, { value: 'rejected', label: 'المرفوضة' },
        ]} />
      </div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="الدفعات" rows={data?.payments ?? []} rowKey={(p) => p.id} onRowClick={(p) => router.push(`/associations/${id}/admin/payments/${p.id}`)}
          empty={<EmptyState icon={<Receipt className="h-6 w-6" />} title="لا توجد دفعات في هذا القسم" />}
          columns={[
            { key: 'member', header: 'العضو', primary: true, render: (p) => <span data-testid="payment-row">{p.member?.fullName}</span> },
            { key: 'amount', header: 'المبلغ', render: (p) => <b className="tabular-nums" dir="ltr">{formatMoney(p.amount)}</b> },
            { key: 'round', header: 'الدورة', render: (p) => p.roundNo },
            { key: 'method', header: 'الطريقة', render: (p) => PAYMENT_METHODS[p.method] ?? p.method },
            { key: 'date', header: 'تاريخ الدفع', render: (p) => fmtDate(p.paymentDate) },
            { key: 'status', header: 'الحالة', render: (p) => <StatusBadge kind="payment" status={p.status} /> },
            { key: 'created', header: 'أُرسلت', hideOnMobile: true, render: (p) => fmtRelative(p.createdAt) },
          ]} />
      )}
    </div>
  );
}
