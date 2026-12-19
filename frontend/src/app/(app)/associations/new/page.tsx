'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Association } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Input, RadioCards } from '@/components/ui/Field';
import { Alert } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { AssociationForm, DEFAULT_FORM, toPayload, validateAssoc, type AssocFormValue } from '@/components/admin/AssociationForm';
import { formatMoney, toMinor } from '@/lib/money';

/** Any user creates their own association and becomes its manager. */
export default function CreateMyAssociationPage() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [v, setV] = useState<AssocFormValue>(DEFAULT_FORM);
  const [mySlots, setMySlots] = useState('1');
  const [status, setStatus] = useState<'draft' | 'registration_open'>('registration_open');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState<string | null>(null);

  const submit = () => {
    const e = validateAssoc(v);
    const s = Number(mySlots);
    if (!(Number.isInteger(s) && s >= 0 && s <= 10)) e.adminSlots = 'بين 0 و10';
    setErrors(e);
    if (Object.keys(e).length) { setFormErr('يرجى تصحيح الحقول المشار إليها'); return; }
    setFormErr(null);
    confirm.ask({
      title: 'إنشاء الجمعية', confirmLabel: 'إنشاء',
      description: <>جمعية <b>{v.name}</b> بقسط {formatMoney(v.contribution)} و{v.slotsCount} حصة (مبلغ الاستلام {formatMoney(toMinor(v.contribution) * BigInt(Number(v.slotsCount)))}). ستكون أنت مديرها{s > 0 ? ` وعضواً فيها بـ ${s} حصة` : ' دون حصة'}.</>,
    }, async () => {
      try {
        const r = await api<{ association: Association & { inviteCode: string } }>('/associations', { body: { ...toPayload(v), adminSlots: s, status } });
        toast.success(`تم إنشاء الجمعية. رمز الدعوة: ${r.association.inviteCode}`);
        router.replace(`/associations/${r.association.id}`);
      } catch (er) { if (er instanceof ApiError) setErrors(er.fieldErrors()); setFormErr(errorMessage(er)); throw er; }
    });
  };

  return (
    <div>
      <PageHeader title="إنشاء جمعية" subtitle="ستكون مدير الجمعية، ويمكنك المشاركة فيها بحصة" back="/associations" />
      {formErr && <Alert tone="danger" className="mb-4">{formErr}{formErr.includes('باقتي') && <> <Link href="/plan" className="font-bold underline">عرض الباقات</Link></>}</Alert>}
      <AssociationForm value={v} onChange={setV} errors={errors} extra={
        <div className="space-y-4">
          <Input label="حصصي في الجمعية" type="number" inputMode="numeric" min={0} max={10} value={mySlots} onChange={(e) => setMySlots(e.target.value)} error={errors.adminSlots}
            hint="عدد الحصص التي ستشارك بها كعضو. اجعلها 0 إن كنت ستدير الجمعية فقط" />
          <RadioCards name="status" label="الحالة الابتدائية" value={status} onChange={setStatus} options={[{ value: 'registration_open', label: 'فتح التسجيل مباشرة' }, { value: 'draft', label: 'مسودة' }]} />
        </div>
      } />
      <Button size="lg" block className="mt-5" onClick={submit}>إنشاء الجمعية</Button>
      {confirm.dialog}
    </div>
  );
}
