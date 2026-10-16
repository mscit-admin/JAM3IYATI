import type { ReactNode } from 'react';
import Link from 'next/link';
import { LogoMark } from '@/components/shell/Logo';
import { ThemeToggleButton } from '@/components/shell/ThemeToggle';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-brand-50 via-slate-50 to-slate-50 dark:from-slate-900 dark:via-slate-950 dark:to-slate-950">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 pt-[max(12px,env(safe-area-inset-top))]">
        <Link href="/" className="flex items-center gap-2 py-2" aria-label="جمعيتي">
          <LogoMark className="h-9 w-9" />
          <span className="text-xl font-extrabold text-slate-900 dark:text-white">جمعيتي</span>
        </Link>
        <ThemeToggleButton />
      </header>
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-4">{children}</main>
      <footer className="px-4 pb-6 text-center text-xs text-slate-500">© جمعيتي — إدارة الجمعيات المالية بثقة وشفافية</footer>
    </div>
  );
}
