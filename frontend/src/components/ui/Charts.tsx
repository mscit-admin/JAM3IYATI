import { formatAmount, safeMinor } from '@/lib/money';

/** Lightweight SVG bar chart for money series (values are exact strings; bigint scaled for geometry only). */
export function BarChart({ data, label, height = 180 }: { data: { label: string; value: string }[]; label: string; height?: number }) {
  if (!data.length) return <p className="py-6 text-center text-sm text-slate-500">لا توجد بيانات للعرض</p>;
  const vals = data.map((d) => safeMinor(d.value));
  const max = vals.reduce((a, b) => (b > a ? b : a), 0n) || 1n;
  const w = 100 / data.length;
  return (
    <figure>
      <svg viewBox={`0 0 100 ${height / 2}`} preserveAspectRatio="none" className="h-44 w-full" role="img" aria-label={label}>
        {vals.map((v, i) => {
          const h = Number((v * 1000n) / max) / 1000 * (height / 2 - 4);
          return (
            <g key={i}>
              <rect x={i * w + w * 0.18} y={height / 2 - h} width={w * 0.64} height={Math.max(h, 0.5)} rx={1.2} className="fill-brand-600 dark:fill-brand-400">
                <title>{`${data[i].label}: ${formatAmount(data[i].value)} د.ل`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 grid text-center text-[10px] text-slate-500" style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0,1fr))` }} dir="ltr">
        {data.map((d) => <span key={d.label} className="truncate">{d.label}</span>)}
      </figcaption>
    </figure>
  );
}

const PALETTE = ['#0f766e', '#f59e0b', '#0ea5e9', '#8b5cf6', '#e11d48', '#64748b'];

/** Donut chart; `segments` values are money strings or plain numbers. */
export function DonutChart({ segments, label, center }: { segments: { label: string; value: string | number; color?: string }[]; label: string; center?: string }) {
  const vals = segments.map((s) => (typeof s.value === 'number' ? BigInt(Math.round(s.value * 1000)) : safeMinor(s.value)));
  const total = vals.reduce((a, b) => a + b, 0n);
  const r = 15.915; // circumference ≈ 100
  let acc = 0;
  return (
    <figure className="flex flex-col items-center gap-4 sm:flex-row">
      <svg viewBox="0 0 42 42" className="h-36 w-36 shrink-0 -rotate-90" role="img" aria-label={label}>
        <circle cx="21" cy="21" r={r} fill="none" strokeWidth="6" className="stroke-slate-200 dark:stroke-slate-800" />
        {total > 0n && vals.map((v, i) => {
          const pct = Number((v * 10000n) / total) / 100;
          const el = <circle key={i} cx="21" cy="21" r={r} fill="none" strokeWidth="6" stroke={segments[i].color ?? PALETTE[i % PALETTE.length]}
            strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={-acc}><title>{`${segments[i].label}: ${pct.toFixed(1)}%`}</title></circle>;
          acc += pct;
          return el;
        })}
        {center && <text x="21" y="21" textAnchor="middle" dominantBaseline="central" className="rotate-90 fill-slate-900 text-[6px] font-bold dark:fill-white" transform="rotate(90 21 21)">{center}</text>}
      </svg>
      <figcaption className="w-full space-y-1.5 text-sm">
        {segments.map((s, i) => (
          <div key={s.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: s.color ?? PALETTE[i % PALETTE.length] }} aria-hidden />{s.label}</span>
            <span className="font-bold tabular-nums" dir="ltr">{typeof s.value === 'number' ? s.value : formatAmount(s.value)}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}
