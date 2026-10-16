'use client';
import { useRouter } from 'next/navigation';
import { Building, Plus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import type { Advertiser } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { formatMoney } from '@/lib/money';

/** Screen 13: advertiser list. */
export default function AdvertisersPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useApi<{ advertisers: Advertiser[] }>('/admin/advertisers');
  return (
    <div>
      <PageHeader title="المعلنون" back="/admin/more" actions={<LinkButton href="/admin/advertisers/new" size="sm" icon={<Plus className="h-4 w-4" />}>معلن جديد</LinkButton>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="المعلنون" rows={data?.advertisers ?? []} rowKey={(a) => a.id} onRowClick={(a) => router.push(`/admin/advertisers/${a.id}`)}
          empty={<EmptyState icon={<Building className="h-6 w-6" />} title="لا يوجد معلنون بعد" />}
          columns={[
            { key: 'name', header: 'المعلن', primary: true, render: (a) => a.name },
            { key: 'contact', header: 'المسؤول', render: (a) => a.contactPerson ?? '—' },
            { key: 'status', header: 'الحالة', render: (a) => <StatusBadge kind="advertiser" status={a.status} /> },
            { key: 'ads', header: 'الحملات', render: (a) => a.adsCount ?? 0 },
            { key: 'invoiced', header: 'المفوتر', render: (a) => <span dir="ltr">{formatMoney(a.invoiced)}</span> },
            { key: 'outstanding', header: 'المستحق', render: (a) => <span dir="ltr" className="font-bold">{formatMoney(a.outstanding)}</span> },
          ]} />
      )}
    </div>
  );
}
