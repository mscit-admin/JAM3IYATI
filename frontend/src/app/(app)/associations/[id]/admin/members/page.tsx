'use client';
import { useState } from 'react';
import { Users } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { ProgressBar } from '@/components/ui/Card';
import { fmtDate } from '@/lib/format';

type Member = { membershipId: string; userId: string; fullName: string; role: 'admin' | 'member'; slots: number; joinedAt: string; phone?: string; email?: string | null };

export default function MembersPage() {
  const { id, dash, reload: reloadDash } = useAssociation();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ members: Member[] }>(`/associations/${id}/members`);
  const [editing, setEditing] = useState<Member | null>(null);
  const [slots, setSlots] = useState('1');
  const [pending, setPending] = useState(false);
  const locked = dash?.association.rosterLocked;
  const total = (data?.members ?? []).reduce((s, m) => s + m.slots, 0);
  const cap = dash?.association.slotsCount ?? 0;

  const save = async () => {
    if (!editing) return;
    setPending(true);
    try { await api(`/associations/${id}/members/${editing.membershipId}`, { method: 'PATCH', body: { slots: Number(slots) } }); toast.success('تم تعديل الحصص'); setEditing(null); await reload(); void reloadDash(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
  };
  const remove = (m: Member) => confirm.ask({ title: `إزالة ${m.fullName}`, tone: 'danger', confirmLabel: 'إزالة العضو', description: 'سيتم إزالة العضو من الجمعية قبل قفل القائمة. يمكنه التقديم مجدداً لاحقاً.' }, async () => {
    try { await api(`/associations/${id}/members/${m.membershipId}`, { method: 'PATCH', body: { remove: true } }); toast.success('تمت إزالة العضو'); await reload(); void reloadDash(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div>
      <PageHeader title="الأعضاء والحصص" subtitle="بيانات التواصل خاصة بمدير الجمعية" back={`/associations/${id}/more`} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          <div className="mb-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-slate-800 dark:bg-slate-900">
            <ProgressBar value={cap ? (total / cap) * 100 : 0} label={`الحصص المحجوزة: ${total} من ${cap}`} tone={total === cap ? 'success' : 'brand'} />
            {!locked && total !== cap && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">يجب أن يساوي مجموع الحصص {cap} قبل تفعيل الجمعية.</p>}
          </div>
          {locked && <Alert tone="info" className="mb-4">قائمة الأعضاء مقفلة منذ تفعيل الجمعية؛ لا يمكن تعديل الحصص أو إزالة الأعضاء.</Alert>}
          <DataList caption="الأعضاء" rows={data!.members} rowKey={(m) => m.membershipId}
            empty={<EmptyState icon={<Users className="h-6 w-6" />} title="لا يوجد أعضاء بعد" />}
            columns={[
              { key: 'name', header: 'الاسم', primary: true, render: (m) => <span className="flex flex-wrap items-center gap-2">{m.fullName}{m.role === 'admin' && <StatusBadge kind="role" status="admin" />}</span> },
              { key: 'phone', header: 'الهاتف', render: (m) => m.phone ? <a href={`tel:${m.phone}`} dir="ltr" className="text-brand-700 dark:text-brand-300">{m.phone}</a> : '—' },
              { key: 'slots', header: 'الحصص', render: (m) => m.slots },
              { key: 'joined', header: 'الانضمام', render: (m) => fmtDate(m.joinedAt) },
            ]}
            actions={locked ? undefined : (m) => (<>
              <Button size="sm" variant="outline" onClick={() => { setSlots(String(m.slots)); setEditing(m); }}>تعديل الحصص</Button>
              {m.role !== 'admin' && <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => remove(m)}>إزالة</Button>}
            </>)} />
        </>
      )}
      <BottomSheet open={!!editing} onClose={() => setEditing(null)} title={`حصص ${editing?.fullName ?? ''}`}
        footer={<><Button size="lg" loading={pending} onClick={save}>حفظ</Button><Button size="lg" variant="ghost" onClick={() => setEditing(null)}>إلغاء</Button></>}>
        <Input label="عدد الحصص" type="number" inputMode="numeric" min={0} max={10} value={slots} onChange={(e) => setSlots(e.target.value)} hint="0 = بدون حصص (للمدير غير المشارك)" />
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
