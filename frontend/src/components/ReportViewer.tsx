'use client';
import { FileSpreadsheet, FileText, Download } from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { apiUrl } from '@/lib/api';
import type { ReportData } from '@/lib/types';
import { DataList, type Column } from '@/components/ui/DataList';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { formatAmount, CURRENCY } from '@/lib/money';

/** Renders a backend report (JSON) as a responsive table with PDF / Excel / CSV downloads. */
export function ReportViewer({ path, query = '' }: { path: string; query?: string }) {
  const sep = query ? `&${query}` : '';
  const { data, error, loading, reload } = useApi<ReportData>(`${path}?format=json${sep}`);
  if (loading && !data) return <PageSkeleton cards={3} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const cols: Column<Record<string, unknown> & { __i: number }>[] = data.columns.map((c, i) => ({
    key: c.key, header: c.label, primary: i === 0,
    render: (r) => c.money ? <span className="tabular-nums" dir="ltr">{formatAmount(String(r[c.key] ?? ''))}</span> : String(r[c.key] ?? '—'),
  }));
  const rows = data.rows.map((r, i) => ({ ...r, __i: i }));
  const dl = (fmt: string) => apiUrl(`${path}?format=${fmt}${sep}`);
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">{data.title}</h2>
            {data.subtitle && <p className="text-sm text-slate-500">{data.subtitle}</p>}
            <p className="mt-1 text-xs text-slate-500">{data.rows.length} سجل · المبالغ بالدينار الليبي</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton href={dl('pdf')} download variant="outline" size="sm" icon={<FileText className="h-4 w-4" />}>PDF</LinkButton>
            <LinkButton href={dl('xlsx')} download variant="outline" size="sm" icon={<FileSpreadsheet className="h-4 w-4" />}>Excel</LinkButton>
            <LinkButton href={dl('csv')} download variant="outline" size="sm" icon={<Download className="h-4 w-4" />}>CSV</LinkButton>
          </div>
        </div>
        {data.summary && (
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {data.summary.map((s) => (
              <div key={s.label} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <div className="text-xs text-slate-500">{s.label}</div>
                <div className="font-extrabold tabular-nums"><span dir="ltr">{formatAmount(s.value)}</span> <span className="text-xs text-slate-500">{CURRENCY}</span></div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <DataList rows={rows} columns={cols} rowKey={(r) => String(r.__i)} caption={data.title} empty={<EmptyState title="لا توجد بيانات في هذا التقرير" />} />
    </div>
  );
}
