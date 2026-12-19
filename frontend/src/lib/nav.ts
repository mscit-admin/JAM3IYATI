'use client';
import { useEffect, useState } from 'react';
/** Safe post-login redirect target from ?next= (same-origin paths only). */
export function nextParam(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const n = new URLSearchParams(window.location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') ? n : fallback;
}

/** Appends the current ?next= (if any) to another auth page, so an invitation link survives login → register → verify. */
export function withNext(path: string): string {
  if (typeof window === 'undefined') return path;
  const n = new URLSearchParams(window.location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') ? `${path}?next=${encodeURIComponent(n)}` : path;
}

export function homeFor(user: { isSuperAdmin: boolean } | null): string {
  return user?.isSuperAdmin ? '/admin' : '/associations';
}

/** Client-only variant for links rendered on the page (avoids server/client href mismatch). */
export function useNextHref(path: string): string {
  const [href, setHref] = useState(path);
  useEffect(() => setHref(withNext(path)), [path]);
  return href;
}
