'use client';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, errorMessage, newIdempotencyKey } from '@/lib/api';
import type { Invoice } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Input, Select, TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateInput } from '@/components/ui/DateTimeInput';
import { FinancialSummary } from '@/components/ui/Card';
import { BottomSheet, ConfirmDialog } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { COLLECTION_METHODS } from '@/lib/labels';
import { fmtDate, todayTripoli } from '@/lib/format';
import { formatMoney, fromMinor, isValidMoney, normalizeMoney, safeMinor, toMinor } from '@/lib/money';
import { useAuth } from '@/lib/auth';

/** Screen 20: record an advertiser collection against an invoice (recording only, no payment processing). */
export function RecordCollection({ invoices, initialInvoiceId, open, onClose, onDone }: { invoices: Invoice[]; initialInvoiceId?: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const payable = invoices.filter((i) => i.status !== 'void' && safeMinor(i.outstanding) > 0n);
  const [invId, setInvId] = useState(initialInvoiceId ?? '');
  const inv = payable.find((i) => i.id === invId) ?? null;
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayTripoli());
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [by, setBy] = useState(user?.fullName ?? '');
  const [notes, setNotes] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const idem = useRef(newIdempotencyKey());
  useEffect(() => { if (open) { setInvId(initialInvoiceId ?? payable[0]?.id ?? ''); idem.current = newIdempotencyKey(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (inv) setAmount(normalizeMoney(inv.outstanding)); }, [inv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const amt = isValidMoney(amount) ? toMinor(amount) : 0n;
  const validate = () => {
    const e: Record<string, string> = {};
    if (!inv) e.invoice = 'اختر الفاتورة';
    if (!isValidMoney(amount) || amt <= 0n) e.amount = 'أدخل مبلغاً صحيحاً';
    else if (inv && amt > safeMinor(inv.outstanding)) e.amount = `يتجاوز الرصيد المستحق (${formatMoney(inv.outstanding)})`;
    if (!date || date > todayTripoli()) e.collectedOn = 'التاريخ لا يمكن أن يكون في المستقبل';
    if (by.trim().length < 2) e.collectedBy = 'اسم المحصّل مطلوب';
    setErrs(e);
    return !Object.keys(e).length;
  };
  const submit = async () => {
    if (!inv) return;
    setPending(true);
    try {
      const r = await api<{ outstanding?: string }>(`/admin/invoices/${inv.id}/collections`, {
        body: { amount: normalizeMoney(amount), collectedOn: date, method, reference: reference.trim() || undefined, collectedBy: by.trim(), notes: notes.trim() || undefined },
        idempotencyKey: idem.current,
      });
      toast.success(`تم تسجيل التحصيل${r.outstanding ? `. المتبقي: ${formatMoney(r.outstanding)}` : ''}`);
      setConfirmOpen(false); onClose(); onDone(); setReference(''); setNotes('');
    } catch (e) { setConfirmOpen(false); if (e instanceof ApiError) { setErrs(e.fieldErrors()); idem.current = newIdempotencyKey(); } toast.error(errorMessage(e)); } finally { setPending(false); }
  };

  return (
    <>
      <BottomSheet open={open && !confirmOpen} onClose={onClose} title="تسجيل تحصيل"
        footer={<><Button size="lg" onClick={() => validate() && setConfirmOpen(true)}>مراجعة وتسجيل</Button><Button size="lg" variant="ghost" onClick={onClose}>إلغاء</Button></>}>
        <div className="space-y-4">
          <Select label="الفاتورة" value={invId} onChange={(e) => setInvId(e.target.value)} error={errs.invoice} placeholder="— اختر —"
            options={payable.map((i) => ({ value: i.id, label: `${i.invoiceNo} — ${i.advertiser.name} (متبقٍ ${formatMoney(i.outstanding)})` }))} />
          {inv && <FinancialSummary rows={[{ label: 'إجمالي الفاتورة', value: inv.total }, { label: 'المحصّل سابقاً', value: inv.collected }, { label: 'المتبقي', value: inv.outstanding, emphasis: true }]} />}
          <MoneyInput label="المبلغ المحصّل" value={amount} onChange={setAmount} error={errs.amount} required />
          {inv && amt > 0n && amt <= safeMinor(inv.outstanding) && <p className="text-sm text-slate-600 dark:text-slate-300">المتبقي بعد التسجيل: <b dir="ltr">{formatMoney(fromMinor(safeMinor(inv.outstanding) - amt))}</b></p>}
          <DateInput label="تاريخ التحصيل" value={date} onChange={setDate} max={todayTripoli()} error={errs.collectedOn} required />
          <Select label="طريقة الدفع" value={method} onChange={(e) => setMethod(e.target.value)} options={Object.entries(COLLECTION_METHODS).map(([value, label]) => ({ value, label }))} />
          <Input label="المرجع" value={reference} onChange={(e) => setReference(e.target.value)} dir="ltr" className="text-right" maxLength={120} />
          <Input label="المحصّل بواسطة" value={by} onChange={(e) => setBy(e.target.value)} error={errs.collectedBy} required />
          <TextArea label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </div>
      </BottomSheet>
      <ConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} onConfirm={submit} pending={pending}
        options={{ title: 'تأكيد تسجيل التحصيل', confirmLabel: 'تسجيل التحصيل', description: inv ? <>تسجيل <b dir="ltr">{formatMoney(amt)}</b> ({COLLECTION_METHODS[method]}) على الفاتورة <b dir="ltr">{inv.invoiceNo}</b> بتاريخ {fmtDate(date)}. لا يمكن حذف التحصيل بعد تسجيله.</> : null }} />
    </>
  );
}
