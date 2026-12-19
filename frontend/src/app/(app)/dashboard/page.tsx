'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AlertTriangle, Building2, CalendarClock, Crown, Dices, HandCoins, Inbox, KeyRound, Plus, Repeat, ShieldCheck, Users, Vote, Wallet } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { PageHeader, SectionTitle } from '@/components/ui/PageHeader';
import { Card, LinkCard, ProgressBar, StatCard } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { formatMoney } from '@/lib/money';
import { fmtDate, fmtDateTime } from '@/lib/format';

type AdminCounts = { pendingApplications: number; pendingSubmissions: number; overdueContributions: number; pendingSwaps: number; members: number };
type DashAssoc = {
  id: string; name: string; status: string; contribution: string; expectedPayout: string; slotsCount: number;
  myRole: 'admin' | 'member'; mySlots: number; isParticipant: boolean;
  currentRound: { roundNo: number; dueDate: string } | null; totalRounds: number;
  collection: { expected: string; collected: string; progressPct: number } | null;
  myOverdue: string; myCurrentDue: string; myPaid: string;
  myTurns: { roundNo: number; dueDate: string; status: string; isCurrent: boolean }[];
  admin: AdminCounts | null;
};
type Ref = { id: string; associationId: string; associationName: string };
type Dash = {
  summary: { isPlatformAdmin?: boolean; plan?: { name: string; maxOpenAssociations: number | null }; managedCount: number; participatingCount: number; pendingApplications: number; myCurrentDue: string; myOverdue: string; myPaidTotal: string; nextDueDate: string | null; canCreateAssociations: boolean };
  associations: DashAssoc[];
  actions: {
    votes: (Ref & { title: string; closesAt: string })[];
    proposals: (Ref & { roundNo: number; amount: string })[];
    confirmations: (Ref & { roundNo: number; amount: string })[];
    swaps: (Ref & { myRoundNo: number; theirRoundNo: number })[];
    draws: (Ref & { drawType: string; roundNo: number | null; status: string; scheduledAt: string | null })[];
  };
};

const isZero = (m: string) => /^0+(\.0+)?$/.test(m);

function ActionRow({ href, icon, title, sub, tone = 'brand' }: { href: string; icon: ReactNode; title: ReactNode; sub: ReactNode; tone?: 'brand' | 'warning' }) {
  return (
    <li>
      <LinkCard href={href}>
        <div className="flex items-center gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone === 'warning' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-brand-50 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200'}`} aria-hidden>{icon}</span>
          <span className="min-w-0"><span className="block font-bold">{title}</span><span className="block text-xs text-slate-500">{sub}</span></span>
        </div>
      </LinkCard>
    </li>
  );
}

/** Personal dashboard: everything the signed-in user manages and participates in, in one place. */
export default function MyDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<Dash>('/me/dashboard');

  const managed = data?.associations.filter((a) => a.myRole === 'admin') ?? [];
  const participating = data?.associations.filter((a) => a.isParticipant) ?? [];
  const actions = data?.actions;
  const actionCount = actions ? actions.votes.length + actions.proposals.length + actions.confirmations.length + actions.swaps.length : 0;
  const adminQueue = managed.reduce((n, a) => n + (a.admin ? a.admin.pendingApplications + a.admin.pendingSubmissions + a.admin.pendingSwaps : 0), 0);

  return (
    <div data-testid="my-dashboard">
      <PageHeader title="لوحتي" subtitle={`مرحباً ${user?.fullName.split(' ')[0] ?? ''} — الجمعيات التي تديرها والتي تشارك فيها`}
        actions={data?.summary.canCreateAssociations ? <LinkButton href="/associations/new" size="sm" icon={<Plus className="h-4 w-4" />}>جمعية جديدة</LinkButton> : undefined} />

      {loading && !data ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="جمعيات أديرها" value={data.summary.managedCount} icon={<Crown className="h-4 w-4" />} tone="brand" href="/plan"
              hint={adminQueue ? `${adminQueue} بانتظار إجراء منك` : !data.summary.isPlatformAdmin && data.summary.plan ? `باقة «${data.summary.plan.name}»: حتى ${data.summary.plan.maxOpenAssociations ?? '∞'} مفتوحة` : undefined} />
            <StatCard label="جمعيات أشارك فيها" value={data.summary.participatingCount} icon={<Users className="h-4 w-4" />} tone="success" />
            <StatCard label="مستحق عليّ الآن" value={data.summary.myCurrentDue} money icon={<Wallet className="h-4 w-4" />} tone="neutral"
              hint={data.summary.nextDueDate ? `أقرب استحقاق ${fmtDate(data.summary.nextDueDate)}` : undefined} />
            <StatCard label="متأخر عليّ" value={data.summary.myOverdue} money icon={<AlertTriangle className="h-4 w-4" />} tone={isZero(data.summary.myOverdue) ? 'neutral' : 'danger'} />
          </div>

          {data.summary.isPlatformAdmin && (
            <Card className="mt-3">
              <div className="flex flex-wrap items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-amber-600" aria-hidden />
                <p className="min-w-0 flex-1 text-sm text-slate-600 dark:text-slate-300">لديك صلاحية إدارة المنصة: تستطيع الاطلاع على جميع الجمعيات وإدارتها من «لوحة المنصة ← الجمعيات».</p>
                <LinkButton href="/admin" size="sm" variant="secondary">لوحة المنصة</LinkButton>
              </div>
            </Card>
          )}

          {actions && actionCount + actions.draws.length > 0 && (
            <>
              <SectionTitle>بانتظارك</SectionTitle>
              <ul className="space-y-2.5">
                {actions.confirmations.map((x) => <ActionRow key={x.id} tone="warning" href={`/associations/${x.associationId}/payouts/${x.roundNo}`} icon={<HandCoins className="h-5 w-5" />} title={`أكّد استلام ${formatMoney(x.amount)}`} sub={`${x.associationName} · الدورة ${x.roundNo}`} />)}
                {actions.proposals.map((x) => <ActionRow key={x.id} tone="warning" href={`/associations/${x.associationId}/payouts/${x.roundNo}`} icon={<HandCoins className="h-5 w-5" />} title={`مقترح صرف جزئي ${formatMoney(x.amount)}`} sub={`${x.associationName} · الدورة ${x.roundNo} — بانتظار موافقتك`} />)}
                {actions.votes.map((x) => <ActionRow key={x.id} href={`/associations/${x.associationId}/votes/${x.id}`} icon={<Vote className="h-5 w-5" />} title={x.title} sub={`${x.associationName} · يغلق ${fmtDateTime(x.closesAt)}`} />)}
                {actions.swaps.map((x) => <ActionRow key={x.id} href={`/associations/${x.associationId}/swaps`} icon={<Repeat className="h-5 w-5" />} title={`طلب تبديل دورتك ${x.myRoundNo} بالدورة ${x.theirRoundNo}`} sub={x.associationName} />)}
                {actions.draws.map((x) => <ActionRow key={x.id} href={`/associations/${x.associationId}/draws/${x.id}`} icon={<Dices className="h-5 w-5" />} title={x.status === 'live' ? 'قرعة مباشرة الآن' : 'قرعة مجدولة'} sub={`${x.associationName}${x.scheduledAt ? ` · ${fmtDateTime(x.scheduledAt)}` : ''}`} />)}
              </ul>
            </>
          )}

          <SectionTitle>جمعيات أديرها</SectionTitle>
          {managed.length === 0 ? (
            <EmptyState icon={<Crown className="h-6 w-6" />} title="لا تدير أي جمعية حالياً"
              description={data.summary.canCreateAssociations ? 'أنشئ جمعيتك وستكون مديرها تلقائياً، أو انتظر أن يُسند إليك مدير آخر إدارة جمعية.' : 'إنشاء الجمعيات متاح حالياً لإدارة المنصة فقط.'}
              action={data.summary.canCreateAssociations ? <LinkButton href="/associations/new" icon={<Plus className="h-4 w-4" />}>إنشاء جمعية</LinkButton> : undefined} />
          ) : (
            <ul className="space-y-3">
              {managed.map((a) => (
                <li key={a.id}>
                  <LinkCard href={`/associations/${a.id}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-extrabold">{a.name}</h3>
                      <StatusBadge kind="association" status={a.status} />
                      <Badge tone="brand">مدير</Badge>
                      {a.isParticipant && <Badge tone="success">عضو بـ {a.mySlots} حصة</Badge>}
                    </div>
                    {a.collection && a.currentRound && (
                      <div className="mt-3">
                        <ProgressBar value={a.collection.progressPct} label={`تحصيل الدورة ${a.currentRound.roundNo} من ${a.totalRounds}`} size="sm" />
                        <p className="mt-1 text-xs text-slate-500"><span dir="ltr">{formatMoney(a.collection.collected)}</span> من <span dir="ltr">{formatMoney(a.collection.expected)}</span></p>
                      </div>
                    )}
                    {a.admin && (
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <Badge tone="neutral">{a.admin.members} عضو</Badge>
                        {a.admin.pendingApplications > 0 && <Badge tone="warning"><Inbox className="h-3 w-3" />{a.admin.pendingApplications} طلب انضمام</Badge>}
                        {a.admin.pendingSubmissions > 0 && <Badge tone="warning">{a.admin.pendingSubmissions} دفعة للمراجعة</Badge>}
                        {a.admin.overdueContributions > 0 && <Badge tone="danger">{a.admin.overdueContributions} قسط متأخر</Badge>}
                        {a.admin.pendingSwaps > 0 && <Badge tone="warning">{a.admin.pendingSwaps} طلب تبديل</Badge>}
                      </div>
                    )}
                  </LinkCard>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle action={<Link href="/associations" className="text-sm font-bold text-brand-700 dark:text-brand-300">جمعياتي</Link>}>مشاركاتي كعضو</SectionTitle>
          {participating.length === 0 ? (
            <EmptyState icon={<KeyRound className="h-6 w-6" />} title="لا تشارك بحصة في أي جمعية"
              description="انضم إلى جمعية برمز دعوة من صفحة «جمعياتي»، أو خصص لنفسك حصة في جمعية تديرها قبل تفعيلها."
              action={<LinkButton href="/associations" variant="secondary" icon={<Building2 className="h-4 w-4" />}>جمعياتي</LinkButton>} />
          ) : (
            <ul className="space-y-3">
              {participating.map((a) => {
                const nextTurn = a.myTurns.find((t) => t.status !== 'settled');
                return (
                  <li key={a.id}>
                    <LinkCard href={`/associations/${a.id}/my/contributions`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-extrabold">{a.name}</h3>
                        {a.myRole === 'admin' && <Badge tone="brand">أديرها أيضاً</Badge>}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300 sm:grid-cols-4">
                        <span>القسط: <b dir="ltr">{formatMoney(a.contribution)}</b></span>
                        <span>حصصي: <b>{a.mySlots}</b></span>
                        <span>مستحق الآن: <b dir="ltr" className={isZero(a.myCurrentDue) ? '' : 'text-amber-700 dark:text-amber-300'}>{formatMoney(a.myCurrentDue)}</b></span>
                        <span>متأخر: <b dir="ltr" className={isZero(a.myOverdue) ? '' : 'text-rose-700 dark:text-rose-300'}>{formatMoney(a.myOverdue)}</b></span>
                      </div>
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                        {nextTurn ? <>دوري في الاستلام: الدورة <b className="text-slate-700 dark:text-slate-200">{nextTurn.roundNo}</b> ({fmtDate(nextTurn.dueDate)}) — {formatMoney(a.expectedPayout)}{nextTurn.isCurrent && <Badge tone="success" className="ms-1">الدورة الحالية</Badge>}</>
                          : a.myTurns.length ? 'استلمت مستحقاتك في هذه الجمعية' : 'لم يُحدد دورك بعد (بانتظار القرعة)'}
                      </p>
                    </LinkCard>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
