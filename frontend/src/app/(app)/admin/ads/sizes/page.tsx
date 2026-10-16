'use client';
import { useState } from 'react';
import { Plus, Ruler } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { AdsConfig } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, Switch } from '@/components/ui/Field';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';

type Size = AdsConfig['sizes'][number];

/** Screen 17: banner size configuration. */
export default function SizesPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<AdsConfig>('/admin/ads/config');
  const [edit, setEdit] = useState<Size | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const save = async () => {
    if (!edit) return;
    const e: Record<string, string> = {};
    if (!/^[a-z0-9_]{2,30}$/.test(edit.code)) e.code = 'رمز لاتيني صغير (a-z, 0-9, _) من 2 إلى 30 حرفاً';
    if (edit.labelAr.trim().length < 2) e.labelAr = 'الاسم مطلوب';
    if (!(edit.width >= 50 && edit.width <= 4000)) e.width = 'بين 50 و4000';
    if (!(edit.height >= 50 && edit.height <= 4000)) e.height = 'بين 50 و4000';
    setErrs(e);
    if (Object.keys(e).length) return;
    setPending(true);
    try { await api(`/admin/ads/sizes/${edit.code}`, { method: 'PUT', body: { labelAr: edit.labelAr.trim(), width: edit.width, height: edit.height, isActive: edit.isActive } }); toast.success('تم حفظ المقاس'); setEdit(null); await reload(); }
    catch (er) { if (er instanceof ApiError) setErrs(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setPending(false); }
  };
  return (
    <div>
      <PageHeader title="مقاسات البانرات" back="/admin/more" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setIsNew(true); setErrs({}); setEdit({ code: '', labelAr: '', width: 1200, height: 400, isActive: true }); }}>مقاس جديد</Button>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="المقاسات" rows={data?.sizes ?? []} rowKey={(s) => s.code} empty={<EmptyState icon={<Ruler className="h-6 w-6" />} title="لا توجد مقاسات" />}
          columns={[
            { key: 'l', header: 'المقاس', primary: true, render: (s) => s.labelAr },
            { key: 'c', header: 'الرمز', render: (s) => <span className="font-mono" dir="ltr">{s.code}</span> },
            { key: 'd', header: 'الأبعاد', render: (s) => <span dir="ltr">{s.width}×{s.height}</span> },
            { key: 'r', header: 'النسبة', render: (s) => <span className="inline-block rounded border border-slate-400 bg-slate-100 dark:bg-slate-800" style={{ width: 48, height: Math.round((48 * s.height) / s.width) }} aria-hidden /> },
            { key: 'a', header: 'الحالة', render: (s) => <Badge tone={s.isActive ? 'success' : 'neutral'}>{s.isActive ? 'مفعّل' : 'معطّل'}</Badge> },
          ]}
          actions={(s) => <Button size="sm" variant="outline" onClick={() => { setIsNew(false); setErrs({}); setEdit({ ...s }); }}>تعديل</Button>} />
      )}
      <BottomSheet open={!!edit} onClose={() => setEdit(null)} title={isNew ? 'مقاس جديد' : 'تعديل المقاس'}
        footer={<><Button size="lg" loading={pending} onClick={save}>حفظ</Button><Button size="lg" variant="ghost" onClick={() => setEdit(null)}>إلغاء</Button></>}>
        {edit && (
          <div className="space-y-4">
            <Input label="الرمز" dir="ltr" className="text-right" value={edit.code} disabled={!isNew} onChange={(e) => setEdit({ ...edit, code: e.target.value.toLowerCase() })} error={errs.code} />
            <Input label="الاسم بالعربية" value={edit.labelAr} onChange={(e) => setEdit({ ...edit, labelAr: e.target.value })} error={errs.labelAr} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="العرض (بكسل)" type="number" value={edit.width} onChange={(e) => setEdit({ ...edit, width: Number(e.target.value) })} error={errs.width} />
              <Input label="الارتفاع (بكسل)" type="number" value={edit.height} onChange={(e) => setEdit({ ...edit, height: Number(e.target.value) })} error={errs.height} />
            </div>
            <Switch label="مفعّل" checked={edit.isActive} onChange={(b) => setEdit({ ...edit, isActive: b })} />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
