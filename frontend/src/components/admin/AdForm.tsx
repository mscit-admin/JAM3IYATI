'use client';
import { useEffect, useState } from 'react';
import { Calculator } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Ad, Advertiser, AdsConfig, Quote } from '@/lib/types';
import { Card, FinancialSummary } from '@/components/ui/Card';
import { Input, Select, TextArea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { DateTimeInput } from '@/components/ui/DateTimeInput';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { PARTIAL_POLICIES, PRICING_UNITS } from '@/lib/labels';
import { isValidMoney, normalizeMoney } from '@/lib/money';

export type QuoteInput = { placement: string; sizeCode: string; startsAt: string | null; endsAt: string | null; pricingUnit: string; partialPolicy: string; unitPrice: string; discount: string; charges: string };

/** Live price quote (POST /api/admin/ads/quote) shown BEFORE approval. */
export function useQuote(q: QuoteInput, enabled = true) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify(q);
  useEffect(() => {
    if (!enabled || !q.placement || !q.sizeCode || !q.startsAt || !q.endsAt) { setQuote(null); setErr(null); return; }
    if ((q.unitPrice && !isValidMoney(q.unitPrice)) || (q.discount && !isValidMoney(q.discount)) || (q.charges && !isValidMoney(q.charges))) { setErr('تحقق من صيغة المبالغ'); return; }
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await api<{ quote: Quote }>('/admin/ads/quote', { body: {
          placement: q.placement, sizeCode: q.sizeCode, startsAt: q.startsAt, endsAt: q.endsAt, pricingUnit: q.pricingUnit, partialPolicy: q.partialPolicy,
          unitPrice: q.unitPrice ? normalizeMoney(q.unitPrice) : undefined, discount: q.discount ? normalizeMoney(q.discount) : '0', charges: q.charges ? normalizeMoney(q.charges) : '0',
        } });
        setQuote(r.quote); setErr(null);
      } catch (e) { setQuote(null); setErr(errorMessage(e)); } finally { setBusy(false); }
    }, 450);
    return () => clearTimeout(t);
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return { quote, err, busy };
}

export function QuotePanel({ quote, err, busy, unit }: { quote: Quote | null; err: string | null; busy: boolean; unit: string }) {
  return (
    <Card title={<span className="flex items-center gap-2"><Calculator className="h-5 w-5 text-brand-700" aria-hidden />عرض السعر المحسوب</span>} action={busy ? <span className="text-xs text-slate-500">جارٍ الحساب…</span> : undefined}>
      {err ? <Alert tone="warning">{err}</Alert> : !quote ? <p className="text-sm text-slate-500">أدخل الموضع والمقاس وتاريخ ووقت البداية والنهاية لحساب السعر.</p> : (
        <div data-testid="ad-quote">
          <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">المدة: {quote.duration.days} يوم و{quote.duration.hours} ساعة ({quote.duration.totalHours} ساعة)</p>
          <FinancialSummary rows={[
            { label: `الكمية القابلة للفوترة (${PRICING_UNITS[unit]})`, value: quote.billableQuantity, money: false },
            { label: 'سعر الوحدة', value: quote.unitPrice },
            { label: 'القيمة الإجمالية', value: quote.gross },
            { label: 'الخصم', value: quote.discount, tone: 'success' },
            { label: 'رسوم إضافية', value: quote.charges },
            { label: 'الإجمالي المستحق', value: quote.total, emphasis: true },
          ]} />
        </div>
      )}
    </Card>
  );
}

type F = { advertiserId: string; title: string; description: string; destinationUrl: string; placement: string; sizeCode: string; width: string; height: string;
  startsAt: string | null; endsAt: string | null; pricingUnit: string; partialPolicy: string; unitPrice: string; discount: string; charges: string; notes: string };

export function AdForm({ initial, advertisers, config, defaultAdvertiserId, onSaved }: { initial?: Ad; advertisers: Advertiser[]; config: AdsConfig; defaultAdvertiserId?: string; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [f, setF] = useState<F>(() => ({
    advertiserId: initial?.advertiser.id ?? defaultAdvertiserId ?? '', title: initial?.title ?? '', description: initial?.description ?? '', destinationUrl: initial?.destinationUrl ?? '',
    placement: initial?.placement ?? 'home_top', sizeCode: initial?.sizeCode ?? 'horizontal', width: String(initial?.width ?? ''), height: String(initial?.height ?? ''),
    startsAt: initial?.startsAt ?? null, endsAt: initial?.endsAt ?? null, pricingUnit: initial?.pricingUnit ?? 'day', partialPolicy: initial?.partialPolicy ?? 'round_up',
    unitPrice: initial ? normalizeMoney(initial.unitPrice) : '', discount: initial ? normalizeMoney(initial.discount) : '0', charges: initial ? normalizeMoney(initial.charges) : '0', notes: initial?.notes ?? '',
  }));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }));
  const { quote, err, busy } = useQuote({ placement: f.placement, sizeCode: f.sizeCode, startsAt: f.startsAt, endsAt: f.endsAt, pricingUnit: f.pricingUnit, partialPolicy: f.partialPolicy, unitPrice: f.unitPrice, discount: f.discount, charges: f.charges });
  const rate = config.rateCards.find((r) => r.placement === f.placement && r.sizeCode === f.sizeCode && r.pricingUnit === f.pricingUnit && r.isActive);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!f.advertiserId) e.advertiserId = 'اختر المعلن';
    if (f.title.trim().length < 2) e.title = 'عنوان الحملة مطلوب';
    if (!f.startsAt) e.startsAt = 'تاريخ ووقت البداية مطلوبان';
    if (!f.endsAt) e.endsAt = 'تاريخ ووقت النهاية مطلوبان';
    if (f.startsAt && f.endsAt && Date.parse(f.endsAt) <= Date.parse(f.startsAt)) e.endsAt = 'يجب أن تكون النهاية بعد البداية';
    if (f.destinationUrl && !/^https:\/\//.test(f.destinationUrl)) e.destinationUrl = 'يجب أن يبدأ الرابط بـ https://';
    if (f.sizeCode === 'custom' && (!Number(f.width) || !Number(f.height))) e.width = 'أدخل العرض والارتفاع';
    setErrs(e);
    if (Object.keys(e).length) return;
    const body = {
      advertiserId: f.advertiserId, title: f.title.trim(), description: f.description.trim() || null, destinationUrl: f.destinationUrl.trim() || null,
      placement: f.placement, sizeCode: f.sizeCode, ...(f.sizeCode === 'custom' ? { width: Number(f.width), height: Number(f.height) } : {}),
      startsAt: f.startsAt, endsAt: f.endsAt, pricingUnit: f.pricingUnit, partialPolicy: f.partialPolicy,
      ...(f.unitPrice ? { unitPrice: normalizeMoney(f.unitPrice) } : {}), discount: normalizeMoney(f.discount || '0'), charges: normalizeMoney(f.charges || '0'), notes: f.notes.trim() || null,
    };
    setPending(true);
    try {
      if (initial) { await api(`/admin/ads/${initial.id}`, { method: 'PATCH', body }); toast.success('تم حفظ الإعلان'); onSaved(initial.id); }
      else { const r = await api<{ id: string }>('/admin/ads', { body }); toast.success('تم إنشاء الإعلان كمسودة'); onSaved(r.id); }
    } catch (er) { if (er instanceof ApiError) setErrs(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setPending(false); }
  };

  return (
    <div className="space-y-4">
      <Card title="بيانات الحملة">
        <div className="space-y-4">
          <Select label="المعلن" value={f.advertiserId} onChange={(e) => set('advertiserId', e.target.value)} error={errs.advertiserId} placeholder="— اختر المعلن —" options={advertisers.map((a) => ({ value: a.id, label: a.name }))} required />
          <Input label="عنوان الحملة" value={f.title} onChange={(e) => set('title', e.target.value)} error={errs.title} required maxLength={200} />
          <TextArea label="الوصف" value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} />
          <Input label="رابط الوجهة (اختياري)" dir="ltr" className="text-right" placeholder="https://" value={f.destinationUrl} onChange={(e) => set('destinationUrl', e.target.value)} error={errs.destinationUrl} />
        </div>
      </Card>
      <Card title="الموضع والمقاس">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="موضع الظهور" value={f.placement} onChange={(e) => set('placement', e.target.value)} options={config.placements.filter((p) => p.isActive).map((p) => ({ value: p.code, label: p.labelAr }))} />
          <Select label="المقاس" value={f.sizeCode} onChange={(e) => set('sizeCode', e.target.value)} options={[...config.sizes.filter((s) => s.isActive).map((s) => ({ value: s.code, label: `${s.labelAr} (${s.width}×${s.height})` })), { value: 'custom', label: 'مقاس مخصص' }]} />
          {f.sizeCode === 'custom' && <>
            <Input label="العرض (بكسل)" type="number" min={50} max={4000} value={f.width} onChange={(e) => set('width', e.target.value)} error={errs.width} />
            <Input label="الارتفاع (بكسل)" type="number" min={50} max={4000} value={f.height} onChange={(e) => set('height', e.target.value)} />
          </>}
        </div>
      </Card>
      <Card title="فترة الإعلان والتسعير">
        <div className="space-y-4">
          <DateTimeInput label="من (التاريخ والوقت)" value={f.startsAt} onChange={(v) => set('startsAt', v)} error={errs.startsAt} required />
          <DateTimeInput label="إلى (التاريخ والوقت)" value={f.endsAt} onChange={(v) => set('endsAt', v)} error={errs.endsAt} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="وحدة التسعير" value={f.pricingUnit} onChange={(e) => set('pricingUnit', e.target.value)} options={Object.entries(PRICING_UNITS).map(([value, label]) => ({ value, label }))} />
            <Select label="الوحدة الجزئية" value={f.partialPolicy} onChange={(e) => set('partialPolicy', e.target.value)} options={Object.entries(PARTIAL_POLICIES).map(([value, label]) => ({ value, label }))} />
            <MoneyInput label="سعر الوحدة" value={f.unitPrice} onChange={(v) => set('unitPrice', v)} error={errs.unitPrice} hint={rate ? `فارغ = سعر البطاقة (${rate.unitPrice})` : 'لا توجد بطاقة سعر لهذا الاختيار؛ أدخل السعر'} />
            <MoneyInput label="الخصم" value={f.discount} onChange={(v) => set('discount', v)} error={errs.discount} />
            <MoneyInput label="رسوم إضافية" value={f.charges} onChange={(v) => set('charges', v)} error={errs.charges} />
          </div>
          <TextArea label="ملاحظات" value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} />
        </div>
      </Card>
      <QuotePanel quote={quote} err={err} busy={busy} unit={f.pricingUnit} />
      <Button size="lg" block loading={pending} onClick={save}>{initial ? 'حفظ التعديلات' : 'حفظ كمسودة'}</Button>
    </div>
  );
}
