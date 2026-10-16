'use client';
import { Fragment, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { Notification } from '@/lib/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { FilterChips } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useNotifications } from '@/components/shell/Notifications';
import { AdSlot } from '@/components/AdSlot';
import { fmtRelative } from '@/lib/format';
import { cn } from '@/components/ui/cn';
import { ApiError } from '@/lib/api';

export default function NotificationsPage() {
  const router = useRouter();
  const toast = useToast();
  const { setUnread, unread, lastEventAt } = useNotifications();
  const [items, setItems] = useState<Notification[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const load = async (before?: string) => {
    const q = new URLSearchParams();
    if (before) q.set('before', before);
    if (filter === 'unread') q.set('unreadOnly', 'true');
    const r = await api<{ unread: number; notifications: Notification[] }>(`/notifications?${q}`);
    setUnread(r.unread);
    setHasMore(r.notifications.length === 50);
    return r.notifications;
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    load().then((n) => { if (alive) { setItems(n); setError(null); } }).catch((e) => alive && setError(e)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, lastEventAt]);

  const markRead = async (ids: string[] | 'all') => {
    try {
      await api('/notifications/read', { body: ids === 'all' ? { all: true } : { ids } });
      setItems((l) => l.map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, read: true } : n)));
      setUnread(ids === 'all' ? 0 : Math.max(0, unread - ids.length));
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const open = (n: Notification) => {
    if (!n.read) void markRead([n.id]);
    if (n.link && n.link.startsWith('/')) router.push(n.link);
  };

  return (
    <div>
      <PageHeader title="الإشعارات" subtitle={unread ? `${unread} إشعار غير مقروء` : 'لا توجد إشعارات غير مقروءة'}
        actions={unread > 0 && <Button variant="secondary" size="sm" icon={<CheckCheck className="h-4 w-4" />} onClick={() => markRead('all')}>تعليم الكل كمقروء</Button>} />
      <div className="mb-4">
        <FilterChips label="تصفية الإشعارات" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'الكل' }, { value: 'unread', label: 'غير المقروءة' }]} />
      </div>
      {loading ? <PageSkeleton cards={4} /> : error ? <ErrorState error={error} /> : items.length === 0 ? (
        <>
          <EmptyState icon={<Bell className="h-6 w-6" />} title="لا توجد إشعارات" description="ستظهر هنا تنبيهات الأقساط والقرعة والتصويت والصرف." />
          <AdSlot placement="notifications" className="mt-6" />
        </>
      ) : (
        <ul className="space-y-2.5">
          {items.map((n, i) => (
            <Fragment key={n.id}>
              <li>
                <button type="button" onClick={() => open(n)}
                  className={cn('flex w-full items-start gap-3 rounded-2xl border p-4 text-start transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                    n.read ? 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900' : 'border-brand-200 bg-brand-50/70 dark:border-brand-800 dark:bg-brand-950/40')}>
                  <span className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-brand-600')} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-bold text-slate-900 dark:text-white">{n.title}</span>
                      <span className="text-xs text-slate-500">{fmtRelative(n.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block text-sm leading-relaxed text-slate-600 dark:text-slate-300">{n.body}</span>
                    {n.association && <span className="mt-1 block text-xs font-semibold text-brand-700 dark:text-brand-300">{n.association.name}</span>}
                    {!n.read && <span className="sr-only">(غير مقروء)</span>}
                  </span>
                </button>
              </li>
              {i === 2 && <li><AdSlot placement="notifications" /></li>}
            </Fragment>
          ))}
          {items.length < 3 && <li><AdSlot placement="notifications" /></li>}
        </ul>
      )}
      {hasMore && !loading && (
        <Button variant="outline" block className="mt-4" loading={more} onClick={async () => {
          setMore(true);
          try { const n = await load(items[items.length - 1].createdAt); setItems((l) => [...l, ...n]); } catch (e) { toast.error(errorMessage(e)); } finally { setMore(false); }
        }}>عرض المزيد</Button>
      )}
    </div>
  );
}
