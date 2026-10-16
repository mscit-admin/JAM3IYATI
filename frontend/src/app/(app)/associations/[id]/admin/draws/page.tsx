'use client';
import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dices } from 'lucide-react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { api, errorMessage, newIdempotencyKey } from '@/lib/api';
import type { DrawSession, Round } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, KeyValue } from '@/components/ui/Card';
import { Button, LinkButton } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { DateTimeInput } from '@/components/ui/DateTimeInput';
import { Alert, PageSkeleton } from '@/components/ui/States';
import { useConfirm } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { DRAW_METHODS } from '@/lib/labels';
import { fmtDateTime } from '@/lib/format';

/** Screen 29: draw setup. drawType always equals the association's drawMethod. */
export default function DrawSetupPage() {
  const { id, dash } = useAssociation();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const rounds = useApi<{ rounds: Round[] }>(`/associations/${id}/rounds`);
  const sessions = useApi<{ sessions: DrawSession[] }>(`/associations/${id}/draws`);
  const [scheduledAt, setScheduledAt] = useState<string | null>(null);
  const [countdown, setCountdown] = useState('10');
  const [interval, setInterval_] = useState('2.5');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const idem = useRef(newIdempotencyKey());
  const a = dash?.association;
  const nextRound = useMemo(() => rounds.data?.rounds.find((r) => !r.recipientName)?.roundNo ?? null, [rounds.data]);
  const open = sessions.data?.sessions.find((s) => s.status === 'scheduled' || s.status === 'live');
  const fullDone = a?.drawMethod === 'full' && sessions.data?.sessions.some((s) => s.status !== 'cancelled');

  if (!a || rounds.loading || sessions.loading) return <PageSkeleton cards={2} />;

  const submit = () => {
    const e: Record<string, string> = {};
    const cd = Number(countdown), iv = Math.round(Number(interval) * 1000);
    if (!(cd >= 3 && cd <= 120)) e.countdown = 'بين 3 و120 ثانية';
    if (!(iv >= 500 && iv <= 15000)) e.interval = 'بين 0.5 و15 ثانية';
    if (scheduledAt && Date.parse(scheduledAt) < Date.now()) e.scheduledAt = 'اختر وقتاً في المستقبل';
    setErrs(e);
    if (Object.keys(e).length) return;
    confirm.ask({
      title: 'جدولة جلسة القرعة', confirmLabel: 'جدولة القرعة',
      description: <>سيتم إنشاء {a.drawMethod === 'full' ? 'قرعة كاملة لترتيب جميع الدورات' : `قرعة الدورة ${nextRound}`} وإشعار جميع الأعضاء. {scheduledAt ? `الموعد: ${fmtDateTime(scheduledAt)}.` : 'تبدأ عندما تضغط "بدء القرعة".'}</>,
    }, async () => {
      try {
        const r = await api<{ session: DrawSession }>(`/associations/${id}/draws`, {
          body: { drawType: a.drawMethod, roundNo: a.drawMethod === 'monthly' ? nextRound ?? undefined : undefined, scheduledAt: scheduledAt ?? undefined, countdownSeconds: cd, revealIntervalMs: iv },
          idempotencyKey: idem.current,
        });
        toast.success('تمت جدولة القرعة');
        router.push(`/associations/${id}/draws/${r.session.id}`);
      } catch (er) { idem.current = newIdempotencyKey(); toast.error(errorMessage(er)); throw er; }
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader title="إعداد القرعة" subtitle={DRAW_METHODS[a.drawMethod]} back={`/associations/${id}/draws`} />
      {a.status !== 'active' && <Alert tone="warning">يجب تفعيل الجمعية قبل إجراء القرعة.</Alert>}
      {open && <Alert tone="info" title="توجد جلسة مفتوحة">{open.drawType === 'full' ? 'قرعة كاملة' : `قرعة الدورة ${open.roundNo}`} — <LinkButton href={`/associations/${id}/draws/${open.id}`} size="sm" variant="secondary" className="ms-2">فتح غرفة القرعة</LinkButton></Alert>}
      {fullDone && !open ? <Alert tone="success">تم إجراء القرعة الكاملة لهذه الجمعية، ولا يمكن تكرارها. الترتيب الأصلي محفوظ ويمكن تعديله فقط بتبديل معتمد بالتصويت.</Alert> : a.drawMethod === 'monthly' && nextRound === null ? (
        <Alert tone="success">تم تحديد مستلمي جميع الدورات.</Alert>
      ) : !open && a.status === 'active' && (
        <Card title="جلسة جديدة">
          <KeyValue className="mb-4" items={[
            { label: 'نوع القرعة', value: a.drawMethod === 'full' ? 'كاملة (ترتيب جميع الدورات)' : 'شهرية' },
            { label: 'الدورة', value: a.drawMethod === 'monthly' ? `الدورة ${nextRound} (الدورات تُسحب بالترتيب)` : `جميع الدورات (${a.slotsCount})` },
          ]} />
          <div className="space-y-4">
            <DateTimeInput label="موعد القرعة (اختياري)" value={scheduledAt} onChange={setScheduledAt} error={errs.scheduledAt} hint="للعرض والتذكير فقط؛ تبدأ القرعة عند ضغطك زر البدء. بتوقيت طرابلس." />
            <div className="grid grid-cols-2 gap-3">
              <Input label="العد التنازلي (ثانية)" type="number" inputMode="numeric" min={3} max={120} value={countdown} onChange={(e) => setCountdown(e.target.value)} error={errs.countdown} />
              <Input label="الفاصل بين الأسماء (ثانية)" type="number" inputMode="decimal" step="0.5" min={0.5} max={15} value={interval} onChange={(e) => setInterval_(e.target.value)} error={errs.interval} />
            </div>
            <Button size="lg" block icon={<Dices className="h-5 w-5" />} onClick={submit}>جدولة القرعة</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
