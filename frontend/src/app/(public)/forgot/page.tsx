'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { api, ApiError, errorMessage } from '@/lib/api';
import { normalizeDigits } from '@/lib/money';
import { validatePassword } from '@/lib/validation';
import { AuthCard, DevHint } from '../AuthCard';

export default function ForgotPage() {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [dev, setDev] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const request = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const p = normalizeDigits(phone).replace(/[\s-]/g, '');
    if (!/^\+?[0-9]{8,15}$/.test(p)) { setErrors({ phone: 'رقم الهاتف غير صالح' }); return; }
    setErrors({}); setPending(true);
    try {
      const r = await api<{ message: string; devResetCode?: string }>('/auth/password/forgot', { body: { phone: p } });
      setInfo(r.message); setDev(r.devResetCode ?? null); setStep(2);
    } catch (err) { setError(errorMessage(err)); } finally { setPending(false); }
  };

  const reset = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!/^\d{6}$/.test(normalizeDigits(code))) errs.code = 'أدخل الرمز المكون من 6 أرقام';
    const v = validatePassword(pw); if (v) errs.password = v;
    if (pw !== pw2) errs.confirmPassword = 'كلمتا المرور غير متطابقتين';
    setErrors(errs); setError(null);
    if (Object.keys(errs).length) return;
    setPending(true);
    try {
      await api('/auth/password/reset', { body: { phone: normalizeDigits(phone).replace(/[\s-]/g, ''), code: normalizeDigits(code), password: pw, confirmPassword: pw2 } });
      toast.success('تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة');
      router.replace('/login');
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      setError(errorMessage(err));
    } finally { setPending(false); }
  };

  return (
    <AuthCard title="استعادة كلمة المرور" subtitle={step === 1 ? 'أدخل رقم هاتفك وسنرسل لك رمز الاستعادة.' : 'أدخل الرمز المرسل إليك وكلمة المرور الجديدة.'}
      footer={<Link href="/login" className="font-bold text-brand-700 hover:underline dark:text-brand-300">العودة لتسجيل الدخول</Link>}>
      {error && <Alert tone="danger" className="mb-4">{error}</Alert>}
      {step === 1 ? (
        <form onSubmit={request} className="space-y-4" noValidate>
          <Input label="رقم الهاتف" type="tel" inputMode="tel" dir="ltr" className="text-right" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} required />
          <Button type="submit" size="lg" block loading={pending}>إرسال رمز الاستعادة</Button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4" noValidate>
          {info && <Alert tone="info">{info}</Alert>}
          <DevHint label="رمز الاستعادة" code={dev} />
          <Input label="رمز الاستعادة" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} className="text-center text-xl tracking-[0.4em]"
            value={code} onChange={(e) => setCode(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 6))} error={errors.code} required />
          <Input label="كلمة المرور الجديدة" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} error={errors.password} hint="10 أحرف على الأقل وتحتوي على حروف وأرقام" required />
          <Input label="تأكيد كلمة المرور" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} error={errors.confirmPassword} required />
          <Button type="submit" size="lg" block loading={pending}>تعيين كلمة المرور</Button>
          <Button variant="ghost" block onClick={() => setStep(1)}>تغيير رقم الهاتف</Button>
        </form>
      )}
    </AuthCard>
  );
}
