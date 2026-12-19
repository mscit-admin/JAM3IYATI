'use client';
import type { ReactNode } from 'react';
import { BarChart3, Building, FileText, History, Ruler, Settings, Tag, Wallet, Megaphone, Building2, LayoutDashboard, House, KeyRound } from 'lucide-react';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { LinkCard } from '@/components/ui/Card';

function Item({ href, icon, title, desc }: { href: string; icon: ReactNode; title: string; desc: string }) {
  return (
    <li><LinkCard href={href}><div className="flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" aria-hidden>{icon}</span><span><span className="block font-bold">{title}</span><span className="block text-xs text-slate-500">{desc}</span></span></div></LinkCard></li>
  );
}

export default function AdminMore() {
  const ic = 'h-5 w-5';
  return (
    <div>
      <PageHeader title="المزيد" subtitle="إدارة المنصة والإعلانات" />
      <SectionTitle>حسابي الشخصي</SectionTitle>
      <ul className="space-y-2.5">
        <Item href="/dashboard" icon={<LayoutDashboard className={ic} />} title="لوحتي" desc="الجمعيات التي أديرها والتي أشارك فيها، ومستحقاتي" />
        <Item href="/associations" icon={<House className={ic} />} title="جمعياتي" desc="عضوياتي وطلبات الانضمام والانضمام برمز دعوة" />
      </ul>
      <SectionTitle>الإعلانات التجارية</SectionTitle>
      <ul className="space-y-2.5">
        <Item href="/admin/ads" icon={<Megaphone className={ic} />} title="الحملات الإعلانية" desc="إنشاء وتعديل واعتماد العقود" />
        <Item href="/admin/advertisers" icon={<Building className={ic} />} title="المعلنون" desc="بيانات المعلنين وسجلهم" />
        <Item href="/admin/invoices" icon={<FileText className={ic} />} title="الفواتير" desc="إصدار وطباعة وإلغاء الفواتير" />
        <Item href="/admin/collections" icon={<Wallet className={ic} />} title="التحصيلات" desc="تسجيل المبالغ المحصلة من المعلنين" />
        <Item href="/admin/ads/pricing" icon={<Tag className={ic} />} title="أسعار الإعلانات" desc="بطاقات الأسعار حسب الموضع والمقاس" />
        <Item href="/admin/ads/sizes" icon={<Ruler className={ic} />} title="مقاسات البانرات" desc="إعداد المقاسات المعتمدة" />
        <Item href="/admin/ads/reports" icon={<BarChart3 className={ic} />} title="التقارير والتحليلات" desc="الإيرادات والذمم والحملات" />
      </ul>
      <SectionTitle>المنصة</SectionTitle>
      <ul className="space-y-2.5">
        <Item href="/admin/codes" icon={<KeyRound className={ic} />} title="رموز التفعيل" desc="رموز تفعيل الحسابات واستعادة كلمات المرور بانتظار التسليم" />
        <Item href="/admin/plans" icon={<Tag className={ic} />} title="الباقات" desc="حدود الحسابات وأسعار الاشتراك" />
        <Item href="/admin/subscriptions" icon={<Wallet className={ic} />} title="الاشتراكات" desc="تفعيل الباقات بعد الدفع والإيرادات" />
        <Item href="/admin/associations" icon={<Building2 className={ic} />} title="الجمعيات" desc="إنشاء وتعديل وتعيين المدراء" />
        <Item href="/admin/settings" icon={<Settings className={ic} />} title="الإعدادات وحالة النظام" desc="إعدادات المنصة والخدمات" />
        <Item href="/admin/audit" icon={<History className={ic} />} title="سجل التدقيق" desc="جميع العمليات الحساسة" />
      </ul>
    </div>
  );
}
