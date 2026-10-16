'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, apiUrl, errorMessage } from '@/lib/api';
import type { Ad, Advertiser, Collection, Invoice } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { AdvertiserForm } from '@/components/admin/AdvertiserForm';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { COLLECTION_METHODS } from '@/lib/labels';

/** Screen 14: advertiser details (logo, history: ads, invoices, collections). */
export default function AdvertiserDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ advertiser: Advertiser; ads: Ad[]; invoices: Invoice[]; collections: Collection[] }>(`/admin/advertisers/${id}`);
  const [tab, setTab] = useState<'info' | 'ads' | 'invoices' | 'collections'>('info');
  const [logo, setLogo] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [v, setV] = useState(0);

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const a = data.advertiser;

  const upload = async () => {
    if (!logo) return;
    setUploading(true);
    const fd = new FormData(); fd.append('logo', logo, logo.name);
    try { await api(`/admin/advertisers/${id}/logo`, { form: fd }); toast.success('تم رفع الشعار'); setLogo(null); setV((x) => x + 1); await reload(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setUploading(false); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={a.name} subtitle={<StatusBadge kind="advertiser" status={a.status} />} back="/admin/advertisers"
        actions={<LinkButton href={`/admin/ads/new?advertiserId=${id}`} size="sm" icon={<Plus className="h-4 w-4" />}>حملة جديدة</LinkButton>} />
      <Tabs label="أقسام المعلن" value={tab} onChange={setTab} tabs={[
        { value: 'info', label: 'البيانات' }, { value: 'ads', label: 'الحملات', count: data.ads.length },
        { value: 'invoices', label: 'الفواتير', count: data.invoices.length }, { value: 'collections', label: 'التحصيلات', count: data.collections.length },
      ]} />
      {tab === 'info' && (
        <>
          <Card title="الشعار">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              {a.hasLogo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`${apiUrl(`/admin/advertisers/${id}/logo`)}?v=${v}`} alt={`شعار ${a.name}`} className="h-24 w-24 rounded-2xl border border-slate-200 bg-white object-contain p-2 dark:border-slate-700" />
                : <div className="flex h-24 w-24 items-center justify-center rounded-2xl bg-slate-100 text-xs text-slate-500 dark:bg-slate-800">بدون شعار</div>}
              <div className="flex-1 space-y-3">
                <ImageUpload label="رفع شعار جديد" value={logo} onChange={setLogo} allowPdf={false} />
                {logo && <Button loading={uploading} onClick={upload}>حفظ الشعار</Button>}
              </div>
            </div>
          </Card>
          <Card title="بيانات المعلن"><AdvertiserForm initial={a} onSaved={() => reload()} /></Card>
        </>
      )}
      {tab === 'ads' && (
        <DataList caption="الحملات" rows={data.ads} rowKey={(x) => x.id} onRowClick={(x) => router.push(`/admin/ads/${x.id}`)} empty={<EmptyState title="لا توجد حملات" />}
          columns={[
            { key: 't', header: 'الحملة', primary: true, render: (x) => x.title },
            { key: 's', header: 'الحالة', render: (x) => <StatusBadge kind="ad" status={x.publicationStatus} /> },
            { key: 'p', header: 'الفترة', render: (x) => `${fmtDateTime(x.startsAt)} ← ${fmtDateTime(x.endsAt)}` },
            { key: 'v', header: 'القيمة', render: (x) => <span dir="ltr">{formatMoney(x.total)}</span> },
          ]} />
      )}
      {tab === 'invoices' && (
        <DataList caption="الفواتير" rows={data.invoices} rowKey={(x) => x.id} onRowClick={(x) => router.push(`/admin/invoices/${x.id}`)} empty={<EmptyState title="لا توجد فواتير" />}
          columns={[
            { key: 'n', header: 'رقم الفاتورة', primary: true, render: (x) => <span dir="ltr">{x.invoiceNo}</span> },
            { key: 'd', header: 'التاريخ', render: (x) => fmtDate(x.invoiceDate) },
            { key: 't', header: 'القيمة', render: (x) => <span dir="ltr">{formatMoney(x.total)}</span> },
            { key: 'o', header: 'المستحق', render: (x) => <span dir="ltr">{formatMoney(x.outstanding)}</span> },
            { key: 's', header: 'الحالة', render: (x) => <StatusBadge kind="invoice" status={x.status} /> },
          ]} />
      )}
      {tab === 'collections' && (
        <DataList caption="التحصيلات" rows={data.collections} rowKey={(x) => x.id} empty={<EmptyState title="لا توجد تحصيلات" />}
          columns={[
            { key: 'n', header: 'الفاتورة', primary: true, render: (x) => <span dir="ltr">{x.invoiceNo}</span> },
            { key: 'a', header: 'المبلغ', render: (x) => <span dir="ltr">{formatMoney(x.amount)}</span> },
            { key: 'd', header: 'التاريخ', render: (x) => fmtDate(x.collectedOn) },
            { key: 'm', header: 'الطريقة', render: (x) => COLLECTION_METHODS[x.method] ?? x.method },
            { key: 'b', header: 'المحصّل', render: (x) => x.collectedBy },
          ]} />
      )}
    </div>
  );
}
