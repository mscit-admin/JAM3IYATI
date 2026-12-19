'use client';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { toWhatsAppNumber } from '@/components/InviteShare';

export type CodePurpose = 'verify_phone' | 'reset_password';
export const PURPOSE_AR: Record<CodePurpose, string> = { verify_phone: 'تفعيل الحساب', reset_password: 'استعادة كلمة المرور' };

export function codeMessage(purpose: CodePurpose, code: string) {
  return purpose === 'verify_phone'
    ? `رمز تفعيل حسابك في جمعيتي: ${code}\nأدخله في شاشة «تفعيل الحساب». لا تشارك هذا الرمز مع أحد.`
    : `رمز استعادة كلمة المرور في جمعيتي: ${code}\nأدخله في شاشة «استعادة كلمة المرور». لا تشارك هذا الرمز مع أحد.`;
}

/** Shows a code with copy and WhatsApp send buttons (the platform admin hands it to the user). */
export function CodeDelivery({ code, phone, purpose }: { code: string; phone: string; purpose: CodePurpose }) {
  const send = () => {
    const to = toWhatsAppNumber(phone);
    window.open(`https://wa.me/${to ?? ''}?text=${encodeURIComponent(codeMessage(purpose, code))}`, '_blank', 'noopener,noreferrer');
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-xl bg-slate-100 px-3 py-1.5 font-mono text-2xl font-extrabold tracking-[0.3em] text-brand-800 dark:bg-slate-800 dark:text-brand-200" dir="ltr" data-testid="code-value">{code}</span>
      <CopyButton text={code} label="نسخ" />
      <Button size="sm" className="!bg-[#128C7E] !text-white hover:!bg-[#0e7368]" icon={<MessageCircle className="h-4 w-4" />} onClick={send}>إرسال عبر واتساب</Button>
    </div>
  );
}
