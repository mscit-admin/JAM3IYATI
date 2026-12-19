'use client';
import { useState } from 'react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, StatCard } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Input, Select, Switch } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateInput } from '@/components/ui/DateTimeInput';
import { DataList } from '@/components/ui/DataList';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { UserPicker, type PickedUser } from '@/components/admin/UserPicker';
import { fmtDate, todayTripoli } from '@/lib/format';
import { PERIOD_AR, type PlanInfo } from '@/lib/plans';

type Sub = { id: string; user: { id: string; fullName: string; phone: string }; plan: { id: string; name: string }; startsAt: string; endsAt: string | null;
  status: 'active' | 'expired' | 'cancelled'; notes: string | null; payment: { amount: string; paidOn: string; method: string; reference: string | null } | null };
const STATUS: Record<Sub['status'], [string, 'success' | 'neutral' | 'danger']> = { active: ['نشط', 'success'], expired: ['منتهٍ', 'neutral'], cancelled: ['ملغى', 'danger'] };
const METHODS = [{ value: 'cash', label: 'نقداً' }, { value: 'bank_deposit', label: 'إيداع مصرفي' }, { value: 'bank_transfer', label: 'تحويل مصرفي' }, { value: 'visa', label: 'فيزا' }, { value: 'other', label: 'أخرى' }];

/** Platform admin: assign packages to users after payment, and see subscription revenue. */
export default function AdminSubscriptionsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const subs = useApi<{ revenue: { thisMonth: string; total: string }; subscriptions: Sub[] }>('/admin/subscriptions');
  const plans = useApi<{ plans: (PlanInfo & { subscribers: number })[] }>('/admin/plans');
  const [user, setUser] = useState<PickedUser | null>(null);
  const [planId, setPlanId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [paid, setPaid] = useState(true);
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(todayTripoli());
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const plan = plans.data?.plans.find((p) => p.id === planId);

  const assign = () => {
    if (!user || !plan) { toast.error('اختر المستخدم والباقة'); return; }
    confirm.ask({ title: 'تفعيل الباقة', confirmLabel: 'تفعيل',
      description: <>تفعيل باقة <b>{plan.name}</b> لـ <b>{user.fullName}</b>{plan.period !== 'lifetime' ? ` لمدة ${quantity} ${plan.period === 'year' ? 'سنة' : 'شهر'}` : ''}. ستُلغى باقته الحالية إن وجدت.</> },
    async () => {
      setBusy(true);
      try {
        await api('/admin/subscriptions', { body: { userId: user.id, planId, quantity: Number(quantity) || 1,
          payment: paid ? { amount: amount || plan.price || '0', paidOn, method, reference: reference || undefined } : undefined } });
        toast.success('تم تفعيل الباقة وإشعار المستخدم'); setUser(null); setPlanId(''); setAmount(''); setReference(''); await subs.reload(); await plans.reload();
      } catch (e) { toast.error(errorMessage(e)); throw e; } finally { setBusy(false); }
    });
  };
  const cancel = (s: Sub) => confirm.ask({ title: 'إلغاء الاشتراك', tone: 'danger', confirmLabel: 'إلغاء الاشتراك', description: `سيعود ${s.user.fullName} إلى الباقة المجانية فوراً.` }, async () => {
    try { await api(`/admin/subscriptions/${s.id}/cancel`, { body: {} }); toast.success('تم الإلغاء'); await subs.reload(); } catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div className="space-y-4">
      <PageHeader title="الاشتراكات" subtitle="تفعيل الباقات بعد الدفع" back="/admin/plans" actions={<LinkButton href="/admin/plans" size="sm" variant="secondary">الباقات</LinkButton>} />
      {subs.data && (
        <div className="grid grid-cols-2 gap-3">
          <StatCard label="إيرادات الباقات هذا الشهر" value={subs.data.revenue.thisMonth} money tone="success" />
          <StatCard label="إجمالي إيرادات الباقات" value={subs.data.revenue.total} money tone="brand" />
        </div>
      )}
      <Card title="تفعيل باقة لمستخدم">
        <div className="space-y-3">
          <UserPicker label="المستخدم" value={user} onChange={setUser} />
          <Select label="الباقة" value={planId} placeholder="— اختر —" onChange={(e) => { setPlanId(e.target.value); const p = plans.data?.plans.find((x) => x.id === e.target.value); if (p?.price) setAmount(p.price); }}
            options={(plans.data?.plans ?? []).filter((p) => p.isActive && !p.isDefault).map((p) => ({ value: p.id, label: `${p.name} — ${p.price === null ? 'حسب الاتفاق' : `${p.price} د.ل ${PERIOD_AR[p.period]}`}` }))} />
          {plan && plan.period !== 'lifetime' && <Input label={plan.period === 'year' ? 'عدد السنوات' : 'عدد الأشهر'} type="number" min={1} max={120} value={quantity} onChange={(e) => setQuantity(e.target.value)} />}
          <Switch label="تسجيل دفعة" hint="أوقفه للاشتراك المجاني أو حسب الاتفاق دون دفعة" checked={paid} onChange={setPaid} />
          {paid && (
            <div className="grid gap-3 sm:grid-cols-2">
              <MoneyInput label="المبلغ المدفوع" value={amount} onChange={setAmount} />
              <DateInput label="تاريخ الدفع" value={paidOn} onChange={setPaidOn} max={todayTripoli()} />
              <Select label="طريقة الدفع" value={method} onChange={(e) => setMethod(e.target.value)} options={METHODS} />
              <Input label="رقم المرجع" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          )}
          <Button loading={busy} onClick={assign} disabled={!user || !planId}>تفعيل الباقة</Button>
        </div>
      </Card>
      {subs.loading && !subs.data ? <PageSkeleton /> : subs.error ? <ErrorState error={subs.error} onRetry={subs.reload} /> : (
        <DataList rows={subs.data!.subscriptions} rowKey={(s) => s.id}
          columns={[
            { key: 'user', header: 'المستخدم', primary: true, render: (s) => <span>{s.user.fullName} <span dir="ltr" className="text-xs text-slate-500">{s.user.phone}</span></span> },
            { key: 'plan', header: 'الباقة', render: (s) => s.plan.name },
            { key: 'period', header: 'المدة', render: (s) => `${fmtDate(s.startsAt)} ← ${s.endsAt ? fmtDate(s.endsAt) : 'دائمة'}` },
            { key: 'payment', header: 'الدفعة', render: (s) => (s.payment ? <span dir="ltr">{s.payment.amount}</span> : '—') },
            { key: 'status', header: 'الحالة', render: (s) => <Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge> },
          ]}
          actions={(s) => (s.status === 'active' ? <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => cancel(s)}>إلغاء</Button> : null)} />
      )}
      {confirm.dialog}
    </div>
  );
}
