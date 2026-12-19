import { test, expect, devices, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { apiJson, authFile, FIXTURE_RECEIPT, friendsAssociation, SCREENSHOT_DIR, clearPendingTestPayments } from './helpers';

// Captures documentation screenshots (light + dark) once, on the iPhone 13 project.
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'iphone-13', 'runs once'); });
test.setTimeout(180_000);

async function ctx(browser: Browser, role: 'member' | 'admin' | 'superAdmin' | null, dark = false) {
  const c = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar-LY', timezoneId: 'Africa/Tripoli', colorScheme: dark ? 'dark' : 'light', ...(role ? { storageState: authFile(role) } : {}) });
  return c.newPage();
}
async function shot(page: Page, name: string, full = false) {
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`), fullPage: full });
}

test('capture key screens', async ({ browser }) => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  let p = await ctx(browser, null);
  await p.goto('/'); await shot(p, '01-welcome-light');
  await p.goto('/login'); await shot(p, '02-login-light');
  await p.context().close();

  p = await ctx(browser, 'member');
  const a = await friendsAssociation(p.request);
  await clearPendingTestPayments(test.info().project.use.baseURL, a.id);
  const draws = await apiJson<{ sessions: { id: string; status: string }[] }>(p.request, `/api/associations/${a.id}/draws`);
  const done = draws.sessions.find((s) => s.status === 'completed');
  await p.goto('/associations'); await shot(p, '03-my-associations-light');
  await p.goto(`/associations/${a.id}`); await expect(p.getByText(/تحصيل الدورة/)).toBeVisible(); await shot(p, '04-association-dashboard-light', true);
  await p.goto(`/associations/${a.id}/my/contributions`); await shot(p, '05-my-contributions-light');
  await p.getByRole('link', { name: 'دفع وإرفاق الإيصال' }).first().click();
  await p.getByTestId('receipt-input').setInputFiles(FIXTURE_RECEIPT);
  await shot(p, '06-submit-payment-light', true);
  if (done) { await p.goto(`/associations/${a.id}/draws/${done.id}`); await expect(p.getByTestId('draw-results')).toBeVisible(); await shot(p, '07-draw-results-light'); }
  await p.goto(`/associations/${a.id}/schedule`); await shot(p, '08-schedule-light');
  await p.context().close();

  p = await ctx(browser, 'member', true);
  await p.goto(`/associations/${a.id}`); await expect(p.getByText(/تحصيل الدورة/)).toBeVisible(); await shot(p, '09-association-dashboard-dark');
  if (done) { await p.goto(`/associations/${a.id}/draws/${done.id}`); await expect(p.getByTestId('draw-results')).toBeVisible(); await shot(p, '10-draw-results-dark', true); }
  await p.goto('/notifications'); await shot(p, '11-notifications-dark');
  await p.context().close();

  p = await ctx(browser, 'admin');
  await p.goto(`/associations/${a.id}`); await shot(p, '12-admin-association-dashboard-light');
  const pend = await apiJson<{ payments: { id: string }[] }>(p.request, `/api/associations/${a.id}/payments?status=approved`);
  await p.goto(`/associations/${a.id}/admin/payments?x=1`); await shot(p, '13-admin-payments-light');
  if (pend.payments[0]) { await p.goto(`/associations/${a.id}/admin/payments/${pend.payments[0].id}`); await shot(p, '14-admin-payment-review-light', true); }
  await p.goto(`/associations/${a.id}/admin/payouts/1`); await shot(p, '15-admin-payout-round-light', true);
  await p.context().close();

  p = await ctx(browser, 'superAdmin');
  await p.goto('/admin'); await expect(p.getByTestId('platform-dashboard')).toBeVisible(); await shot(p, '16-platform-dashboard-light', true);
  await p.goto('/admin/ads/new');
  const dates = p.locator('input[type="date"]'); const times = p.locator('input[type="time"]');
  await dates.nth(0).fill('2027-03-01'); await times.nth(0).fill('09:00'); await dates.nth(1).fill('2027-03-04'); await times.nth(1).fill('09:00');
  await expect(p.getByTestId('ad-quote')).toBeVisible();
  await p.getByTestId('ad-quote').scrollIntoViewIfNeeded(); await shot(p, '17-ad-quote-light');
  await p.context().close();

  p = await ctx(browser, 'superAdmin', true);
  await p.goto('/admin'); await expect(p.getByTestId('platform-dashboard')).toBeVisible(); await shot(p, '18-platform-dashboard-dark');
  await p.goto('/admin/ads/reports'); await shot(p, '19-ad-analytics-dark', true);
  await p.context().close();
});
