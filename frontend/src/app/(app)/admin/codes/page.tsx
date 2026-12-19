'use client';
import { useEffect } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { fmtRelative, fmtTime } from '@/lib/format';
import { CodeDelivery, PURPOSE_AR, type CodePurpose } from '@/components/admin/CodeDelivery';

type Code = { id: string; purpose: CodePurpose; code: string | null; expiresAt: string; createdAt: string; attempts: number; user: { id: string; fullName: string; phone: string; phoneVerified: boolean } };

/** Platform admin: valid verification / password-reset codes waiting to be handed to users (no SMS provider). */
export default function AdminCodesPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ codes: Code[] }>('/admin/verification-codes');
  useEffect(() => { const t = setInterval(() => { void reload(); }, 20_000); return () => clearInterval(t); }, [reload]);

  const verify = (c: Code) => confirm.ask({ title: `تفعيل حساب ${c.user.fullName}`, confirmLabel: 'تفعيل الحساب',
    description: 'سيُعتبر رقم الهاتف مؤكَّداً دون إدخال الرمز. تأكد من هوية صاحب الحساب أولاً.' }, async () => {
    try { await api(`/admin/users/${c.user.id}/verify-phone`, { body: {} }); toast.success('تم تفعيل الحساب'); await reload(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div className="space-y-4">
      <PageHeader title="رموز التفعيل" subtitle="الرموز الصالحة بانتظار التسليم للمستخدمين" back="/admin/more" />
      <Alert tone="warning" icon={<ShieldCheck className="h-5 w-5" />}>
        لا يوجد مزود رسائل SMS مربوط، لذلك تظهر الرموز هنا. سلّم الرمز لصاحب الحساب فقط بعد التأكد من هويته، ويفضّل إرساله إلى رقمه المسجّل عبر واتساب. كل عرض وإجراء هنا مسجّل في سجل التدقيق.
      </Alert>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : !data!.codes.length ? (
        <EmptyState icon={<KeyRound className="h-6 w-6" />} title="لا توجد رموز بانتظار التسليم" description="تظهر هنا رموز تفعيل الحسابات واستعادة كلمات المرور خلال مدة صلاحيتها. تتحدّث الصفحة تلقائياً." />
      ) : (
        <ul className="space-y-3" data-testid="codes-list">
          {data!.codes.map((c) => (
            <li key={c.id}>
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-extrabold">{c.user.fullName}</h3>
                  <span dir="ltr" className="text-sm text-slate-500">{c.user.phone}</span>
                  <Badge tone={c.purpose === 'verify_phone' ? 'brand' : 'warning'}>{PURPOSE_AR[c.purpose]}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">أُنشئ {fmtRelative(c.createdAt)} · صالح حتى {fmtTime(c.expiresAt)}{c.attempts ? ` · محاولات خاطئة: ${c.attempts}` : ''}</p>
                <div className="mt-3">{c.code ? <CodeDelivery code={c.code} phone={c.user.phone} purpose={c.purpose} /> : <span className="text-sm text-slate-500">الرمز غير متاح</span>}</div>
                {c.purpose === 'verify_phone' && !c.user.phoneVerified && (
                  <Button size="sm" variant="ghost" className="mt-2" onClick={() => verify(c)}>تفعيل الحساب يدوياً بدون رمز</Button>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {confirm.dialog}
    </div>
  );
}
