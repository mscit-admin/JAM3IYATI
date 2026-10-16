'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Plus, Vote as VoteIcon } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Vote } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, TextArea } from '@/components/ui/Field';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/format';

/** Screen 33: voting management (general proposals, close, results). */
export default function AdminVotesPage() {
  const { id, dash } = useAssociation();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ votes: Vote[] }>(`/associations/${id}/votes`);
  const p = dash?.association.votingPolicy;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [hours, setHours] = useState(String(p?.durationHours ?? 72));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const create = async () => {
    const e: Record<string, string> = {};
    if (title.trim().length < 3) e.title = 'العنوان قصير جداً';
    const h = Number(hours);
    if (!(h >= 1 && h <= 720)) e.durationHours = 'المدة بين 1 و720 ساعة';
    setErrs(e);
    if (Object.keys(e).length) return;
    setPending(true);
    try { await api(`/associations/${id}/votes`, { body: { title: title.trim(), description: desc.trim() || undefined, durationHours: h } }); toast.success('تم فتح التصويت وإشعار الأعضاء'); setOpen(false); setTitle(''); setDesc(''); await reload(); }
    catch (er) { if (er instanceof ApiError) setErrs(er.fieldErrors()); toast.error(errorMessage(er)); } finally { setPending(false); }
  };
  const close = (v: Vote) => confirm.ask({ title: `إغلاق "${v.title}"`, tone: 'warning', confirmLabel: 'إغلاق واحتساب النتيجة', description: `صوّت ${v.votesCast} من ${v.eligibleCount}. ستُحتسب النتيجة حسب النصاب ونسبة الموافقة.` }, async () => {
    try { await api(`/associations/${id}/votes/${v.id}/close`, { method: 'POST' }); toast.success('تم إغلاق التصويت'); await reload(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div>
      <PageHeader title="إدارة التصويت" subtitle={p ? `النصاب ${p.quorumPct}% · الموافقة ${p.approvalPct}% · المدة الافتراضية ${p.durationHours} ساعة` : undefined} back={`/associations/${id}/more`}
        actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>مقترح جديد</Button>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data!.votes.length === 0 ? (
        <EmptyState icon={<VoteIcon className="h-6 w-6" />} title="لا توجد عمليات تصويت" />
      ) : (
        <ul className="space-y-2.5">
          {data!.votes.map((v) => (
            <li key={v.id}>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/associations/${id}/votes/${v.id}`} className="font-bold text-brand-800 hover:underline dark:text-brand-200">{v.title}</Link>
                  {v.status === 'open' ? <StatusBadge kind="vote" status="open" /> : <StatusBadge kind="voteResult" status={v.result} />}
                </div>
                <p className="mt-1 text-sm text-slate-500">صوّت {v.votesCast} من {v.eligibleCount} · {v.status === 'open' ? `ينتهي ${fmtDateTime(v.closesAt)}` : 'مغلق'}</p>
                {v.tally && <p className="mt-1 text-sm">موافق {v.tally.approve} · رافض {v.tally.reject} · ممتنع {v.tally.abstain}</p>}
                {v.status === 'open' && <Button size="sm" variant="outline" className="mt-3" onClick={() => close(v)}>إغلاق التصويت الآن</Button>}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <BottomSheet open={open} onClose={() => setOpen(false)} title="مقترح عام للتصويت"
        footer={<><Button size="lg" loading={pending} onClick={create}>فتح التصويت</Button><Button size="lg" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button></>}>
        <div className="space-y-4">
          <Input label="عنوان المقترح" value={title} onChange={(e) => setTitle(e.target.value)} error={errs.title} maxLength={200} placeholder="مثال: تغيير موعد الاستحقاق إلى يوم 10 من كل شهر" required />
          <TextArea label="التفاصيل" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={3000} rows={4} />
          <Input label="مدة التصويت (ساعة)" type="number" inputMode="numeric" min={1} max={720} value={hours} onChange={(e) => setHours(e.target.value)} error={errs.durationHours} />
        </div>
      </BottomSheet>
      {confirm.dialog}
    </div>
  );
}
