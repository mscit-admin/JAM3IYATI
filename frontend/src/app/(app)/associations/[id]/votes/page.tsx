'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { Vote as VoteIcon } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { getSocket } from '@/lib/socket';
import type { Vote } from '@/lib/types';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { ProgressBar } from '@/components/ui/Card';
import { fmtDateTime } from '@/lib/format';
import { VOTE_CHOICES } from '@/lib/labels';

function VoteRow({ v, assocId }: { v: Vote; assocId: string }) {
  return (
    <Link href={`/associations/${assocId}/votes/${v.id}`} className="block rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold">{v.title}</span>
        {v.status === 'open' ? <StatusBadge kind="vote" status="open" /> : <StatusBadge kind="voteResult" status={v.result} />}
      </div>
      <div className="mt-2"><ProgressBar size="sm" value={v.eligibleCount ? (v.votesCast / v.eligibleCount) * 100 : 0} label={`صوّت ${v.votesCast} من ${v.eligibleCount}`} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{v.status === 'open' ? `ينتهي ${fmtDateTime(v.closesAt)}` : `أُغلق`}</span>
        {v.myVote ? <Badge tone="success">صوّتّ: {VOTE_CHOICES[v.myVote]}</Badge> : v.status === 'open' && v.eligible ? <Badge tone="warning">بانتظار صوتك</Badge> : null}
        {!v.eligible && <Badge>غير مؤهل للتصويت</Badge>}
      </div>
    </Link>
  );
}

export default function VotesPage() {
  const { id, isAdmin } = useAssociation();
  const { data, error, loading, reload } = useApi<{ votes: Vote[] }>(`/associations/${id}/votes`);
  useEffect(() => {
    const s = getSocket();
    const on = () => void reload();
    s.on('voting:opened', on); s.on('voting:updated', on);
    return () => { s.off('voting:opened', on); s.off('voting:updated', on); };
  }, [reload]);
  const open = data?.votes.filter((v) => v.status === 'open') ?? [];
  const closed = data?.votes.filter((v) => v.status !== 'open') ?? [];
  return (
    <div>
      <PageHeader title="التصويت" subtitle="القرارات التي تحتاج رأي الأعضاء" back={`/associations/${id}`}
        actions={isAdmin && <LinkButton href={`/associations/${id}/admin/votes`} size="sm" variant="secondary">إدارة التصويت</LinkButton>} />
      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        data!.votes.length === 0 ? <EmptyState icon={<VoteIcon className="h-6 w-6" />} title="لا توجد عمليات تصويت" description="ستظهر هنا طلبات تبديل الأدوار والمقترحات العامة عند فتح التصويت عليها." /> : (
          <>
            <SectionTitle>مفتوحة ({open.length})</SectionTitle>
            {open.length === 0 ? <p className="text-sm text-slate-500">لا يوجد تصويت مفتوح حالياً.</p> : <ul className="space-y-2.5">{open.map((v) => <li key={v.id}><VoteRow v={v} assocId={id} /></li>)}</ul>}
            {closed.length > 0 && <><SectionTitle>سابقة</SectionTitle><ul className="space-y-2.5">{closed.map((v) => <li key={v.id}><VoteRow v={v} assocId={id} /></li>)}</ul></>}
          </>
        )
      )}
    </div>
  );
}
