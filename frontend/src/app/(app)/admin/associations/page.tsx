'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Plus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import type { Association } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { formatMoney } from '@/lib/money';
import { fmtDate } from '@/lib/format';
import { statusEntry } from '@/lib/labels';

type Row = Association & { inviteCode: string; admin: { id: string; fullName: string } | null; membersCount: number };
const STATUSES = ['draft', 'registration_open', 'registration_closed', 'active', 'suspended', 'completed', 'archived'];

/** Screen 7: association list. */
export default function AdminAssociationsPage() {
  const router = useRouter();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 350); return () => clearTimeout(t); }, [search]);
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q) params.set('search', q);
  const { data, error, loading, reload } = useApi<{ associations: Row[] }>(`/admin/associations?${params}`);
  return (
    <div>
      <PageHeader title="الجمعيات" subtitle="جميع الجمعيات على المنصة" actions={<LinkButton href="/admin/associations/new" size="sm" icon={<Plus className="h-4 w-4" />}>جمعية جديدة</LinkButton>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Input label="بحث بالاسم" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="اكتب اسم الجمعية" />
        <Select label="الحالة" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="جميع الحالات" options={STATUSES.map((s) => ({ value: s, label: statusEntry('association', s)[0] }))} />
      </div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="الجمعيات" rows={data?.associations ?? []} rowKey={(a) => a.id} onRowClick={(a) => router.push(`/admin/associations/${a.id}`)}
          empty={<EmptyState icon={<Building2 className="h-6 w-6" />} title="لا توجد جمعيات مطابقة" />}
          columns={[
            { key: 'name', header: 'الجمعية', primary: true, render: (a) => a.name },
            { key: 'status', header: 'الحالة', render: (a) => <StatusBadge kind="association" status={a.status} /> },
            { key: 'admin', header: 'المدير', render: (a) => a.admin?.fullName ?? <span className="text-rose-600">بدون مدير</span> },
            { key: 'contribution', header: 'القسط', render: (a) => <span dir="ltr">{formatMoney(a.contribution)}</span> },
            { key: 'members', header: 'الأعضاء/الحصص', render: (a) => `${a.membersCount} / ${a.slotsCount}` },
            { key: 'start', header: 'البداية', render: (a) => fmtDate(a.startDate) },
            { key: 'code', header: 'رمز الدعوة', hideOnMobile: true, render: (a) => <span className="font-mono" dir="ltr">{a.inviteCode}</span> },
          ]} />
      )}
    </div>
  );
}
