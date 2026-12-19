'use client';
import { useEffect, useState } from 'react';
import { KeyRound, UserPlus, Users } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, ApiError, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { DataList } from '@/components/ui/DataList';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { CopyButton } from '@/components/ui/CopyButton';
import { useToast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format';
import { normalizeDigits } from '@/lib/money';
import { CodeDelivery, PURPOSE_AR, type CodePurpose } from '@/components/admin/CodeDelivery';

type U = { id: string; fullName: string; phone: string; email: string | null; status: string; isSuperAdmin: boolean; phoneVerified: boolean; createdAt: string; memberships: number };

/** Screen 11: user management. */
export default function UsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 350); return () => clearTimeout(t); }, [search]);
  const { data, error, loading, reload } = useApi<{ users: U[] }>(`/admin/users${q ? `?search=${encodeURIComponent(q)}` : ''}`);
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState<{ name: string; phone: string; code: string; purpose: CodePurpose } | null>(null);
  const [f, setF] = useState({ fullName: '', phone: '', email: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [temp, setTemp] = useState<{ password: string; notice: string; name: string } | null>(null);

  const create = async () => {
    const e: Record<string, string> = {};
    if (f.fullName.trim().length < 3) e.fullName = 'الاسم مطلوب';
    const phone = normalizeDigits(f.phone).replace(/[\s-]/g, '');
    if (!/^\+?[0-9]{8,15}$/.test(phone)) e.phone = 'رقم الهاتف غير صالح';
    setErrs(e);
    if (Object.keys(e).length) return;
    setPending(true);
    try {
      const r = await api<{ id: string; temporaryPassword: string; notice: string }>('/admin/users', { body: { fullName: f.fullName.trim(), phone, email: f.email.trim() || undefined } });
      setOpen(false); setTemp({ password: r.temporaryPassword, notice: r.notice, name: f.fullName.trim() }); setF({ fullName: '', phone: '', email: '' }); await reload();
    } catch (er) { if (er instanceof ApiError) setErrs(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setPending(false); }
  };

  const setStatus = (u: U, status: 'active' | 'suspended') => confirm.ask({
    title: status === 'suspended' ? `إيقاف حساب ${u.fullName}` : `تفعيل حساب ${u.fullName}`, tone: status === 'suspended' ? 'danger' : 'primary', confirmLabel: status === 'suspended' ? 'إيقاف الحساب' : 'تفعيل الحساب',
    description: status === 'suspended' ? 'سيتم إنهاء جميع جلسات المستخدم ومنعه من الدخول.' : undefined, reason: { label: 'السبب', required: status === 'suspended', minLength: 3 },
  }, async (reason) => {
    try { await api(`/admin/users/${u.id}/status`, { body: { status, reason: reason || undefined } }); toast.success('تم التحديث'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });
  const issueCode = async (u: U, purpose: CodePurpose) => {
    try { const r = await api<{ code: string; phone: string }>(`/admin/users/${u.id}/verification-code`, { body: { purpose } }); setIssued({ name: u.fullName, phone: r.phone, code: r.code, purpose }); }
    catch (er) { toast.error(errorMessage(er)); }
  };
  const verifyPhone = (u: U) => confirm.ask({ title: `تفعيل حساب ${u.fullName}`, confirmLabel: 'تفعيل الحساب', description: 'سيُعتبر رقم الهاتف مؤكَّداً دون رمز. تأكد من هوية صاحب الحساب أولاً.' }, async () => {
    try { await api(`/admin/users/${u.id}/verify-phone`, { body: {} }); toast.success('تم تفعيل الحساب'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });
  const setSuper = (u: U, grant: boolean) => confirm.ask({
    title: grant ? `منح صلاحية مدير المنصة لـ ${u.fullName}` : `سحب صلاحية مدير المنصة من ${u.fullName}`, tone: 'warning', confirmLabel: grant ? 'منح الصلاحية' : 'سحب الصلاحية',
    description: grant ? 'سيتمكن من إدارة جميع الجمعيات والمستخدمين والإعلانات.' : undefined, typeToConfirm: grant ? 'منح' : undefined,
  }, async () => {
    try { await api(`/admin/users/${u.id}/super-admin`, { body: { grant } }); toast.success('تم التحديث'); await reload(); }
    catch (er) { toast.error(errorMessage(er)); throw er; }
  });

  return (
    <div>
      <PageHeader title="المستخدمون" subtitle="البحث وإدارة الحسابات" actions={<Button size="sm" icon={<UserPlus className="h-4 w-4" />} onClick={() => setOpen(true)}>مستخدم جديد</Button>} />
      <Input label="بحث" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="الاسم أو رقم الهاتف" wrapperClassName="mb-4" />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataList caption="المستخدمون" rows={data?.users ?? []} rowKey={(u) => u.id} empty={<EmptyState icon={<Users className="h-6 w-6" />} title="لا يوجد مستخدمون مطابقون" />}
          columns={[
            { key: 'name', header: 'الاسم', primary: true, render: (u) => <span className="flex flex-wrap items-center gap-1.5">{u.fullName}{u.isSuperAdmin && <Badge tone="brand">مدير المنصة</Badge>}</span> },
            { key: 'phone', header: 'الهاتف', render: (u) => <span dir="ltr">{u.phone}</span> },
            { key: 'status', header: 'الحالة', render: (u) => <StatusBadge kind="user" status={u.status} /> },
            { key: 'verified', header: 'التحقق', render: (u) => (u.phoneVerified ? 'مؤكد' : 'غير مؤكد') },
            { key: 'm', header: 'العضويات', render: (u) => u.memberships },
            { key: 'created', header: 'التسجيل', hideOnMobile: true, render: (u) => fmtDate(u.createdAt) },
          ]}
          actions={(u) => u.id === me?.id ? <span className="text-xs text-slate-500">حسابك</span> : (<>
            {u.status === 'active' ? <Button size="sm" variant="outline" className="text-rose-700" onClick={() => setStatus(u, 'suspended')}>إيقاف</Button> : <Button size="sm" variant="secondary" onClick={() => setStatus(u, 'active')}>تفعيل</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSuper(u, !u.isSuperAdmin)}>{u.isSuperAdmin ? 'سحب صلاحية المنصة' : 'منح صلاحية المنصة'}</Button>
            {!u.phoneVerified && u.status === 'active' && <Button size="sm" variant="ghost" onClick={() => verifyPhone(u)}>تفعيل الحساب</Button>}
            {u.status === 'active' && <Button size="sm" variant="ghost" onClick={() => issueCode(u, 'reset_password')}>رمز استعادة كلمة المرور</Button>}
          </>)} />
      )}
      <BottomSheet open={!!issued} onClose={() => setIssued(null)} title={issued ? `${PURPOSE_AR[issued.purpose]} — ${issued.name}` : ''}
        footer={<Button size="lg" variant="ghost" onClick={() => setIssued(null)}>إغلاق</Button>}>
        {issued && <div className="space-y-3"><p className="text-sm text-slate-600 dark:text-slate-300">الرمز صالح لمدة 60 دقيقة. أرسله إلى رقم صاحب الحساب المسجّل فقط.</p><CodeDelivery code={issued.code} phone={issued.phone} purpose={issued.purpose} /></div>}
      </BottomSheet>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="إنشاء مستخدم"
        footer={<><Button size="lg" loading={pending} onClick={create}>إنشاء الحساب</Button><Button size="lg" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button></>}>
        <div className="space-y-4">
          <Input label="الاسم الكامل" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} error={errs.fullName} required />
          <Input label="رقم الهاتف" type="tel" dir="ltr" className="text-right" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} error={errs.phone} required />
          <Input label="البريد الإلكتروني (اختياري)" type="email" dir="ltr" className="text-right" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
          <Alert tone="info">ستُنشأ كلمة مرور مؤقتة تُعرض مرة واحدة فقط.</Alert>
        </div>
      </BottomSheet>
      <BottomSheet open={!!temp} onClose={() => setTemp(null)} title="كلمة المرور المؤقتة" footer={<Button size="lg" onClick={() => setTemp(null)}>تم، نسختها</Button>}>
        {temp && (
          <div className="space-y-4">
            <p>تم إنشاء حساب <b>{temp.name}</b>.</p>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-100 p-4 dark:bg-slate-800">
              <span className="flex items-center gap-2 font-mono text-lg font-bold" dir="ltr" data-testid="temp-password"><KeyRound className="h-5 w-5" aria-hidden />{temp.password}</span>
              <CopyButton text={temp.password} />
            </div>
            <Alert tone="warning">{temp.notice}</Alert>
          </div>
        )}
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
