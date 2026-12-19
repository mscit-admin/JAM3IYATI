'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  Bell, Building2, CircleUser, Dices, Ellipsis, House, LayoutDashboard, Megaphone, Users, Vote, Wallet, ShieldCheck,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { LogoMark } from './Logo';
import { ThemeToggleButton } from './ThemeToggle';
import { useNotifications } from './Notifications';
import { useAuth } from '@/lib/auth';

type NavItem = { href: string; label: string; icon: ReactNode; match: (p: string) => boolean; badge?: number };

const ASSOC_RE = /^\/associations\/([0-9a-f-]{36})(\/|$)/i;

function navFor(pathname: string, unread: number): { items: NavItem[]; context: 'member' | 'association' | 'admin' } {
  const ic = 'h-[22px] w-[22px]';
  if (pathname.startsWith('/admin')) {
    return {
      context: 'admin',
      items: [
        { href: '/admin', label: 'اللوحة', icon: <LayoutDashboard className={ic} />, match: (p) => p === '/admin' },
        { href: '/admin/associations', label: 'الجمعيات', icon: <Building2 className={ic} />, match: (p) => p.startsWith('/admin/associations') },
        { href: '/admin/ads', label: 'الإعلانات', icon: <Megaphone className={ic} />, match: (p) => /^\/admin\/(ads|advertisers|invoices|collections)/.test(p) },
        { href: '/admin/users', label: 'المستخدمون', icon: <Users className={ic} />, match: (p) => p.startsWith('/admin/users') },
        { href: '/admin/more', label: 'المزيد', icon: <Ellipsis className={ic} />, match: (p) => /^\/admin\/(more|settings|audit)/.test(p) },
      ],
    };
  }
  const m = ASSOC_RE.exec(pathname);
  if (m) {
    const base = `/associations/${m[1]}`;
    return {
      context: 'association',
      items: [
        { href: base, label: 'الرئيسية', icon: <House className={ic} />, match: (p) => p === base },
        { href: `${base}/my/contributions`, label: 'أقساطي', icon: <Wallet className={ic} />, match: (p) => p.startsWith(`${base}/my`) || p.startsWith(`${base}/pay`) },
        { href: `${base}/draws`, label: 'القرعة', icon: <Dices className={ic} />, match: (p) => p.startsWith(`${base}/draws`) || p.startsWith(`${base}/schedule`) },
        { href: `${base}/votes`, label: 'التصويت', icon: <Vote className={ic} />, match: (p) => p.startsWith(`${base}/votes`) },
        { href: `${base}/more`, label: 'المزيد', icon: <Ellipsis className={ic} />, match: (p) => !!p.slice(base.length) && !/^\/(my|pay|draws|schedule|votes)/.test(p.slice(base.length)) },
      ],
    };
  }
  return {
    context: 'member',
    items: [
      { href: '/dashboard', label: 'لوحتي', icon: <LayoutDashboard className={ic} />, match: (p) => p.startsWith('/dashboard') },
      { href: '/associations', label: 'جمعياتي', icon: <House className={ic} />, match: (p) => p.startsWith('/associations') || p.startsWith('/join') },
      { href: '/notifications', label: 'الإشعارات', icon: <Bell className={ic} />, match: (p) => p.startsWith('/notifications'), badge: unread },
      { href: '/profile', label: 'حسابي', icon: <CircleUser className={ic} />, match: (p) => p.startsWith('/profile') },
    ],
  };
}

function Badge({ n }: { n?: number }) {
  if (!n) return null;
  return <span className="absolute -top-1.5 left-1/2 ms-2 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white" aria-label={`${n} غير مقروء`}>{n > 99 ? '99+' : n}</span>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/';
  const { unread } = useNotifications();
  const { user } = useAuth();
  const { items, context } = navFor(pathname, unread);
  const home = context === 'admin' ? '/admin' : '/associations';

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:right-3 focus:top-3 focus:z-[80] focus:rounded-xl focus:bg-brand-700 focus:px-4 focus:py-2 focus:text-white">تخطٍّ إلى المحتوى</a>
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/85 print:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <Link href={home} className="flex items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" aria-label="جمعيتي — الصفحة الرئيسية">
            <LogoMark className="h-8 w-8" />
            <span className="text-lg font-extrabold text-slate-900 dark:text-white">جمعيتي</span>
            {context === 'admin' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">إدارة المنصة</span>}
          </Link>
          <div className="ms-auto flex items-center gap-1">
            {user?.isSuperAdmin && context !== 'admin' && (
              <Link href="/admin" className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950" aria-label="لوحة إدارة المنصة">
                <ShieldCheck className="h-5 w-5" /><span className="hidden sm:inline">إدارة المنصة</span>
              </Link>
            )}
            {context === 'admin' && (
              <Link href="/dashboard" className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="لوحتي الشخصية: جمعياتي ومشاركاتي">
                <CircleUser className="h-5 w-5" /><span className="hidden sm:inline">لوحتي</span>
              </Link>
            )}
            {context !== 'member' && (
              <Link href="/notifications" className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" aria-label={`الإشعارات${unread ? ` (${unread} غير مقروء)` : ''}`}>
                <Bell className="h-5 w-5" />
                {unread > 0 && <span className="absolute right-1.5 top-1.5 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}
              </Link>
            )}
            <ThemeToggleButton />
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl gap-6 lg:px-4">
        <nav aria-label="التنقل الرئيسي" className="sticky top-20 hidden h-fit w-56 shrink-0 space-y-1 py-6 lg:block print:hidden">
          {items.map((it) => {
            const active = it.match(pathname);
            return (
              <Link key={it.href} href={it.href} aria-current={active ? 'page' : undefined}
                className={cn('relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-bold transition-colors',
                  active ? 'bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-100' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')}>
                {it.icon}{it.label}
                {!!it.badge && <span className="ms-auto rounded-full bg-rose-600 px-2 text-xs text-white">{it.badge}</span>}
              </Link>
            );
          })}
        </nav>
        <main id="main" className="min-w-0 flex-1 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-5 lg:px-0 lg:pb-12 print:p-0">
          <div className="mx-auto max-w-3xl">{children}</div>
        </main>
      </div>

      <nav aria-label="التنقل السفلي" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 lg:hidden print:hidden">
        <ul className="mx-auto flex max-w-xl">
          {items.map((it) => {
            const active = it.match(pathname);
            return (
              <li key={it.href} className="flex-1">
                <Link href={it.href} aria-current={active ? 'page' : undefined}
                  className={cn('relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500',
                    active ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500 dark:text-slate-400')}>
                  <span className={cn('relative flex h-8 w-14 items-center justify-center rounded-full transition-colors', active && 'bg-brand-50 dark:bg-brand-900/50')}>
                    {it.icon}<Badge n={it.badge} />
                  </span>
                  {it.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
