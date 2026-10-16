'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { Ban, Download, Printer, Wallet } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, apiUrl, errorMessage } from '@/lib/api';
import type { Collection, Invoice } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { LogoMark } from '@/components/shell/Logo';
import { RecordCollection } from '@/components/admin/RecordCollection';
import { COLLECTION_METHODS, PRICING_UNITS } from '@/lib/labels';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { formatAmount, safeMinor } from '@/lib/money';

/** Screen 19 detail: printable A4 invoice with PDF download, collections and void. */
export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ invoice: Invoice; collections: Collection[] }>(`/admin/invoices/${id}`);
  const [collect, setCollect] = useState(false);
  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const i = data.invoice;
  const row = (l: string, v: string, money = false) => (
    <tr className="border-b border-slate-100 dark:border-slate-800"><th className="w-2/5 py-2 text-start text-sm font-semibold text-slate-600 dark:text-slate-300">{l}</th><td className="py-2 text-sm font-bold" >{money ? <><span dir="ltr">{formatAmount(v)}</span> د.ل</> : v}</td></tr>
  );
  const voidInv = () => confirm.ask({ title: `إلغاء الفاتورة ${i.invoiceNo}`, tone: 'danger', confirmLabel: 'إلغاء الفاتورة', reason: { label: 'سبب الإلغاء', required: true, minLength: 3 },
    description: 'لا يمكن إلغاء فاتورة عليها تحصيلات. يمكن إصدار فاتورة بديلة من صفحة الحملة.' }, async (reason) => {
    try { await api(`/admin/invoices/${id}/void`, { body: { reason } }); toast.success('تم إلغاء الفاتورة'); await reload(); } catch (e) { toast.error(errorMessage(e)); throw e; }
  });
  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader title={`فاتورة ${i.invoiceNo}`} subtitle={<StatusBadge kind="invoice" status={i.status} />} back="/admin/invoices" />
        <div className="flex flex-wrap gap-2">
          <LinkButton href={apiUrl(`/admin/invoices/${id}/pdf`)} download variant="primary" icon={<Download className="h-4 w-4" />}>تحميل PDF</LinkButton>
          <Button variant="outline" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>طباعة</Button>
          {i.status !== 'void' && safeMinor(i.outstanding) > 0n && <Button variant="secondary" icon={<Wallet className="h-4 w-4" />} onClick={() => setCollect(true)}>تسجيل تحصيل</Button>}
          {i.status !== 'void' && safeMinor(i.collected) === 0n && <Button variant="outline" className="text-rose-700" icon={<Ban className="h-4 w-4" />} onClick={voidInv}>إلغاء الفاتورة</Button>}
        </div>
      </div>

      <article className="print-area rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-card dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 sm:p-8" aria-label="الفاتورة">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand-700 pb-4">
          <div className="flex items-center gap-3"><LogoMark className="h-12 w-12" /><div><div className="text-xl font-black text-brand-800 dark:text-brand-300">جمعيتي</div><div className="text-xs text-slate-500">إدارة الإعلانات التجارية</div></div></div>
          <div className="text-left"><div className="text-2xl font-black">فاتورة إعلان</div><div className="font-mono" dir="ltr">{i.invoiceNo}</div></div>
        </header>
        <section className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><div className="text-xs text-slate-500">المعلن</div><div className="font-bold">{i.advertiser.name}</div><div className="text-xs text-slate-500">{i.advertiser.contactPerson} <span dir="ltr">{i.advertiser.phone}</span></div><div className="text-xs text-slate-500">{i.advertiser.address}</div></div>
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><div className="text-xs text-slate-500">تاريخ الفاتورة</div><div className="font-bold">{fmtDate(i.invoiceDate)}</div><div className="text-xs text-slate-500">الاستحقاق: {fmtDate(i.dueDate)}</div></div>
          <div className="rounded-xl bg-brand-50 p-3 dark:bg-brand-900/40"><div className="text-xs text-slate-500">الرصيد المستحق</div><div className="text-lg font-black"><span dir="ltr">{formatAmount(i.outstanding)}</span> د.ل</div></div>
        </section>
        <table className="mt-5 w-full">
          <tbody>
            {row('الحملة', i.campaign.title)}{row('فترة الإعلان من', fmtDateTime(i.periodFrom))}{row('فترة الإعلان إلى', fmtDateTime(i.periodTo))}
            {row('أبعاد البانر', `${i.width} × ${i.height} بكسل`)}{row('وحدة التسعير', PRICING_UNITS[i.pricingUnit] ?? i.pricingUnit)}
            {row('المدة القابلة للفوترة', `${i.billableQuantity} ${PRICING_UNITS[i.pricingUnit] ?? ''}`)}{row('سعر الوحدة', i.unitPrice, true)}
            {row('القيمة الإجمالية', i.gross, true)}{row('الخصم', i.discount, true)}{row('رسوم إضافية', i.charges, true)}
            {row('صافي الفاتورة', i.total, true)}{row('المبلغ المحصّل', i.collected, true)}{row('الرصيد المستحق', i.outstanding, true)}
          </tbody>
        </table>
        {data.collections.length > 0 && (
          <section className="mt-5">
            <h2 className="mb-2 font-extrabold">التحصيلات</h2>
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-xs dark:bg-slate-800"><th className="p-2 text-start">التاريخ</th><th className="p-2 text-start">المبلغ</th><th className="p-2 text-start">الطريقة</th><th className="p-2 text-start">المرجع</th><th className="p-2 text-start">المحصّل</th></tr></thead>
              <tbody>{data.collections.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800"><td className="p-2">{fmtDate(c.collectedOn)}</td><td className="p-2 font-bold" dir="ltr" style={{ textAlign: 'right' }}>{formatAmount(c.amount)}</td><td className="p-2">{COLLECTION_METHODS[c.method] ?? c.method}</td><td className="p-2" dir="ltr">{c.reference ?? ''}</td><td className="p-2">{c.collectedBy}</td></tr>
              ))}</tbody>
            </table>
          </section>
        )}
        {i.notes && <p className="mt-4 whitespace-pre-line text-sm text-slate-500">ملاحظات: {i.notes}</p>}
        <footer className="mt-6 border-t border-slate-200 pt-3 text-center text-xs text-slate-500 dark:border-slate-700">هذه الفاتورة خاصة بإيرادات الإعلانات وهي منفصلة تماماً عن أموال الجمعيات. المبالغ بالدينار الليبي.</footer>
      </article>
      <RecordCollection invoices={[i]} initialInvoiceId={i.id} open={collect} onClose={() => setCollect(false)} onDone={reload} />
      {confirm.dialog}
    </div>
  );
}
