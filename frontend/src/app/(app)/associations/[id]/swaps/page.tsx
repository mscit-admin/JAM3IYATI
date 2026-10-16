'use client';
import { useMemo, useState } from 'react';
import { ArrowLeftRight, Plus } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Round, Swap } from '@/lib/types';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Select, TextArea } from '@/components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format';
import { SwapCard } from '@/components/SwapCard';

export default function SwapsPage() {
  const { id, dash } = useAssociation();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ swaps: Swap[] }>(`/associations/${id}/swaps`);
  const rounds = useApi<{ rounds: Round[] }>(`/associations/${id}/rounds`);
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState('');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const myRounds = useMemo(() => (dash?.mySlots ?? []).map((s) => s.assignedRound).filter((r): r is number => r !== null).sort((a, b) => a - b), [dash]);
  const targets = (rounds.data?.rounds ?? []).filter((r) => r.recipientName && !myRounds.includes(r.roundNo) && r.status === 'open');
  const swaps = data?.swaps ?? [];
  const incoming = swaps.filter((s) => s.target.userId === user?.id && s.status === 'pending_consent');
  const mineList = swaps.filter((s) => s.requester.userId === user?.id);
  const others = swaps.filter((s) => !incoming.includes(s) && !mineList.includes(s));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!mine) e.myRoundNo = 'اختر دورتك';
    if (!target) e.targetRoundNo = 'اختر الدورة المطلوبة';
    if (reason.trim().length < 5) e.reason = 'اكتب سبباً واضحاً (5 أحرف على الأقل)';
    setErrs(e);
    if (Object.keys(e).length) return;
    setPending(true);
    try {
      await api(`/associations/${id}/swaps`, { body: { myRoundNo: Number(mine), targetRoundNo: Number(target), reason: reason.trim() } });
      toast.success('تم إرسال طلب التبديل إلى العضو المعني'); setOpen(false); setMine(''); setTarget(''); setReason(''); await reload();
    } catch (er) { if (er instanceof ApiError) setErrs(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setPending(false); }
  };

  const consent = (s: Swap, accept: boolean) => confirm.ask({
    title: accept ? 'الموافقة على تبديل الدور' : 'رفض طلب التبديل', tone: accept ? 'primary' : 'danger', confirmLabel: accept ? 'أوافق على التبديل' : 'رفض الطلب',
    description: accept ? <>ستنتقل دورتك من <b>{s.target.roundNo}</b> إلى <b>{s.requester.roundNo}</b> إذا وافق المدير والأعضاء بالتصويت.</> : 'سيتم إغلاق الطلب نهائياً.',
  }, async () => {
    try { await api(`/associations/${id}/swaps/${s.id}/consent`, { body: { accept } }); toast.success(accept ? 'تمت الموافقة. الطلب الآن لدى المدير' : 'تم رفض الطلب'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });

  const cancel = (s: Swap) => confirm.ask({ title: 'إلغاء طلب التبديل', tone: 'danger', confirmLabel: 'إلغاء الطلب', description: 'هل تريد سحب طلب التبديل؟' }, async () => {
    try { await api(`/associations/${id}/swaps/${s.id}/cancel`, { method: 'POST' }); toast.success('تم إلغاء الطلب'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });

  return (
    <div>
      <PageHeader title="تبديل الأدوار" subtitle="اطلب تبديل دورك في الاستلام مع عضو آخر" back={`/associations/${id}/more`}
        actions={myRounds.length > 0 && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>طلب تبديل</Button>} />
      <Alert tone="info" className="mb-4">مراحل الطلب: موافقة العضو المعني ← مراجعة المدير ← تصويت الأعضاء. لا يمكن تبديل دورة بدأ صرفها.</Alert>
      {myRounds.length === 0 && dash?.association.status === 'active' && <Alert tone="warning" className="mb-4">لم يُحدد دورك في الاستلام بعد، لذلك لا يمكنك طلب التبديل الآن.</Alert>}
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          {incoming.length > 0 && (<><SectionTitle>طلبات واردة إليك</SectionTitle><ul className="space-y-2.5">{incoming.map((s) => (
            <li key={s.id}><SwapCard s={s} assocId={id}><Button onClick={() => consent(s, true)}>موافقة</Button><Button variant="outline" className="text-rose-700" onClick={() => consent(s, false)}>رفض</Button></SwapCard></li>))}</ul></>)}
          <SectionTitle>طلباتي</SectionTitle>
          {mineList.length === 0 ? <p className="text-sm text-slate-500">لم تقدم أي طلب تبديل.</p> : (
            <ul className="space-y-2.5">{mineList.map((s) => (
              <li key={s.id}><SwapCard s={s} assocId={id}>{['pending_consent', 'pending_admin'].includes(s.status) && <Button variant="outline" size="sm" className="text-rose-700" onClick={() => cancel(s)}>إلغاء الطلب</Button>}</SwapCard></li>))}</ul>
          )}
          {others.length > 0 && (<><SectionTitle>تبديلات الجمعية</SectionTitle><ul className="space-y-2.5">{others.map((s) => <li key={s.id}><SwapCard s={s} assocId={id} /></li>)}</ul></>)}
          {swaps.length === 0 && <div className="mt-4"><EmptyState icon={<ArrowLeftRight className="h-6 w-6" />} title="لا توجد طلبات تبديل" /></div>}
        </>
      )}
      <BottomSheet open={open} onClose={() => setOpen(false)} title="طلب تبديل دور"
        footer={<><Button size="lg" loading={pending} onClick={submit}>إرسال الطلب</Button><Button variant="ghost" size="lg" onClick={() => setOpen(false)}>إلغاء</Button></>}>
        <div className="space-y-4">
          <Select label="دورتي" value={mine} onChange={(e) => setMine(e.target.value)} error={errs.myRoundNo} placeholder="— اختر —"
            options={myRounds.map((r) => ({ value: String(r), label: `الدورة ${r}` }))} />
          <Select label="الدورة المطلوبة" value={target} onChange={(e) => setTarget(e.target.value)} error={errs.targetRoundNo} placeholder="— اختر —"
            options={targets.map((r) => ({ value: String(r.roundNo), label: `الدورة ${r.roundNo} — ${r.recipientName} (${fmtDate(r.dueDate)})` }))} />
          <TextArea label="سبب الطلب" value={reason} onChange={(e) => setReason(e.target.value)} error={errs.reason} maxLength={1000} placeholder="مثال: لدي التزام دراسي في شهر سبتمبر وأحتاج المبلغ مبكراً" required />
        </div>
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
