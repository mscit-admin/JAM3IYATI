'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, ApiError, apiUrl, errorMessage } from '@/lib/api';
import type { PayoutState, Proposal } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { ConfirmDialog, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { DISBURSE_METHODS, PROPOSAL_KINDS } from '@/lib/labels';
import { fmtDateTime } from '@/lib/format';
import { formatMoney, fromMinor, isValidMoney, normalizeMoney, safeMinor, toMinor } from '@/lib/money';

type Data = { state: PayoutState; proposals: Proposal[] };

/** Screen 48: recipient confirms the amount actually received (or disputes it). No ads on this screen. */
function ConfirmReceipt({ assocName, state, p, onDone }: { assocName: string; state: PayoutState; p: Proposal; onDone: () => void }) {
  const { id } = useAssociation();
  const toast = useToast();
  const d = p.disbursement!;
  const [amount, setAmount] = useState(normalizeMoney(d.amount));
  const [dispute, setDispute] = useState(false);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const received = isValidMoney(amount) ? toMinor(amount) : 0n;
  const less = received < safeMinor(d.amount);
  const isDispute = dispute || less;
  // Entitlement still owed after this transfer, plus what the recipient says is missing from it.
  const remainingAfter = safeMinor(state.remainingEntitlement);
  const previouslyReceived = safeMinor(state.confirmed) - (d.confirmation ? safeMinor(d.confirmation.amountReceived) : 0n);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!isValidMoney(amount)) e.amountReceived = 'أدخل المبلغ المستلم فعلياً';
    else if (received > safeMinor(d.amount)) e.amountReceived = `لا يمكن أن يتجاوز المبلغ المحوّل (${formatMoney(d.amount)})`;
    if (isDispute && note.trim().length < 3) e.note = 'يرجى توضيح سبب الاعتراض أو النقص';
    setErrs(e);
    return !Object.keys(e).length;
  };
  const submit = async () => {
    setPending(true);
    const fd = new FormData();
    fd.append('amountReceived', normalizeMoney(amount));
    if (note.trim()) fd.append('note', note.trim());
    fd.append('isDispute', String(isDispute));
    if (file) fd.append('evidence', file, file.name);
    try {
      await api(`/associations/${id}/disbursements/${d.id}/confirm`, { form: fd });
      toast.success(isDispute ? 'تم تسجيل اعتراضك وإبلاغ مدير الجمعية' : 'تم تأكيد الاستلام. شكراً لك');
      setOpen(false); onDone();
    } catch (e) { setOpen(false); if (e instanceof ApiError) setErrs(e.fieldErrors()); toast.error(errorMessage(e)); } finally { setPending(false); }
  };

  return (
    <Card title="تأكيد استلام المبلغ">
      <FinancialSummary rows={[
        { label: 'الجمعية', value: assocName, money: false },
        { label: 'الدورة', value: String(state.roundNo), money: false },
        { label: 'المستحق الكامل', value: state.expected },
        { label: 'المستلم سابقاً (مؤكد)', value: fromMinor(previouslyReceived < 0n ? 0n : previouslyReceived) },
        { label: 'المبلغ المحوّل في هذه العملية', value: d.amount, emphasis: true },
        { label: 'المتبقي من استحقاقك بعد هذه العملية', value: fromMinor(remainingAfter), tone: remainingAfter > 0n ? 'warning' : 'success' },
        { label: 'تاريخ التحويل', value: fmtDateTime(d.disbursedAt), money: false },
        { label: 'طريقة التحويل', value: `${DISBURSE_METHODS[d.method] ?? d.method}${d.reference ? ` — ${d.reference}` : ''}`, money: false },
      ]} />
      {d.status === 'disputed' || d.status === 'partially_confirmed' ? <Alert tone="warning" className="mt-3">سجّلت اعتراضاً سابقاً على هذه العملية. يمكنك إعادة التأكيد بعد تسوية الأمر مع المدير.</Alert> : null}
      <div className="mt-4 space-y-4">
        <MoneyInput label="المبلغ الذي استلمته فعلياً" value={amount} onChange={setAmount} error={errs.amountReceived} required />
        {less && <Alert tone="warning" icon={<TriangleAlert className="h-5 w-5" />}>المبلغ المُدخل أقل من المبلغ المحوّل، وسيُسجل كاعتراض ({formatMoney(safeMinor(d.amount) - received)} ناقص).</Alert>}
        <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-rose-600" checked={dispute} onChange={(e) => setDispute(e.target.checked)} />
          المبلغ أقل أو لدي اعتراض على هذه العملية
        </label>
        <TextArea label={isDispute ? 'سبب الاعتراض' : 'ملاحظة (اختياري)'} required={isDispute} value={note} onChange={(e) => setNote(e.target.value)} error={errs.note} maxLength={1000} />
        <ImageUpload label="إثبات الاستلام (اختياري)" value={file} onChange={setFile} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button size="lg" variant={isDispute ? 'danger' : 'primary'} icon={isDispute ? <TriangleAlert className="h-5 w-5" /> : <CircleCheck className="h-5 w-5" />} onClick={() => validate() && setOpen(true)}>
            {isDispute ? 'تسجيل الاعتراض' : 'تأكيد الاستلام'}
          </Button>
        </div>
      </div>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={submit} pending={pending}
        options={{ title: isDispute ? 'تأكيد تسجيل الاعتراض' : 'تأكيد استلام المبلغ', tone: isDispute ? 'danger' : 'primary', confirmLabel: isDispute ? 'تسجيل الاعتراض' : 'نعم، استلمت المبلغ',
          description: <>أؤكد أنني استلمت فعلياً <b dir="ltr">{formatMoney(received)}</b> من أصل <b dir="ltr">{formatMoney(d.amount)}</b> عن الدورة {state.roundNo}.{isDispute ? ' سيتم إبلاغ مدير الجمعية بالاعتراض.' : ''}</> }} />
    </Card>
  );
}

export default function PayoutRoundPage() {
  const { id, dash } = useAssociation();
  const { roundNo } = useParams<{ roundNo: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<Data>(`/associations/${id}/rounds/${roundNo}/payout`);
  const [note, setNote] = useState('');
  const isRecipient = (dash?.mySlots ?? []).some((s) => s.assignedRound === Number(roundNo));

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const s = data.state;
  const pendingProposal = data.proposals.find((p) => p.status === 'pending_recipient');
  const toConfirm = data.proposals.filter((p) => p.disbursement && p.disbursement.status !== 'confirmed');

  const respond = (p: Proposal, accept: boolean) => confirm.ask({
    title: accept ? 'الموافقة على الصرف الجزئي' : 'رفض الصرف الجزئي', tone: accept ? 'primary' : 'danger', confirmLabel: accept ? 'أوافق' : 'رفض المقترح',
    description: accept
      ? <>ستستلم الآن <b dir="ltr">{formatMoney(p.proposed)}</b>، ويبقى <b dir="ltr">{formatMoney(safeMinor(s.remainingEntitlement) - safeMinor(p.proposed))}</b> مستحقاً لك يُصرف عند تحصيله.</>
      : 'سيُبلّغ المدير برفضك، ويمكنه انتظار اكتمال التحصيل لصرف المبلغ كاملاً.',
  }, async () => {
    try { await api(`/associations/${id}/proposals/${p.id}/respond`, { body: { accept, note: note.trim() || undefined } }); toast.success(accept ? 'تمت الموافقة على الصرف الجزئي' : 'تم رفض المقترح'); await reload(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div className="space-y-4">
      <PageHeader title={`مستحقات الدورة ${s.roundNo}`} subtitle={<StatusBadge kind="round" status={s.status} />} back={`/associations/${id}/payouts`} />
      <Card title="ملخص الاستحقاق">
        <FinancialSummary rows={[
          { label: 'المستحق الكامل', value: s.expected },
          { label: 'تم صرفه', value: s.disbursed },
          { label: 'تم تأكيد استلامه', value: s.confirmed, tone: 'success' },
          { label: 'المتبقي من الاستحقاق', value: s.remainingEntitlement, emphasis: true },
        ]} />
      </Card>

      {isRecipient && pendingProposal && (
        <Card title="مقترح صرف جزئي بانتظار موافقتك">
          <Alert tone="info" className="mb-3">لم يكتمل تحصيل أقساط هذه الدورة بعد. يقترح المدير صرف المبلغ المتاح الآن، ويبقى الفرق مستحقاً لك بالكامل.</Alert>
          <FinancialSummary rows={[
            { label: 'المستحق الكامل', value: pendingProposal.expected },
            { label: 'المبلغ المقترح الآن', value: pendingProposal.proposed, emphasis: true },
            { label: 'يبقى مستحقاً لك', value: fromMinor(safeMinor(s.remainingEntitlement) - safeMinor(pendingProposal.proposed)), tone: 'warning' },
          ]} />
          {pendingProposal.note && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">ملاحظة المدير: {pendingProposal.note}</p>}
          <TextArea label="ملاحظتك (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} wrapperClassName="mt-3" maxLength={1000} />
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Button size="lg" onClick={() => respond(pendingProposal, true)}>موافقة</Button>
            <Button size="lg" variant="outline" className="text-rose-700" onClick={() => respond(pendingProposal, false)}>رفض</Button>
          </div>
        </Card>
      )}

      {isRecipient && toConfirm.map((p) => <ConfirmReceipt key={p.id} assocName={dash?.association.name ?? ''} state={s} p={p} onDone={reload} />)}

      <Card title="سجل الصرف">
        {data.proposals.length === 0 ? <p className="text-sm text-slate-500">لم يُسجل أي مقترح صرف لهذه الدورة بعد.</p> : (
          <ul className="space-y-3">
            {data.proposals.map((p) => (
              <li key={p.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2"><b>{PROPOSAL_KINDS[p.kind]} — <span dir="ltr">{formatMoney(p.proposed)}</span></b><StatusBadge kind="proposal" status={p.status} /></div>
                <div className="mt-1 text-xs text-slate-500">{fmtDateTime(p.createdAt)}</div>
                {p.disbursement && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span>صُرف {fmtDateTime(p.disbursement.disbursedAt)}</span><StatusBadge kind="disbursement" status={p.disbursement.status} />
                    {p.disbursement.confirmation && <span>المستلم: <b dir="ltr">{formatMoney(p.disbursement.confirmation.amountReceived)}</b></span>}
                    {p.disbursement.confirmation?.hasEvidence && <a className="font-bold text-brand-700 underline" target="_blank" rel="noopener" href={apiUrl(`/associations/${id}/disbursements/${p.disbursement.id}/evidence`)}>الإثبات</a>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {confirm.dialog}
    </div>
  );
}
