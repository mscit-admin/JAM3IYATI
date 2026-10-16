import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeftRight } from 'lucide-react';
import type { Swap } from '@/lib/types';
import { Card } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { fmtDateTime } from '@/lib/format';

export function SwapCard({ s, children, assocId }: { s: Swap; children?: ReactNode; assocId: string }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-extrabold">
          <span>الدورة {s.requester.roundNo}</span><ArrowLeftRight className="h-4 w-4 text-slate-400" aria-label="مع" /><span>الدورة {s.target.roundNo}</span>
        </div>
        <StatusBadge kind="swap" status={s.status} />
      </div>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{s.requester.fullName} ↔ {s.target.fullName}</p>
      <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-sm dark:bg-slate-800">السبب: {s.reason}</p>
      {s.rejectionReason && <p className="mt-2 text-sm text-rose-700 dark:text-rose-300">{s.rejectionReason}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{fmtDateTime(s.createdAt)}</span>
        {s.votingSessionId && <Link className="font-bold text-brand-700 dark:text-brand-300" href={`/associations/${assocId}/votes/${s.votingSessionId}`}>عرض التصويت</Link>}
      </div>
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </Card>
  );
}

