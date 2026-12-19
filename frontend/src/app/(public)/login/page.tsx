'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { homeFor, nextParam, useNextHref } from '@/lib/nav';
import { normalizeDigits } from '@/lib/money';
import type { User } from '@/lib/types';
import { AuthCard } from '../AuthCard';

export default function LoginPage() {
  const registerHref = useNextHref('/register');
  const router = useRouter();
  const { user, loading, setUser } = useAuth();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  useEffect(() => { if (!loading && user) router.replace(nextParam(homeFor(user))); }, [loading, user, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null); setFields({});
    if (!phone.trim() || !password) { setError('يرجى إدخال رقم الهاتف وكلمة المرور'); return; }
    setPending(true);
    try {
      const r = await api<{ user: User }>('/auth/login', { body: { phone: normalizeDigits(phone), password } });
      setUser(r.user);
      router.replace(nextParam(homeFor(r.user)));
    } catch (err) {
      if (err instanceof ApiError) setFields(err.fieldErrors());
      setError(errorMessage(err));
    } finally { setPending(false); }
  };

  return (
    <AuthCard title="تسجيل الدخول" subtitle="أدخل رقم هاتفك المسجل وكلمة المرور."
      footer={<>ليس لديك حساب؟ <Link href={registerHref} className="font-bold text-brand-700 underline-offset-4 hover:underline dark:text-brand-300">أنشئ حساباً</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label="رقم الهاتف" name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className="text-right" placeholder="09XXXXXXXX"
          value={phone} onChange={(e) => setPhone(e.target.value)} error={fields.phone} required />
        <Input label="كلمة المرور" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} required />
        <div className="flex justify-start">
          <Link href="/forgot" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">نسيت كلمة المرور؟</Link>
        </div>
        <Button type="submit" size="lg" block loading={pending}>دخول</Button>
      </form>
    </AuthCard>
  );
}
