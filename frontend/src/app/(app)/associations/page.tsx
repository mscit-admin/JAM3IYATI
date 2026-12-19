'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, KeyRound, Plus, Users } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import type { MyApplication, MyAssociation } from '@/lib/types';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Card, LinkCard } from '@/components/ui/Card';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { AdSlot } from '@/components/AdSlot';
import { formatMoney } from '@/lib/money';
import { fmtDate } from '@/lib/format';
import { useAuth } from '@/lib/auth';

export default function MyAssociationsPage() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<{ associations: MyAssociation[]; applications: MyApplication[]; canCreateAssociations?: boolean }>('/me/associations');
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState<string>();
  const confirm = useConfirm();

  const join = (e: FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,12}$/.test(c)) { setCodeErr('رمز الدعوة يتكون من 6 إلى 12 حرفاً أو رقماً لاتينياً'); return; }
    router.push(`/join/${c}`);
  };

  const apps = data?.applications ?? [];
  const pendingApps = apps.filter((a) => a.status === 'pending' || a.status === 'rejected');

  return (
    <div>
      <AdSlot placement="home_top" className="mb-5" />
      <PageHeader title={`أهلاً ${user?.fullName.split(' ')[0] ?? ''}`} subtitle="جمعياتك وطلبات الانضمام في مكان واحد"
        actions={data?.canCreateAssociations ? <LinkButton href="/associations/new" size="sm" icon={<Plus className="h-4 w-4" />}>إنشاء جمعية</LinkButton> : undefined} />

      <Card className="mb-5">
        <form onSubmit={join} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Input wrapperClassName="flex-1" label="الانضمام بكود دعوة" placeholder="مثال: HOSP2026" dir="ltr" className="text-right uppercase tracking-widest"
            value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setCodeErr(undefined); }} error={codeErr} autoCapitalize="characters" name="inviteCode" />
          <Button type="submit" icon={<KeyRound className="h-4 w-4" />}>عرض الجمعية</Button>
        </form>
      </Card>

      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          <SectionTitle>جمعياتي</SectionTitle>
          {data!.associations.length === 0 ? (
            <EmptyState icon={<Building2 className="h-6 w-6" />} title="لست عضواً في أي جمعية بعد"
              description="اطلب من مدير الجمعية رمز الدعوة ثم أدخله في الحقل أعلاه لتقديم طلب الانضمام، أو أنشئ جمعيتك الخاصة."
              action={data?.canCreateAssociations ? <LinkButton href="/associations/new" icon={<Plus className="h-4 w-4" />}>إنشاء جمعية</LinkButton> : undefined} />
          ) : (
            <ul className="space-y-3">
              {data!.associations.map((a) => (
                <li key={a.id}>
                  <LinkCard href={`/associations/${a.id}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{a.name}</h3>
                      <StatusBadge kind="association" status={a.status} />
                      {a.myRole === 'admin' && <Badge tone="brand">مدير</Badge>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
                      <span>القسط: <b className="tabular-nums" dir="ltr">{formatMoney(a.contribution)}</b></span>
                      <span className="inline-flex items-center gap-1"><Users className="h-4 w-4" aria-hidden />{a.slotsCount} حصة</span>
                      <span>حصصي: <b>{a.mySlots}</b></span>
                    </div>
                  </LinkCard>
                </li>
              ))}
            </ul>
          )}

          {pendingApps.length > 0 && (
            <>
              <SectionTitle>طلبات الانضمام</SectionTitle>
              <ul className="space-y-3" data-testid="applications">
                {pendingApps.map((ap) => (
                  <li key={ap.id}>
                    <Card>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-bold">{ap.association.name}</h3>
                          <p className="text-xs text-slate-500">قُدّم في {fmtDate(ap.createdAt)}</p>
                        </div>
                        <StatusBadge kind="application" status={ap.status} />
                      </div>
                      {ap.status === 'pending' && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">طلبك قيد مراجعة مدير الجمعية. سيصلك إشعار عند اتخاذ القرار.</p>}
                      {ap.decisionNote && <p className="mt-2 text-sm text-rose-700 dark:text-rose-300">ملاحظة المدير: {ap.decisionNote}</p>}
                      {ap.status === 'pending' && (
                        <Button variant="ghost" size="sm" className="mt-2 text-rose-700" onClick={() => confirm.ask(
                          { title: 'إلغاء طلب الانضمام', description: `هل تريد إلغاء طلب الانضمام إلى "${ap.association.name}"؟`, confirmLabel: 'إلغاء الطلب', tone: 'danger' },
                          async () => {
                            try { await api(`/applications/${ap.id}/cancel`, { method: 'POST' }); toast.success('تم إلغاء الطلب'); await reload(); }
                            catch (e) { toast.error(errorMessage(e)); throw e; }
                          })}>إلغاء الطلب</Button>
                      )}
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {confirm.dialog}
    </div>
  );
}
