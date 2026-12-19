'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useNextHref, withNext } from '@/lib/nav';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { normalizeDigits } from '@/lib/money';
import type { User } from '@/lib/types';
import { AuthCard } from '../AuthCard';
import { validatePassword } from '@/lib/validation';

export default function RegisterPage() {
  const loginHref = useNextHref('/login');
  const router = useRouter();
  const { setUser } = useAuth();
  const [f, setF] = useState({ fullName: '', phone: '', email: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (f.fullName.trim().length < 3) errs.fullName = 'يرجى إدخال الاسم الكامل (3 أحرف على الأقل)';
    const phone = normalizeDigits(f.phone).replace(/[\s-]/g, '');
    if (!/^\+?[0-9]{8,15}$/.test(phone)) errs.phone = 'رقم الهاتف غير صالح';
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) errs.email = 'البريد الإلكتروني غير صالح';
    const pw = validatePassword(f.password);
    if (pw) errs.password = pw;
    if (f.password !== f.confirmPassword) errs.confirmPassword = 'كلمتا المرور غير متطابقتين';
    setErrors(errs); setError(null);
    if (Object.keys(errs).length) return;
    setPending(true);
    try {
      const r = await api<{ user: User; devVerificationCode?: string }>('/auth/register', { body: { ...f, phone, email: f.email.trim() || undefined } });
      if (r.devVerificationCode) { try { sessionStorage.setItem('j3-dev-verify', r.devVerificationCode); } catch { /* ignore */ } }
      setUser(r.user);
      router.replace(withNext('/verify'));
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      setError(errorMessage(err));
    } finally { setPending(false); }
  };

  return (
    <AuthCard title="إنشاء حساب جديد" subtitle="سنرسل رمز تفعيل إلى رقم هاتفك لتأكيد الحساب."
      footer={<>لديك حساب؟ <Link href={loginHref} className="font-bold text-brand-700 hover:underline dark:text-brand-300">سجّل الدخول</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label="الاسم الكامل" name="fullName" autoComplete="name" value={f.fullName} onChange={set('fullName')} error={errors.fullName} required placeholder="مثال: أحمد محمد الفيتوري" />
        <Input label="رقم الهاتف" name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className="text-right" placeholder="09XXXXXXXX" value={f.phone} onChange={set('phone')} error={errors.phone} required />
        <Input label="البريد الإلكتروني (اختياري)" name="email" type="email" autoComplete="email" dir="ltr" className="text-right" value={f.email} onChange={set('email')} error={errors.email} />
        <Input label="كلمة المرور" name="password" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} error={errors.password} required
          hint="10 أحرف على الأقل وتحتوي على حروف وأرقام" />
        <Input label="تأكيد كلمة المرور" name="confirmPassword" type="password" autoComplete="new-password" value={f.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} required />
        <Button type="submit" size="lg" block loading={pending}>إنشاء الحساب</Button>
      </form>
    </AuthCard>
  );
}
