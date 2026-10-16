'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useToast } from '@/components/ui/Toast';

type Ctx = { unread: number; setUnread: (n: number) => void; refreshUnread: () => Promise<void>; lastEventAt: number };
const NotifCtx = createContext<Ctx>({ unread: 0, setUnread: () => {}, refreshUnread: async () => {}, lastEventAt: 0 });

/** Unread badge + realtime `notification` socket events (private per-user channel). */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [unread, setUnread] = useState(0);
  const [lastEventAt, setLast] = useState(0);
  const toast = useToast();
  const refreshUnread = useCallback(async () => {
    try { const r = await api<{ unread: number }>('/notifications?unreadOnly=true'); setUnread(r.unread); } catch { /* ignore */ }
  }, []);
  useEffect(() => { void refreshUnread(); }, [refreshUnread]);
  useEffect(() => {
    const s = getSocket();
    const on = (n: { title: string }) => { setUnread((u) => u + 1); setLast(Date.now()); toast.show(n.title, 'info'); };
    s.on('notification', on);
    return () => { s.off('notification', on); };
  }, [toast]);
  const value = useMemo(() => ({ unread, setUnread, refreshUnread, lastEventAt }), [unread, refreshUnread, lastEventAt]);
  return <NotifCtx.Provider value={value}>{children}</NotifCtx.Provider>;
}

export const useNotifications = () => useContext(NotifCtx);
