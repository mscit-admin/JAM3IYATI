'use client';
import { nextParam, withNext } from '@/lib/nav';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { normalizeDigits } from '@/lib/money';
import { AuthCard, DevHint } from '../AuthCard';

export default function VerifyPage() {
  const router = useRouter();
  const toast = useToast();
  const { user, loading, refresh } = useAuth();
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    try { setDevCode(sessionStorage.getItem('j3-dev-verify')); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(withNext('/verify'))}`);
    else if (user.phoneVerified) router.replace(nextParam('/associations'));
  }, [loading, user, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const c = normalizeDigits(code).trim();
    if (!/^\d{6}$/.test(c)) { setError('أدخل الرمز المكون من 6 أرقام'); return; }
    setPending(true); setError(null);
    try {
      await api('/auth/verify', { body: { code: c } });
      try { sessionStorage.removeItem('j3-dev-verify'); } catch { /* ignore */ }
      toast.success('تم تفعيل حسابك بنجاح');
      await refresh();
      router.replace(nextParam('/associations'));
    } catch (err) { setError(errorMessage(err)); } finally { setPending(false); }
  };

  const resend = async () => {
    setResending(true); setError(null);
    try {
      const r = await api<{ devVerificationCode?: string }>('/auth/verify/resend', { method: 'POST' });
      if (r.devVerificationCode) setDevCode(r.devVerificationCode);
      toast.success('تم إرسال رمز جديد');
    } catch (err) { setError(errorMessage(err)); } finally { setResending(false); }
  };

  return (
    <AuthCard title="تفعيل الحساب" subtitle={<>أدخل رمز التفعيل المكون من 6 أرقام المرسل إلى <span dir="ltr" className="font-bold">{user?.phone}</span>.</>}>
      <DevHint label="رمز التفعيل" code={devCode} />
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label="رمز التفعيل" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr"
          className="text-center text-2xl font-extrabold tracking-[0.5em]" value={code} onChange={(e) => setCode(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 6))} required />
        <Button type="submit" size="lg" block loading={pending}>تفعيل</Button>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="ghost" block onClick={resend} loading={resending}>إعادة إرسال الرمز</Button>
          <Button variant="ghost" block onClick={() => router.push(nextParam('/associations'))}>لاحقاً</Button>
        </div>
      </form>
    </AuthCard>
  );
}
