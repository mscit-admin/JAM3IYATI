'use client';
import type { ReactNode } from 'react';
import { cn } from './cn';

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Shown as card title on mobile. */
  primary?: boolean;
  /** Hide on mobile card. */
  hideOnMobile?: boolean;
  align?: 'start' | 'end';
  className?: string;
};

/** Responsive list: stacked cards on phones, a table on wider screens. */
export function DataList<T>({ rows, columns, rowKey, onRowClick, empty, actions, caption }: {
  rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty?: ReactNode; actions?: (r: T) => ReactNode; caption?: string;
}) {
  if (!rows.length) return <>{empty ?? null}</>;
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const rest = columns.filter((c) => c !== primary && !c.hideOnMobile);
  return (
    <>
      <ul className="space-y-2.5 md:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={rowKey(r)}>
            <div role={onRowClick ? 'button' : undefined} tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(r); } } : undefined}
              className={cn('rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-slate-800 dark:bg-slate-900',
                onRowClick && 'cursor-pointer transition hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500')}>
              <div className="mb-2 font-bold text-slate-900 dark:text-white">{primary.render(r)}</div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                {rest.map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{c.header}</dt>
                    <dd className="break-words text-sm text-slate-800 dark:text-slate-200">{c.render(r)}</dd>
                  </div>
                ))}
              </dl>
              {actions && <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>{actions(r)}</div>}
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card dark:border-slate-800 dark:bg-slate-900 md:block">
        <table className="w-full text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            <tr>
              {columns.map((c) => <th key={c.key} scope="col" className={cn('px-4 py-3 text-start font-bold', c.align === 'end' && 'text-end')}>{c.header}</th>)}
              {actions && <th scope="col" className="px-4 py-3 text-start font-bold">إجراءات</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cn(onRowClick && 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50')}>
                {columns.map((c) => <td key={c.key} className={cn('px-4 py-3 align-middle', c.align === 'end' && 'text-end', c.className)}>{c.render(r)}</td>)}
                {actions && <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}><div className="flex flex-wrap gap-2">{actions(r)}</div></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
