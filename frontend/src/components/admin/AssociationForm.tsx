'use client';
import { useState, type ReactNode } from 'react';
import type { Association, PartialPolicy, VotingPolicy } from '@/lib/types';
import { Card, FinancialSummary } from '@/components/ui/Card';
import { Input, RadioCards, Switch, TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateInput } from '@/components/ui/DateTimeInput';
import { Alert } from '@/components/ui/States';
import { fromMinor, isValidMoney, toMinor, normalizeMoney } from '@/lib/money';

export type AssocFormValue = {
  name: string; description: string; contribution: string; slotsCount: string; startDate: string; dueDay: string; drawMethod: 'full' | 'monthly';
  capacity: string; votingPolicy: VotingPolicy; partialPayoutPolicy: PartialPolicy; notes: string;
};

export const DEFAULT_FORM: AssocFormValue = {
  name: '', description: '', contribution: '', slotsCount: '10', startDate: '', dueDay: '5', drawMethod: 'full', capacity: '',
  votingPolicy: { quorumPct: 50, approvalPct: 51, allowAbstain: true, durationHours: 72, excludeSwapParties: false },
  partialPayoutPolicy: { enabled: true, minPercentOfExpected: 50 }, notes: '',
};

export function fromAssociation(a: Association): AssocFormValue {
  return {
    name: a.name, description: a.description ?? '', contribution: normalizeMoney(a.contribution), slotsCount: String(a.slotsCount), startDate: a.startDate,
    dueDay: String(a.dueDay), drawMethod: a.drawMethod, capacity: String(a.capacity), votingPolicy: { ...DEFAULT_FORM.votingPolicy, ...a.votingPolicy },
    partialPayoutPolicy: { ...DEFAULT_FORM.partialPayoutPolicy, ...a.partialPayoutPolicy }, notes: a.notes ?? '',
  };
}

export function validateAssoc(v: AssocFormValue): Record<string, string> {
  const e: Record<string, string> = {};
  if (v.name.trim().length < 3) e.name = 'اسم الجمعية مطلوب (3 أحرف على الأقل)';
  if (!isValidMoney(v.contribution) || toMinor(v.contribution) <= 0n) e.contribution = 'أدخل قيمة قسط صحيحة';
  const n = Number(v.slotsCount);
  if (!Number.isInteger(n) || n < 2 || n > 120) e.slotsCount = 'عدد الحصص بين 2 و120';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.startDate)) e.startDate = 'تاريخ البدء مطلوب';
  const d = Number(v.dueDay);
  if (!Number.isInteger(d) || d < 1 || d > 28) e.dueDay = 'يوم الاستحقاق بين 1 و28';
  if (v.capacity && (Number(v.capacity) < 2 || Number(v.capacity) > 500)) e.capacity = 'السعة بين 2 و500';
  return e;
}

export function toPayload(v: AssocFormValue) {
  return {
    name: v.name.trim(), description: v.description.trim() || null, contribution: normalizeMoney(v.contribution), currency: 'LYD',
    slotsCount: Number(v.slotsCount), startDate: v.startDate, dueDay: Number(v.dueDay), drawMethod: v.drawMethod,
    capacity: v.capacity ? Number(v.capacity) : Number(v.slotsCount), votingPolicy: v.votingPolicy, partialPayoutPolicy: v.partialPayoutPolicy, notes: v.notes.trim() || null,
  };
}

/** Shared create/edit form (screens 8 & 9). Financial fields are locked once the roster is locked. */
export function AssociationForm({ value, onChange, errors, locked, extra }: { value: AssocFormValue; onChange: (v: AssocFormValue) => void; errors: Record<string, string>; locked?: boolean; extra?: ReactNode }) {
  const set = <K extends keyof AssocFormValue>(k: K, val: AssocFormValue[K]) => onChange({ ...value, [k]: val });
  const [adv, setAdv] = useState(false);
  const slots = Number(value.slotsCount) || 0;
  const payout = isValidMoney(value.contribution) && slots > 0 ? fromMinor(toMinor(value.contribution) * BigInt(slots)) : null;
  const vp = value.votingPolicy, pp = value.partialPayoutPolicy;
  return (
    <div className="space-y-4">
      <Card title="البيانات الأساسية">
        <div className="space-y-4">
          <Input label="اسم الجمعية" value={value.name} onChange={(e) => set('name', e.target.value)} error={errors.name} required maxLength={120} placeholder="مثال: جمعية موظفي شركة الكهرباء" />
          <TextArea label="الوصف" value={value.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} />
          {extra}
        </div>
      </Card>
      <Card title="الإعدادات المالية">
        {locked && <Alert tone="warning" className="mb-4">قائمة الأعضاء مقفلة؛ لا يمكن تعديل الإعدادات المالية.</Alert>}
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <MoneyInput label="القسط الشهري لكل حصة" value={value.contribution} onChange={(v) => set('contribution', v)} error={errors.contribution} disabled={locked} required />
            <Input label="عدد الحصص" type="number" inputMode="numeric" min={2} max={120} value={value.slotsCount} onChange={(e) => set('slotsCount', e.target.value)} error={errors.slotsCount} disabled={locked} required hint="عدد الحصص = عدد الأشهر" />
            <DateInput label="تاريخ البدء" value={value.startDate} onChange={(v) => set('startDate', v)} error={errors.startDate} required />
            <Input label="يوم الاستحقاق الشهري" type="number" inputMode="numeric" min={1} max={28} value={value.dueDay} onChange={(e) => set('dueDay', e.target.value)} error={errors.dueDay} disabled={locked} required />
          </div>
          <FinancialSummary rows={[
            { label: 'مبلغ الاستلام الشهري (القسط × الحصص)', value: payout, emphasis: true },
            { label: 'مدة الجمعية', value: slots ? `${slots} شهراً` : '—', money: false },
          ]} />
          <RadioCards name="drawMethod" label="طريقة القرعة" value={value.drawMethod} onChange={(v) => !locked && set('drawMethod', v)} options={[
            { value: 'full', label: 'قرعة كاملة', hint: 'تحديد ترتيب جميع الدورات مرة واحدة' }, { value: 'monthly', label: 'قرعة شهرية', hint: 'قرعة لكل دورة بالترتيب' },
          ]} />
          <Input label="السعة القصوى للأعضاء" type="number" inputMode="numeric" value={value.capacity} onChange={(e) => set('capacity', e.target.value)} error={errors.capacity} hint="اتركه فارغاً ليساوي عدد الحصص" />
        </div>
      </Card>
      <Card title="سياسة التصويت والصرف الجزئي" action={<button type="button" className="text-sm font-bold text-brand-700 dark:text-brand-300" onClick={() => setAdv(!adv)} aria-expanded={adv}>{adv ? 'إخفاء' : 'تعديل'}</button>}>
        <p className="text-sm text-slate-600 dark:text-slate-300">النصاب {vp.quorumPct}% · الموافقة {vp.approvalPct}% · المدة {vp.durationHours} ساعة · {vp.allowAbstain ? 'الامتناع مسموح' : 'بدون امتناع'} · الصرف الجزئي {pp.enabled ? `مسموح (حد أدنى ${pp.minPercentOfExpected}%)` : 'غير مسموح'}</p>
        {adv && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Input label="النصاب %" type="number" min={1} max={100} value={vp.quorumPct} onChange={(e) => set('votingPolicy', { ...vp, quorumPct: Number(e.target.value) })} />
              <Input label="نسبة الموافقة %" type="number" min={1} max={100} value={vp.approvalPct} onChange={(e) => set('votingPolicy', { ...vp, approvalPct: Number(e.target.value) })} />
              <Input label="مدة التصويت (ساعة)" type="number" min={1} max={720} value={vp.durationHours} onChange={(e) => set('votingPolicy', { ...vp, durationHours: Number(e.target.value) })} />
              <Input label="الحد الأدنى للصرف الجزئي %" type="number" min={1} max={100} value={pp.minPercentOfExpected} onChange={(e) => set('partialPayoutPolicy', { ...pp, minPercentOfExpected: Number(e.target.value) })} />
            </div>
            <Switch label="السماح بالامتناع عن التصويت" checked={vp.allowAbstain} onChange={(b) => set('votingPolicy', { ...vp, allowAbstain: b })} />
            <Switch label="استبعاد طرفي التبديل من التصويت" checked={vp.excludeSwapParties} onChange={(b) => set('votingPolicy', { ...vp, excludeSwapParties: b })} />
            <Switch label="السماح بالصرف الجزئي" hint="صرف المتاح عند نقص التحصيل بموافقة المستحق" checked={pp.enabled} onChange={(b) => set('partialPayoutPolicy', { ...pp, enabled: b })} />
          </div>
        )}
      </Card>
      <Card title="ملاحظات داخلية"><TextArea label="ملاحظات (لا تظهر للأعضاء)" value={value.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} /></Card>
    </div>
  );
}

export const STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ['registration_open', 'archived'], registration_open: ['registration_closed', 'draft'], registration_closed: ['registration_open'],
  active: ['suspended'], suspended: ['active', 'archived'], completed: ['archived'], archived: [],
};
