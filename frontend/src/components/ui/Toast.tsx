'use client';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { CircleCheck, CircleAlert, Info, X } from 'lucide-react';
import { cn } from './cn';

type Toast = { id: number; tone: 'success' | 'error' | 'info'; text: string };
type Ctx = { show: (text: string, tone?: Toast['tone']) => void; success: (t: string) => void; error: (t: string) => void };

const ToastCtx = createContext<Ctx | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const remove = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setItems((l) => [...l.slice(-2), { id, tone, text }]);
    setTimeout(() => remove(id), tone === 'error' ? 6500 : 4000);
  }, [remove]);
  const value = useMemo(() => ({ show, success: (t: string) => show(t, 'success'), error: (t: string) => show(t, 'error') }), [show]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex flex-col items-center gap-2 px-4 pt-[max(12px,env(safe-area-inset-top))]" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'}
            className={cn('pointer-events-auto flex w-full max-w-md animate-fade-in items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-lg',
              t.tone === 'success' && 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100',
              t.tone === 'error' && 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100',
              t.tone === 'info' && 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100')}>
            {t.tone === 'success' ? <CircleCheck className="h-5 w-5 shrink-0" aria-hidden /> : t.tone === 'error' ? <CircleAlert className="h-5 w-5 shrink-0" aria-hidden /> : <Info className="h-5 w-5 shrink-0" aria-hidden />}
            <span className="flex-1 leading-relaxed">{t.text}</span>
            <button type="button" onClick={() => remove(t.id)} aria-label="إغلاق التنبيه" className="-m-1 rounded-lg p-1 opacity-70 hover:opacity-100"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast(): Ctx {
  const c = useContext(ToastCtx);
  if (!c) throw new Error('useToast outside ToastProvider');
  return c;
}
