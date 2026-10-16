import { test, expect, request as pwRequest } from '@playwright/test';
import fs from 'node:fs';
import { authFile, FIXTURE_RECEIPT, friendsAssociation, H, apiJson } from './helpers';

test.use({ storageState: authFile('admin') });

test('association admin sees pending payment → review shows receipt → approve', async ({ page, baseURL }) => {
  // Arrange: the member submits a payment through the API (self-contained test).
  const member = await pwRequest.newContext({ baseURL, storageState: authFile('member') });
  const a = await friendsAssociation(member);
  const mine = await apiJson<{ contributions: { id: string; amountRemaining: string; status: string }[] }>(member, `/api/associations/${a.id}/my-contributions`);
  const c = mine.contributions.find((x) => Number(x.amountRemaining) >= 20 && !['payment_submitted', 'under_review'].includes(x.status))
    ?? mine.contributions.find((x) => Number(x.amountRemaining) >= 20)!;
  const ref = `E2E-ADM-${Date.now()}`;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date());
  const r = await member.post(`/api/associations/${a.id}/contributions/${c.id}/payments`, {
    headers: { ...H, 'Idempotency-Key': crypto.randomUUID() },
    multipart: { amount: '5.000', paymentDate: today, method: 'bank_transfer', bankName: 'مصرف الوحدة', transferRef: ref,
      receipt: { name: 'receipt.png', mimeType: 'image/png', buffer: fs.readFileSync(FIXTURE_RECEIPT) } },
  });
  expect(r.status(), await r.text()).toBe(201);
  const pid = (await r.json()).payment.id as string;
  await member.dispose();

  // Act: admin finds it in the pending tab.
  await page.goto(`/associations/${a.id}/admin/payments`);
  await expect(page.getByRole('heading', { name: 'مراجعة الدفعات' })).toBeVisible();
  await expect(page.getByTestId('payment-row').first()).toBeVisible();
  await page.goto(`/associations/${a.id}/admin/payments/${pid}`);
  const viewer = page.getByTestId('receipt-viewer');
  await expect(viewer).toBeVisible();
  const img = viewer.locator('img').first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByText(ref)).toBeVisible();

  await page.getByRole('button', { name: 'اعتماد', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'اعتماد الدفعة' });
  await dialog.getByRole('button', { name: 'اعتماد الدفعة' }).click();
  await expect(page.getByText('تم اعتماد الدفعة وإضافتها إلى رصيد العضو')).toBeVisible();
  await expect(page.locator('main').getByText('معتمدة').first()).toBeVisible();
});
