'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CalendarClock, ClipboardList, Dices, HandCoins, Megaphone, Receipt, Share2, ShieldCheck, TriangleAlert, Users, Wallet, ArrowLeftRight,
} from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { api, errorMessage } from '@/lib/api';
import { Card, FinancialSummary, ProgressBar, StatCard } from '@/components/ui/Card';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';
import { SectionTitle } from '@/components/ui/PageHeader';
import { CopyButton } from '@/components/ui/CopyButton';
import { Countdown } from '@/components/ui/Countdown';
import { DonutChart } from '@/components/ui/Charts';
import { BottomSheet, useConfirm } from '@/components/ui/Sheet';
import { Input, TextArea, Switch } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { AdSlot } from '@/components/AdSlot';
import { fmtDate, fmtDateTime, fmtRelative } from '@/lib/format';
import { formatMoney, safeMinor } from '@/lib/money';
import { DRAW_METHODS } from '@/lib/labels';

function AnnouncementSheet({ id, open, onClose, onDone }: { id: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [notify, setNotify] = useState(true);
  const [pending, setPending] = useState(false);
  return (
    <BottomSheet open={open} onClose={onClose} title="إعلان جديد للأعضاء"
      footer={<>
        <Button size="lg" loading={pending} disabled={title.trim().length < 2 || body.trim().length < 2} onClick={async () => {
          setPending(true);
          try { await api(`/associations/${id}/announcements`, { body: { title: title.trim(), body: body.trim(), notify } }); toast.success('تم نشر الإعلان'); setTitle(''); setBody(''); onDone(); onClose(); }
          catch (e) { toast.error(errorMessage(e)); } finally { setPending(false); }
        }}>نشر الإعلان</Button>
        <Button variant="ghost" size="lg" onClick={onClose}>إلغاء</Button>
      </>}>
      <div className="space-y-4">
        <Input label="العنوان" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} required />
        <TextArea label="نص الإعلان" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} required />
        <Switch label="إرسال إشعار للأعضاء" checked={notify} onChange={setNotify} />
      </div>
    </BottomSheet>
  );
}

export default function AssociationDashboard() {
  const { id, dash, reload, isAdmin } = useAssociation();
  const toast = useToast();
  const confirm = useConfirm();
  const [annOpen, setAnnOpen] = useState(false);
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  if (!dash) return null;
  const a = dash.association;
  const c = dash.collection;
  const joinLink = a.inviteCode ? `${origin}/join/${a.inviteCode}` : '';
  const assignedRounds = dash.mySlots.map((s) => s.assignedRound).filter((r): r is number => r !== null).sort((x, y) => x - y);

  const setRegistration = (open: boolean) => confirm.ask(
    { title: open ? 'فتح التسجيل' : 'إغلاق التسجيل', description: open ? 'سيتمكن حاملو رمز الدعوة من تقديم طلبات الانضمام.' : 'لن يتمكن أحد من تقديم طلبات جديدة. يمكنك بعدها تفعيل الجمعية.', confirmLabel: open ? 'فتح التسجيل' : 'إغلاق التسجيل' },
    async () => {
      try { await api(`/associations/${id}/registration`, { body: { open } }); toast.success(open ? 'تم فتح التسجيل' : 'تم إغلاق التسجيل'); await reload(); }
      catch (e) { toast.error(errorMessage(e)); throw e; }
    });

  const activate = () => confirm.ask(
    {
      title: 'تفعيل الجمعية وقفل قائمة الأعضاء', tone: 'warning', confirmLabel: 'تفعيل الجمعية', typeToConfirm: 'تفعيل',
      description: <>سيتم قفل قائمة الأعضاء نهائياً، وإنشاء الدورات ({a.slotsCount}) والأقساط الشهرية لكل حصة. <b>لا يمكن التراجع عن هذا الإجراء</b> ولا تعديل الإعدادات المالية بعده. يجب أن يساوي مجموع حصص الأعضاء {a.slotsCount} حصة.</>,
    },
    async () => {
      try { await api(`/associations/${id}/activate`, { method: 'POST' }); toast.success('تم تفعيل الجمعية'); await reload(); }
      catch (e) { toast.error(errorMessage(e)); throw e; }
    });

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-gradient-to-br from-brand-700 to-brand-900 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-extrabold sm:text-2xl">{a.name}</h1>
          <StatusBadge kind="association" status={a.status} className="!bg-white/15 !text-white !ring-white/30" />
          {isAdmin && <Badge tone="warning" className="!bg-amber-300 !text-amber-950 !ring-amber-200">مدير الجمعية</Badge>}
        </div>
        {a.description && <p className="mt-1 text-sm text-brand-50/90">{a.description}</p>}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-white/10 p-2.5"><div className="text-[11px] text-brand-100">القسط</div><div className="text-sm font-extrabold tabular-nums" dir="ltr">{formatMoney(a.contribution)}</div></div>
          <div className="rounded-2xl bg-white/10 p-2.5"><div className="text-[11px] text-brand-100">مبلغ الاستلام</div><div className="text-sm font-extrabold tabular-nums" dir="ltr">{formatMoney(a.expectedPayout)}</div></div>
          <div className="rounded-2xl bg-white/10 p-2.5"><div className="text-[11px] text-brand-100">الأعضاء</div><div className="text-sm font-extrabold">{dash.membersCount} / {a.slotsCount} حصة</div></div>
        </div>
      </section>

      {isAdmin && dash.admin && (
        <section aria-label="مهام المدير">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-base font-extrabold"><ShieldCheck className="h-5 w-5 text-brand-700" aria-hidden />مهام المدير</h2>
            <Link href={`/associations/${id}/admin`} className="text-sm font-bold text-brand-700 dark:text-brand-300">كل الأدوات</Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="طلبات الانضمام" value={dash.admin.pendingApplications} icon={<Users className="h-4 w-4" />} tone={dash.admin.pendingApplications ? 'warning' : 'neutral'} href={`/associations/${id}/admin/applications`} />
            <StatCard label="دفعات بانتظار المراجعة" value={dash.admin.pendingSubmissions} icon={<Receipt className="h-4 w-4" />} tone={dash.admin.pendingSubmissions ? 'warning' : 'neutral'} href={`/associations/${id}/admin/payments`} />
            <StatCard label="أقساط متأخرة" value={dash.admin.overdueContributions} icon={<TriangleAlert className="h-4 w-4" />} tone={dash.admin.overdueContributions ? 'danger' : 'neutral'} href={`/associations/${id}/admin/outstanding`} />
            <StatCard label="طلبات تبديل" value={dash.admin.pendingSwaps} icon={<ArrowLeftRight className="h-4 w-4" />} tone={dash.admin.pendingSwaps ? 'warning' : 'neutral'} href={`/associations/${id}/admin/swaps`} />
          </div>
        </section>
      )}

      {isAdmin && !a.rosterLocked && (
        <Card title="التسجيل والدعوات">
          {a.inviteCode && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800">
                <div>
                  <div className="text-xs text-slate-500">رمز الدعوة</div>
                  <div className="font-mono text-xl font-extrabold tracking-widest" dir="ltr" data-testid="invite-code">{a.inviteCode}</div>
                </div>
                <CopyButton text={a.inviteCode} label="نسخ الرمز" />
              </div>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={joinLink} label="نسخ رابط الانضمام" />
                <Button variant="outline" size="sm" icon={<Share2 className="h-4 w-4" />} onClick={async () => {
                  try { if (navigator.share) await navigator.share({ title: a.name, text: `انضم إلى "${a.name}" على جمعيتي`, url: joinLink }); else await navigator.clipboard.writeText(joinLink); } catch { /* cancelled */ }
                }}>مشاركة</Button>
              </div>
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {a.status === 'registration_open' && <Button variant="outline" onClick={() => setRegistration(false)}>إغلاق التسجيل</Button>}
            {(a.status === 'draft' || a.status === 'registration_closed') && <Button variant="secondary" onClick={() => setRegistration(true)}>فتح التسجيل</Button>}
            {a.status === 'registration_closed' && <Button variant="warning" onClick={activate}>تفعيل الجمعية</Button>}
          </div>
          {a.status !== 'registration_closed' && <p className="mt-2 text-xs text-slate-500">لتفعيل الجمعية: أغلق التسجيل أولاً وتأكد أن مجموع الحصص = {a.slotsCount}.</p>}
        </Card>
      )}

      {c ? (
        <Card title={`تحصيل الدورة ${dash.currentRound?.roundNo ?? ''}`} action={<span className="text-xs text-slate-500">إجمالي فقط</span>}>
          <ProgressBar value={c.progressPct} label="نسبة التحصيل" tone={c.progressPct >= 100 ? 'success' : 'brand'} />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <FinancialSummary rows={[
              { label: 'المطلوب جمعه', value: c.expected },
              { label: 'تم تحصيله', value: c.collected, tone: 'success' },
              { label: 'المتبقي', value: c.remaining, tone: safeMinor(c.remaining) > 0n ? 'warning' : undefined },
            ]} />
            <DonutChart label="نسبة المحصّل من المطلوب" segments={[{ label: 'محصّل', value: c.collected, color: '#0f766e' }, { label: 'متبقٍ', value: c.remaining, color: '#f59e0b' }]} center={`${Math.round(c.progressPct)}%`} />
          </div>
          <p className="mt-3 text-xs text-slate-500" data-testid="privacy-note">حفاظاً على الخصوصية تُعرض الأرقام الإجمالية فقط، ولا تظهر أسماء أو مبالغ الأعضاء الآخرين.</p>
        </Card>
      ) : a.status !== 'active' && (
        <Alert tone="info" title={a.status === 'registration_open' ? 'التسجيل مفتوح' : 'الجمعية لم تبدأ بعد'}>ستظهر الدورات والأقساط بعد تفعيل الجمعية من قبل المدير.</Alert>
      )}

      {dash.currentRound && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Card>
            <div className="text-xs font-semibold text-slate-500">الدورة الحالية {dash.currentRound.roundNo} من {dash.totalRounds}</div>
            <div className="mt-1 text-lg font-extrabold">{dash.currentRound.recipientName ?? 'لم يُحدد المستلم بعد'}</div>
            {dash.currentRound.isMine && <Badge tone="success" className="mt-1">هذه دورتك</Badge>}
            <div className="mt-2 flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"><CalendarClock className="h-4 w-4" aria-hidden />موعد الاستحقاق: {fmtDate(dash.currentRound.dueDate)}</div>
          </Card>
          {dash.nextRound && (
            <Card>
              <div className="text-xs font-semibold text-slate-500">الدورة التالية {dash.nextRound.roundNo}</div>
              <div className="mt-1 text-lg font-extrabold">{dash.nextRound.recipientName ?? 'لم يُحدد بعد'}</div>
              <div className="mt-2 flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"><CalendarClock className="h-4 w-4" aria-hidden />{fmtDate(dash.nextRound.dueDate)}</div>
            </Card>
          )}
        </div>
      )}

      {dash.mySlots.length > 0 && (
        <Card title="مشاركتي">
          <div className="grid grid-cols-2 gap-3">
            <div><div className="text-xs text-slate-500">عدد حصصي</div><div className="text-lg font-extrabold">{dash.mySlots.length}</div></div>
            <div><div className="text-xs text-slate-500">دوري في الاستلام</div><div className="text-lg font-extrabold">{assignedRounds.length ? assignedRounds.map((r) => `الدورة ${r}`).join('، ') : 'بعد القرعة'}</div></div>
          </div>
          {dash.myRemainingThisRound && safeMinor(dash.myRemainingThisRound) > 0n ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-3 dark:bg-amber-950/40">
              <div><div className="text-xs text-amber-800 dark:text-amber-200">المتبقي عليك لهذه الدورة</div><div className="text-lg font-extrabold tabular-nums" dir="ltr">{formatMoney(dash.myRemainingThisRound)}</div></div>
              <LinkButton href={`/associations/${id}/my/contributions`} icon={<Wallet className="h-4 w-4" />}>ادفع الآن</LinkButton>
            </div>
          ) : dash.myRemainingThisRound !== null && <Alert tone="success" className="mt-4">قسطك لهذه الدورة مدفوع بالكامل. شكراً لالتزامك.</Alert>}
        </Card>
      )}

      {dash.upcomingDraw && (
        <Card title="القرعة القادمة">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold">{dash.upcomingDraw.drawType === 'full' ? 'قرعة ترتيب جميع الدورات' : `قرعة الدورة ${dash.upcomingDraw.roundNo}`}</div>
              <div className="text-sm text-slate-500">{dash.upcomingDraw.scheduledAt ? fmtDateTime(dash.upcomingDraw.scheduledAt) : 'يحدد المدير موعد البدء'}</div>
              <StatusBadge kind="draw" status={dash.upcomingDraw.status} className="mt-1" />
            </div>
            {dash.upcomingDraw.scheduledAt && new Date(dash.upcomingDraw.scheduledAt).getTime() > Date.now() && <Countdown target={dash.upcomingDraw.scheduledAt} />}
          </div>
          <LinkButton href={`/associations/${id}/draws/${dash.upcomingDraw.id}`} block className="mt-4" icon={<Dices className="h-4 w-4" />}>{dash.upcomingDraw.status === 'live' ? 'شاهد القرعة مباشرة' : 'دخول غرفة القرعة'}</LinkButton>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <LinkButton href={`/associations/${id}/schedule`} variant="outline" icon={<ClipboardList className="h-4 w-4" />}>جدول الاستلام</LinkButton>
        <LinkButton href={`/associations/${id}/my/payments`} variant="outline" icon={<Receipt className="h-4 w-4" />}>سجل مدفوعاتي</LinkButton>
        <LinkButton href={`/associations/${id}/swaps`} variant="outline" icon={<ArrowLeftRight className="h-4 w-4" />}>تبديل الدور</LinkButton>
        <LinkButton href={`/associations/${id}/payouts`} variant="outline" icon={<HandCoins className="h-4 w-4" />}>مستحقاتي</LinkButton>
      </div>

      <section>
        <SectionTitle action={isAdmin && <Button size="sm" variant="secondary" icon={<Megaphone className="h-4 w-4" />} onClick={() => setAnnOpen(true)}>إعلان جديد</Button>}>إعلانات الجمعية</SectionTitle>
        {dash.announcements.length === 0 ? <p className="text-sm text-slate-500">لا توجد إعلانات حالياً.</p> : (
          <ul className="space-y-2.5">
            {dash.announcements.map((n) => (
              <li key={n.id}><Card><div className="flex items-baseline justify-between gap-2"><h3 className="font-bold">{n.title}</h3><span className="text-xs text-slate-500">{fmtRelative(n.createdAt)}</span></div><p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{n.body}</p></Card></li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-slate-500">طريقة القرعة: {DRAW_METHODS[a.drawMethod]} · يوم الاستحقاق: {a.dueDay} من كل شهر · البداية: {fmtDate(a.startDate)}</p>

      <AdSlot placement="association_footer" className="pt-4" />
      {isAdmin && <AnnouncementSheet id={id} open={annOpen} onClose={() => setAnnOpen(false)} onDone={reload} />}
      {confirm.dialog}
    </div>
  );
}
