'use client';
import { useEffect, useRef } from 'react';
import { useNow } from '@/lib/hooks';

function split(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Countdown to a target instant. `offset` = serverNow - clientNow (ms) for server-authoritative timing. */
export function Countdown({ target, offset = 0, size = 'md', onDone, label }: { target: string | number; offset?: number; size?: 'md' | 'xl'; onDone?: () => void; label?: string }) {
  const now = useNow(250, offset);
  const ms = new Date(target).getTime() - now;
  const fired = useRef(false);
  const done = ms <= 0;
  useEffect(() => {
    if (done && !fired.current) { fired.current = true; onDone?.(); }
    if (!done) fired.current = false;
  }, [done, onDone]);
  const { d, h, m, s } = split(ms);
  const z = (n: number) => String(n).padStart(2, '0');
  if (size === 'xl') {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return (
      <div className="text-center" aria-live="polite" aria-label={label ?? 'العد التنازلي'}>
        <div className="text-7xl font-black tabular-nums text-brand-700 dark:text-brand-300 sm:text-8xl" dir="ltr">{total > 99 ? `${z(m + h * 60)}:${z(s)}` : total}</div>
      </div>
    );
  }
  const parts = [d > 0 && { v: d, l: 'يوم' }, { v: h, l: 'ساعة' }, { v: m, l: 'دقيقة' }, { v: s, l: 'ثانية' }].filter(Boolean) as { v: number; l: string }[];
  return (
    <div className="flex gap-2" aria-label={label ?? 'الوقت المتبقي'} role="timer">
      {parts.map((p) => (
        <div key={p.l} className="min-w-[56px] rounded-xl bg-slate-100 px-2 py-1.5 text-center dark:bg-slate-800">
          <div className="text-lg font-extrabold tabular-nums">{z(p.v)}</div>
          <div className="text-[10px] font-semibold text-slate-500">{p.l}</div>
        </div>
      ))}
    </div>
  );
}
