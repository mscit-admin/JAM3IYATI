'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Megaphone, Plus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import type { Ad } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { FilterChips } from '@/components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { fmtDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';

const FILTERS = [
  { value: '', label: 'الكل' }, { value: 'draft', label: 'مسودة' }, { value: 'scheduled', label: 'مجدول' }, { value: 'active', label: 'نشط' },
  { value: 'paused', label: 'موقوف' }, { value: 'expired', label: 'منتهي' }, { value: 'cancelled', label: 'ملغى' },
];

/** Screen 15: advertisement list with status filter. */
export default function AdsPage() {
  const router = useRouter();
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useApi<{ ads: Ad[] }>(`/admin/ads${status ? `?status=${status}` : ''}`);
  return (
    <div>
      <PageHeader title="الحملات الإعلانية" subtitle="إيرادات الإعلانات منفصلة عن أموال الجمعيات" actions={<LinkButton href="/admin/ads/new" size="sm" icon={<Plus className="h-4 w-4" />}>إعلان جديد</LinkButton>} />
      <div className="mb-4"><FilterChips label="حالة النشر" value={status} onChange={setStatus} options={FILTERS} /></div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="الإعلانات" rows={data?.ads ?? []} rowKey={(a) => a.id} onRowClick={(a) => router.push(`/admin/ads/${a.id}`)}
          empty={<EmptyState icon={<Megaphone className="h-6 w-6" />} title="لا توجد إعلانات" />}
          columns={[
            { key: 't', header: 'الحملة', primary: true, render: (a) => a.title },
            { key: 'adv', header: 'المعلن', render: (a) => a.advertiser.name },
            { key: 's', header: 'النشر', render: (a) => <StatusBadge kind="ad" status={a.publicationStatus} /> },
            { key: 'c', header: 'التحصيل', render: (a) => <StatusBadge kind="collectionStatus" status={a.collectionStatus} /> },
            { key: 'from', header: 'من', render: (a) => fmtDateTime(a.startsAt) },
            { key: 'to', header: 'إلى', render: (a) => fmtDateTime(a.endsAt) },
            { key: 'v', header: 'القيمة', render: (a) => <span dir="ltr">{formatMoney(a.total)}</span> },
          ]} />
      )}
    </div>
  );
}
