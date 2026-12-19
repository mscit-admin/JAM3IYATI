'use client';
import Link from 'next/link';
import { Building2, Coins, Megaphone, Receipt, Users, Wallet, Activity, UserPlus, Plus, KeyRound } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Card, StatCard } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { fmtRelative } from '@/lib/format';
import { auditLabel } from '@/lib/labels';

type Dash = { pendingCodes?: number; users: number; associations: number; activeAssociations: number; openRegistration: number; contributionsTotal: string; activeAds: number; adReceivables: string; adRevenueThisMonth: string; recentActivity: { at: string; action: string; actor: string | null }[] };

/** Screen 6: platform dashboard. */
export default function PlatformDashboard() {
  const { data, error, loading, reload } = useApi<Dash>('/admin/dashboard');
  return (
    <div>
      <PageHeader title="لوحة المنصة" subtitle="نظرة عامة على الجمعيات والمستخدمين والإعلانات" />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        <div className="space-y-5" data-testid="platform-dashboard">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="المستخدمون" value={data.users} icon={<Users className="h-4 w-4" />} href="/admin/users" />
            <StatCard label="الجمعيات" value={data.associations} icon={<Building2 className="h-4 w-4" />} tone="brand" href="/admin/associations" hint={`${data.activeAssociations} نشطة · ${data.openRegistration} تسجيل مفتوح`} />
            <StatCard label="الإعلانات النشطة" value={data.activeAds} icon={<Megaphone className="h-4 w-4" />} tone="success" href="/admin/ads" />
            <StatCard label="ذمم الإعلانات" value={data.adReceivables} money icon={<Receipt className="h-4 w-4" />} tone="warning" href="/admin/invoices" />
          </div>
          {!!data.pendingCodes && (
            <StatCard label="رموز تفعيل بانتظار التسليم" value={data.pendingCodes} icon={<KeyRound className="h-4 w-4" />} tone="warning" href="/admin/codes" hint="لا يوجد مزود رسائل SMS: سلّم الرموز من هنا" />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="إجمالي الأقساط المعتمدة (كل الجمعيات)" value={data.contributionsTotal} money icon={<Wallet className="h-4 w-4" />} tone="brand" hint="أموال الجمعيات منفصلة تماماً عن إيرادات الإعلانات" />
            <StatCard label="إيرادات الإعلانات هذا الشهر" value={data.adRevenueThisMonth} money icon={<Coins className="h-4 w-4" />} tone="success" href="/admin/ads/reports" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <LinkButton href="/admin/associations/new" variant="secondary" icon={<Plus className="h-4 w-4" />}>جمعية جديدة</LinkButton>
            <LinkButton href="/admin/users" variant="secondary" icon={<UserPlus className="h-4 w-4" />}>إضافة مستخدم</LinkButton>
            <LinkButton href="/admin/ads/new" variant="secondary" icon={<Megaphone className="h-4 w-4" />}>إعلان جديد</LinkButton>
            <LinkButton href="/dashboard" variant="secondary" icon={<Users className="h-4 w-4" />}>لوحتي الشخصية</LinkButton>
          </div>
          <SectionTitle action={<Link href="/admin/audit" className="text-sm font-bold text-brand-700 dark:text-brand-300">سجل التدقيق</Link>}>آخر النشاطات</SectionTitle>
          <Card padded={false}>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentActivity.map((r, i) => (
                <li key={i} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <Activity className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  <span className="min-w-0 flex-1"><b>{r.actor ?? 'النظام'}</b> — {auditLabel(r.action)}</span>
                  <span className="text-xs text-slate-500">{fmtRelative(r.at)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
