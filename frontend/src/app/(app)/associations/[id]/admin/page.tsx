'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAssociation } from '@/lib/association';

export default function AdminHub() {
  const { id } = useAssociation();
  const router = useRouter();
  useEffect(() => { router.replace(`/associations/${id}/more`); }, [id, router]);
  return null;
}
