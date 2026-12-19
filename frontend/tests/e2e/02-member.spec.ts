import { test, expect } from '@playwright/test';
import { authFile, expectNoHorizontalOverflow, FIXTURE_RECEIPT, friendsAssociation, apiJson, clearPendingTestPayments } from './helpers';

test.use({ storageState: authFile('member') });

const MEMBER_NAMES = ['أحمد بن علي', 'فاطمة الزوي', 'محمد الترهوني', 'عائشة المصراتي', 'يوسف القماطي', 'خديجة الفيتوري', 'عمر الشريف', 'مريم بن سعود', 'علي المجبري', 'سالم الورفلي'];

test('association dashboard shows aggregate collection only (no unpaid member list)', async ({ page }) => {
  const a = await friendsAssociation(page.request);
  const dash = await apiJson<{ currentRound: { recipientName: string } | null; nextRound: { recipientName: string } | null; collection: unknown }>(page.request, `/api/associations/${a.id}`);
  expect(dash.collection).toBeTruthy();
  await page.goto(`/associations/${a.id}`);
  await expect(page.getByText(/تحصيل الدورة/)).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'نسبة التحصيل' })).toBeVisible();
  await expect(page.getByTestId('privacy-note')).toBeVisible();
  // Only the current/next recipients may be named; nobody's unpaid status is listed.
  const allowed = new Set([dash.currentRound?.recipientName, dash.nextRound?.recipientName].filter(Boolean));
  const text = await page.locator('main').innerText();
  for (const n of MEMBER_NAMES) if (!allowed.has(n)) expect(text, `member name "${n}" must not be shown`).not.toContain(n);
  expect(text).not.toContain('متأخر');
  await expectNoHorizontalOverflow(page);
});

test('my contributions → submit payment with receipt image (mobile)', async ({ page }) => {
  const a = await friendsAssociation(page.request);
  await clearPendingTestPayments(test.info().project.use.baseURL, a.id);
  await page.goto(`/associations/${a.id}/my/contributions`);
  await expect(page.getByTestId('contributions')).toBeVisible();
  await page.getByRole('link', { name: 'دفع وإرفاق الإيصال' }).first().click();
  await expect(page).toHaveURL(/\/pay\//);
  await expect(page.getByRole('heading', { name: 'دفع قسط' })).toBeVisible();

  await page.getByLabel('المبلغ المدفوع').fill('10.000');
  await page.getByLabel('اسم المصرف').fill('مصرف الجمهورية');
  await page.getByLabel('رقم مرجع التحويل').fill(`E2E-${Date.now()}`);
  await page.getByTestId('receipt-input').setInputFiles(FIXTURE_RECEIPT);
  await expect(page.getByAltText('معاينة الإيصال')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'مراجعة وإرسال الدفعة' }).click();

  const dialog = page.getByRole('dialog', { name: 'تأكيد إرسال الدفعة' });
  await expect(dialog).toContainText('10.000');
  await dialog.getByRole('button', { name: 'تأكيد الإرسال' }).click();

  await expect(page).toHaveURL(/\/my\/payments$/);
  await expect(page.getByTestId('payments').locator('li').first()).toContainText('10.000');
  await expect(page.getByTestId('payments').locator('li').first()).toContainText('مرسلة');
});

test('member cannot open association-admin screens (API 403 handled gracefully)', async ({ page }) => {
  const a = await friendsAssociation(page.request);
  const api = await page.request.get(`/api/associations/${a.id}/payments`);
  expect(api.status()).toBe(403);
  const apiOut = await page.request.get(`/api/associations/${a.id}/outstanding`);
  expect(apiOut.status()).toBe(403);
  for (const p of ['payments', 'outstanding', 'applications']) {
    await page.goto(`/associations/${a.id}/admin/${p}`);
    await expect(page.getByTestId('admin-forbidden')).toBeVisible();
    await expect(page.getByText('هذا القسم متاح لمدير الجمعية فقط')).toBeVisible();
  }
  // Super-admin area is also refused.
  await page.goto('/admin');
  await expect(page.getByText('هذه الصفحات متاحة لمدير المنصة فقط')).toBeVisible();
  expect((await page.request.get('/api/admin/dashboard')).status()).toBe(403);
});
