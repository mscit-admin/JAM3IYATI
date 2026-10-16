'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApi } from '@/lib/hooks';
import type { Advertiser, AdsConfig } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { ErrorState, PageSkeleton, Alert } from '@/components/ui/States';
import { LinkButton } from '@/components/ui/Button';
import { AdForm } from '@/components/admin/AdForm';

/** Screen 16 (create). */
export default function NewAdPage() {
  const router = useRouter();
  const advs = useApi<{ advertisers: Advertiser[] }>('/admin/advertisers');
  const cfg = useApi<AdsConfig>('/admin/ads/config');
  const [def, setDef] = useState<string | undefined>();
  const [ready, setReady] = useState(false);
  useEffect(() => { setDef(new URLSearchParams(window.location.search).get('advertiserId') ?? undefined); setReady(true); }, []);
  const err = advs.error ?? cfg.error;
  return (
    <div>
      <PageHeader title="إعلان جديد" subtitle="يُحفظ كمسودة، ثم يُرفع البانر ويُعتمد العقد" back="/admin/ads" />
      {err ? <ErrorState error={err} /> : !advs.data || !cfg.data || !ready ? <PageSkeleton /> : advs.data.advertisers.length === 0 ? (
        <Alert tone="warning" title="لا يوجد معلنون">أضف معلناً أولاً. <LinkButton href="/admin/advertisers/new" size="sm" className="ms-2">إضافة معلن</LinkButton></Alert>
      ) : <AdForm advertisers={advs.data.advertisers.filter((a) => a.status === 'active')} config={cfg.data} defaultAdvertiserId={def} onSaved={(id) => router.replace(`/admin/ads/${id}`)} />}
    </div>
  );
}
