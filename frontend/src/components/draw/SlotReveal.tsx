'use client';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/components/ui/cn';

/**
 * Slot-machine style name display. PURELY COSMETIC: while `spinning` it cycles through participant
 * names; when `landed` changes it stops on exactly that name, which always comes from the server.
 * The animation never selects or influences anything.
 */
export function SlotReveal({ names, landed, spinning }: { names: string[]; landed: string | null; spinning: boolean }) {
  const [shown, setShown] = useState<string>(landed ?? names[0] ?? '');
  const [reduced, setReduced] = useState(false);
  const i = useRef(0);
  useEffect(() => { setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches); }, []);
  useEffect(() => {
    if (!spinning || names.length === 0) { if (landed) setShown(landed); return; }
    if (reduced) { setShown('…'); return; }
    const t = setInterval(() => {
      i.current = (i.current + 1 + Math.floor(Math.random() * 3)) % names.length;
      setShown(names[i.current]);
    }, 85);
    return () => clearInterval(t);
  }, [spinning, names, landed, reduced]);

  return (
    <div className="relative mx-auto flex h-28 w-full max-w-xl items-center justify-center overflow-hidden rounded-3xl border-4 border-amber-300 bg-gradient-to-b from-slate-900 to-slate-800 px-4 shadow-inner sm:h-36" aria-hidden={spinning}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-black/50 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/50 to-transparent" />
      <span key={spinning ? 'spin' : `land-${landed}`}
        className={cn('truncate text-center text-3xl font-black sm:text-5xl', spinning ? 'text-slate-300 blur-[0.5px]' : 'animate-pop text-amber-300')}>
        {shown}
      </span>
    </div>
  );
}
