'use client';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { Dashboard } from './types';
import { useApi } from './hooks';
import { getSocket } from './socket';
import type { ApiError } from './api';

type Ctx = { id: string; dash: Dashboard | null; error: ApiError | null; loading: boolean; reload: () => Promise<void>; isAdmin: boolean };
const AssocCtx = createContext<Ctx | null>(null);

/** Loads the association dashboard once per association visit and keeps it fresh via realtime events. */
export function AssociationProvider({ id, children }: { id: string; children: ReactNode }) {
  const { data, error, loading, reload } = useApi<Dashboard>(`/associations/${id}`);
  useEffect(() => {
    if (!data) return;
    const s = getSocket();
    const join = () => s.emit('association:join', id, () => {});
    join();
    s.on('connect', join);
    const refresh = () => { void reload(); };
    s.on('association:updated', refresh);
    s.on('collection:updated', refresh);
    s.on('draw:scheduled', refresh);
    s.on('draw:completed', refresh);
    return () => {
      s.off('connect', join);
      s.off('association:updated', refresh);
      s.off('collection:updated', refresh);
      s.off('draw:scheduled', refresh);
      s.off('draw:completed', refresh);
    };
  }, [id, !!data, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  return <AssocCtx.Provider value={{ id, dash: data, error, loading, reload, isAdmin: data?.myRole === 'admin' }}>{children}</AssocCtx.Provider>;
}

export function useAssociation(): Ctx {
  const c = useContext(AssocCtx);
  if (!c) throw new Error('useAssociation outside provider');
  return c;
}
