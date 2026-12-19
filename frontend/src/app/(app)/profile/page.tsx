'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BellRing, LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, ApiError, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/Sheet';
import { ThemeSelector } from '@/components/shell/ThemeToggle';
import { validatePassword } from '@/lib/validation';

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function PushOptIn() {
  const toast = useToast();
  const [cfg, setCfg] = useState<{ enabled: boolean; publicKey: string | null } | null>(null);
  const [state, setState] = useState<'idle' | 'on' | 'denied' | 'unsupported'>('idle');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    api<{ enabled: boolean; publicKey: string | null }>('/push/config').then(setCfg).catch(() => setCfg({ enabled: false, publicKey: null }));
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) setState('unsupported');
    else if (Notification.permission === 'denied') setState('denied');
  }, []);
  if (!cfg) return null;
  if (!cfg.enabled) return <p className="text-sm text-slate-500">الإشعارات الفورية على الجهاز غير مفعّلة على هذا الخادم. ستصلك الإشعارات داخل التطبيق.</p>;
  if (state === 'unsupported') return <p className="text-sm text-slate-500">متصفحك لا يدعم الإشعارات الفورية. على iPhone أضف التطبيق إلى الشاشة الرئيسية أولاً.</p>;
  if (state === 'denied') return <p className="text-sm text-amber-700">تم رفض إذن الإشعارات من إعدادات المتصفح.</p>;
  return (
    <Button variant="secondary" icon={<BellRing className="h-4 w-4" />} loading={pending} disabled={state === 'on'} onClick={async () => {
      setPending(true);
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { setState('denied'); return; }
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.publicKey!) });
        const j = sub.toJSON();
        await api('/push/subscribe', { body: { endpoint: j.endpoint, keys: j.keys } });
        setState('on'); toast.success('تم تفعيل الإشعارات على هذا الجهاز');
      } catch (e) { toast.error(e instanceof ApiError ? e.message : 'تعذر تفعيل الإشعارات على هذا الجهاز'); } finally { setPending(false); }
    }}>{state === 'on' ? 'الإشعارات مفعّلة' : 'تفعيل الإشعارات على هذا الجهاز'}</Button>
  );
}

export default function ProfilePage() {
  const { user, refresh, logout } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [pErr, setPErr] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ currentPassword: '', password: '', confirmPassword: '' });
  const [pwErr, setPwErr] = useState<Record<string, string>>({});
  const [pwSaving, setPwSaving] = useState(false);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3) { setPErr({ fullName: 'الاسم قصير جداً' }); return; }
    setSaving(true); setPErr({});
    try {
      await api('/auth/profile', { method: 'PATCH', body: { fullName: name.trim(), email: email.trim() ? email.trim() : null } });
      await refresh(); toast.success('تم حفظ بياناتك');
    } catch (err) { if (err instanceof ApiError) setPErr(err.fieldErrors()); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };

  const changePw = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!pw.currentPassword) errs.currentPassword = 'أدخل كلمة المرور الحالية';
    const v = validatePassword(pw.password); if (v) errs.password = v;
    if (pw.password !== pw.confirmPassword) errs.confirmPassword = 'كلمتا المرور غير متطابقتين';
    setPwErr(errs);
    if (Object.keys(errs).length) return;
    setPwSaving(true);
    try {
      await api('/auth/password/change', { body: pw });
      setPw({ currentPassword: '', password: '', confirmPassword: '' });
      toast.success('تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى');
    } catch (err) { if (err instanceof ApiError) setPwErr(err.fieldErrors()); toast.error(errorMessage(err)); } finally { setPwSaving(false); }
  };

  if (!user) return null;
  return (
    <div className="space-y-5">
      <PageHeader title="حسابي" subtitle={<span dir="ltr">{user.phone}</span>} />
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-extrabold">{user.fullName}</span>
          {user.phoneVerified ? <Badge tone="success">الهاتف مؤكد</Badge> : <Badge tone="warning">الهاتف غير مؤكد</Badge>}
          {user.isSuperAdmin && <Badge tone="brand">مدير المنصة</Badge>}
        </div>
        {!user.phoneVerified && <Alert tone="warning" className="mt-3">لم يتم تأكيد رقم هاتفك بعد. <Link href="/verify" className="font-bold underline">تفعيل الآن</Link></Alert>}
        <Link href="/plan" className="mt-3 me-4 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 dark:text-brand-300" data-testid="my-plan-link">باقتي وحدود الحساب</Link>
        {user.isSuperAdmin && <Link href="/admin" className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 dark:text-brand-300"><ShieldCheck className="h-4 w-4" />لوحة إدارة المنصة</Link>}
      </Card>

      <Card title="البيانات الشخصية">
        <form onSubmit={saveProfile} className="space-y-4">
          <Input label="الاسم الكامل" value={name} onChange={(e) => setName(e.target.value)} error={pErr.fullName} required />
          <Input label="البريد الإلكتروني" type="email" dir="ltr" className="text-right" value={email} onChange={(e) => setEmail(e.target.value)} error={pErr.email} />
          <Input label="رقم الهاتف" value={user.phone} dir="ltr" className="text-right" disabled hint="لتغيير رقم الهاتف تواصل مع إدارة المنصة" />
          <Button type="submit" loading={saving}>حفظ التغييرات</Button>
        </form>
      </Card>

      <Card title="المظهر"><ThemeSelector /></Card>

      <Card title="إشعارات الجهاز"><PushOptIn /></Card>

      <Card title="تغيير كلمة المرور">
        <form onSubmit={changePw} className="space-y-4">
          <Input label="كلمة المرور الحالية" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} error={pwErr.currentPassword} />
          <Input label="كلمة المرور الجديدة" type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} error={pwErr.password} hint="10 أحرف على الأقل وتحتوي على حروف وأرقام" />
          <Input label="تأكيد كلمة المرور الجديدة" type="password" autoComplete="new-password" value={pw.confirmPassword} onChange={(e) => setPw({ ...pw, confirmPassword: e.target.value })} error={pwErr.confirmPassword} />
          <Button type="submit" variant="secondary" loading={pwSaving}>تغيير كلمة المرور</Button>
        </form>
      </Card>

      <Card title="الجلسات">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="outline" icon={<LogOut className="h-4 w-4" />} onClick={async () => { await logout(); router.replace('/login'); }}>تسجيل الخروج</Button>
          <Button variant="danger" icon={<MonitorSmartphone className="h-4 w-4" />} onClick={() => confirm.ask(
            { title: 'تسجيل الخروج من جميع الأجهزة', description: 'سيتم إنهاء جميع جلساتك على كل الأجهزة بما فيها هذا الجهاز.', confirmLabel: 'خروج من الكل', tone: 'danger' },
            async () => { await logout(true); router.replace('/login'); })}>الخروج من جميع الأجهزة</Button>
        </div>
      </Card>
      {confirm.dialog}
    </div>
  );
}
