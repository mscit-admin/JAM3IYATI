'use client';
import { useState } from 'react';
import { BellRing, CircleCheck } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import type { Contribution } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, TextArea } from '@/components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';

type Item = Contribution & { adminNote: string | null; member: { id: string; fullName: string; phone: string } };

/** Screen 28: PRIVATE list of outstanding contributions (admin only, never shown to members). */
export default function OutstandingPage() {
  const { id } = useAssociation();
  const toast = useToast();
  const confirm = useConfirm();
  const [round, setRound] = useState('');
  const { data, error, loading, reload } = useApi<{ total: string; items: Item[] }>(`/associations/${id}/outstanding${round ? `?roundNo=${round}` : ''}`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [noteFor, setNoteFor] = useState<Item | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const toggle = (cid: string) => setSelected((s) => { const n = new Set(s); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; });
  const remind = () => confirm.ask({
    title: 'إرسال تذكيرات خاصة', confirmLabel: 'إرسال التذكيرات',
    description: selected.size ? `سيصل لكل عضو من الأعضاء المحددين (${selected.size}) إشعار خاص بمبلغه فقط.` : 'سيصل لكل عضو عليه قسط مستحق خلال 7 أيام أو متأخر إشعار خاص بمبلغه فقط، دون إطلاع أي عضو آخر.',
  }, async () => {
    try { const r = await api<{ sent: number }>(`/associations/${id}/reminders`, { body: selected.size ? { contributionIds: [...selected] } : {} }); toast.success(`تم إرسال ${r.sent} تذكير`); setSelected(new Set()); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });
  const setDisputed = (it: Item, disputed: boolean) => confirm.ask({
    title: disputed ? 'تعليم القسط كمتنازع عليه' : 'إلغاء حالة النزاع', tone: disputed ? 'warning' : 'primary', confirmLabel: disputed ? 'تعليم كنزاع' : 'إلغاء النزاع',
    description: `${it.member.fullName} — الدورة ${it.roundNo}`,
  }, async () => {
    try { await api(`/associations/${id}/contributions/${it.id}`, { method: 'PATCH', body: { disputed } }); toast.success('تم التحديث'); await reload(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div>
      <PageHeader title="الأقساط المتأخرة والمستحقة" subtitle="قائمة خاصة بمدير الجمعية" back={`/associations/${id}/more`} />
      <Alert tone="warning" className="mb-4">هذه البيانات خاصة. لا تشاركها في مجموعات الأعضاء؛ استخدم التذكيرات الفردية.</Alert>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input wrapperClassName="w-40" label="الدورة" inputMode="numeric" placeholder="الكل" value={round} onChange={(e) => setRound(e.target.value.replace(/\D/g, ''))} />
        <Button icon={<BellRing className="h-4 w-4" />} onClick={remind}>{selected.size ? `تذكير المحددين (${selected.size})` : 'تذكير الجميع'}</Button>
      </div>
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        <>
          <div className="mb-3 rounded-2xl bg-rose-50 p-4 dark:bg-rose-950/40"><div className="text-xs text-rose-700 dark:text-rose-300">إجمالي المستحق</div><div className="text-xl font-extrabold tabular-nums" dir="ltr">{formatMoney(data.total)}</div></div>
          {data.items.length === 0 ? <EmptyState icon={<CircleCheck className="h-6 w-6" />} title="لا توجد أقساط مستحقة" description="جميع الأعضاء ملتزمون بالسداد." /> : (
            <ul className="space-y-2.5">
              {data.items.map((it) => (
                <li key={it.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-700" checked={selected.has(it.id)} onChange={() => toggle(it.id)} aria-label={`تحديد ${it.member.fullName}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">{it.member.fullName}</span><StatusBadge kind="contribution" status={it.status} />
                      </div>
                      <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">الدورة {it.roundNo} · الحصة {it.slotNo} · {fmtDate(it.dueDate)} · <a dir="ltr" href={`tel:${it.member.phone}`} className="text-brand-700">{it.member.phone}</a></div>
                      <div className="mt-1 font-extrabold tabular-nums" dir="ltr">{formatMoney(it.amountRemaining)}</div>
                      {it.adminNote && <p className="mt-2 rounded-xl bg-amber-50 p-2 text-sm dark:bg-amber-950/40">ملاحظة: {it.adminNote}</p>}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => { setNote(it.adminNote ?? ''); setNoteFor(it); }}>ملاحظة المدير</Button>
                        {it.status === 'disputed' ? <Button size="sm" variant="ghost" onClick={() => setDisputed(it, false)}>إلغاء النزاع</Button>
                          : <Button size="sm" variant="ghost" className="text-violet-700" onClick={() => setDisputed(it, true)}>تعليم كنزاع</Button>}
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <BottomSheet open={!!noteFor} onClose={() => setNoteFor(null)} title="ملاحظة خاصة"
        footer={<><Button size="lg" loading={saving} onClick={async () => {
          if (!noteFor) return; setSaving(true);
          try { await api(`/associations/${id}/contributions/${noteFor.id}`, { method: 'PATCH', body: { adminNote: note.trim() || null } }); toast.success('تم حفظ الملاحظة'); setNoteFor(null); await reload(); }
          catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
        }}>حفظ</Button><Button size="lg" variant="ghost" onClick={() => setNoteFor(null)}>إلغاء</Button></>}>
        <TextArea label="الملاحظة (لا يراها العضو)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={4} />
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
