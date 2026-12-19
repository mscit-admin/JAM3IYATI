'use client';
import type { ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { AssociationProvider, useAssociation } from '@/lib/association';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { ShieldCheck } from 'lucide-react';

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
  return (
    <>
      {dash?.platformView && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100" data-testid="platform-view-banner">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
          <span>اطلاع وإدارة بصلاحية مدير المنصة — لست عضواً في هذه الجمعية</span>
        </div>
      )}
      {children}
    </>
  );
}

export default function AssociationLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return (
    <AssociationProvider id={id} key={id}>
      <Gate>{children}</Gate>
    </AssociationProvider>
  );
}
