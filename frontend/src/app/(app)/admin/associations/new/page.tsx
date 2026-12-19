'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Association } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Input, RadioCards } from '@/components/ui/Field';
import { Alert } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { AssociationForm, DEFAULT_FORM, toPayload, validateAssoc, type AssocFormValue } from '@/components/admin/AssociationForm';
import { UserPicker, type PickedUser } from '@/components/admin/UserPicker';
import { formatMoney, toMinor } from '@/lib/money';
import { useAuth } from '@/lib/auth';

/** Screen 8: create association. */
export default function NewAssociationPage() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const [v, setV] = useState<AssocFormValue>(DEFAULT_FORM);
  const [admin, setAdmin] = useState<PickedUser | null>(null);
  const [adminSlots, setAdminSlots] = useState('0');
  const [status, setStatus] = useState<'draft' | 'registration_open'>('draft');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState<string | null>(null);

  const submit = () => {
    const e = validateAssoc(v);
    if (!admin) e.adminUserId = 'اختر مدير الجمعية';
    const s = Number(adminSlots);
    if (!(s >= 0 && s <= 10)) e.adminSlots = 'بين 0 و10';
    setErrors(e);
    if (Object.keys(e).length) { setFormErr('يرجى تصحيح الحقول المشار إليها'); return; }
    setFormErr(null);
    confirm.ask({
      title: 'إنشاء الجمعية', confirmLabel: 'إنشاء',
      description: <>جمعية <b>{v.name}</b> بقسط {formatMoney(v.contribution)} و{v.slotsCount} حصة (مبلغ استلام {formatMoney(toMinor(v.contribution) * BigInt(Number(v.slotsCount)))}). المدير: {admin!.fullName}.</>,
    }, async () => {
      try {
        const r = await api<{ association: Association & { inviteCode: string } }>('/admin/associations', { body: { ...toPayload(v), adminUserId: admin!.id, adminSlots: s, status } });
        toast.success(`تم إنشاء الجمعية. رمز الدعوة: ${r.association.inviteCode}`);
        router.replace(`/admin/associations/${r.association.id}`);
      } catch (er) { if (er instanceof ApiError) setErrors(er.fieldErrors()); setFormErr(errorMessage(er)); throw er; }
    });
  };

  return (
    <div>
      <PageHeader title="إنشاء جمعية جديدة" back="/admin/associations" />
      {formErr && <Alert tone="danger" className="mb-4">{formErr}</Alert>}
      <AssociationForm value={v} onChange={setV} errors={errors} extra={
        <div className="space-y-4">
          <UserPicker label="مدير الجمعية" value={admin} me={user ? { id: user.id, fullName: user.fullName, phone: user.phone } : null}
            onChange={(u) => { setAdmin(u); if (u && u.id === user?.id && adminSlots === '0') setAdminSlots('1'); }} error={errors.adminUserId} />
          <Input label="حصص المدير في الجمعية" type="number" min={0} max={10} value={adminSlots} onChange={(e) => setAdminSlots(e.target.value)} error={errors.adminSlots}
            hint={admin?.id === user?.id ? 'أنت مدير هذه الجمعية: اختر عدد حصصك إن كنت ستشارك فيها كعضو، أو 0 للإدارة فقط' : '0 إذا كان المدير لا يشارك بحصة'} />
          <RadioCards name="status" label="الحالة الابتدائية" value={status} onChange={setStatus} options={[{ value: 'draft', label: 'مسودة' }, { value: 'registration_open', label: 'فتح التسجيل مباشرة' }]} />
        </div>
      } />
      <Button size="lg" block className="mt-5" onClick={submit}>إنشاء الجمعية</Button>
      {confirm.dialog}
    </div>
  );
}
