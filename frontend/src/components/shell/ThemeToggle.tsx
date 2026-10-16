'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { applyTheme, getThemePref, setThemePref, type ThemePref } from '@/lib/theme';
import { cn } from '@/components/ui/cn';

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>('system');
  useEffect(() => {
    setPref(getThemePref());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => { if (getThemePref() === 'system') applyTheme('system'); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return { pref, set: (p: ThemePref) => { setThemePref(p); setPref(p); } };
}

/** Cycles system → light → dark (header). */
export function ThemeToggleButton() {
  const { pref, set } = useTheme();
  const next: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
  const label = { system: 'المظهر: تلقائي', light: 'المظهر: فاتح', dark: 'المظهر: داكن' }[pref];
  return (
    <button type="button" onClick={() => set(next[pref])} aria-label={`${label} — اضغط للتغيير`} title={label}
      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-slate-300 dark:hover:bg-slate-800">
      {pref === 'dark' ? <Moon className="h-5 w-5" /> : pref === 'light' ? <Sun className="h-5 w-5" /> : <Monitor className="h-5 w-5" />}
    </button>
  );
}

/** Segmented selector (profile). */
export function ThemeSelector() {
  const { pref, set } = useTheme();
  const opts: { v: ThemePref; l: string; i: ReactNode }[] = [
    { v: 'system', l: 'تلقائي', i: <Monitor className="h-4 w-4" /> }, { v: 'light', l: 'فاتح', i: <Sun className="h-4 w-4" /> }, { v: 'dark', l: 'داكن', i: <Moon className="h-4 w-4" /> },
  ];
  return (
    <div role="radiogroup" aria-label="مظهر التطبيق" className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
      {opts.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={pref === o.v} onClick={() => set(o.v)}
          className={cn('inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-sm font-bold',
            pref === o.v ? 'bg-white text-brand-800 shadow-sm dark:bg-slate-900 dark:text-brand-200' : 'text-slate-600 dark:text-slate-300')}>
          {o.i}{o.l}
        </button>
      ))}
    </div>
  );
}
