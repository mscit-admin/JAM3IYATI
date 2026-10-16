'use client';
import { useEffect, useState } from 'react';
import { api, apiUrl } from '@/lib/api';

type Placement = 'home_top' | 'association_footer' | 'notifications';
type ServedAd = { id: string; title: string; width: number; height: number; hasLink: boolean };

/**
 * Advertising slot. ONLY allowed on: /associations (home_top), the association dashboard footer
 * (association_footer) and /notifications (notifications). Never render on payment, review, draw,
 * voting, payout or confirmation screens.
 */
export function AdSlot({ placement, className }: { placement: Placement; className?: string }) {
  const [ad, setAd] = useState<ServedAd | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ ads: ServedAd[] }>(`/ads/serve?placement=${placement}`).then((r) => { if (alive) setAd(r.ads[0] ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [placement]);
  if (!ad) return null;

  const open = async () => {
    if (!ad.hasLink) return;
    // Open synchronously (popup blockers), then navigate once the click is recorded.
    const w = window.open('about:blank', '_blank');
    try {
      const r = await api<{ url: string }>(`/ads/${ad.id}/click`, { method: 'POST' });
      if (w) { w.opener = null; w.location.href = r.url; } else window.location.href = r.url;
    } catch { w?.close(); }
  };

  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={apiUrl(`/ads/${ad.id}/banner`)} alt={ad.title} width={ad.width} height={ad.height} loading="lazy" className="h-auto w-full rounded-xl object-cover" style={{ aspectRatio: `${ad.width} / ${ad.height}` }} />
  );
  return (
    <aside className={className} aria-label="مساحة إعلانية" data-testid={`ad-slot-${placement}`}>
      <div className="mb-1 text-[10px] font-semibold tracking-wide text-slate-400">إعلان</div>
      {ad.hasLink
        ? <button type="button" onClick={open} className="block w-full overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" aria-label={`إعلان: ${ad.title} (يفتح في نافذة جديدة)`}>{img}</button>
        : img}
    </aside>
  );
}
