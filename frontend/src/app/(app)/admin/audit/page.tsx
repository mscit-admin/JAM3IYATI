'use client';
import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { PageHeader } from '@/components/ui/PageHeader';
import { Input, Select } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/format';
import { auditLabel } from '@/lib/labels';

type Entry = { id: number; at: string; actor: string | null; action: string; entityType: string; entityId: string | null; association: string | null; ip: string | null; data: unknown };
const PREFIXES = [
  { value: '', label: 'كل الإجراءات' }, { value: 'auth.', label: 'الدخول' }, { value: 'user.', label: 'المستخدمون' }, { value: 'association.', label: 'الجمعيات' },
  { value: 'application.', label: 'طلبات الانضمام' }, { value: 'payment.', label: 'الدفعات' }, { value: 'draw.', label: 'القرعة' }, { value: 'swap.', label: 'التبديل' },
  { value: 'voting.', label: 'التصويت' }, { value: 'payout.', label: 'الصرف' }, { value: 'ad.', label: 'الإعلانات' }, { value: 'report.', label: 'التقارير' },
];

/** Screen 22: audit records with filters and "load more" (keyset pagination by id). */
export default function AuditPage() {
  const toast = useToast();
  const assocs = useApi<{ associations: { id: string; name: string }[] }>('/admin/associations');
  const [action, setAction] = useState('');
  const [custom, setCustom] = useState('');
  const [assoc, setAssoc] = useState('');
  const [items, setItems] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { const a = new URLSearchParams(window.location.search).get('associationId'); if (a) setAssoc(a); }, []);
  const q = (before?: number) => {
    const p = new URLSearchParams();
    const act = custom.trim() || action;
    if (act) p.set('action', act);
    if (assoc) p.set('associationId', assoc);
    if (before) p.set('beforeId', String(before));
    return `/admin/audit?${p}`;
  };
  useEffect(() => {
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      api<{ entries: Entry[] }>(q()).then((r) => { if (alive) { setItems(r.entries); setError(null); } }).catch((e) => alive && setError(e)).finally(() => alive && setLoading(false));
    }, 300);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, custom, assoc]);

  return (
    <div>
      <PageHeader title="سجل التدقيق" subtitle="سجل غير قابل للتعديل لجميع العمليات الحساسة" back="/admin/more" />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Select label="نوع الإجراء" value={action} onChange={(e) => setAction(e.target.value)} options={PREFIXES} />
        <Input label="أو رمز إجراء محدد" dir="ltr" className="text-right" placeholder="payment.approve" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <Select label="الجمعية" value={assoc} onChange={(e) => setAssoc(e.target.value)} placeholder="كل الجمعيات" options={(assocs.data?.associations ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      </div>
      {loading ? <PageSkeleton cards={5} /> : error ? <ErrorState error={error} /> : items.length === 0 ? <EmptyState icon={<History className="h-6 w-6" />} title="لا توجد سجلات مطابقة" /> : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {items.map((e) => (
            <li key={e.id} className="px-4 py-3">
              <button type="button" className="w-full text-start" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-bold">{auditLabel(e.action)} <span className="font-mono text-xs font-normal text-slate-500" dir="ltr">{e.action}</span></span>
                  <span className="text-xs text-slate-500">{fmtDateTime(e.at)}</span>
                </div>
                <div className="text-sm text-slate-600 dark:text-slate-300">{e.actor ?? 'النظام'}{e.association ? ` · ${e.association}` : ''} · {e.entityType}{e.ip ? <> · <span dir="ltr">{e.ip}</span></> : null}</div>
              </button>
              {open === e.id && e.data != null && <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800" dir="ltr">{JSON.stringify(e.data, null, 2)}</pre>}
            </li>
          ))}
        </ul>
      )}
      {!loading && items.length > 0 && items.length % 100 === 0 && (
        <Button variant="outline" block className="mt-4" loading={more} onClick={async () => {
          setMore(true);
          try { const r = await api<{ entries: Entry[] }>(q(items[items.length - 1].id)); setItems((l) => [...l, ...r.entries]); if (!r.entries.length) toast.show('لا توجد سجلات أقدم'); }
          catch (e) { toast.error(errorMessage(e)); } finally { setMore(false); }
        }}>تحميل المزيد</Button>
      )}
    </div>
  );
}
