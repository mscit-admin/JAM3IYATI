'use client';
import { useState } from 'react';
import { useAssociation } from '@/lib/association';
import { useApi } from '@/lib/hooks';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select, Input } from '@/components/ui/Field';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { ReportViewer } from '@/components/ReportViewer';
import { ASSOC_REPORTS } from '@/lib/labels';

/** Screen 36: association reports (list filtered by role on the server). */
export default function ReportsPage() {
  const { id } = useAssociation();
  const { data, error, loading } = useApi<{ reports: string[] }>(`/associations/${id}/reports`);
  const [key, setKey] = useState<string>('');
  const [round, setRound] = useState('');
  const k = key || data?.reports[0] || '';
  return (
    <div>
      <PageHeader title="التقارير" subtitle="عرض التقارير وتنزيلها بصيغ PDF وExcel وCSV" back={`/associations/${id}/more`} />
      {loading ? <PageSkeleton cards={1} /> : error ? <ErrorState error={error} /> : data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <Select label="التقرير" value={k} onChange={(e) => setKey(e.target.value)}
              options={data.reports.map((r) => ({ value: r, label: ASSOC_REPORTS[r]?.title ?? r }))} hint={ASSOC_REPORTS[k]?.desc} />
            {k === 'contributions' && <Input label="رقم الدورة (اختياري)" inputMode="numeric" value={round} onChange={(e) => setRound(e.target.value.replace(/\D/g, ''))} />}
          </div>
          {k && <ReportViewer key={`${k}-${round}`} path={`/associations/${id}/reports/${k}`} query={k === 'contributions' && round ? `roundNo=${round}` : ''} />}
        </div>
      )}
    </div>
  );
}
