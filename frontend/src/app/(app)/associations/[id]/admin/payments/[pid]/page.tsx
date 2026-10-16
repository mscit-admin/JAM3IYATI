'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { Check, FileText, MessageSquare, Search, X, ZoomIn } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, apiUrl, errorMessage } from '@/lib/api';
import type { Contribution, Payment } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary, KeyValue } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { PAYMENT_METHODS } from '@/lib/labels';
import { fmtDate, fmtDateTime, fmtBytes } from '@/lib/format';
import { formatMoney, safeMinor } from '@/lib/money';

/** Screen 27: payment review with receipt viewer. No ads on this screen. */
export default function PaymentReviewPage() {
  const { id, reload: reloadDash } = useAssociation();
  const { pid } = useParams<{ pid: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ payment: Payment; contribution: Contribution }>(`/associations/${id}/payments/${pid}`);
  const [zoom, setZoom] = useState<string | null>(null);

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const p = data.payment, c = data.contribution;
  const reviewable = ['submitted', 'under_review', 'clarification_requested'].includes(p.status);
  const over = safeMinor(p.amount) > safeMinor(c.amountRemaining);
  const evUrl = (eid: string) => apiUrl(`/associations/${id}/payments/${p.id}/evidence/${eid}`);

  const act = (action: 'start_review' | 'approve' | 'reject' | 'clarify', note?: string) =>
    api(`/associations/${id}/payments/${p.id}/review`, { body: { action, note: note || undefined } })
      .then(async () => {
        toast.success({ start_review: 'تم تعليم الدفعة قيد المراجعة', approve: 'تم اعتماد الدفعة وإضافتها إلى رصيد العضو', reject: 'تم رفض الدفعة وإبلاغ العضو', clarify: 'تم طلب التوضيح من العضو' }[action]);
        await reload(); void reloadDash();
      })
      .catch((e) => { toast.error(errorMessage(e)); throw e; });

  return (
    <div className="space-y-4">
      <PageHeader title="مراجعة دفعة" subtitle={<span className="inline-flex items-center gap-2">{p.member?.fullName} <StatusBadge kind="payment" status={p.status} /></span>} back={`/associations/${id}/admin/payments`} />

      <Card title="الإيصال">
        {p.evidence.length === 0 ? <EmptyState title="لا يوجد إيصال مرفق" description={p.method === 'cash' ? 'دفعة نقدية بدون إيصال.' : undefined} /> : (
          <div className="grid gap-3 sm:grid-cols-2" data-testid="receipt-viewer">
            {p.evidence.map((e, i) => e.mimeType.startsWith('image/') && e.mimeType !== 'image/heic' ? (
              <button key={e.id} type="button" onClick={() => setZoom(evUrl(e.id))} className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-700 dark:bg-slate-800" aria-label={`تكبير الإيصال ${i + 1}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={evUrl(e.id)} alt={`إيصال ${i + 1} للدفعة`} className="max-h-96 w-full object-contain" />
                <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-xs text-white"><ZoomIn className="h-3.5 w-3.5" />تكبير</span>
              </button>
            ) : (
              <a key={e.id} href={evUrl(e.id)} target="_blank" rel="noopener" className="flex min-h-[96px] items-center gap-3 rounded-2xl border border-slate-200 p-4 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                <FileText className="h-8 w-8 text-rose-600" aria-hidden /><span><b>إيصال {i + 1}</b><span className="block text-xs text-slate-500">{e.mimeType} · {fmtBytes(e.size)} — تنزيل</span></span>
              </a>
            ))}
          </div>
        )}
      </Card>

      <Card title="تفاصيل الدفعة">
        <FinancialSummary rows={[
          { label: 'المبلغ المرسل', value: p.amount, emphasis: true },
          { label: 'مستحق القسط', value: c.amountDue },
          { label: 'المدفوع سابقاً (معتمد)', value: c.amountPaid },
          { label: 'المتبقي قبل الاعتماد', value: c.amountRemaining, tone: over ? 'danger' : undefined },
        ]} />
        {over && reviewable && <Alert tone="danger" className="mt-3">المبلغ المرسل أكبر من المتبقي على القسط؛ لا يمكن اعتماده كما هو.</Alert>}
        <KeyValue className="mt-4" items={[
          { label: 'العضو', value: <>{p.member?.fullName} · <a dir="ltr" href={`tel:${p.member?.phone}`} className="text-brand-700">{p.member?.phone}</a></> },
          { label: 'الدورة / الحصة', value: `الدورة ${c.roundNo} · الحصة ${c.slotNo}` },
          { label: 'تاريخ الدفع', value: fmtDate(p.paymentDate) },
          { label: 'الطريقة', value: PAYMENT_METHODS[p.method] ?? p.method },
          { label: 'المصرف', value: p.bankName ?? '—' },
          { label: 'مرجع التحويل', value: p.transferRef ? <span dir="ltr">{p.transferRef}</span> : '—' },
          { label: 'أُرسلت', value: fmtDateTime(p.createdAt) },
          { label: 'استحقاق القسط', value: fmtDate(c.dueDate) },
        ]} />
        {p.notes && <p className="mt-3 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">ملاحظات العضو: {p.notes}</p>}
        {p.reviewNote && <Alert tone="info" className="mt-3" title="ملاحظة المراجعة">{p.reviewNote}</Alert>}
      </Card>

      {reviewable ? (
        <Card title="قرار المراجعة">
          <div className="grid gap-2 sm:grid-cols-2">
            <Button size="lg" icon={<Check className="h-5 w-5" />} disabled={over} onClick={() => confirm.ask({
              title: 'اعتماد الدفعة', confirmLabel: 'اعتماد الدفعة',
              description: <>سيتم تسجيل <b dir="ltr">{formatMoney(p.amount)}</b> في السجل المالي للجمعية وإضافته إلى رصيد {p.member?.fullName} عن الدورة {c.roundNo}. <b>لا يمكن التراجع عن الاعتماد.</b></>,
            }, () => act('approve'))}>اعتماد</Button>
            <Button size="lg" variant="danger" icon={<X className="h-5 w-5" />} onClick={() => confirm.ask({
              title: 'رفض الدفعة', tone: 'danger', confirmLabel: 'رفض الدفعة', reason: { label: 'سبب الرفض (يظهر للعضو)', required: true, minLength: 2 },
            }, (r) => act('reject', r))}>رفض</Button>
            <Button variant="outline" icon={<MessageSquare className="h-4 w-4" />} onClick={() => confirm.ask({
              title: 'طلب توضيح من العضو', tone: 'warning', confirmLabel: 'إرسال الطلب', reason: { label: 'ما المطلوب توضيحه؟', required: true, minLength: 2, placeholder: 'مثال: الصورة غير واضحة، يرجى إرفاق إيصال أوضح' },
            }, (r) => act('clarify', r))}>طلب توضيح</Button>
            {p.status === 'submitted' && <Button variant="ghost" icon={<Search className="h-4 w-4" />} onClick={() => act('start_review').catch(() => {})}>تعليم كقيد المراجعة</Button>}
          </div>
        </Card>
      ) : <Alert tone={p.status === 'approved' ? 'success' : 'info'}>تمت مراجعة هذه الدفعة {p.reviewedAt ? `بتاريخ ${fmtDateTime(p.reviewedAt)}` : ''}.</Alert>}

      <BottomSheet open={!!zoom} onClose={() => setZoom(null)} title="الإيصال" size="lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {zoom && <img src={zoom} alt="الإيصال بالحجم الكامل" className="w-full rounded-xl" />}
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
