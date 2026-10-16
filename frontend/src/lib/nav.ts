/** Safe post-login redirect target from ?next= (same-origin paths only). */
export function nextParam(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const n = new URLSearchParams(window.location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') ? n : fallback;
}

export function homeFor(user: { isSuperAdmin: boolean } | null): string {
  return user?.isSuperAdmin ? '/admin' : '/associations';
}
