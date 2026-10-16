'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Eye, Maximize, Minimize, Play, Radio, ShieldCheck, Trophy, Users, XCircle } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { api, ApiError, errorMessage } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useNow } from '@/lib/hooks';
import type { DrawResult, DrawSession } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, KeyValue, ProgressBar } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { Countdown } from '@/components/ui/Countdown';
import { CopyButton } from '@/components/ui/CopyButton';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { SlotReveal } from '@/components/draw/SlotReveal';
import { LiveVideo } from '@/components/draw/LiveVideo';
import { fmtDateTime } from '@/lib/format';
import { cn } from '@/components/ui/cn';

type Verification = { algorithm: string; snapshot: { slotId: string; slotNo: number; fullName: string }[]; results: { slotId: string; roundNo: number; revealOrder: number }[]; snapshotHash: string; seedHex: string; verificationRef: string };

function mergeResults(a: DrawResult[], b: DrawResult[]): DrawResult[] {
  const m = new Map<number, DrawResult>();
  for (const r of [...a, ...b]) m.set(r.revealOrder, r);
  return [...m.values()].sort((x, y) => x.revealOrder - y.revealOrder);
}

/**
 * Screens 30 (host controls), 31 (results + verification) and 44 (live viewer).
 * Server-authoritative: results come only from GET /draws/:sid and `draw:reveal` events.
 * The slot animation is cosmetic and always lands on the server-provided result.
 */
export default function DrawSessionPage() {
  const { id, isAdmin } = useAssociation();
  const { sid } = useParams<{ sid: string }>();
  const toast = useToast();
  const confirm = useConfirm();
  const [session, setSession] = useState<DrawSession | null>(null);
  const [offset, setOffset] = useState(0);
  const [viewers, setViewers] = useState<number | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [connected, setConnected] = useState(true);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [full, setFull] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const fetching = useRef(false);

  const accept = useCallback((s: DrawSession, t0?: number, t1?: number) => {
    const mid = t0 !== undefined && t1 !== undefined ? (t0 + t1) / 2 : Date.now();
    setOffset(Date.parse(s.serverNow) - mid);
    setSession((prev) => (prev && prev.id === s.id && prev.executedAt === s.executedAt ? { ...s, results: mergeResults(prev.results, s.results) } : s));
  }, []);

  const fetchSession = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    const t0 = Date.now();
    try {
      const r = await api<{ session: DrawSession }>(`/associations/${id}/draws/${sid}`);
      accept(r.session, t0, Date.now());
      setError(null);
    } catch (e) { if (e instanceof ApiError) setError(e); } finally { fetching.current = false; }
  }, [id, sid, accept]);

  useEffect(() => { void fetchSession(); }, [fetchSession]);

  // Realtime: join the draw room; late joiners / reconnects simply re-fetch authoritative state.
  useEffect(() => {
    const s = getSocket();
    const join = () => {
      const t0 = Date.now();
      s.emit('draw:join', { associationId: id, sessionId: sid }, (ack: { ok: boolean; session?: DrawSession; viewers?: number }) => {
        if (ack?.ok && ack.session) { accept(ack.session, t0, Date.now()); setViewers(ack.viewers ?? null); }
      });
    };
    const onConnect = () => { setConnected(true); join(); void fetchSession(); };
    const onDisconnect = () => setConnected(false);
    const onViewers = (p: { sessionId: string; count: number }) => { if (p.sessionId === sid) setViewers(p.count); };
    const onReveal = (p: { sessionId: string; result: DrawResult }) => {
      if (p.sessionId !== sid) return;
      setSession((prev) => (prev ? { ...prev, results: mergeResults(prev.results, [p.result]) } : prev));
    };
    const onAny = (p: { sessionId: string }) => { if (p?.sessionId === sid) void fetchSession(); };
    if (s.connected) join();
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('draw:viewers', onViewers);
    s.on('draw:reveal', onReveal);
    s.on('draw:started', onAny);
    s.on('draw:completed', onAny);
    s.on('draw:cancelled', onAny);
    return () => {
      s.off('connect', onConnect); s.off('disconnect', onDisconnect); s.off('draw:viewers', onViewers);
      s.off('draw:reveal', onReveal); s.off('draw:started', onAny); s.off('draw:completed', onAny); s.off('draw:cancelled', onAny);
    };
  }, [id, sid, accept, fetchSession]);

  const now = useNow(200, offset);
  const start = session?.revealStartsAt ? Date.parse(session.revealStartsAt) : null;
  const interval = session?.revealIntervalMs ?? 2500;
  const total = session?.totalResults ?? 0;
  const results = useMemo(() => session?.results ?? [], [session]);
  const LAG = Math.min(1200, interval * 0.45);
  const HOLD = interval * 0.5;
  const revealTime = useCallback((r: DrawResult) => (start ?? 0) + (r.revealOrder - 1) * interval, [start, interval]);
  const shown = results.filter((r) => now >= revealTime(r) + LAG);
  const expectedByClock = start && now >= start ? Math.min(total, Math.floor((now - start) / interval) + 1) : 0;

  let phase: 'waiting' | 'countdown' | 'revealing' | 'done' | 'cancelled' = 'waiting';
  if (session?.status === 'cancelled') phase = 'cancelled';
  else if (start) phase = now < start ? 'countdown' : total > 0 && shown.length >= total ? 'done' : 'revealing';
  const last = shown[shown.length - 1] ?? null;
  const spinning = phase === 'revealing' && (!last || now >= revealTime(last) + LAG + HOLD);

  // Missing a result the clock says is public? fetch it now (covers missed socket events).
  useEffect(() => {
    if (session && results.length < expectedByClock) { const t = setTimeout(() => void fetchSession(), 150); return () => clearTimeout(t); }
  }, [expectedByClock, results.length, session, fetchSession]);

  // Fallback polling every 3s while the draw is in progress.
  const active = phase === 'countdown' || phase === 'revealing' || session?.status === 'live';
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void fetchSession(), 3000);
    return () => clearInterval(t);
  }, [active, fetchSession]);

  useEffect(() => {
    if (session?.status !== 'completed' || verification) return;
    api<Verification>(`/associations/${id}/draws/${sid}/verification`).then(setVerification).catch(() => {});
  }, [session?.status, verification, id, sid]);

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await stage.current?.requestFullscreen(); } catch { /* unsupported */ }
  };

  if (error && !session) return <ErrorState error={error} onRetry={fetchSession} />;
  if (!session) return <PageSkeleton />;

  const names = session.participants.map((p) => p.fullName);
  const title = session.drawType === 'full' ? 'قرعة ترتيب جميع الدورات' : `قرعة الدورة ${session.roundNo}`;

  const startDraw = () => confirm.ask({
    title: 'بدء القرعة الآن', tone: 'danger', confirmLabel: 'ابدأ القرعة', typeToConfirm: 'ابدأ',
    description: <>سيقوم الخادم بتنفيذ القرعة فوراً وتثبيت النتائج نهائياً لـ <b>{session.participants.length}</b> مشاركاً. <b>لا يمكن إعادة القرعة أو التراجع عنها.</b> سيشاهد جميع الأعضاء الكشف مباشرة.</>,
  }, async () => {
    try {
      const t0 = Date.now();
      const r = await api<{ session: DrawSession }>(`/associations/${id}/draws/${sid}/start`, { method: 'POST' });
      accept(r.session, t0, Date.now());
      toast.success('بدأت القرعة');
    } catch (e) { toast.error(errorMessage(e)); throw e; }
  });
  const cancelDraw = () => confirm.ask({
    title: 'إلغاء القرعة المجدولة', tone: 'danger', confirmLabel: 'إلغاء القرعة', description: 'سيتم إلغاء هذه الجلسة. يمكنك جدولة جلسة جديدة لاحقاً.',
  }, async () => {
    try { await api(`/associations/${id}/draws/${sid}/cancel`, { method: 'POST' }); toast.success('تم إلغاء القرعة'); await fetchSession(); }
    catch (e) { toast.error(errorMessage(e)); throw e; }
  });

  return (
    <div className="space-y-4">
      <PageHeader title={title} subtitle={<span className="inline-flex items-center gap-2"><StatusBadge kind="draw" status={session.status} />{session.executedAt && `نُفذت ${fmtDateTime(session.executedAt)}`}</span>}
        back={`/associations/${id}/draws`}
        actions={<Button variant="outline" size="sm" onClick={toggleFull} icon={full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />} aria-label={full ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'}><span className="hidden sm:inline">{full ? 'تصغير' : 'ملء الشاشة'}</span></Button>} />

      {!connected && <Alert tone="warning">انقطع الاتصال المباشر. نحاول إعادة الاتصال، والنتائج تُحدّث تلقائياً من الخادم.</Alert>}

      <div ref={stage} className={cn('rounded-3xl bg-gradient-to-b from-slate-900 via-slate-900 to-brand-950 p-4 text-white shadow-xl sm:p-6', full && 'flex h-full flex-col justify-center overflow-y-auto p-6 sm:p-10')} data-testid="draw-stage">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1"><Users className="h-4 w-4" aria-hidden />{session.participants.length} مشارك</span>
          {viewers !== null && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1" aria-live="polite"><Eye className="h-4 w-4" aria-hidden />{viewers} يشاهدون الآن</span>}
          {session.status === 'live' && <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 font-bold"><Radio className="h-4 w-4 animate-pulse" aria-hidden />مباشر</span>}
        </div>

        {phase === 'waiting' && (
          <div className="py-6 text-center">
            <h2 className="text-2xl font-extrabold">غرفة الانتظار</h2>
            <p className="mt-2 text-slate-300">{session.scheduledAt ? `موعد القرعة: ${fmtDateTime(session.scheduledAt)}` : 'ستبدأ القرعة عندما يبدأها مدير الجمعية'}</p>
            {session.scheduledAt && Date.parse(session.scheduledAt) > now && <div className="mt-4 flex justify-center [&_div]:bg-white/10 [&_div]:text-white"><Countdown target={session.scheduledAt} offset={offset} /></div>}
          </div>
        )}

        {phase === 'countdown' && start && (
          <div className="py-6">
            <p className="mb-2 text-center text-slate-300">تم تنفيذ القرعة على الخادم — يبدأ الكشف خلال</p>
            <div className="[&_*]:!text-amber-300"><Countdown target={start} offset={offset} size="xl" label="ثوانٍ حتى بدء الكشف" /></div>
          </div>
        )}

        {(phase === 'revealing' || phase === 'done') && (
          <div className="space-y-4">
            {phase === 'revealing' && <p className="text-center text-sm text-slate-300">{session.drawType === 'full' ? `الدورة رقم ${Math.min(total, shown.length + (spinning ? 1 : 0)) || 1}` : `مستلم الدورة ${session.roundNo}`}</p>}
            {phase === 'done' && <p className="flex items-center justify-center gap-2 text-center font-bold text-amber-300"><Trophy className="h-5 w-5" aria-hidden />اكتملت القرعة</p>}
            <SlotReveal names={names} landed={last?.fullName ?? null} spinning={spinning} />
            <div aria-live="polite" className="sr-only">{last ? `الدورة ${last.roundNo}: ${last.fullName}` : ''}</div>
            {total > 1 && <div className="[&_*]:text-slate-200"><ProgressBar value={(shown.length / total) * 100} label={`تم كشف ${shown.length} من ${total}`} tone="warning" /></div>}
          </div>
        )}

        {phase === 'cancelled' && <div className="py-8 text-center"><XCircle className="mx-auto h-10 w-10 text-rose-400" aria-hidden /><p className="mt-2 text-lg font-bold">تم إلغاء هذه القرعة</p></div>}

        {shown.length > 0 && (
          <ol className="mt-5 grid gap-2 sm:grid-cols-2" data-testid="draw-results">
            {shown.map((r) => (
              <li key={r.revealOrder} className="flex animate-fade-in items-center gap-3 rounded-2xl bg-white/10 px-3 py-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-300 text-sm font-black text-slate-900">{r.roundNo}</span>
                <span className="min-w-0 flex-1 truncate font-bold">{r.fullName}</span>
                <span className="text-xs text-slate-400">حصة {r.slotNo}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {isAdmin && session.status === 'scheduled' && (
        <Card title="التحكم في القرعة (المدير)">
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">عند البدء يُنفّذ الخادم القرعة باستخدام مولد عشوائي آمن ويثبت النتائج، ثم يبدأ عدّ تنازلي ({session.countdownSeconds} ثانية) قبل الكشف أمام الجميع.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button size="lg" icon={<Play className="h-5 w-5" />} onClick={startDraw}>بدء القرعة الآن</Button>
            <Button size="lg" variant="outline" className="text-rose-700" onClick={cancelDraw}>إلغاء القرعة</Button>
          </div>
        </Card>
      )}

      {phase === 'waiting' && (
        <Card title={`المشاركون (${session.participants.length})`}>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {session.participants.map((p) => (
              <li key={p.slotNo} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800">
                <span className="text-xs text-slate-500">#{p.slotNo}</span><span className="font-semibold">{p.fullName}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {session.status === 'completed' && (
        <Card title={<span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-brand-700" aria-hidden />بيانات التحقق من عدالة القرعة</span>}>
          {session.verification ? (
            <div className="space-y-3" data-testid="verification">
              <KeyValue items={[
                { label: 'مرجع التحقق', value: <span className="break-all font-mono text-xs" dir="ltr">{session.verification.verificationRef}</span> },
                { label: 'بصمة قائمة المشاركين (SHA-256)', value: <span className="break-all font-mono text-xs" dir="ltr">{session.verification.snapshotHash}</span> },
                { label: 'البذرة العشوائية (Seed)', value: <span className="break-all font-mono text-xs" dir="ltr">{session.verification.seedHex}</span> },
                { label: 'عدد المشاركين في اللقطة', value: verification ? verification.snapshot.length : session.participants.length },
              ]} />
              {verification && <p className="text-xs text-slate-500" dir="ltr">{verification.algorithm}</p>}
              <div className="flex flex-wrap gap-2">
                <CopyButton text={session.verification.verificationRef} label="نسخ مرجع التحقق" />
                {verification && <CopyButton text={JSON.stringify(verification, null, 2)} label="نسخ حزمة التحقق كاملة" />}
              </div>
              <p className="text-xs text-slate-500">يمكن لأي عضو إعادة حساب الترتيب من البذرة وقائمة المشاركين للتأكد من أن النتيجة لم تُعدّل. النتائج الأصلية محفوظة ولا تتغير حتى بعد تبديل الأدوار.</p>
            </div>
          ) : <p className="text-sm text-slate-500">تتوفر بيانات التحقق بعد اكتمال القرعة.</p>}
        </Card>
      )}

      {session.status !== 'cancelled' && <LiveVideo associationId={id} sessionId={sid} isAdmin={isAdmin} />}

      <div className="flex justify-center"><Link href={`/associations/${id}/draws`} className="text-sm font-bold text-brand-700 dark:text-brand-300">سجل جلسات القرعة</Link></div>
      {confirm.dialog}
    </div>
  );
}
