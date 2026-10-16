/** Thin fetch wrapper for the Jam3iyati backend (same-origin via the Next.js /api rewrite). */

export type ApiErrorDetail = { path: string; message: string };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: ApiErrorDetail[]) {
    super(message);
  }
  /** Field → message map for validation errors. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details ?? []) if (d.path && !out[d.path]) out[d.path] = d.message;
    return out;
  }
}

type Opts = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  form?: FormData;
  idempotencyKey?: string;
  signal?: AbortSignal;
};

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = { Accept: 'application/json' };
  // CSRF guard required by the backend on every state-changing request.
  if (method !== 'GET') headers['X-Requested-With'] = 'jam3iyati';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  } else if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    body = '{}';
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body, credentials: 'include', signal: opts.signal, cache: 'no-store' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', 'تعذر الاتصال بالخادم. تحقق من اتصالك بالإنترنت ثم أعد المحاولة');
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try { json = JSON.parse(text); } catch { json = null; }
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: ApiErrorDetail[] } } | null)?.error;
    const fallback = res.status === 401 ? 'يجب تسجيل الدخول' : res.status === 403 ? 'ليست لديك صلاحية لهذا الإجراء'
      : res.status === 404 ? 'العنصر غير موجود' : res.status === 429 ? 'عدد كبير من الطلبات. حاول بعد قليل' : 'حدث خطأ غير متوقع';
    const details = Array.isArray(err?.details) ? err.details : undefined;
    throw new ApiError(res.status, err?.code ?? `HTTP_${res.status}`, err?.message ?? fallback, details);
  }
  return json as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'VALIDATION_ERROR' && e.details?.length) return `${e.message}: ${e.details.map((d) => d.message).join('، ')}`;
    return e.message;
  }
  return 'حدث خطأ غير متوقع';
}

/** Absolute API URL for links/downloads (GET only; the session cookie is same-origin). */
export const apiUrl = (path: string) => `/api${path}`;
