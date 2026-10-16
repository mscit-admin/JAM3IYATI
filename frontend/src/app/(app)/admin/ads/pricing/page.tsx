'use client';
import { useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import type { AdsConfig } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select, Switch } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { PRICING_UNITS } from '@/lib/labels';
import { formatMoney, isValidMoney, normalizeMoney } from '@/lib/money';

type Rate = { placement: string; sizeCode: string; pricingUnit: string; unitPrice: string; isActive: boolean };

/** Screen 18: advertising pricing (rate cards). */
export default function PricingPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<AdsConfig>('/admin/ads/config');
  const [edit, setEdit] = useState<Rate | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [pending, setPending] = useState(false);
  const pl = (c: string) => data?.placements.find((p) => p.code === c)?.labelAr ?? c;
  const sz = (c: string) => { const s = data?.sizes.find((x) => x.code === c); return s ? `${s.labelAr} ${s.width}×${s.height}` : c; };
  const save = async () => {
    if (!edit || !isValidMoney(edit.unitPrice)) { toast.error('أدخل سعراً صحيحاً'); return; }
    setPending(true);
    try { await api('/admin/ads/rate-cards', { method: 'PUT', body: { ...edit, unitPrice: normalizeMoney(edit.unitPrice) } }); toast.success('تم حفظ السعر'); setEdit(null); await reload(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
  };
  return (
    <div>
      <PageHeader title="أسعار الإعلانات" subtitle="بطاقات الأسعار حسب الموضع والمقاس والوحدة" back="/admin/more"
        actions={data && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setIsNew(true); setEdit({ placement: data.placements[0]?.code ?? '', sizeCode: data.sizes[0]?.code ?? '', pricingUnit: 'day', unitPrice: '', isActive: true }); }}>سعر جديد</Button>} />
      <Alert tone="info" className="mb-4">تغيير الأسعار لا يؤثر على العقود المعتمدة؛ أسعارها مجمدة في نسخ العقد.</Alert>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="بطاقات الأسعار" rows={data?.rateCards ?? []} rowKey={(r) => r.id} empty={<EmptyState icon={<Tag className="h-6 w-6" />} title="لا توجد أسعار" />}
          columns={[
            { key: 'p', header: 'الموضع', primary: true, render: (r) => pl(r.placement) },
            { key: 's', header: 'المقاس', render: (r) => sz(r.sizeCode) },
            { key: 'u', header: 'الوحدة', render: (r) => PRICING_UNITS[r.pricingUnit] },
            { key: 'v', header: 'السعر', render: (r) => <b dir="ltr">{formatMoney(r.unitPrice)}</b> },
            { key: 'a', header: 'الحالة', render: (r) => <Badge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'مفعّل' : 'معطّل'}</Badge> },
          ]}
          actions={(r) => <Button size="sm" variant="outline" onClick={() => { setIsNew(false); setEdit({ placement: r.placement, sizeCode: r.sizeCode, pricingUnit: r.pricingUnit, unitPrice: normalizeMoney(r.unitPrice), isActive: r.isActive }); }}>تعديل</Button>} />
      )}
      <BottomSheet open={!!edit} onClose={() => setEdit(null)} title={isNew ? 'سعر جديد' : 'تعديل السعر'}
        footer={<><Button size="lg" loading={pending} onClick={save}>حفظ</Button><Button size="lg" variant="ghost" onClick={() => setEdit(null)}>إلغاء</Button></>}>
        {edit && data && (
          <div className="space-y-4">
            <Select label="الموضع" value={edit.placement} disabled={!isNew} onChange={(e) => setEdit({ ...edit, placement: e.target.value })} options={data.placements.map((p) => ({ value: p.code, label: p.labelAr }))} />
            <Select label="المقاس" value={edit.sizeCode} disabled={!isNew} onChange={(e) => setEdit({ ...edit, sizeCode: e.target.value })} options={data.sizes.map((s) => ({ value: s.code, label: `${s.labelAr} (${s.width}×${s.height})` }))} />
            <Select label="الوحدة" value={edit.pricingUnit} disabled={!isNew} onChange={(e) => setEdit({ ...edit, pricingUnit: e.target.value })} options={Object.entries(PRICING_UNITS).map(([value, label]) => ({ value, label }))} />
            <MoneyInput label="سعر الوحدة" value={edit.unitPrice} onChange={(v) => setEdit({ ...edit, unitPrice: v })} />
            <Switch label="مفعّل" checked={edit.isActive} onChange={(b) => setEdit({ ...edit, isActive: b })} />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
