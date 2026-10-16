'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Camera, FileText, ImageIcon, X } from 'lucide-react';
import { cn } from './cn';
import { fmtBytes } from '@/lib/format';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/**
 * Receipt/evidence picker optimised for phones: separate "camera" (capture=environment) and
 * "gallery/files" buttons, preview, and a client-side size check (≤ 8MB). The server re-validates type & size.
 */
export function ImageUpload({ label, value, onChange, error, required, allowPdf = true, hint, testId }: {
  label: string; value: File | null; onChange: (f: File | null) => void; error?: string; required?: boolean; allowPdf?: boolean; hint?: string; testId?: string;
}) {
  const id = useId();
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const accept = allowPdf ? 'image/*,application/pdf' : 'image/jpeg,image/png,image/webp';

  useEffect(() => {
    if (value && value.type.startsWith('image/')) {
      const u = URL.createObjectURL(value);
      setPreview(u);
      return () => URL.revokeObjectURL(u);
    }
    setPreview(null);
  }, [value]);

  const pick = (f: File | undefined) => {
    setLocalErr(null);
    if (!f) return;
    if (f.size > MAX_UPLOAD_BYTES) { setLocalErr(`حجم الملف (${fmtBytes(f.size)}) أكبر من الحد المسموح 8MB`); return; }
    if (!(f.type.startsWith('image/') || (allowPdf && f.type === 'application/pdf'))) { setLocalErr('نوع الملف غير مدعوم. المسموح: صور JPG أو PNG أو WEBP' + (allowPdf ? ' أو ملف PDF' : '')); return; }
    onChange(f);
  };
  const err = localErr ?? error;

  return (
    <div className="space-y-2">
      <span id={`${id}-l`} className="block text-sm font-semibold text-slate-700 dark:text-slate-200">{label}{required && <span className="text-rose-600" aria-hidden> *</span>}</span>
      {value ? (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
          {preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={preview} alt="معاينة الإيصال" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
            : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-white text-slate-500 dark:bg-slate-900"><FileText className="h-8 w-8" aria-hidden /></div>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold" dir="ltr">{value.name}</p>
            <p className="text-xs text-slate-500">{fmtBytes(value.size)}</p>
          </div>
          <button type="button" onClick={() => onChange(null)} className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-white dark:hover:bg-slate-900" aria-label="إزالة الملف">
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className={cn('grid grid-cols-2 gap-2 rounded-2xl border-2 border-dashed p-3', err ? 'border-rose-400' : 'border-slate-300 dark:border-slate-700')} aria-labelledby={`${id}-l`}>
          <button type="button" onClick={() => cam.current?.click()}
            className="flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-xl bg-brand-50 text-sm font-bold text-brand-800 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:bg-brand-900/40 dark:text-brand-100">
            <Camera className="h-6 w-6" aria-hidden />التقاط بالكاميرا
          </button>
          <button type="button" onClick={() => gal.current?.click()}
            className="flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-sm font-bold text-slate-700 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:bg-slate-800 dark:text-slate-200">
            <ImageIcon className="h-6 w-6" aria-hidden />{allowPdf ? 'من المعرض أو الملفات' : 'من المعرض'}
          </button>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={gal} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-label={label} data-testid={testId} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {!err && <p className="text-xs text-slate-500 dark:text-slate-400">{hint ?? `الحد الأقصى 8MB. الصيغ: JPG, PNG, WEBP, HEIC${allowPdf ? ', PDF' : ''}`}</p>}
      {err && <p role="alert" className="text-xs font-medium text-rose-600">{err}</p>}
    </div>
  );
}
