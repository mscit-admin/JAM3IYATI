'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { UserCog } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, ApiError, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Alert } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { AssociationForm, fromAssociation, toPayload, validateAssoc, type AssocFormValue } from '@/components/admin/AssociationForm';

const FINANCIAL = ['contribution', 'currency', 'slotsCount', 'startDate', 'dueDay', 'drawMethod'];
type Member = { membershipId: string; userId: string; fullName: string; role: 'admin' | 'member'; slots: number; phone?: string };

/** Association manager: edit settings and hand over management. */
export default function AssociationSettingsPage() {
  const { id, dash, reload } = useAssociation();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const members = useApi<{ members: Member[] }>(`/associations/${id}/members`);
  const [v, setV] = useState<AssocFormValue | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState('');
  const [phone, setPhone] = useState('');
  useEffect(() => { if (dash) setV(fromAssociation(dash.association)); }, [dash]);
  if (!dash || !v) return null;
  const a = dash.association;
  const me = members.data?.members.find((m) => m.userId === user?.id);

  const save = async () => {
    const e = validateAssoc(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    const next = toPayload(v) as Record<string, unknown>;
    const prev = toPayload(fromAssociation(a)) as Record<string, unknown>;
    const diff: Record<string, unknown> = {};
    for (const k of Object.keys(next)) {
      if (a.rosterLocked && FINANCIAL.includes(k)) continue;
      if (JSON.stringify(next[k]) !== JSON.stringify(prev[k])) diff[k] = next[k];
    }
    if (!Object.keys(diff).length) { toast.show('لا توجد تغييرات للحفظ'); return; }
    setSaving(true);
    try { await api(`/associations/${id}`, { method: 'PATCH', body: diff }); toast.success('تم حفظ إعدادات الجمعية'); await reload(); }
    catch (er) { if (er instanceof ApiError) setErrors(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setSaving(false); }
  };

  const others = (members.data?.members ?? []).filter((m) => m.role !== 'admin');
  const transfer = () => {
    const body = target ? { userId: target } : { phone: phone.trim() };
    if (!target && !/^\+?[0-9 -]{8,18}$/.test(phone.trim())) { toast.error('اختر عضواً أو أدخل رقم هاتف صحيحاً'); return; }
    const name = target ? others.find((m) => m.userId === target)?.fullName : phone.trim();
    const iAmManager = dash.myRole === 'admin' && !dash.platformView;
    const keepAccess = (me?.slots ?? 0) > 0;
    confirm.ask({
      title: 'نقل إدارة الجمعية', tone: 'danger', confirmLabel: 'نقل الإدارة', typeToConfirm: 'نقل',
      description: <>سيصبح <b>{name}</b> مدير الجمعية بصلاحيات كاملة.{iAmManager ? (keepAccess ? ' ستبقى عضواً عادياً بحصصك.' : ' ليست لديك حصص، لذلك ستخرج من الجمعية بعد النقل.') : ''}</>,
    }, async () => {
      try {
        await api(`/associations/${id}/admin`, { body });
        toast.success('تم نقل إدارة الجمعية');
        if (iAmManager && !keepAccess) router.replace('/associations'); else { await reload(); router.replace(`/associations/${id}`); }
      } catch (er) { toast.error(errorMessage(er)); throw er; }
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader title="إعدادات الجمعية" subtitle={a.name} back={`/associations/${id}/more`} />
      <AssociationForm value={v} onChange={setV} errors={errors} locked={a.rosterLocked} />
      <Button size="lg" block loading={saving} onClick={save}>حفظ الإعدادات</Button>

      <Card title={<span className="flex items-center gap-2"><UserCog className="h-5 w-5" aria-hidden />نقل إدارة الجمعية</span>}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">يمكنك إسناد إدارة الجمعية إلى عضو فيها، أو إلى أي مستخدم مسجّل في المنصة برقم هاتفه. للجمعية مدير واحد في كل وقت.</p>
        <div className="space-y-3">
          <Select label="اختر عضواً" value={target} placeholder="— اختر —" onChange={(e) => { setTarget(e.target.value); if (e.target.value) setPhone(''); }}
            options={others.map((m) => ({ value: m.userId, label: `${m.fullName}${m.slots ? ` (${m.slots} حصة)` : ''}` }))} />
          <Input label="أو رقم هاتف مستخدم مسجّل" dir="ltr" className="text-right" inputMode="tel" value={phone}
            onChange={(e) => { setPhone(e.target.value); if (e.target.value) setTarget(''); }} placeholder="09xxxxxxxx" disabled={!!target} />
          {!target && !phone && <Alert tone="info">يجب أن يكون لدى الشخص حساب في المنصة.</Alert>}
          <Button variant="outline" className="text-rose-700" disabled={!target && !phone.trim()} onClick={transfer}>نقل الإدارة</Button>
        </div>
      </Card>
      {confirm.dialog}
    </div>
  );
}
