'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import type { Invoice } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { FilterChips } from '@/components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { fmtDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';

/** Screen 19: advertising invoices list. Invoices are issued from the advertisement page. */
export default function InvoicesPage() {
  const router = useRouter();
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useApi<{ invoices: Invoice[] }>(`/admin/invoices${status ? `?status=${status}` : ''}`);
  return (
    <div>
      <PageHeader title="فواتير الإعلانات" subtitle="تُصدر الفاتورة من صفحة الحملة بعد اعتماد العقد" back="/admin/more" />
      <div className="mb-4"><FilterChips label="حالة الفاتورة" value={status} onChange={setStatus} options={[
        { value: '', label: 'الكل' }, { value: 'unpaid', label: 'غير مدفوعة' }, { value: 'partially_paid', label: 'جزئية' }, { value: 'overdue', label: 'متأخرة' }, { value: 'fully_paid', label: 'مدفوعة' }, { value: 'void', label: 'ملغاة' },
      ]} /></div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="الفواتير" rows={data?.invoices ?? []} rowKey={(i) => i.id} onRowClick={(i) => router.push(`/admin/invoices/${i.id}`)}
          empty={<EmptyState icon={<FileText className="h-6 w-6" />} title="لا توجد فواتير" />}
          columns={[
            { key: 'n', header: 'رقم الفاتورة', primary: true, render: (i) => <span dir="ltr">{i.invoiceNo}</span> },
            { key: 'a', header: 'المعلن', render: (i) => i.advertiser.name },
            { key: 'c', header: 'الحملة', hideOnMobile: true, render: (i) => i.campaign.title },
            { key: 'd', header: 'التاريخ', render: (i) => fmtDate(i.invoiceDate) },
            { key: 't', header: 'القيمة', render: (i) => <span dir="ltr">{formatMoney(i.total)}</span> },
            { key: 'o', header: 'المستحق', render: (i) => <b dir="ltr">{formatMoney(i.outstanding)}</b> },
            { key: 's', header: 'الحالة', render: (i) => <StatusBadge kind="invoice" status={i.status} /> },
          ]} />
      )}
    </div>
  );
}
