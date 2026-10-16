'use client';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { AdvertiserForm } from '@/components/admin/AdvertiserForm';

export default function NewAdvertiserPage() {
  const router = useRouter();
  return (
    <div>
      <PageHeader title="معلن جديد" back="/admin/advertisers" />
      <Card><AdvertiserForm onSaved={(id) => router.replace(`/admin/advertisers/${id}`)} /></Card>
    </div>
  );
}
