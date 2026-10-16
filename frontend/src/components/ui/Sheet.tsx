'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './Button';
import { TextArea } from './Field';
import { cn } from './cn';

/** Modal that is a bottom sheet on phones and a centered dialog on larger screens. */
export function BottomSheet({ open, onClose, title, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg';
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]),[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    setTimeout(() => {
      const el = panel.current?.querySelector<HTMLElement>('[data-autofocus], textarea, input, button[data-primary]');
      (el ?? panel.current)?.focus();
    }, 30);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4" role="presentation">
      <div className="absolute inset-0 animate-fade-in bg-slate-950/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        className={cn('relative flex max-h-[92dvh] w-full animate-slide-up flex-col rounded-t-3xl bg-white shadow-2xl outline-none dark:bg-slate-900 sm:animate-fade-in sm:rounded-3xl',
          size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="mx-auto mt-2.5 h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3">
          <h2 id={id} className="text-lg font-extrabold text-slate-900 dark:text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="-me-2 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
        </div>
        <div className="overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 dark:border-slate-800 sm:flex-row sm:justify-start">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: 'primary' | 'danger' | 'warning';
  /** Ask for a note/reason. */
  reason?: { label: string; required?: boolean; minLength?: number; placeholder?: string };
  /** Strong confirmation: user must type this word. */
  typeToConfirm?: string;
};

/** Confirmation dialog for every financial / irreversible action. */
export function ConfirmDialog({ open, onClose, onConfirm, options, pending }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => void | Promise<void>; options: ConfirmOptions; pending?: boolean;
}) {
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  useEffect(() => { if (open) { setReason(''); setTyped(''); } }, [open]);
  const min = options.reason?.required ? options.reason.minLength ?? 2 : 0;
  const reasonOk = !options.reason?.required || reason.trim().length >= min;
  const typedOk = !options.typeToConfirm || typed.trim() === options.typeToConfirm;
  return (
    <BottomSheet open={open} onClose={pending ? () => {} : onClose} title={options.title}
      footer={<>
        <Button variant={options.tone ?? 'primary'} size="lg" data-primary loading={pending} disabled={!reasonOk || !typedOk} onClick={() => onConfirm(reason.trim())} className="sm:min-w-40">{options.confirmLabel}</Button>
        <Button variant="ghost" size="lg" onClick={onClose} disabled={pending}>تراجع</Button>
      </>}>
      <div className="space-y-4">
        {options.description && <div className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{options.description}</div>}
        {options.reason && (
          <TextArea label={options.reason.label} required={options.reason.required} value={reason} placeholder={options.reason.placeholder}
            onChange={(e) => setReason(e.target.value)} maxLength={1000} data-autofocus />
        )}
        {options.typeToConfirm && (
          <div className="space-y-1.5">
            <label htmlFor="type-confirm" className="block text-sm font-semibold">للتأكيد اكتب: <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono dark:bg-slate-800">{options.typeToConfirm}</span></label>
            <input id="type-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off"
              className="block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 dark:border-slate-700 dark:bg-slate-900" />
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

/** Convenience hook: const c = useConfirm(); c.ask({...}, async (reason) => {...}); <c.Dialog/> */
export function useConfirm() {
  const [state, setState] = useState<{ options: ConfirmOptions; fn: (reason: string) => Promise<void> | void } | null>(null);
  const [pending, setPending] = useState(false);
  const ask = (options: ConfirmOptions, fn: (reason: string) => Promise<void> | void) => setState({ options, fn });
  const dialog = state ? (
    <ConfirmDialog open={!!state} options={state.options} pending={pending} onClose={() => setState(null)}
      onConfirm={async (r) => {
        setPending(true);
        try { await state.fn(r); setState(null); } catch { /* caller shows error; keep dialog open */ } finally { setPending(false); }
      }} />
  ) : null;
  return { ask, dialog, close: () => setState(null) };
}
