'use client';
import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, TextArea } from '@/components/ui/Field';
import { FilterChips } from '@/components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/format';

type App = { id: string; status: string; message: string | null; createdAt: string; decidedAt: string | null; decisionNote: string | null; applicant: { id: string; fullName: string; phone: string; phoneVerified: boolean } };

export default function ApplicationsPage() {
  const { id, dash, reload: reloadDash } = useAssociation();
  const toast = useToast();
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const { data, error, loading, reload } = useApi<{ applications: App[] }>(`/associations/${id}/applications?status=${status}`);
  const [deciding, setDeciding] = useState<{ app: App; decision: 'approve' | 'reject' } | null>(null);
  const [slots, setSlots] = useState('1');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);

  const decide = async () => {
    if (!deciding) return;
    setPending(true);
    try {
      await api(`/associations/${id}/applications/${deciding.app.id}/decision`, { body: { decision: deciding.decision, note: note.trim() || undefined, slots: Number(slots) || 1 } });
      toast.success(deciding.decision === 'approve' ? 'تم قبول العضو' : 'تم رفض الطلب');
      setDeciding(null); setNote(''); setSlots('1'); await reload(); void reloadDash();
    } catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
  };

  return (
    <div>
      <PageHeader title="طلبات الانضمام" subtitle={dash ? `${dash.association.name} · ${dash.association.slotsCount} حصة` : undefined} back={`/associations/${id}/more`} />
      <div className="mb-4"><FilterChips label="حالة الطلب" value={status} onChange={setStatus} options={[{ value: 'pending', label: 'قيد المراجعة' }, { value: 'approved', label: 'المقبولة' }, { value: 'rejected', label: 'المرفوضة' }]} /></div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data!.applications.length === 0 ? (
        <EmptyState icon={<UserPlus className="h-6 w-6" />} title="لا توجد طلبات" description={status === 'pending' ? 'شارك رمز الدعوة مع الأعضاء لاستقبال الطلبات.' : undefined} />
      ) : (
        <ul className="space-y-2.5">
          {data!.applications.map((a) => (
            <li key={a.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-extrabold">{a.applicant.fullName}</div>
                    <a href={`tel:${a.applicant.phone}`} className="text-sm text-brand-700 dark:text-brand-300" dir="ltr">{a.applicant.phone}</a>
                    <div className="mt-1 flex gap-1.5">{a.applicant.phoneVerified ? <Badge tone="success">هاتف مؤكد</Badge> : <Badge tone="warning">هاتف غير مؤكد</Badge>}</div>
                  </div>
                  <StatusBadge kind="application" status={a.status} />
                </div>
                {a.message && <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-sm dark:bg-slate-800">{a.message}</p>}
                {a.decisionNote && <p className="mt-2 text-sm text-slate-600">ملاحظة القرار: {a.decisionNote}</p>}
                <p className="mt-2 text-xs text-slate-500">قُدّم {fmtDateTime(a.createdAt)}</p>
                {a.status === 'pending' && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button onClick={() => { setSlots('1'); setDeciding({ app: a, decision: 'approve' }); }}>قبول</Button>
                    <Button variant="outline" className="text-rose-700" onClick={() => setDeciding({ app: a, decision: 'reject' })}>رفض</Button>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <BottomSheet open={!!deciding} onClose={() => setDeciding(null)} title={deciding?.decision === 'approve' ? `قبول ${deciding.app.applicant.fullName}` : `رفض طلب ${deciding?.app.applicant.fullName ?? ''}`}
        footer={<>
          <Button size="lg" variant={deciding?.decision === 'approve' ? 'primary' : 'danger'} loading={pending} onClick={decide}>{deciding?.decision === 'approve' ? 'تأكيد القبول' : 'تأكيد الرفض'}</Button>
          <Button size="lg" variant="ghost" onClick={() => setDeciding(null)}>تراجع</Button>
        </>}>
        <div className="space-y-4">
          {deciding?.decision === 'approve' && <Input label="عدد الحصص" type="number" inputMode="numeric" min={1} max={10} value={slots} onChange={(e) => setSlots(e.target.value)} hint="عدد الحصص التي سيشارك بها العضو (1–10). كل حصة = قسط شهري ودور استلام." />}
          <TextArea label={deciding?.decision === 'approve' ? 'ملاحظة (اختياري)' : 'سبب الرفض (يظهر للمتقدم)'} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </div>
      </BottomSheet>
    </div>
  );
}
