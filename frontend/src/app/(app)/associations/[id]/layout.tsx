'use client';
import type { ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { AssociationProvider, useAssociation } from '@/lib/association';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';

function Gate({ children }: { children: ReactNode }) {
  const { dash, error, loading, reload } = useAssociation();
  if (loading && !dash) return <PageSkeleton />;
  if (error && !dash) {
    return (
      <div className="space-y-4">
        <ErrorState error={error} onRetry={reload} />
        <LinkButton href="/associations" variant="outline" block>العودة إلى جمعياتي</LinkButton>
      </div>
    );
  }
  return <>{children}</>;
}

export default function AssociationLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return (
    <AssociationProvider id={id} key={id}>
      <Gate>{children}</Gate>
    </AssociationProvider>
  );
}
