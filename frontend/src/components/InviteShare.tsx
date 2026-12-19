'use client';
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Image as ImageIcon, MessageCircle, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { CopyButton } from '@/components/ui/CopyButton';
import { formatMoney } from '@/lib/money';
import { WhatsAppBusinessInvites } from '@/components/WhatsAppBusinessInvites';

type Props = { name: string; inviteCode: string; contribution: string; expectedPayout: string; slotsCount: number; associationId?: string };

/** Converts a local number to the international form wa.me expects (Libya: 09xxxxxxxx → 2189xxxxxxxx). */
export function toWhatsAppNumber(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `218${d.slice(1)}`;
  return /^\d{9,15}$/.test(d) ? d : null;
}

/** Plain-text money for messages: drops the invisible bidi-isolation marks used for on-screen RTL layout. */
const plainMoney = (m: string) => formatMoney(m).replace(/[\u2066-\u2069\u200e\u200f]/g, '');

export function inviteMessage(p: Props, link: string) {
  const site = link.replace(/\/join\/.*$/, '');
  return [
    'السلام عليكم،',
    `أدعوك للانضمام إلى جمعية "${p.name}" على منصة جمعيتي.`,
    `القسط الشهري: ${plainMoney(p.contribution)} — مبلغ الاستلام: ${plainMoney(p.expectedPayout)} (${p.slotsCount} حصة)`,
    '',
    'رابط الانضمام:',
    link, // alone on its line: messaging apps detect links more reliably that way
    '',
    `رمز الدعوة: ${p.inviteCode}`,
    `إن لم يفتح الرابط: انسخه والصقه في المتصفح، أو ادخل ${site} ثم «جمعياتي» وأدخل رمز الدعوة.`,
  ].join('\n');
}

/** Draws a shareable invitation card (title, QR, code) and returns it as a PNG blob. */
async function inviteCard(p: Props, link: string): Promise<Blob> {
  const W = 720, H = 980;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const font = getComputedStyle(document.body).fontFamily || 'sans-serif';
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#0f766e'; g.fillRect(0, 0, W, 150);
  g.direction = 'rtl'; g.textAlign = 'center'; g.fillStyle = '#ffffff';
  g.font = `800 44px ${font}`; g.fillText('جمعيتي', W / 2, 75);
  g.font = `600 26px ${font}`; g.fillText('دعوة للانضمام', W / 2, 120);
  g.fillStyle = '#0f172a'; g.font = `800 36px ${font}`;
  g.fillText(p.name.length > 34 ? `${p.name.slice(0, 33)}…` : p.name, W / 2, 215);
  g.fillStyle = '#475569'; g.font = `500 24px ${font}`;
  g.fillText(`القسط ${formatMoney(p.contribution)} · الاستلام ${formatMoney(p.expectedPayout)}`, W / 2, 258);
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, link, { width: 460, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } });
  g.drawImage(qr, (W - 460) / 2, 295);
  g.fillStyle = '#64748b'; g.font = `500 24px ${font}`; g.fillText('امسح الرمز بكاميرا الهاتف أو أدخل رمز الدعوة', W / 2, 800);
  // Size the code's background box to the measured text so long codes never overflow it.
  g.direction = 'ltr'; g.font = `800 48px ui-monospace, monospace`;
  const codeText = p.inviteCode.split('').join(' ');
  const boxW = Math.min(W - 60, g.measureText(codeText).width + 64);
  g.fillStyle = '#f1f5f9'; g.fillRect((W - boxW) / 2, 830, boxW, 90);
  g.fillStyle = '#0f766e'; g.fillText(codeText, W / 2, 892);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas'))), 'image/png'));
}

/** Invitation sharing for the association manager: link, QR code, WhatsApp and image card. */
export function InviteShare(p: Props) {
  const [origin, setOrigin] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [phone, setPhone] = useState('');
  const [phoneErr, setPhoneErr] = useState<string>();
  useEffect(() => setOrigin(window.location.origin), []);
  const link = origin ? `${origin}/join/${p.inviteCode}` : '';
  const message = useMemo(() => (link ? inviteMessage(p, link) : ''), [p, link]);

  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, { width: 320, margin: 1, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(null));
  }, [link]);

  const openWhatsApp = (to?: string) => {
    // wa.me opens the WhatsApp app (or WhatsApp Web) with the message ready; the sender picks or confirms the chat.
    const url = `https://wa.me/${to ?? ''}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };
  const sendToNumber = () => {
    const n = toWhatsAppNumber(phone);
    if (!n) { setPhoneErr('رقم غير صالح. مثال: 0912345678 أو +218912345678'); return; }
    setPhoneErr(undefined);
    openWhatsApp(n);
  };

  const download = async () => {
    const blob = await inviteCard(p, link);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `دعوة-${p.inviteCode}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const shareImage = async () => {
    const blob = await inviteCard(p, link);
    const file = new File([blob], `invite-${p.inviteCode}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: message, title: p.name }); } catch { /* cancelled */ }
    } else {
      await download();
    }
  };

  return (
    <div className="space-y-3" data-testid="invite-share">
      {p.associationId && <WhatsAppBusinessInvites associationId={p.associationId} />}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800">
        <div>
          <div className="text-xs text-slate-500">رمز الدعوة</div>
          <div className="font-mono text-xl font-extrabold tracking-widest" dir="ltr" data-testid="invite-code">{p.inviteCode}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={p.inviteCode} label="نسخ الرمز" />
          <CopyButton text={link} label="نسخ الرابط" />
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Button className="!bg-[#128C7E] !text-white hover:!bg-[#0e7368]" icon={<MessageCircle className="h-4 w-4" />} onClick={() => openWhatsApp()} disabled={!link} data-testid="whatsapp-share">
          إرسال عبر واتساب
        </Button>
        <Button variant="outline" icon={<QrCode className="h-4 w-4" />} onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>
          {showQr ? 'إخفاء رمز QR' : 'عرض رمز QR'}
        </Button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Input wrapperClassName="flex-1" label="أو أرسل مباشرة إلى رقم واتساب" inputMode="tel" dir="ltr" className="text-right" placeholder="0912345678"
          value={phone} onChange={(e) => { setPhone(e.target.value); setPhoneErr(undefined); }} error={phoneErr} />
        <Button variant="secondary" icon={<MessageCircle className="h-4 w-4" />} onClick={sendToNumber} disabled={!phone.trim() || !link}>إرسال</Button>
      </div>

      {showQr && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700" data-testid="invite-qr">
          {/* eslint-disable-next-line @next/next/no-img-element -- locally generated data: URL, nothing to optimise */}
          {qr ? <img src={qr} alt={`رمز QR للانضمام إلى ${p.name}`} width={240} height={240} className="h-60 w-60 rounded-lg bg-white" /> : <div className="h-60 w-60 animate-pulse rounded-lg bg-slate-100" />}
          <p className="text-center text-xs text-slate-500">يمسحه العضو بكاميرا الهاتف فيفتح صفحة الانضمام مباشرة.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={download}>تنزيل بطاقة الدعوة</Button>
            <Button size="sm" variant="outline" icon={<ImageIcon className="h-4 w-4" />} onClick={shareImage}>مشاركة الصورة</Button>
          </div>
        </div>
      )}
    </div>
  );
}
