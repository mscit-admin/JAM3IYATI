'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { BadgeCheck, FilePlus2, Pause, Play, Repeat, Ban, PencilLine, Eye, MousePointerClick } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, apiUrl, errorMessage } from '@/lib/api';
import type { Ad, Advertiser, AdsConfig, Invoice } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary, KeyValue, StatCard } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select, TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateTimeInput, DateInput } from '@/components/ui/DateTimeInput';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { DataList } from '@/components/ui/DataList';
import { useToast } from '@/components/ui/Toast';
import { AdForm, QuotePanel, useQuote } from '@/components/admin/AdForm';
import { fmtDate, fmtDateTime, todayTripoli } from '@/lib/format';
import { formatMoney, normalizeMoney } from '@/lib/money';
import { PARTIAL_POLICIES, PRICING_UNITS } from '@/lib/labels';

type Contract = { version: number; startsAt: string; endsAt: string; pricingUnit: string; unitPrice: string; billableQuantity: string; gross: string; discount: string; charges: string; total: string; reason: string; approvedAt: string };
type Detail = { ad: Ad; contracts: Contract[]; invoices: Invoice[]; stats: { impressions: number; clicks: number } };

function AmendSheet({ ad, open, onClose, onDone }: { ad: Ad; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [startsAt, setStartsAt] = useState<string | null>(ad.startsAt);
  const [endsAt, setEndsAt] = useState<string | null>(ad.endsAt);
  const [unitPrice, setUnitPrice] = useState(normalizeMoney(ad.unitPrice));
  const [discount, setDiscount] = useState(normalizeMoney(ad.discount));
  const [charges, setCharges] = useState(normalizeMoney(ad.charges));
  const [partial, setPartial] = useState(ad.partialPolicy);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const q = useQuote({ placement: ad.placement, sizeCode: ad.sizeCode, startsAt, endsAt, pricingUnit: ad.pricingUnit, partialPolicy: partial, unitPrice, discount, charges }, open);
  return (
    <BottomSheet open={open} onClose={onClose} title="تعديل العقد (نسخة جديدة)" size="lg"
      footer={<><Button size="lg" loading={pending} disabled={reason.trim().length < 3} onClick={async () => {
        setPending(true);
        try {
          const r = await api<{ version: number; total: string; uninvoiced: string }>(`/admin/ads/${ad.id}/amend`, { body: { startsAt, endsAt, unitPrice: normalizeMoney(unitPrice), discount: normalizeMoney(discount || '0'), charges: normalizeMoney(charges || '0'), partialPolicy: partial, reason: reason.trim() } });
          toast.success(`تم اعتماد النسخة ${r.version} من العقد. القيمة غير المفوترة: ${formatMoney(r.uninvoiced)}`); onDone(); onClose();
        } catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
      }}>اعتماد التعديل</Button><Button size="lg" variant="ghost" onClick={onClose}>إلغاء</Button></>}>
      <div className="space-y-4">
        <Alert tone="info">كل تعديل يُنشئ نسخة عقد جديدة مجمدة، ويُسجل في سجل التدقيق. يمكن إصدار فاتورة إضافية بالفرق.</Alert>
        <DateTimeInput label="من" value={startsAt} onChange={setStartsAt} required />
        <DateTimeInput label="إلى" value={endsAt} onChange={setEndsAt} required />
        <div className="grid gap-3 sm:grid-cols-2">
          <MoneyInput label="سعر الوحدة" value={unitPrice} onChange={setUnitPrice} />
          <Select label="الوحدة الجزئية" value={partial} onChange={(e) => setPartial(e.target.value)} options={Object.entries(PARTIAL_POLICIES).map(([value, label]) => ({ value, label }))} />
          <MoneyInput label="الخصم" value={discount} onChange={setDiscount} />
          <MoneyInput label="رسوم إضافية" value={charges} onChange={setCharges} />
        </div>
        <QuotePanel quote={q.quote} err={q.err} busy={q.busy} unit={ad.pricingUnit} />
        <TextArea label="سبب التعديل" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="مثال: تمديد الحملة أسبوعين بطلب من المعلن" />
      </div>
    </BottomSheet>
  );
}

/** Screen 16 (details/edit/approve/amend/pause/resume/cancel/renew) + invoice issuing. */
export default function AdDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<Detail>(`/admin/ads/${id}`);
  const advs = useApi<{ advertisers: Advertiser[] }>('/admin/advertisers');
  const cfg = useApi<AdsConfig>('/admin/ads/config');
  const [editing, setEditing] = useState(false);
  const [amend, setAmend] = useState(false);
  const [renew, setRenew] = useState(false);
  const [rStart, setRStart] = useState<string | null>(null);
  const [rEnd, setREnd] = useState<string | null>(null);
  const [inv, setInv] = useState(false);
  const [invDate, setInvDate] = useState(todayTripoli());
  const [dueDate, setDueDate] = useState(todayTripoli());
  const [invNotes, setInvNotes] = useState('');
  const [banner, setBanner] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [bv, setBv] = useState(0);

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const ad = data.ad;
  const st = ad.publicationStatus;

  const approve = () => confirm.ask({
    title: 'اعتماد عقد الإعلان', confirmLabel: 'اعتماد العقد', tone: 'warning',
    description: <>سيتم تجميد الشروط المالية (الإجمالي <b dir="ltr">{formatMoney(ad.total)}</b>) كنسخة العقد رقم 1، ويُجدول الإعلان للنشر من {fmtDateTime(ad.startsAt)} حتى {fmtDateTime(ad.endsAt)}.</>,
  }, async () => { try { await api(`/admin/ads/${id}/approve`, { method: 'POST' }); toast.success('تم اعتماد العقد'); await reload(); } catch (e) { toast.error(errorMessage(e)); throw e; } });
  const status = (action: 'pause' | 'resume' | 'cancel') => confirm.ask({
    title: { pause: 'إيقاف الإعلان مؤقتاً', resume: 'استئناف الإعلان', cancel: 'إلغاء الإعلان' }[action], tone: action === 'cancel' ? 'danger' : 'primary',
    confirmLabel: { pause: 'إيقاف', resume: 'استئناف', cancel: 'إلغاء الإعلان' }[action],
    description: action === 'cancel' ? 'الإلغاء نهائي ويوقف ظهور الإعلان فوراً. الفواتير الصادرة تبقى كما هي.' : undefined,
    reason: { label: 'السبب', required: action === 'cancel', minLength: 3 },
  }, async (reason) => { try { await api(`/admin/ads/${id}/status`, { body: { action, reason: reason || undefined } }); toast.success('تم تحديث حالة الإعلان'); await reload(); } catch (e) { toast.error(errorMessage(e)); throw e; } });
  const uploadBanner = async () => {
    if (!banner) return;
    setBusy(true);
    const fd = new FormData(); fd.append('banner', banner, banner.name);
    try { await api(`/admin/ads/${id}/banner`, { form: fd }); toast.success('تم رفع البانر'); setBanner(null); setBv((x) => x + 1); await reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={ad.title} subtitle={<span className="inline-flex flex-wrap items-center gap-2">{ad.advertiser.name}<StatusBadge kind="ad" status={st} /><StatusBadge kind="collectionStatus" status={ad.collectionStatus} /></span>} back="/admin/ads" />

      <div className="grid grid-cols-2 gap-3">
        <StatCard label="مرات الظهور" value={data.stats.impressions.toLocaleString('en-US')} icon={<Eye className="h-4 w-4" />} />
        <StatCard label="النقرات" value={data.stats.clicks.toLocaleString('en-US')} icon={<MousePointerClick className="h-4 w-4" />} hint={data.stats.impressions ? `CTR ${((data.stats.clicks / data.stats.impressions) * 100).toFixed(2)}%` : undefined} />
      </div>

      <Card title="البانر">
        {ad.hasBanner
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={`${apiUrl(`/ads/${id}/banner`)}?v=${bv}`} alt={`بانر ${ad.title}`} className="w-full rounded-xl border border-slate-200 dark:border-slate-700" style={{ aspectRatio: `${ad.width} / ${ad.height}` }} />
          : <Alert tone="warning">لم يُرفع البانر بعد. البانر مطلوب قبل اعتماد العقد.</Alert>}
        <p className="mt-2 text-xs text-slate-500">المقاس المطلوب: {ad.width}×{ad.height} بكسل · {ad.placement}</p>
        {!['cancelled', 'expired'].includes(st) && (
          <div className="mt-3 space-y-3">
            <ImageUpload label={ad.hasBanner ? 'استبدال البانر' : 'رفع البانر'} value={banner} onChange={setBanner} allowPdf={false} hint="JPG أو PNG أو WEBP بحد أقصى 8MB" />
            {banner && <Button loading={busy} onClick={uploadBanner}>حفظ البانر</Button>}
          </div>
        )}
      </Card>

      <Card title="الشروط التجارية" action={!ad.contractApproved && !editing ? <Button size="sm" variant="ghost" icon={<PencilLine className="h-4 w-4" />} onClick={() => setEditing(true)}>تعديل</Button> : undefined}>
        <KeyValue className="mb-3" items={[
          { label: 'من', value: fmtDateTime(ad.startsAt) }, { label: 'إلى', value: fmtDateTime(ad.endsAt) },
          { label: 'وحدة التسعير', value: PRICING_UNITS[ad.pricingUnit] }, { label: 'الوحدة الجزئية', value: PARTIAL_POLICIES[ad.partialPolicy] },
          { label: 'رابط الوجهة', value: ad.destinationUrl ? <span dir="ltr" className="break-all">{ad.destinationUrl}</span> : '—' },
          { label: 'اعتماد العقد', value: ad.contractApproved ? fmtDateTime(ad.contractApprovedAt) : 'غير معتمد' },
        ]} />
        <FinancialSummary rows={[
          { label: `الكمية (${PRICING_UNITS[ad.pricingUnit]})`, value: ad.billableQuantity, money: false }, { label: 'سعر الوحدة', value: ad.unitPrice },
          { label: 'القيمة الإجمالية', value: ad.gross }, { label: 'الخصم', value: ad.discount }, { label: 'رسوم إضافية', value: ad.charges },
          { label: 'إجمالي العقد', value: ad.total, emphasis: true }, { label: 'المفوتر', value: ad.invoiced ?? '0' }, { label: 'المحصّل', value: ad.collected ?? '0', tone: 'success' },
        ]} />
      </Card>

      {editing && !ad.contractApproved && advs.data && cfg.data && (
        <AdForm initial={ad} advertisers={advs.data.advertisers} config={cfg.data} onSaved={() => { setEditing(false); void reload(); }} />
      )}

      <Card title="الإجراءات">
        <div className="grid gap-2 sm:grid-cols-2">
          {!ad.contractApproved && st === 'draft' && <Button icon={<BadgeCheck className="h-4 w-4" />} onClick={approve} disabled={!ad.hasBanner}>اعتماد العقد</Button>}
          {ad.contractApproved && st !== 'cancelled' && <Button variant="secondary" icon={<PencilLine className="h-4 w-4" />} onClick={() => setAmend(true)}>تعديل العقد</Button>}
          {ad.contractApproved && st !== 'cancelled' && <Button variant="secondary" icon={<FilePlus2 className="h-4 w-4" />} onClick={() => setInv(true)}>إصدار فاتورة</Button>}
          {['active', 'scheduled'].includes(st) && <Button variant="outline" icon={<Pause className="h-4 w-4" />} onClick={() => status('pause')}>إيقاف مؤقت</Button>}
          {st === 'paused' && <Button variant="outline" icon={<Play className="h-4 w-4" />} onClick={() => status('resume')}>استئناف</Button>}
          <Button variant="outline" icon={<Repeat className="h-4 w-4" />} onClick={() => setRenew(true)}>تجديد الحملة</Button>
          {!['cancelled', 'expired'].includes(st) && <Button variant="outline" className="text-rose-700" icon={<Ban className="h-4 w-4" />} onClick={() => status('cancel')}>إلغاء الإعلان</Button>}
        </div>
      </Card>

      {data.contracts.length > 0 && (
        <Card title="نسخ العقد">
          <ul className="space-y-2 text-sm">
            {data.contracts.map((c) => (
              <li key={c.version} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <div className="flex flex-wrap justify-between gap-2"><b>النسخة {c.version}</b><b dir="ltr">{formatMoney(c.total)}</b></div>
                <div className="text-xs text-slate-500">{fmtDateTime(c.startsAt)} ← {fmtDateTime(c.endsAt)} · {c.billableQuantity} {PRICING_UNITS[c.pricingUnit]} · {c.reason} · {fmtDateTime(c.approvedAt)}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {data.invoices.length > 0 && (
        <DataList caption="الفواتير" rows={data.invoices} rowKey={(i) => i.id} onRowClick={(i) => router.push(`/admin/invoices/${i.id}`)}
          columns={[
            { key: 'n', header: 'الفاتورة', primary: true, render: (i) => <span dir="ltr">{i.invoiceNo}</span> },
            { key: 'd', header: 'التاريخ', render: (i) => fmtDate(i.invoiceDate) },
            { key: 't', header: 'القيمة', render: (i) => <span dir="ltr">{formatMoney(i.total)}</span> },
            { key: 's', header: 'الحالة', render: (i) => <StatusBadge kind="invoice" status={i.status} /> },
          ]} />
      )}

      <AmendSheet key={`${amend}`} ad={ad} open={amend} onClose={() => setAmend(false)} onDone={reload} />

      <BottomSheet open={renew} onClose={() => setRenew(false)} title="تجديد الحملة"
        footer={<><Button size="lg" loading={busy} disabled={!rStart || !rEnd} onClick={async () => {
          setBusy(true);
          try { const r = await api<{ id: string }>(`/admin/ads/${id}/renew`, { body: { startsAt: rStart, endsAt: rEnd } }); toast.success('تم إنشاء مسودة التجديد'); setRenew(false); router.push(`/admin/ads/${r.id}`); }
          catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
        }}>إنشاء التجديد</Button><Button size="lg" variant="ghost" onClick={() => setRenew(false)}>إلغاء</Button></>}>
        <div className="space-y-4">
          <Alert tone="info">يُنشئ التجديد حملة جديدة كمسودة بنفس البانر والموضع، وبسعر البطاقة الحالي، وتحتاج اعتماداً.</Alert>
          <DateTimeInput label="من" value={rStart} onChange={setRStart} required />
          <DateTimeInput label="إلى" value={rEnd} onChange={setREnd} required />
        </div>
      </BottomSheet>

      <BottomSheet open={inv} onClose={() => setInv(false)} title="إصدار فاتورة"
        footer={<><Button size="lg" loading={busy} onClick={async () => {
          setBusy(true);
          try { const r = await api<{ id: string; invoiceNo: string }>(`/admin/ads/${id}/invoices`, { body: { invoiceDate: invDate, dueDate, notes: invNotes.trim() || undefined } }); toast.success(`تم إصدار الفاتورة ${r.invoiceNo}`); setInv(false); router.push(`/admin/invoices/${r.id}`); }
          catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
        }}>إصدار الفاتورة</Button><Button size="lg" variant="ghost" onClick={() => setInv(false)}>إلغاء</Button></>}>
        <div className="space-y-4">
          <Alert tone="info">تُصدر الفاتورة بقيمة العقد غير المفوترة. بعد تعديل العقد تُصدر فاتورة إضافية بالفرق فقط.</Alert>
          <DateInput label="تاريخ الفاتورة" value={invDate} onChange={setInvDate} required />
          <DateInput label="تاريخ الاستحقاق" value={dueDate} onChange={setDueDate} min={invDate} required />
          <TextArea label="ملاحظات" value={invNotes} onChange={(e) => setInvNotes(e.target.value)} maxLength={1000} />
        </div>
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
