import { expect, type APIRequestContext, type Page } from '@playwright/test';
import path from 'node:path';

export const PASSWORD = 'Demo-Pass-2026';
export const PHONES = { superAdmin: '0910000000', admin: '0910000001', member: '0920000001' } as const;
export const AUTH_DIR = path.join(__dirname, '.auth');
export const authFile = (role: keyof typeof PHONES) => path.join(AUTH_DIR, `${role}.json`);
export const FIXTURE_RECEIPT = path.join(__dirname, 'fixtures', 'receipt.png');
export const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots');

/** Mutating API calls need the CSRF header (and same-origin Origin). */
export const H = { 'X-Requested-With': 'jam3iyati', Origin: 'http://localhost:3000' };

export async function apiJson<T>(req: APIRequestContext, url: string): Promise<T> {
  const r = await req.get(url);
  expect(r.ok(), `${url} → ${r.status()}`).toBeTruthy();
  return (await r.json()) as T;
}

export async function friendsAssociation(req: APIRequestContext) {
  const r = await apiJson<{ associations: { id: string; name: string; myRole: string; status: string }[] }>(req, '/api/me/associations');
  const a = r.associations.find((x) => x.name === 'جمعية الأصدقاء الشهرية');
  expect(a, 'seeded association "جمعية الأصدقاء الشهرية" must exist').toBeTruthy();
  return a!;
}

/** No horizontal page overflow. */
export async function expectNoHorizontalOverflow(page: Page) {
  const r = await page.evaluate(() => ({ sw: document.scrollingElement!.scrollWidth, iw: window.innerWidth }));
  expect(r.sw, `scrollWidth ${r.sw} > innerWidth ${r.iw}`).toBeLessThanOrEqual(r.iw);
}

export function randomPhone() {
  return `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
}

/**
 * Test-data hygiene: the association manager rejects the member's leftover *test* submissions so the
 * payment flow always has a payable obligation (repeated runs otherwise leave them pending forever).
 */
export async function clearPendingTestPayments(baseURL: string | undefined, associationId: string) {
  const { request } = await import('@playwright/test');
  const admin = await request.newContext({ baseURL, storageState: authFile('admin') });
  try {
    const r = await (await admin.get(`/api/associations/${associationId}/payments?status=pending`)).json() as { payments?: { id: string; member?: { phone: string } }[] };
    for (const p of r.payments ?? []) {
      if (p.member?.phone !== PHONES.member) continue;
      await admin.post(`/api/associations/${associationId}/payments/${p.id}/review`, { data: { action: 'reject', note: 'تنظيف بيانات الاختبار الآلي' }, headers: H });
    }
  } finally {
    await admin.dispose();
  }
}
