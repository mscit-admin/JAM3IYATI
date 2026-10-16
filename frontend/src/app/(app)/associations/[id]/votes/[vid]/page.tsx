'use client';
import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { Check, Minus, X } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { Swap, Vote } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, ProgressBar } from '@/components/ui/Card';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { Countdown } from '@/components/ui/Countdown';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { SwapCard } from '@/components/SwapCard';
import { fmtDateTime } from '@/lib/format';
import { VOTE_CHOICES } from '@/lib/labels';

export default function VoteDetailPage() {
  const { id, isAdmin } = useAssociation();
  const { vid } = useParams<{ vid: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<{ vote: Vote; swap: Swap | null }>(`/associations/${id}/votes/${vid}`);
  useEffect(() => {
    const s = getSocket();
    const on = (p: { votingId: string }) => { if (p?.votingId === vid) void reload(); };
    s.on('voting:updated', on);
    return () => { s.off('voting:updated', on); };
  }, [vid, reload]);

  if (loading && !data) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const v = data.vote;
  const isOpen = v.status === 'open' && Date.parse(v.closesAt) > Date.now();
  const quorumNeeded = Math.ceil((v.quorumPct * v.eligibleCount) / 100);

  const cast = (choice: 'approve' | 'reject' | 'abstain') => confirm.ask({
    title: `تأكيد التصويت: ${VOTE_CHOICES[choice]}`, tone: choice === 'reject' ? 'danger' : 'primary', confirmLabel: `تأكيد: ${VOTE_CHOICES[choice]}`,
    description: 'لا يمكن تغيير صوتك بعد الإرسال. صوتك يُسجّل باسمك ولا يمكن التصويت نيابةً عن أحد.',
  }, async () => {
    try {
      const r = await api<{ closed: boolean; result: string | null }>(`/associations/${id}/votes/${vid}/ballot`, { body: { choice } });
      toast.success(r.closed ? 'تم تسجيل صوتك واكتمل التصويت' : 'تم تسجيل صوتك'); await reload();
    } catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  const close = () => confirm.ask({ title: 'إغلاق التصويت الآن', tone: 'warning', confirmLabel: 'إغلاق واحتساب النتيجة', description: 'سيتم احتساب النتيجة بالأصوات الحالية وتطبيقها (مثل تطبيق التبديل عند الموافقة).' }, async () => {
    try { await api(`/associations/${id}/votes/${vid}/close`, { method: 'POST' }); toast.success('تم إغلاق التصويت'); await reload(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  const t = v.tally;
  return (
    <div className="space-y-4">
      <PageHeader title={v.title} subtitle={<span className="inline-flex flex-wrap items-center gap-2">{v.subjectType === 'swap' ? 'تبديل أدوار' : 'مقترح عام'} {isOpen ? <StatusBadge kind="vote" status="open" /> : <StatusBadge kind="voteResult" status={v.result} />}</span>} back={`/associations/${id}/votes`} />
      {v.description && <Card><p className="whitespace-pre-line text-sm leading-relaxed">{v.description}</p></Card>}
      {data.swap && <SwapCard s={data.swap} assocId={id} />}

      <Card title="قواعد التصويت">
        <ul className="list-inside list-disc space-y-1 text-sm text-slate-600 dark:text-slate-300">
          <li>النصاب: يجب أن يصوّت {v.quorumPct}% من المؤهلين على الأقل ({quorumNeeded} من {v.eligibleCount})، والممتنعون يُحتسبون في النصاب.</li>
          <li>الموافقة: يلزم أن تكون نسبة «موافق» {v.approvalPct}% على الأقل من أصوات الموافقة والرفض.</li>
          <li>{v.allowAbstain ? 'الامتناع مسموح.' : 'الامتناع غير مسموح في هذا التصويت.'}</li>
          <li>يُغلق التصويت عند الموعد النهائي أو عند تصويت جميع المؤهلين.</li>
        </ul>
      </Card>

      <Card>
        {isOpen ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><div className="text-xs text-slate-500">ينتهي التصويت</div><div className="font-bold">{fmtDateTime(v.closesAt)}</div></div>
            <Countdown target={v.closesAt} />
          </div>
        ) : <p className="text-sm text-slate-500">أُغلق التصويت.</p>}
        <div className="mt-4"><ProgressBar value={v.eligibleCount ? (v.votesCast / v.eligibleCount) * 100 : 0} label={`المشاركة: ${v.votesCast} من ${v.eligibleCount}`} /></div>
      </Card>

      {isOpen && v.eligible && !v.myVote && (
        <Card title="صوتك">
          <div className="grid gap-2 sm:grid-cols-3">
            <Button size="lg" icon={<Check className="h-5 w-5" />} onClick={() => cast('approve')}>موافق</Button>
            <Button size="lg" variant="danger" icon={<X className="h-5 w-5" />} onClick={() => cast('reject')}>رافض</Button>
            {v.allowAbstain && <Button size="lg" variant="outline" icon={<Minus className="h-5 w-5" />} onClick={() => cast('abstain')}>ممتنع</Button>}
          </div>
        </Card>
      )}
      {v.myVote && <Alert tone="success">سجّلت صوتك: <b>{VOTE_CHOICES[v.myVote]}</b></Alert>}
      {!v.eligible && <Alert tone="info">لست ضمن الأعضاء المؤهلين للتصويت على هذا الاقتراح.</Alert>}

      {t && (
        <Card title="النتيجة">
          <div className="mb-3 flex flex-wrap items-center gap-2"><StatusBadge kind="voteResult" status={t.result} />{t.quorumMet ? <Badge tone="success">اكتمل النصاب</Badge> : <Badge tone="warning">لم يكتمل النصاب</Badge>}</div>
          <div className="space-y-3">
            <ProgressBar value={t.cast ? (t.approve / t.cast) * 100 : 0} label={`موافق: ${t.approve}`} tone="success" />
            <ProgressBar value={t.cast ? (t.reject / t.cast) * 100 : 0} label={`رافض: ${t.reject}`} tone="danger" />
            <ProgressBar value={t.cast ? (t.abstain / t.cast) * 100 : 0} label={`ممتنع: ${t.abstain}`} tone="warning" />
          </div>
        </Card>
      )}

      {isAdmin && v.status === 'open' && <Button variant="outline" block onClick={close}>إغلاق التصويت الآن (المدير)</Button>}
      {confirm.dialog}
    </div>
  );
}
