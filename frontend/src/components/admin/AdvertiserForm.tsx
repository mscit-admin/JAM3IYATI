'use client';
import { useState } from 'react';
import type { Advertiser } from '@/lib/types';
import { Input, Select, TextArea } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

type F = { name: string; contactPerson: string; phone: string; email: string; address: string; notes: string; status: string };

export function AdvertiserForm({ initial, onSaved }: { initial?: Advertiser; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [f, setF] = useState<F>({
    name: initial?.name ?? '', contactPerson: initial?.contactPerson ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '',
    address: initial?.address ?? '', notes: initial?.notes ?? '', status: initial?.status ?? 'active',
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const set = (k: keyof F) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    if (f.name.trim().length < 2) { setErrs({ name: 'اسم المعلن مطلوب' }); return; }
    setPending(true); setErrs({});
    const body = { name: f.name.trim(), contactPerson: f.contactPerson.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, address: f.address.trim() || null, notes: f.notes.trim() || null, status: f.status };
    try {
      if (initial) { await api(`/admin/advertisers/${initial.id}`, { method: 'PATCH', body }); toast.success('تم حفظ بيانات المعلن'); onSaved(initial.id); }
      else { const r = await api<{ id: string }>('/admin/advertisers', { body }); toast.success('تمت إضافة المعلن'); onSaved(r.id); }
    } catch (e) { if (e instanceof ApiError) setErrs(e.fieldErrors()); toast.error(errorMessage(e)); } finally { setPending(false); }
  };
  return (
    <div className="space-y-4">
      <Input label="اسم المعلن / الشركة" value={f.name} onChange={set('name')} error={errs.name} required maxLength={160} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="الشخص المسؤول" value={f.contactPerson} onChange={set('contactPerson')} error={errs.contactPerson} />
        <Input label="الهاتف" dir="ltr" className="text-right" value={f.phone} onChange={set('phone')} error={errs.phone} />
        <Input label="البريد الإلكتروني" dir="ltr" className="text-right" type="email" value={f.email} onChange={set('email')} error={errs.email} />
        <Select label="الحالة" value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'نشط' }, { value: 'inactive', label: 'غير نشط' }]} />
      </div>
      <Input label="العنوان" value={f.address} onChange={set('address')} error={errs.address} />
      <TextArea label="ملاحظات" value={f.notes} onChange={set('notes')} maxLength={2000} />
      <Button loading={pending} onClick={save}>{initial ? 'حفظ التعديلات' : 'إضافة المعلن'}</Button>
    </div>
  );
}
