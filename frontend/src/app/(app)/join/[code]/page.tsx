'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { CalendarDays, Users, Wallet } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, FinancialSummary } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/Field';
import { Alert, ErrorState, PageSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format';
import { DRAW_METHODS } from '@/lib/labels';

type Invitation = { association: { id: string; name: string; description: string | null; contribution: string; currency: string; slotsCount: number; expectedPayout: string; startDate: string; drawMethod: string; registrationOpen: boolean } };

export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const toast = useToast();
  const c = String(code ?? '').toUpperCase();
  const { data, error, loading } = useApi<Invitation>(`/invitations/${encodeURIComponent(c)}`);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const apply = async () => {
    setPending(true); setErr(null);
    try {
      await api('/applications', { body: { inviteCode: c, message: message.trim() || undefined } });
      toast.success('تم إرسال طلب الانضمام. سيتم إشعارك بقرار المدير');
      router.replace('/associations');
    } catch (e) { setErr(errorMessage(e)); } finally { setPending(false); }
  };

  return (
    <div>
      <PageHeader title="الانضمام إلى جمعية" subtitle={<>رمز الدعوة: <span dir="ltr" className="font-mono font-bold">{c}</span></>} back="/associations" />
      {loading ? <PageSkeleton cards={1} /> : error ? <ErrorState error={error} title="رمز الدعوة غير صالح" /> : data && (
        <div className="space-y-4">
          <Card>
            <h2 className="text-xl font-extrabold">{data.association.name}</h2>
            {data.association.description && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{data.association.description}</p>}
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><Wallet className="mx-auto mb-1 h-5 w-5 text-brand-700" aria-hidden />قسط شهري</div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><Users className="mx-auto mb-1 h-5 w-5 text-brand-700" aria-hidden />{data.association.slotsCount} حصة</div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><CalendarDays className="mx-auto mb-1 h-5 w-5 text-brand-700" aria-hidden />{data.association.slotsCount} شهراً</div>
            </div>
            <FinancialSummary className="mt-4" rows={[
              { label: 'القسط الشهري لكل حصة', value: data.association.contribution },
              { label: 'المبلغ الذي يستلمه صاحب الدور', value: data.association.expectedPayout, emphasis: true },
              { label: 'تاريخ البدء', value: fmtDate(data.association.startDate), money: false },
              { label: 'طريقة القرعة', value: DRAW_METHODS[data.association.drawMethod] ?? data.association.drawMethod, money: false },
            ]} />
          </Card>
          {!data.association.registrationOpen ? (
            <Alert tone="warning" title="التسجيل مغلق">التسجيل في هذه الجمعية مغلق حالياً. تواصل مع مدير الجمعية.</Alert>
          ) : (
            <Card title="طلب الانضمام">
              {err && <Alert tone="danger" className="mb-3">{err}</Alert>}
              <TextArea label="رسالة إلى مدير الجمعية (اختياري)" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} placeholder="مثال: أرغب في حصة واحدة، وأنا زميل في قسم الأشعة" />
              <Alert tone="info" className="mt-3">بإرسال الطلب تلتزم بدفع القسط الشهري في موعده حتى نهاية الجمعية في حال قبولك.</Alert>
              <Button size="lg" block className="mt-4" loading={pending} onClick={apply}>إرسال طلب الانضمام</Button>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
