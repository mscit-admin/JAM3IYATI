'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Plus, Wallet } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import type { Collection, Invoice } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { RecordCollection } from '@/components/admin/RecordCollection';
import { COLLECTION_METHODS } from '@/lib/labels';
import { fmtDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';

/** Screen 20: advertising collections. */
export default function CollectionsPage() {
  const { data, error, loading, reload } = useApi<{ collections: Collection[] }>('/admin/collections');
  const inv = useApi<{ invoices: Invoice[] }>('/admin/invoices');
  const [open, setOpen] = useState(false);
  return (
    <div>
      <PageHeader title="التحصيلات" subtitle="تسجيل المبالغ المستلمة من المعلنين (تسجيل فقط)" back="/admin/more"
        actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} disabled={!inv.data} onClick={() => setOpen(true)}>تسجيل تحصيل</Button>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="التحصيلات" rows={data?.collections ?? []} rowKey={(c) => c.id} empty={<EmptyState icon={<Wallet className="h-6 w-6" />} title="لا توجد تحصيلات مسجلة" />}
          columns={[
            { key: 'a', header: 'المبلغ', primary: true, render: (c) => <span dir="ltr">{formatMoney(c.amount)}</span> },
            { key: 'i', header: 'الفاتورة', render: (c) => <Link href={`/admin/invoices/${c.invoiceId}`} className="text-brand-700 underline dark:text-brand-300" dir="ltr">{c.invoiceNo}</Link> },
            { key: 'adv', header: 'المعلن', render: (c) => c.advertiserName },
            { key: 'd', header: 'التاريخ', render: (c) => fmtDate(c.collectedOn) },
            { key: 'm', header: 'الطريقة', render: (c) => COLLECTION_METHODS[c.method] ?? c.method },
            { key: 'r', header: 'المرجع', hideOnMobile: true, render: (c) => c.reference ?? '—' },
            { key: 'b', header: 'المحصّل', render: (c) => c.collectedBy },
          ]} />
      )}
      {inv.data && <RecordCollection invoices={inv.data.invoices} open={open} onClose={() => setOpen(false)} onDone={() => { void reload(); void inv.reload(); }} />}
    </div>
  );
}
