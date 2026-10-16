'use client';
import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { ErrorState } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { ApiError } from '@/lib/api';

/** UI guard for platform super-admin screens (the backend enforces the same rule). */
export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.isSuperAdmin) {
    return (
      <div className="space-y-4">
        <ErrorState error={new ApiError(403, 'FORBIDDEN', 'هذه الصفحات متاحة لمدير المنصة فقط')} title="لا تملك صلاحية الوصول" />
        <LinkButton href="/associations" variant="outline" block>العودة إلى جمعياتي</LinkButton>
      </div>
    );
  }
  return <>{children}</>;
}
