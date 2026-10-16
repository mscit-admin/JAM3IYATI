'use client';
import type { ReactNode } from 'react';
import { useAssociation } from '@/lib/association';
import { ErrorState } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { ApiError } from '@/lib/api';

/** UI guard for association-admin screens. The backend enforces the same rule (403) on every endpoint. */
export default function AssociationAdminLayout({ children }: { children: ReactNode }) {
  const { id, isAdmin, dash } = useAssociation();
  if (dash && !isAdmin) {
    return (
      <div className="space-y-4" data-testid="admin-forbidden">
        <ErrorState error={new ApiError(403, 'FORBIDDEN', 'هذا القسم متاح لمدير الجمعية فقط')} title="لا تملك صلاحية الوصول" />
        <LinkButton href={`/associations/${id}`} variant="outline" block>العودة إلى الجمعية</LinkButton>
      </div>
    );
  }
  return <>{children}</>;
}
