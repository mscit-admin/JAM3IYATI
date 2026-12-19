import { test, expect, request as pwRequest } from '@playwright/test';
import { authFile, randomPhone, H } from './helpers';

test.use({ storageState: authFile('superAdmin') });

test('platform admin sees a new user\'s activation code and sends it over WhatsApp', async ({ page }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'one device is enough for this flow');
  const phone = randomPhone();
  const anon = await pwRequest.newContext({ baseURL: info.project.use.baseURL });
  const reg = await anon.post('/api/auth/register', { data: { fullName: 'مستخدم ينتظر الرمز', phone, password: 'Waiting-pass-2026', confirmPassword: 'Waiting-pass-2026' }, headers: H });
  expect(reg.status()).toBe(201);
  await anon.dispose();

  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[]; open: (u: string) => null };
    w.__opened = [];
    w.open = (u: string) => { w.__opened.push(u); return null; };
  });
  await page.goto('/admin/more');
  await page.getByRole('link', { name: /رموز التفعيل/ }).click();
  const card = page.getByTestId('codes-list').locator('li', { hasText: phone });
  await expect(card).toContainText('مستخدم ينتظر الرمز');
  await expect(card).toContainText('تفعيل الحساب');
  const code = (await card.getByTestId('code-value').textContent())!.trim();
  expect(code).toMatch(/^\d{6}$/);
  await card.getByRole('button', { name: 'إرسال عبر واتساب' }).click();
  const opened: string[] = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened[0]).toContain(`https://wa.me/218${phone.slice(1)}?text=`);
  expect(decodeURIComponent(opened[0])).toContain(code);
});
