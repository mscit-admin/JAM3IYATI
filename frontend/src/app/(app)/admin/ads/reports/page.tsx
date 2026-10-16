'use client';
import { useState } from 'react';
import { CalendarClock, Coins, Megaphone, Receipt } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Card, StatCard } from '@/components/ui/Card';
import { Select } from '@/components/ui/Field';
import { BarChart, DonutChart } from '@/components/ui/Charts';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { DataList } from '@/components/ui/DataList';
import { ReportViewer } from '@/components/ReportViewer';
import { AD_REPORTS, COLLECTION_METHODS } from '@/lib/labels';
import { formatMoney } from '@/lib/money';

type Analytics = {
  activeCampaigns: number; expiringCampaigns: number; expiredCampaigns: number; totalContracted: string; totalInvoiced: string; totalCollected: string; outstandingReceivables: string;
  revenueByAdvertiser: { name: string; invoiced: string; collected: string }[]; revenueByMethod: { method: string; total: string }[];
  monthlyRevenue: { month: string; total: string }[]; annualRevenue: { year: string; total: string }[]; impressions: number; clicks: number; ctrPct: number;
};

/** Screen 21: advertising analytics + downloadable reports. */
export default function AdReportsPage() {
  const { data, error, loading, reload } = useApi<Analytics>('/admin/ads/analytics');
  const [key, setKey] = useState('campaigns');
  return (
    <div>
      <PageHeader title="تقارير وتحليلات الإعلانات" back="/admin/more" />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="حملات نشطة" value={data.activeCampaigns} icon={<Megaphone className="h-4 w-4" />} tone="success" />
            <StatCard label="تنتهي خلال 7 أيام" value={data.expiringCampaigns} icon={<CalendarClock className="h-4 w-4" />} tone="warning" />
            <StatCard label="المحصّل" value={data.totalCollected} money icon={<Coins className="h-4 w-4" />} tone="brand" />
            <StatCard label="الذمم المستحقة" value={data.outstandingReceivables} money icon={<Receipt className="h-4 w-4" />} tone="danger" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="قيمة العقود المعتمدة" value={data.totalContracted} money />
            <StatCard label="المفوتر" value={data.totalInvoiced} money />
            <StatCard label="الظهور / النقرات" value={`${data.impressions.toLocaleString('en-US')} / ${data.clicks.toLocaleString('en-US')}`} hint={`نسبة النقر ${data.ctrPct}%`} />
          </div>
          <Card title="الإيرادات الشهرية (آخر 12 شهراً)"><BarChart label="الإيرادات الشهرية" data={data.monthlyRevenue.map((m) => ({ label: m.month.slice(2), value: m.total }))} /></Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card title="حسب طريقة الدفع">
              {data.revenueByMethod.length ? <DonutChart label="الإيرادات حسب طريقة الدفع" segments={data.revenueByMethod.map((m) => ({ label: COLLECTION_METHODS[m.method] ?? m.method, value: m.total }))} /> : <p className="text-sm text-slate-500">لا توجد تحصيلات بعد.</p>}
            </Card>
            <Card title="الإيرادات السنوية">
              {data.annualRevenue.length ? <BarChart label="الإيرادات السنوية" data={data.annualRevenue.map((y) => ({ label: y.year, value: y.total }))} /> : <p className="text-sm text-slate-500">لا توجد بيانات.</p>}
            </Card>
          </div>
          <SectionTitle>حسب المعلن</SectionTitle>
          <DataList caption="الإيرادات حسب المعلن" rows={data.revenueByAdvertiser} rowKey={(r) => r.name}
            columns={[
              { key: 'n', header: 'المعلن', primary: true, render: (r) => r.name },
              { key: 'i', header: 'المفوتر', render: (r) => <span dir="ltr">{formatMoney(r.invoiced)}</span> },
              { key: 'c', header: 'المحصّل', render: (r) => <span dir="ltr">{formatMoney(r.collected)}</span> },
            ]} />
        </div>
      )}
      <SectionTitle>التقارير القابلة للتنزيل</SectionTitle>
      <Select label="التقرير" value={key} onChange={(e) => setKey(e.target.value)} options={Object.entries(AD_REPORTS).map(([value, label]) => ({ value, label }))} wrapperClassName="mb-4" />
      <ReportViewer key={key} path={`/admin/reports/ads/${key}`} />
    </div>
  );
}
