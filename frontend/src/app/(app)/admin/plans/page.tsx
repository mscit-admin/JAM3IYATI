'use client';
import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Input, Select, Switch } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { formatMoney } from '@/lib/money';
import { PERIOD_AR, limitText, type PlanInfo } from '@/lib/plans';

type Row = PlanInfo & { subscribers: number };
type Form = { code: string; name: string; description: string; maxOpen: string; maxSlots: string; wa: string; liveVideo: boolean; price: string; byAgreement: boolean; period: PlanInfo['period']; isActive: boolean; sortOrder: string };
const EMPTY: Form = { code: '', name: '', description: '', maxOpen: '5', maxSlots: '24', wa: '0', liveVideo: false, price: '0', byAgreement: false, period: 'month', isActive: true, sortOrder: '10' };
const toForm = (p: PlanInfo): Form => ({ code: p.code, name: p.name, description: p.description ?? '', maxOpen: p.maxOpenAssociations?.toString() ?? '', maxSlots: p.maxSlotsPerAssociation?.toString() ?? '',
  wa: p.whatsappInvitesPerMonth?.toString() ?? '', liveVideo: p.liveVideo, price: p.price ?? '', byAgreement: p.price === null, period: p.period, isActive: p.isActive, sortOrder: String(p.sortOrder) });
const num = (s: string) => (s.trim() === '' ? null : Number(s));

/** Platform admin: packages catalogue (limits and prices). Empty limit = unlimited. */
export default function AdminPlansPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ plans: Row[] }>('/admin/plans');
  const [editing, setEditing] = useState<{ id: string | null; f: Form } | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!editing) return;
    const f = editing.f;
    const body = { name: f.name, description: f.description || null, maxOpenAssociations: num(f.maxOpen), maxSlotsPerAssociation: num(f.maxSlots),
      whatsappInvitesPerMonth: num(f.wa), liveVideo: f.liveVideo, price: f.byAgreement ? null : (f.price || '0'), period: f.period, isActive: f.isActive, sortOrder: Number(f.sortOrder) || 0 };
    setSaving(true);
    try {
      if (editing.id) await api(`/admin/plans/${editing.id}`, { method: 'PATCH', body });
      else await api('/admin/plans', { body: { ...body, code: f.code } });
      toast.success('تم حفظ الباقة'); setEditing(null); await reload();
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  const set = (patch: Partial<Form>) => setEditing((e) => (e ? { ...e, f: { ...e.f, ...patch } } : e));

  return (
    <div className="space-y-4">
      <PageHeader title="الباقات" subtitle="حدود الحسابات وأسعار الاشتراك" back="/admin/more"
        actions={<div className="flex gap-2"><LinkButton href="/admin/subscriptions" size="sm" variant="secondary">الاشتراكات</LinkButton><Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ id: null, f: EMPTY })}>باقة جديدة</Button></div>} />
      {editing && (
        <Card title={editing.id ? `تعديل باقة «${editing.f.name}»` : 'باقة جديدة'}>
          <div className="grid gap-3 sm:grid-cols-2">
            {!editing.id && <Input label="الرمز (لاتيني)" dir="ltr" value={editing.f.code} onChange={(e) => set({ code: e.target.value.toLowerCase() })} hint="مثال: charity" />}
            <Input label="اسم الباقة" value={editing.f.name} onChange={(e) => set({ name: e.target.value })} />
            <Input label="الوصف" value={editing.f.description} onChange={(e) => set({ description: e.target.value })} wrapperClassName="sm:col-span-2" />
            <Input label="الجمعيات المفتوحة" type="number" min={0} value={editing.f.maxOpen} onChange={(e) => set({ maxOpen: e.target.value })} hint="فارغ = بلا حد" />
            <Input label="أقصى عدد حصص للجمعية" type="number" min={2} max={120} value={editing.f.maxSlots} onChange={(e) => set({ maxSlots: e.target.value })} hint="فارغ = بلا حد" />
            <Input label="دعوات واتساب الرسمية شهرياً" type="number" min={0} value={editing.f.wa} onChange={(e) => set({ wa: e.target.value })} hint="0 = غير متاحة، فارغ = بلا حد" />
            <Select label="مدة الاشتراك" value={editing.f.period} onChange={(e) => set({ period: e.target.value as PlanInfo['period'] })}
              options={[{ value: 'month', label: 'شهرية' }, { value: 'year', label: 'سنوية' }, { value: 'lifetime', label: 'دائمة' }]} />
            {!editing.f.byAgreement && <MoneyInput label="السعر" value={editing.f.price} onChange={(v) => set({ price: v })} />}
            <Input label="ترتيب العرض" type="number" value={editing.f.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} />
          </div>
          <div className="mt-3 space-y-2">
            <Switch label="السعر حسب الاتفاق" checked={editing.f.byAgreement} onChange={(b) => set({ byAgreement: b })} />
            <Switch label="البث المرئي للقرعة" checked={editing.f.liveVideo} onChange={(b) => set({ liveVideo: b })} />
            <Switch label="الباقة متاحة للاشتراك" checked={editing.f.isActive} onChange={(b) => set({ isActive: b })} />
          </div>
          <div className="mt-4 flex gap-2"><Button loading={saving} onClick={save}>حفظ</Button><Button variant="ghost" onClick={() => setEditing(null)}>إلغاء</Button></div>
        </Card>
      )}
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="admin-plans">
          {data!.plans.map((p) => (
            <li key={p.id}>
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-extrabold">{p.name}</h3>
                  {p.isDefault && <Badge tone="brand">الافتراضية</Badge>}
                  {!p.isActive && <Badge tone="neutral">موقوفة</Badge>}
                  <span className="ms-auto text-xs text-slate-500">{p.subscribers} مشترك</span>
                </div>
                <p className="mt-1 font-bold text-brand-800 dark:text-brand-200">{p.price === null ? 'حسب الاتفاق' : <><span dir="ltr">{formatMoney(p.price)}</span> {PERIOD_AR[p.period]}</>}</p>
                <ul className="mt-2 space-y-0.5 text-sm text-slate-600 dark:text-slate-300">
                  <li>الجمعيات المفتوحة: {limitText(p.maxOpenAssociations)}</li>
                  <li>حجم الجمعية: {limitText(p.maxSlotsPerAssociation, ' حصة')}</li>
                  <li>دعوات واتساب شهرياً: {p.whatsappInvitesPerMonth === 0 ? 'غير متاحة' : limitText(p.whatsappInvitesPerMonth)}</li>
                  <li>البث المرئي: {p.liveVideo ? 'نعم' : 'لا'}</li>
                </ul>
                <Button size="sm" variant="outline" className="mt-3" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing({ id: p.id, f: toForm(p) })}>تعديل</Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
