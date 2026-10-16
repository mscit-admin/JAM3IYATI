'use client';
import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { AppShell } from '@/components/shell/AppShell';
import { NotificationsProvider } from '@/components/shell/Notifications';
import { LogoMark } from '@/components/shell/Logo';

export default function AuthedLayout({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname ?? '/associations')}`);
  }, [loading, user, router, pathname]);

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <LogoMark className="h-14 w-14 animate-pulse" />
        <span className="sr-only">جارٍ التحميل…</span>
      </div>
    );
  }
  return (
    <NotificationsProvider>
      <AppShell>{children}</AppShell>
    </NotificationsProvider>
  );
}
