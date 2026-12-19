'use client';
import type { ReactNode } from 'react';
import {
  ArrowLeftRight, BarChart3, CalendarDays, ClipboardList, Dices, FileText, HandCoins, Receipt, ShieldCheck, TriangleAlert, Users, Vote, Wallet, Building2, Settings,
} from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { LinkCard } from '@/components/ui/Card';

function Item({ href, icon, title, desc }: { href: string; icon: ReactNode; title: string; desc: string }) {
  return (
    <li>
      <LinkCard href={href}>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" aria-hidden>{icon}</span>
          <span><span className="block font-bold">{title}</span><span className="block text-xs text-slate-500">{desc}</span></span>
        </div>
      </LinkCard>
    </li>
  );
}

export default function MorePage() {
  const { id, isAdmin, dash } = useAssociation();
  const b = `/associations/${id}`;
  const ic = 'h-5 w-5';
  return (
    <div>
      <PageHeader title="المزيد" subtitle={dash?.association.name} back={b} />
      <ul className="space-y-2.5">
        <Item href={`${b}/schedule`} icon={<CalendarDays className={ic} />} title="جدول الاستلام" desc="ترتيب المستلمين لكل دورة" />
        <Item href={`${b}/swaps`} icon={<ArrowLeftRight className={ic} />} title="تبديل الأدوار" desc="طلب تبديل دورك أو الرد على الطلبات" />
        <Item href={`${b}/payouts`} icon={<HandCoins className={ic} />} title="مستحقاتي" desc="الصرف الجزئي وتأكيد الاستلام" />
        <Item href={`${b}/my/payments`} icon={<Receipt className={ic} />} title="سجل مدفوعاتي" desc="الدفعات المرسلة وحالتها" />
        <Item href={`${b}/reports`} icon={<FileText className={ic} />} title="التقارير" desc="عرض وتنزيل التقارير PDF وExcel" />
        <Item href="/associations" icon={<Building2 className={ic} />} title="جميع جمعياتي" desc="العودة إلى قائمة الجمعيات" />
      </ul>
      {isAdmin && (
        <>
          <SectionTitle><span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-brand-700" aria-hidden />أدوات مدير الجمعية</span></SectionTitle>
          <ul className="space-y-2.5">
            <Item href={`${b}/admin/applications`} icon={<Users className={ic} />} title="طلبات الانضمام" desc="قبول أو رفض المتقدمين" />
            <Item href={`${b}/admin/members`} icon={<ClipboardList className={ic} />} title="الأعضاء والحصص" desc="بيانات التواصل وتعديل الحصص" />
            <Item href={`${b}/admin/payments`} icon={<Wallet className={ic} />} title="مراجعة الدفعات" desc="اعتماد أو رفض الإيصالات" />
            <Item href={`${b}/admin/outstanding`} icon={<TriangleAlert className={ic} />} title="الأقساط المتأخرة" desc="قائمة خاصة وتذكيرات فردية" />
            <Item href={`${b}/admin/draws`} icon={<Dices className={ic} />} title="إعداد القرعة" desc="جدولة جلسة قرعة جديدة" />
            <Item href={`${b}/admin/swaps`} icon={<ArrowLeftRight className={ic} />} title="مراجعة طلبات التبديل" desc="الموافقة وفتح التصويت أو الرفض" />
            <Item href={`${b}/admin/votes`} icon={<Vote className={ic} />} title="إدارة التصويت" desc="مقترحات عامة وإغلاق التصويت" />
            <Item href={`${b}/admin/payouts`} icon={<HandCoins className={ic} />} title="الصرف والتسويات" desc="مقترحات الصرف وتسجيل التحويل" />
            <Item href={`${b}/reports`} icon={<BarChart3 className={ic} />} title="تقارير الجمعية" desc="جميع التقارير بما فيها الخاصة بالمدير" />
            <Item href={`${b}/admin/settings`} icon={<Settings className={ic} />} title="إعدادات الجمعية ونقل الإدارة" desc="تعديل الإعدادات وإسناد الإدارة لشخص آخر" />
          </ul>
        </>
      )}
    </div>
  );
}
