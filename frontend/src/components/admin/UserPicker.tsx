'use client';
import { useEffect, useState } from 'react';
import { Search, Check } from 'lucide-react';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/Field';
import { cn } from '@/components/ui/cn';

export type PickedUser = { id: string; fullName: string; phone: string; status?: string };

/** Searches /api/admin/users (name or phone) and picks one user. */
export function UserPicker({ label, value, onChange, error, me }: { label: string; value: PickedUser | null; onChange: (u: PickedUser | null) => void; error?: string; me?: PickedUser | null }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PickedUser[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      setBusy(true);
      try { const r = await api<{ users: PickedUser[] }>(`/admin/users?search=${encodeURIComponent(q.trim())}`); setResults(r.users.filter((u) => u.status !== 'suspended').slice(0, 8)); }
      catch { setResults([]); } finally { setBusy(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="space-y-2">
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand-300 bg-brand-50 p-3 dark:border-brand-700 dark:bg-brand-900/30">
          <div><div className="text-xs text-slate-500">{label}</div><div className="font-bold">{value.fullName} <span className="text-sm font-normal" dir="ltr">{value.phone}</span></div></div>
          <button type="button" className="min-h-[44px] rounded-xl px-3 text-sm font-bold text-brand-800 hover:bg-white dark:text-brand-200 dark:hover:bg-slate-900" onClick={() => onChange(null)}>تغيير</button>
        </div>
      ) : (
        <>
          {me && (
            <button type="button" onClick={() => onChange(me)} data-testid="pick-me"
              className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-2xl border border-dashed border-brand-300 px-3 text-start text-sm font-bold text-brand-800 hover:bg-brand-50 dark:border-brand-700 dark:text-brand-200 dark:hover:bg-brand-900/30">
              <span>أنا — {me.fullName}</span><span className="text-xs font-normal text-slate-500">تعييني مديراً</span>
            </button>
          )}
          <Input label={label} value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو رقم الهاتف" error={error} hint={busy ? 'جارٍ البحث…' : 'اكتب حرفين على الأقل'} suffix={<Search className="h-4 w-4" />} />
          {results.length > 0 && (
            <ul className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700" role="listbox" aria-label="نتائج البحث">
              {results.map((u) => (
                <li key={u.id}>
                  <button type="button" role="option" aria-selected={false} onClick={() => { onChange(u); setQ(''); }}
                    className={cn('flex min-h-[48px] w-full items-center justify-between gap-2 border-b border-slate-100 px-3 text-start text-sm last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800')}>
                    <span className="font-semibold">{u.fullName}</span><span className="flex items-center gap-2 text-slate-500" dir="ltr">{u.phone}<Check className="h-4 w-4 opacity-0" aria-hidden /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
