'use client';
import { useState } from 'react';
import { BadgeCheck, Send } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { fmtDateTime } from '@/lib/format';

type Result = { input: string; to: string | null; status: 'accepted' | 'failed' | 'invalid' | 'duplicate'; error?: string };
type Log = { enabled: boolean; messages: { to: string; status: 'accepted' | 'sent' | 'delivered' | 'read' | 'failed'; error: string | null; sentAt: string }[] };

const LOG_LABEL: Record<string, [string, 'neutral' | 'brand' | 'success' | 'warning' | 'danger']> = {
  accepted: ['قيد الإرسال', 'neutral'], sent: ['أُرسلت', 'brand'], delivered: ['وصلت', 'success'], read: ['قُرئت', 'success'], failed: ['فشلت', 'danger'],
};
const RESULT_LABEL: Record<Result['status'], string> = { accepted: 'تم الإرسال', failed: 'فشل الإرسال', invalid: 'رقم غير صالح', duplicate: 'مكرر' };

/** Official invitations through the WhatsApp Business Platform: an approved template with a «انضم الآن» button. */
export function WhatsAppBusinessInvites({ associationId }: { associationId: string }) {
  const toast = useToast();
  const log = useApi<Log>(`/associations/${associationId}/invitations/whatsapp`);
  const [phones, setPhones] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  if (!log.data?.enabled) return null;

  const list = phones.split(/[\n,،;]+/).map((x) => x.trim()).filter(Boolean);
  const send = async () => {
    if (!list.length) return;
    if (list.length > 50) { toast.error('الحد الأقصى 50 رقماً في المرة الواحدة'); return; }
    setBusy(true);
    try {
      const r = await api<{ sent: number; results: Result[] }>(`/associations/${associationId}/invitations/whatsapp`, { body: { phones: list } });
      setResults(r.results);
      toast.success(`تم إرسال ${r.sent} دعوة عبر واتساب للأعمال`);
      if (r.results.every((x) => x.status === 'accepted' || x.status === 'duplicate')) setPhones('');
      await log.reload();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20" data-testid="wa-business">
      <div className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-100">
        <BadgeCheck className="h-5 w-5" aria-hidden />دعوة رسمية عبر واتساب للأعمال
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-300">تُرسل من رقم المنصة الرسمي برسالة معتمدة وزر «انضم الآن»، دون الحاجة لفتح واتساب على هاتفك.</p>
      <TextArea label="أرقام الهواتف (رقم في كل سطر أو مفصولة بفواصل)" dir="ltr" className="text-right" rows={3} placeholder={'0912345678\n0921234567'}
        value={phones} onChange={(e) => setPhones(e.target.value)} />
      <Button icon={<Send className="h-4 w-4" />} loading={busy} disabled={!list.length} onClick={send} className="!bg-[#128C7E] !text-white hover:!bg-[#0e7368]">
        إرسال {list.length ? `${list.length} دعوة` : 'الدعوات'}
      </Button>
      {results && (
        <ul className="space-y-1 text-sm" data-testid="wa-results">
          {results.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2">
              <span dir="ltr">{r.input}</span>
              <span className={r.status === 'accepted' ? 'text-emerald-700 dark:text-emerald-300' : r.status === 'duplicate' ? 'text-slate-500' : 'text-rose-700 dark:text-rose-300'}>
                {RESULT_LABEL[r.status]}{r.error ? ` — ${r.error}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {log.data.messages.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">سجل الدعوات المرسلة ({log.data.messages.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {log.data.messages.map((m, i) => {
              const [label, tone] = LOG_LABEL[m.status];
              return (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span dir="ltr" className="font-mono text-xs">+{m.to}</span>
                  <span className="flex items-center gap-2 text-xs text-slate-500">{fmtDateTime(m.sentAt)}<Badge tone={tone}>{label}</Badge></span>
                  {m.error && <span className="w-full text-xs text-rose-700 dark:text-rose-300">{m.error}</span>}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
