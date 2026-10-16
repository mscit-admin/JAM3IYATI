'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, ApiError, errorMessage, newIdempotencyKey } from '@/lib/api';
import type { Contribution } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select, TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateInput } from '@/components/ui/DateTimeInput';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { ConfirmDialog } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { PAYMENT_METHODS } from '@/lib/labels';
import { fmtDate, todayTripoli } from '@/lib/format';
import { formatMoney, isValidMoney, normalizeMoney, safeMinor, toMinor } from '@/lib/money';

/** Screens 40 + 41: submit a payment and upload the bank receipt (camera or gallery). No ads here. */
export default function SubmitPaymentPage() {
  const { id } = useAssociation();
  const { cid } = useParams<{ cid: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading } = useApi<{ contributions: Contribution[] }>(`/associations/${id}/my-contributions`);
  const payable = useMemo(() => (data?.contributions ?? []).filter((c) => safeMinor(c.amountRemaining) > 0n), [data]);
  const [selected, setSelected] = useState(cid);
  const c = payable.find((x) => x.id === selected) ?? null;

  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayTripoli());
  const [method, setMethod] = useState('bank_transfer');
  const [bank, setBank] = useState('');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const idem = useRef(newIdempotencyKey());

  useEffect(() => { if (c) setAmount(normalizeMoney(c.amountRemaining)); }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const validate = () => {
    const e: Record<string, string> = {};
    if (!c) e.contribution = 'اختر القسط';
    if (!isValidMoney(amount) || toMinor(amount) <= 0n) e.amount = 'أدخل مبلغاً صحيحاً أكبر من صفر (حتى 3 خانات عشرية)';
    else if (c && toMinor(amount) > safeMinor(c.amountRemaining)) e.amount = `المبلغ أكبر من المتبقي (${formatMoney(c.amountRemaining)})`;
    if (!date) e.paymentDate = 'أدخل تاريخ الدفع';
    else if (date > todayTripoli()) e.paymentDate = 'تاريخ الدفع لا يمكن أن يكون في المستقبل';
    if (method !== 'cash' && !file) e.receipt = 'يرجى إرفاق صورة إيصال التحويل';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!c) return;
    setPending(true); setFormErr(null);
    const fd = new FormData();
    fd.append('amount', normalizeMoney(amount));
    fd.append('paymentDate', date);
    fd.append('method', method);
    if (bank.trim()) fd.append('bankName', bank.trim());
    if (ref.trim()) fd.append('transferRef', ref.trim());
    if (notes.trim()) fd.append('notes', notes.trim());
    if (file) fd.append('receipt', file, file.name);
    try {
      await api(`/associations/${id}/contributions/${c.id}/payments`, { form: fd, idempotencyKey: idem.current });
      toast.success('تم إرسال الدفعة. سيراجعها مدير الجمعية قريباً');
      router.replace(`/associations/${id}/my/payments`);
    } catch (e) {
      setConfirmOpen(false);
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors());
        // A rejected request with no side effect may be retried with a fresh key.
        if (e.status >= 400 && e.status < 500) idem.current = newIdempotencyKey();
      }
      setFormErr(errorMessage(e));
    } finally { setPending(false); }
  };

  return (
    <div>
      <PageHeader title="دفع قسط" subtitle="أرسل بيانات التحويل مع صورة الإيصال" back={`/associations/${id}/my/contributions`} />
      {loading ? <PageSkeleton cards={2} /> : error ? <ErrorState error={error} /> : payable.length === 0 ? (
        <Alert tone="success" title="لا توجد أقساط مستحقة">جميع أقساطك مدفوعة بالكامل.</Alert>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (validate()) setConfirmOpen(true); }} noValidate>
          {formErr && <Alert tone="danger">{formErr}</Alert>}
          <Card title="القسط">
            <Select label="اختر القسط" value={selected} onChange={(e) => setSelected(e.target.value)} error={errors.contribution}
              options={payable.map((p) => ({ value: p.id, label: `الدورة ${p.roundNo} · الحصة ${p.slotNo} — متبقٍ ${formatMoney(p.amountRemaining)}` }))} placeholder="— اختر —" />
            {c && (
              <FinancialSummary className="mt-3" rows={[
                { label: 'المستحق', value: c.amountDue },
                { label: 'المدفوع سابقاً', value: c.amountPaid },
                { label: 'المتبقي', value: c.amountRemaining, emphasis: true, hint: `تاريخ الاستحقاق ${fmtDate(c.dueDate)}` },
              ]} />
            )}
          </Card>

          <Card title="بيانات الدفع">
            <div className="space-y-4">
              <MoneyInput label="المبلغ المدفوع" value={amount} onChange={setAmount} error={errors.amount} required name="amount" hint="يمكنك دفع جزء من القسط" />
              <DateInput label="تاريخ الدفع" value={date} onChange={setDate} max={todayTripoli()} error={errors.paymentDate} required />
              <Select label="طريقة الدفع" value={method} onChange={(e) => setMethod(e.target.value)} error={errors.method}
                options={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))} />
              {method !== 'cash' && <Input label="اسم المصرف" value={bank} onChange={(e) => setBank(e.target.value)} maxLength={100} placeholder="مثال: مصرف الجمهورية" error={errors.bankName} />}
              {method !== 'cash' && <Input label="رقم مرجع التحويل" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={100} dir="ltr" className="text-right" error={errors.transferRef} />}
              <TextArea label="ملاحظات (اختياري)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </div>
          </Card>

          <Card title="إيصال التحويل">
            <ImageUpload label="صورة الإيصال" value={file} onChange={(f) => { setFile(f); setErrors((x) => ({ ...x, receipt: '' })); }} required={method !== 'cash'} error={errors.receipt} testId="receipt-input" />
          </Card>

          <Button type="submit" size="lg" block icon={<Send className="h-5 w-5" />}>مراجعة وإرسال الدفعة</Button>
        </form>
      )}
      {c && (
        <ConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} onConfirm={submit} pending={pending}
          options={{
            title: 'تأكيد إرسال الدفعة', confirmLabel: 'تأكيد الإرسال',
            description: (
              <div className="space-y-2">
                <FinancialSummary rows={[
                  { label: 'الدورة', value: String(c.roundNo), money: false },
                  { label: 'المبلغ', value: isValidMoney(amount) ? normalizeMoney(amount) : '0', emphasis: true },
                  { label: 'التاريخ', value: fmtDate(date), money: false },
                  { label: 'الطريقة', value: PAYMENT_METHODS[method], money: false },
                  { label: 'الإيصال', value: file ? file.name : 'بدون إيصال', money: false },
                ]} />
                <p>ستُرسل الدفعة إلى مدير الجمعية للمراجعة. لا يُحتسب المبلغ إلا بعد الاعتماد.</p>
              </div>
            ),
          }} />
      )}
    </div>
  );
}
