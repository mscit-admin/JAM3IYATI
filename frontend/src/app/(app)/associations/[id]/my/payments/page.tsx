'use client';
import { useState } from 'react';
import { FileText, MessageSquare, Receipt } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, apiUrl, errorMessage } from '@/lib/api';
import type { Payment } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet } from '@/components/ui/Sheet';
import { Input, TextArea } from '@/components/ui/Field';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { useToast } from '@/components/ui/Toast';
import { PAYMENT_METHODS } from '@/lib/labels';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';

function RespondSheet({ assocId, payment, onClose, onDone }: { assocId: string; payment: Payment | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [notes, setNotes] = useState('');
  const [ref, setRef] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <BottomSheet open={!!payment} onClose={onClose} title="الرد على طلب التوضيح"
      footer={<>
        <Button size="lg" loading={pending} disabled={notes.trim().length < 2} onClick={async () => {
          if (!payment) return;
          setPending(true);
          const fd = new FormData();
          fd.append('notes', notes.trim());
          if (ref.trim()) fd.append('transferRef', ref.trim());
          if (file) fd.append('receipt', file, file.name);
          try { await api(`/associations/${assocId}/payments/${payment.id}/respond`, { form: fd }); toast.success('تم إرسال التوضيح'); setNotes(''); setRef(''); setFile(null); onDone(); onClose(); }
          catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
        }}>إرسال التوضيح</Button>
        <Button variant="ghost" size="lg" onClick={onClose}>إلغاء</Button>
      </>}>
      {payment && (
        <div className="space-y-4">
          <Alert tone="warning" title="طلب المدير">{payment.reviewNote}</Alert>
          <TextArea label="توضيحك" required value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          <Input label="رقم مرجع التحويل (إن تغيّر)" value={ref} onChange={(e) => setRef(e.target.value)} dir="ltr" className="text-right" />
          <ImageUpload label="إيصال إضافي (اختياري)" value={file} onChange={setFile} />
        </div>
      )}
    </BottomSheet>
  );
}

export default function MyPaymentsPage() {
  const { id } = useAssociation();
  const { data, error, loading, reload } = useApi<{ payments: Payment[] }>(`/associations/${id}/my-payments`);
  const [responding, setResponding] = useState<Payment | null>(null);
  return (
    <div>
      <PageHeader title="سجل مدفوعاتي" subtitle="جميع الدفعات المرسلة وحالة مراجعتها" back={`/associations/${id}/my/contributions`} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        data.payments.length === 0 ? (
          <EmptyState icon={<Receipt className="h-6 w-6" />} title="لم ترسل أي دفعة بعد" action={<LinkButton href={`/associations/${id}/my/contributions`}>عرض أقساطي</LinkButton>} />
        ) : (
          <ul className="space-y-2.5" data-testid="payments">
            {data.payments.map((p) => (
              <li key={p.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-extrabold tabular-nums" dir="ltr">{formatMoney(p.amount)}</div>
                    <div className="text-xs text-slate-500">الدورة {p.roundNo} · {PAYMENT_METHODS[p.method] ?? p.method} · {fmtDate(p.paymentDate)}</div>
                  </div>
                  <StatusBadge kind="payment" status={p.status} />
                </div>
                {(p.bankName || p.transferRef) && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{p.bankName}{p.transferRef && <> · مرجع: <span dir="ltr">{p.transferRef}</span></>}</p>}
                {p.reviewNote && <Alert tone={p.status === 'rejected' ? 'danger' : p.status === 'clarification_requested' ? 'warning' : 'info'} className="mt-3" title="ملاحظة المدير">{p.reviewNote}</Alert>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {p.evidence.map((e, i) => (
                    <a key={e.id} href={apiUrl(`/associations/${id}/payments/${p.id}/evidence/${e.id}`)} target="_blank" rel="noopener"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                      <FileText className="h-4 w-4" />إيصال {i + 1}
                    </a>
                  ))}
                  {p.status === 'clarification_requested' && <Button size="sm" variant="warning" icon={<MessageSquare className="h-4 w-4" />} onClick={() => setResponding(p)}>الرد على التوضيح</Button>}
                  <span className="ms-auto text-xs text-slate-400">أُرسلت {fmtDateTime(p.createdAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        )
      )}
      <RespondSheet assocId={id} payment={responding} onClose={() => setResponding(null)} onDone={reload} />
    </div>
  );
}
