'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Banknote, Send } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, ApiError, apiUrl, errorMessage } from '@/lib/api';
import type { PayoutState, Proposal } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary } from '@/components/ui/Card';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, Select, TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateTimeInput } from '@/components/ui/DateTimeInput';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { DISBURSE_METHODS, PROPOSAL_KINDS } from '@/lib/labels';
import { fmtDateTime } from '@/lib/format';
import { formatMoney, fromMinor, isValidMoney, normalizeMoney, safeMinor, toMinor } from '@/lib/money';
import { StatusBadge as SB } from '@/components/ui/Badge';

type Data = { state: PayoutState; proposals: Proposal[]; outstanding?: { contributionId: string; fullName: string; remaining: string; status: string }[] };

/** Screens 34 (partial payout proposals) + 35 (payout tracking / disbursement). No ads. */
export default function AdminPayoutRoundPage() {
  const { id, dash } = useAssociation();
  const { roundNo } = useParams<{ roundNo: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<Data>(`/associations/${id}/rounds/${roundNo}/payout`);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [amtErr, setAmtErr] = useState<string>();
  const [disb, setDisb] = useState<Proposal | null>(null);
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [when, setWhen] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const s = data?.state;
  const avail = s ? (safeMinor(s.available) < safeMinor(s.remainingEntitlement) ? safeMinor(s.available) : safeMinor(s.remainingEntitlement)) : 0n;
  useEffect(() => { if (s) setAmount(fromMinor(avail > 0n ? avail : 0n)); }, [s?.available, s?.remainingEntitlement]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || !s) return null;
  const policy = dash?.association.partialPayoutPolicy;
  const open = data.proposals.find((p) => p.status === 'pending_recipient' || p.status === 'accepted');
  const amt = isValidMoney(amount) ? toMinor(amount) : 0n;
  const kind = safeMinor(s.disbursed) > 0n ? 'settlement' : amt === safeMinor(s.expected) ? 'full' : 'partial';

  const propose = () => {
    if (!isValidMoney(amount) || amt <= 0n) { setAmtErr('أدخل مبلغاً صحيحاً'); return; }
    if (amt > safeMinor(s.remainingEntitlement)) { setAmtErr(`يتجاوز المستحق المتبقي (${formatMoney(s.remainingEntitlement)})`); return; }
    if (amt > safeMinor(s.available)) { setAmtErr(`يتجاوز المحصّل المتاح (${formatMoney(s.available)})`); return; }
    setAmtErr(undefined);
    confirm.ask({
      title: `مقترح ${PROPOSAL_KINDS[kind]}`, confirmLabel: 'إنشاء المقترح',
      description: <div className="space-y-2">
        <FinancialSummary rows={[{ label: 'المستحق', value: s.recipientName ?? '—', money: false }, { label: 'المبلغ', value: normalizeMoney(amount), emphasis: true }, { label: 'يبقى مستحقاً بعده', value: fromMinor(safeMinor(s.remainingEntitlement) - amt) }]} />
        <p>{kind === 'partial' ? 'الصرف الجزئي يتطلب موافقة المستحق قبل التحويل، والفرق يبقى ديناً له على الجمعية.' : 'المقترح جاهز للصرف مباشرة بعد الإنشاء.'}</p>
      </div>,
    }, async () => {
      try { await api(`/associations/${id}/rounds/${roundNo}/proposals`, { body: { amount: normalizeMoney(amount), note: note.trim() || undefined } }); toast.success('تم إنشاء المقترح'); setNote(''); await reload(); }
      catch (e) { if (e instanceof ApiError && e.details) setAmtErr(e.fieldErrors().amount); toast.error(errorMessage(e)); throw e; }
    });
  };

  const cancel = (p: Proposal) => confirm.ask({ title: 'إلغاء مقترح الصرف', tone: 'danger', confirmLabel: 'إلغاء المقترح', description: `${PROPOSAL_KINDS[p.kind]} بمبلغ ${formatMoney(p.proposed)}` }, async () => {
    try { await api(`/associations/${id}/proposals/${p.id}/cancel`, { method: 'POST' }); toast.success('تم إلغاء المقترح'); await reload(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  const disburse = async () => {
    if (!disb) return;
    setPending(true);
    try {
      await api(`/associations/${id}/proposals/${disb.id}/disburse`, { body: { method, reference: reference.trim() || undefined, disbursedAt: when ?? undefined } });
      toast.success('تم تسجيل الصرف وطلب تأكيد الاستلام من المستحق'); setDisb(null); setReference(''); setWhen(null); await reload();
    } catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={`صرف الدورة ${s.roundNo}`} subtitle={<span className="inline-flex flex-wrap items-center gap-2">{s.recipientName ?? 'لم يُحدد المستلم'} <SB kind="round" status={s.status} /></span>} back={`/associations/${id}/admin/payouts`} />
      <Card title="الوضع المالي للدورة">
        <FinancialSummary rows={[
          { label: 'المتوقع (المستحق الكامل)', value: s.expected },
          { label: 'المحصّل', value: s.collected, tone: 'success' },
          { label: 'غير المحصّل بعد', value: s.uncollected, tone: safeMinor(s.uncollected) > 0n ? 'warning' : undefined },
          { label: 'تم صرفه', value: s.disbursed },
          { label: 'المؤكد استلامه', value: s.confirmed },
          { label: 'المتاح للصرف الآن', value: s.available, emphasis: true },
          { label: 'المتبقي من استحقاق المستلم', value: s.remainingEntitlement },
        ]} />
      </Card>

      {data.outstanding && data.outstanding.length > 0 && (
        <Card title="من لم يسدد بعد (خاص بالمدير)">
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {data.outstanding.map((o) => (
              <li key={o.contributionId} className="flex items-center justify-between gap-2 py-2"><span>{o.fullName}</span><span className="flex items-center gap-2"><b dir="ltr">{formatMoney(o.remaining)}</b><StatusBadge kind="contribution" status={o.status} /></span></li>
            ))}
          </ul>
        </Card>
      )}

      {s.recipientName && !open && safeMinor(s.remainingEntitlement) > 0n && (
        <Card title="مقترح صرف جديد">
          {safeMinor(s.available) <= 0n ? <Alert tone="warning">لا يوجد رصيد محصّل متاح للصرف لهذه الدورة حالياً.</Alert> : (
            <div className="space-y-4">
              <MoneyInput label="المبلغ المقترح" value={amount} onChange={setAmount} error={amtErr} hint={`الحد الأقصى ${formatMoney(avail)}`} />
              <div className="flex flex-wrap gap-2"><Badge tone={kind === 'partial' ? 'warning' : 'success'}>{PROPOSAL_KINDS[kind]}</Badge>{kind === 'partial' && policy && <Badge tone="neutral">{policy.enabled ? `الحد الأدنى ${policy.minPercentOfExpected}% من المتوقع` : 'الصرف الجزئي غير مسموح بالسياسة'}</Badge>}</div>
              <TextArea label="ملاحظة للمستحق (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
              <Button icon={<Send className="h-4 w-4" />} onClick={propose}>إنشاء المقترح</Button>
            </div>
          )}
        </Card>
      )}

      <Card title="المقترحات والتحويلات">
        {data.proposals.length === 0 ? <p className="text-sm text-slate-500">لا توجد مقترحات بعد.</p> : (
          <ul className="space-y-3">
            {data.proposals.map((p) => (
              <li key={p.id} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b>{PROPOSAL_KINDS[p.kind]} — <span dir="ltr">{formatMoney(p.proposed)}</span></b>
                  <StatusBadge kind="proposal" status={p.status} />
                </div>
                <div className="mt-1 text-xs text-slate-500">{fmtDateTime(p.createdAt)}{p.note ? ` · ${p.note}` : ''}</div>
                {p.recipientNote && <p className="mt-1 text-sm">رد المستحق: {p.recipientNote}</p>}
                {p.disbursement && (
                  <div className="mt-2 rounded-xl bg-slate-50 p-2.5 text-sm dark:bg-slate-800">
                    <div className="flex flex-wrap items-center gap-2">تحويل {DISBURSE_METHODS[p.disbursement.method]} {p.disbursement.reference && <span dir="ltr">({p.disbursement.reference})</span>} · {fmtDateTime(p.disbursement.disbursedAt)} <StatusBadge kind="disbursement" status={p.disbursement.status} /></div>
                    {p.disbursement.confirmation && (
                      <div className="mt-1">المستلم فعلياً: <b dir="ltr">{formatMoney(p.disbursement.confirmation.amountReceived)}</b>{p.disbursement.confirmation.isDispute && <span className="text-rose-700"> — اعتراض: {p.disbursement.confirmation.note}</span>}
                        {p.disbursement.confirmation.hasEvidence && <> · <a className="font-bold text-brand-700 underline" target="_blank" rel="noopener" href={apiUrl(`/associations/${id}/disbursements/${p.disbursement.id}/evidence`)}>الإثبات</a></>}</div>
                    )}
                  </div>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  {p.status === 'accepted' && <Button size="sm" icon={<Banknote className="h-4 w-4" />} onClick={() => setDisb(p)}>تسجيل الصرف</Button>}
                  {(p.status === 'accepted' || p.status === 'pending_recipient') && <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => cancel(p)}>إلغاء</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <BottomSheet open={!!disb} onClose={() => setDisb(null)} title="تسجيل تحويل المبلغ للمستحق"
        footer={<><Button size="lg" loading={pending} onClick={disburse}>تأكيد تسجيل الصرف</Button><Button size="lg" variant="ghost" onClick={() => setDisb(null)}>إلغاء</Button></>}>
        {disb && (
          <div className="space-y-4">
            <Alert tone="warning">تأكد أنك حوّلت المبلغ فعلياً قبل التسجيل. سيُطلب من المستحق تأكيد المبلغ المستلم، ولا يمكن حذف التسجيل.</Alert>
            <FinancialSummary rows={[{ label: 'المستحق', value: s.recipientName ?? '', money: false }, { label: 'المبلغ', value: disb.proposed, emphasis: true }]} />
            <Select label="طريقة التحويل" value={method} onChange={(e) => setMethod(e.target.value)} options={Object.entries(DISBURSE_METHODS).map(([value, label]) => ({ value, label }))} />
            <Input label="المرجع (رقم التحويل أو الصك)" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} dir="ltr" className="text-right" />
            <DateTimeInput label="تاريخ ووقت التحويل" value={when} onChange={setWhen} hint="اتركه فارغاً لاستخدام الوقت الحالي. بتوقيت طرابلس." />
          </div>
        )}
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
