'use client';
import { useEffect, useState } from 'react';
import { Database, Server } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, KeyValue } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, Switch, TextArea } from '@/components/ui/Field';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { fmtBytes, fmtDateTime } from '@/lib/format';

type Settings = { platformName?: string; supportPhone?: string; defaultCurrency?: string; adsEnabled?: boolean; maintenanceMessage?: string | null; minPasswordLength?: number; usersCanCreateAssociations?: boolean; maxAssociationsPerUser?: number };
type System = { databaseBytes: number; serverTime: string; lastMigration: string | null; smsProviderConfigured: boolean; pushConfigured: boolean; liveVideoConfigured: boolean; outbox: { no_provider: number; pending: number }; backups: { strategy: string } };

const On = ({ on }: { on: boolean }) => <Badge tone={on ? 'success' : 'warning'}>{on ? 'مفعّل' : 'غير مُعد'}</Badge>;

/** Screen 12: platform settings + system status. */
export default function SettingsPage() {
  const toast = useToast();
  const s = useApi<{ settings: Settings }>('/admin/settings');
  const sys = useApi<System>('/admin/system');
  const [f, setF] = useState<Settings>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (s.data) setF(s.data.settings); }, [s.data]);

  const save = async () => {
    setSaving(true);
    try {
      await api('/admin/settings', { method: 'PATCH', body: {
        platformName: f.platformName?.trim() || undefined, supportPhone: f.supportPhone?.trim() || undefined, defaultCurrency: f.defaultCurrency || undefined,
        adsEnabled: f.adsEnabled ?? true, maintenanceMessage: f.maintenanceMessage?.trim() ? f.maintenanceMessage.trim() : null,
        minPasswordLength: f.minPasswordLength ? Number(f.minPasswordLength) : undefined,
        usersCanCreateAssociations: f.usersCanCreateAssociations ?? true,
        maxAssociationsPerUser: f.maxAssociationsPerUser ? Number(f.maxAssociationsPerUser) : undefined,
      } });
      toast.success('تم حفظ الإعدادات'); await s.reload();
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="الإعدادات وحالة النظام" back="/admin/more" />
      {s.loading && !s.data ? <PageSkeleton cards={2} /> : s.error ? <ErrorState error={s.error} /> : (
        <Card title="إعدادات المنصة">
          <div className="space-y-4">
            <Input label="اسم المنصة" value={f.platformName ?? ''} onChange={(e) => setF({ ...f, platformName: e.target.value })} placeholder="جمعيتي" />
            <Input label="هاتف الدعم" dir="ltr" className="text-right" value={f.supportPhone ?? ''} onChange={(e) => setF({ ...f, supportPhone: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="العملة الافتراضية" dir="ltr" className="text-right" maxLength={3} value={f.defaultCurrency ?? 'LYD'} onChange={(e) => setF({ ...f, defaultCurrency: e.target.value.toUpperCase() })} />
              <Input label="أقل طول لكلمة المرور" type="number" min={10} max={64} value={f.minPasswordLength ?? 10} onChange={(e) => setF({ ...f, minPasswordLength: Number(e.target.value) })} />
            </div>
            <Switch label="تفعيل الإعلانات" hint="عرض الإعلانات في المواضع المسموحة فقط" checked={f.adsEnabled ?? true} onChange={(b) => setF({ ...f, adsEnabled: b })} />
            <Switch label="السماح للمستخدمين بإنشاء جمعيات" hint="كل مستخدم ينشئ جمعيات ويديرها هو فقط" checked={f.usersCanCreateAssociations ?? true} onChange={(b) => setF({ ...f, usersCanCreateAssociations: b })} />
            <Input label="الحد الأقصى للجمعيات المفتوحة لكل مستخدم" type="number" min={1} max={1000} value={f.maxAssociationsPerUser ?? 10} onChange={(e) => setF({ ...f, maxAssociationsPerUser: Number(e.target.value) })} />
            <TextArea label="رسالة الصيانة (اختياري)" value={f.maintenanceMessage ?? ''} onChange={(e) => setF({ ...f, maintenanceMessage: e.target.value })} maxLength={300} />
            <Button loading={saving} onClick={save}>حفظ الإعدادات</Button>
          </div>
        </Card>
      )}
      {sys.data && (
        <Card title={<span className="flex items-center gap-2"><Server className="h-5 w-5" aria-hidden />حالة النظام</span>}>
          <KeyValue items={[
            { label: 'وقت الخادم', value: fmtDateTime(sys.data.serverTime) },
            { label: 'حجم قاعدة البيانات', value: <span className="inline-flex items-center gap-1"><Database className="h-4 w-4" aria-hidden />{fmtBytes(sys.data.databaseBytes)}</span> },
            { label: 'آخر ترحيل لقاعدة البيانات', value: fmtDateTime(sys.data.lastMigration) },
            { label: 'مزود الرسائل القصيرة', value: <On on={sys.data.smsProviderConfigured} /> },
            { label: 'الإشعارات الفورية (Web Push)', value: <On on={sys.data.pushConfigured} /> },
            { label: 'البث المرئي للقرعة', value: <On on={sys.data.liveVideoConfigured} /> },
            { label: 'رسائل بدون مزود', value: sys.data.outbox.no_provider },
            { label: 'رسائل بانتظار الإرسال', value: sys.data.outbox.pending },
          ]} />
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">النسخ الاحتياطي: {sys.data.backups.strategy}</p>
        </Card>
      )}
    </div>
  );
}
