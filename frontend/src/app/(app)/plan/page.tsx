'use client';
import { Check, Crown, MessageCircle, Minus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Card, ProgressBar } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { formatMoney } from '@/lib/money';
import { fmtDate } from '@/lib/format';
import { PERIOD_AR, limitText, type PlanInfo } from '@/lib/plans';
import { toWhatsAppNumber } from '@/components/InviteShare';

type MyPlan = {
  plan: PlanInfo; unlimited: boolean; subscription: { startsAt: string; endsAt: string | null } | null;
  usage: { openAssociations: number; whatsappInvitesThisMonth: number }; plans: PlanInfo[]; supportPhone: string | null;
};

function Feature({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className="flex items-center gap-2 text-sm">{ok ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Minus className="h-4 w-4 text-slate-400" aria-hidden />}<span className={ok ? '' : 'text-slate-500'}>{children}</span></li>;
}

/** «باقتي»: current plan, usage against its limits, and the available packages. */
export default function MyPlanPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<MyPlan>('/me/plan');
  const requestUpgrade = (p: PlanInfo) => {
    const to = data?.supportPhone ? toWhatsAppNumber(data.supportPhone) : null;
    const text = `مرحباً، أرغب في الاشتراك في باقة «${p.name}» على منصة جمعيتي.\nالاسم: ${user?.fullName ?? ''}\nرقم الحساب: ${user?.phone ?? ''}`;
    window.open(`https://wa.me/${to ?? ''}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div>
      <PageHeader title="باقتي" subtitle="حدود حسابك والباقات المتاحة" back="/profile" />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        <div className="space-y-4" data-testid="my-plan">
          <Card>
            <div className="flex flex-wrap items-center gap-2">
              <Crown className="h-5 w-5 text-amber-500" aria-hidden />
              <h2 className="text-lg font-extrabold">{data.unlimited ? 'مدير المنصة — بلا حدود' : `باقة «${data.plan.name}»`}</h2>
              {data.subscription?.endsAt && <Badge tone="neutral">تنتهي {fmtDate(data.subscription.endsAt)}</Badge>}
              {!data.subscription && !data.unlimited && <Badge tone="neutral">الباقة الافتراضية</Badge>}
            </div>
            {!data.unlimited && (
              <div className="mt-4 space-y-3">
                <ProgressBar value={data.plan.maxOpenAssociations ? (data.usage.openAssociations / data.plan.maxOpenAssociations) * 100 : 0}
                  label={`الجمعيات المفتوحة التي تديرها: ${data.usage.openAssociations} من ${limitText(data.plan.maxOpenAssociations)}`}
                  tone={data.plan.maxOpenAssociations !== null && data.usage.openAssociations >= data.plan.maxOpenAssociations ? 'warning' : 'brand'} showValue={false} />
                {data.plan.whatsappInvitesPerMonth !== 0 && (
                  <ProgressBar value={data.plan.whatsappInvitesPerMonth ? (data.usage.whatsappInvitesThisMonth / data.plan.whatsappInvitesPerMonth) * 100 : 0}
                    label={`دعوات واتساب الرسمية هذا الشهر: ${data.usage.whatsappInvitesThisMonth} من ${limitText(data.plan.whatsappInvitesPerMonth)}`} showValue={false} />
                )}
                <ul className="space-y-1.5">
                  <Feature ok>{data.plan.maxSlotsPerAssociation === null ? 'حجم الجمعية: غير محدود' : `حجم الجمعية: حتى ${data.plan.maxSlotsPerAssociation} حصة`}</Feature>
                  <Feature ok={data.plan.liveVideo}>البث المرئي للقرعة</Feature>
                </ul>
              </div>
            )}
          </Card>

          <SectionTitle>الباقات المتاحة</SectionTitle>
          <ul className="grid gap-3 sm:grid-cols-2">
            {data.plans.map((p) => {
              const current = !data.unlimited && p.id === data.plan.id;
              return (
                <li key={p.id}>
                  <Card className={current ? 'ring-2 ring-brand-500' : ''}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-extrabold">{p.name}</h3>
                      {current && <Badge tone="brand">باقتك الحالية</Badge>}
                    </div>
                    <p className="mt-1 text-xl font-extrabold text-brand-800 dark:text-brand-200">
                      {p.price === null ? 'حسب الاتفاق' : Number(p.price) === 0 ? 'مجانية' : <><span dir="ltr">{formatMoney(p.price)}</span> <span className="text-sm font-semibold text-slate-500">{PERIOD_AR[p.period]}</span></>}
                    </p>
                    {p.description && <p className="mt-1 text-xs text-slate-500">{p.description}</p>}
                    <ul className="mt-3 space-y-1.5">
                      <Feature ok>{p.maxOpenAssociations === null ? 'عدد غير محدود من الجمعيات' : `${p.maxOpenAssociations} جمعيات مفتوحة`}</Feature>
                      <Feature ok>{p.maxSlotsPerAssociation === null ? 'حصص غير محدودة في الجمعية' : `حتى ${p.maxSlotsPerAssociation} حصة في الجمعية`}</Feature>
                      <Feature ok={p.whatsappInvitesPerMonth !== 0}>{p.whatsappInvitesPerMonth === 0 ? 'بدون دعوات واتساب رسمية' : p.whatsappInvitesPerMonth === null ? 'دعوات واتساب رسمية غير محدودة' : `${p.whatsappInvitesPerMonth} دعوة واتساب رسمية شهرياً`}</Feature>
                      <Feature ok={p.liveVideo}>البث المرئي للقرعة</Feature>
                    </ul>
                    {!current && !data.unlimited && !p.isDefault && (
                      <Button variant="secondary" size="sm" className="mt-3" icon={<MessageCircle className="h-4 w-4" />} onClick={() => requestUpgrade(p)}>طلب الاشتراك</Button>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-slate-500">تُفعّل الباقة بعد دفع الرسوم وتأكيد إدارة المنصة للدفع. عند انتهاء الباقة تعود إلى الباقة المجانية وتستمر جمعياتك القائمة.</p>
        </div>
      )}
    </div>
  );
}
