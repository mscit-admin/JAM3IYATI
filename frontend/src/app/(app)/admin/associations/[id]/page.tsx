'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { UserCog } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Association } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, KeyValue } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { CopyButton } from '@/components/ui/CopyButton';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { AssociationForm, fromAssociation, STATUS_TRANSITIONS, toPayload, validateAssoc, type AssocFormValue } from '@/components/admin/AssociationForm';
import { UserPicker, type PickedUser } from '@/components/admin/UserPicker';
import { useAuth } from '@/lib/auth';
import { statusEntry } from '@/lib/labels';

type Detail = { association: Association & { inviteCode: string; notes: string | null }; admin: { id: string; fullName: string; phone: string } | null; stats: { members: number; slots_taken: number; pending_applications: number } };
const FINANCIAL = ['contribution', 'currency', 'slotsCount', 'startDate', 'dueDay', 'drawMethod'];

/** Screens 9 (edit) + 10 (assign administrator, status transitions). */
export default function AdminAssociationDetail() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<Detail>(`/admin/associations/${id}`);
  const [v, setV] = useState<AssocFormValue | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [newAdmin, setNewAdmin] = useState<PickedUser | null>(null);
  useEffect(() => { if (data) setV(fromAssociation(data.association)); }, [data]);

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || !v) return null;
  const a = data.association;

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
    try { await api(`/admin/associations/${id}`, { method: 'PATCH', body: diff }); toast.success('تم حفظ التعديلات'); await reload(); }
    catch (er) { if (er instanceof ApiError) setErrors(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setSaving(false); }
  };

  const transition = (to: string) => confirm.ask({
    title: `تغيير الحالة إلى "${statusEntry('association', to)[0]}"`, tone: ['suspended', 'archived'].includes(to) ? 'danger' : 'primary', confirmLabel: 'تغيير الحالة',
    reason: { label: 'السبب (يُسجل في سجل التدقيق)', required: ['suspended', 'archived'].includes(to), minLength: 3 },
    description: to === 'archived' ? 'الأرشفة نهائية وتخفي الجمعية عن الأعضاء.' : undefined,
  }, async (reason) => {
    try { await api(`/admin/associations/${id}/status`, { body: { status: to, reason: reason || undefined } }); toast.success('تم تغيير الحالة'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });

  const activate = () => confirm.ask({
    title: 'تفعيل الجمعية وقفل القائمة', tone: 'warning', confirmLabel: 'تفعيل', typeToConfirm: 'تفعيل',
    description: `سيتم إنشاء ${a.slotsCount} دورة والأقساط لكل حصة. يجب أن تكون الحصص المحجوزة (${data.stats.slots_taken}) = ${a.slotsCount}. لا يمكن التراجع.`,
  }, async () => {
    try { await api(`/associations/${id}/activate`, { method: 'POST' }); toast.success('تم تفعيل الجمعية'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });

  const assign = () => newAdmin && confirm.ask({
    title: 'تعيين مدير جديد', confirmLabel: 'تعيين المدير',
    description: <>سيصبح <b>{newAdmin.fullName}</b> مدير الجمعية{data.admin ? <>، ويتحول {data.admin.fullName} إلى عضو عادي (يحتفظ بحصصه إن وجدت)</> : ''}.</>,
  }, async () => {
    try { await api(`/admin/associations/${id}/admin`, { body: { userId: newAdmin.id } }); toast.success('تم تعيين المدير'); setNewAdmin(null); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });

  return (
    <div className="space-y-4">
      <PageHeader title={a.name} subtitle={<StatusBadge kind="association" status={a.status} />} back="/admin/associations" />
      <Card>
        <KeyValue items={[
          { label: 'رمز الدعوة', value: <span className="inline-flex items-center gap-2"><span className="font-mono" dir="ltr">{a.inviteCode}</span><CopyButton text={a.inviteCode} /></span> },
          { label: 'الأعضاء النشطون', value: data.stats.members },
          { label: 'الحصص المحجوزة', value: `${data.stats.slots_taken} من ${a.slotsCount}` },
          { label: 'طلبات معلقة', value: data.stats.pending_applications },
        ]} />
      </Card>

      <Card title="حالة الجمعية">
        <div className="flex flex-wrap gap-2">
          {(STATUS_TRANSITIONS[a.status] ?? []).map((s) => (
            <Button key={s} variant={['suspended', 'archived'].includes(s) ? 'outline' : 'secondary'} className={['suspended', 'archived'].includes(s) ? 'text-rose-700' : ''} onClick={() => transition(s)}>
              {statusEntry('association', s)[0]}
            </Button>
          ))}
          {a.status === 'registration_closed' && <Button variant="warning" onClick={activate}>تفعيل الجمعية</Button>}
          {!STATUS_TRANSITIONS[a.status]?.length && a.status !== 'registration_closed' && <p className="text-sm text-slate-500">لا توجد انتقالات متاحة من هذه الحالة.</p>}
        </div>
      </Card>

      <Card title={<span className="flex items-center gap-2"><UserCog className="h-5 w-5" aria-hidden />مدير الجمعية</span>}>
        {data.admin ? <p className="mb-3 text-sm">المدير الحالي: <b>{data.admin.fullName}</b> <span dir="ltr">{data.admin.phone}</span></p> : <Alert tone="warning" className="mb-3">لا يوجد مدير لهذه الجمعية.</Alert>}
        {data.admin?.id === user?.id && <LinkButton href={`/associations/${id}`} variant="secondary" className="mb-3">فتح لوحة إدارة الجمعية</LinkButton>}
        <UserPicker label="تعيين مدير جديد" value={newAdmin} onChange={setNewAdmin} me={user && data.admin?.id !== user.id ? { id: user.id, fullName: user.fullName, phone: user.phone } : null} />
        {newAdmin && <Button className="mt-3" onClick={assign}>تعيين {newAdmin.fullName}</Button>}
      </Card>

      <AssociationForm value={v} onChange={setV} errors={errors} locked={a.rosterLocked} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button size="lg" loading={saving} onClick={save}>حفظ التعديلات</Button>
        <LinkButton href={`/admin/audit?associationId=${id}`} size="lg" variant="outline">سجل التدقيق للجمعية</LinkButton>
      </div>
      {confirm.dialog}
    </div>
  );
}
