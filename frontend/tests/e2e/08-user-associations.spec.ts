import { test, expect, request as pwRequest } from '@playwright/test';
import { authFile, apiJson, expectNoHorizontalOverflow, randomPhone, H } from './helpers';

test.describe('any user creates and hands over an association', () => {
  test.use({ storageState: authFile('member') });

  test('member creates an association, becomes its manager, then hands management over by phone', async ({ page }) => {
    const name = `جمعية الحي ${Date.now() % 100000}`;
    await page.goto('/associations');
    await page.getByRole('link', { name: 'إنشاء جمعية' }).first().click();
    await expect(page).toHaveURL(/\/associations\/new$/);
    await page.getByLabel('اسم الجمعية').fill(name);
    await page.getByLabel('القسط الشهري لكل حصة').fill('150');
    await page.getByLabel('عدد الحصص').fill('5');
    await page.locator('input[type="date"]').first().fill('2027-02-05');
    await expect(page.getByLabel('حصصي في الجمعية')).toHaveValue('1');
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'إنشاء الجمعية' }).click();
    await page.getByRole('button', { name: 'إنشاء', exact: true }).click();
    await expect(page).toHaveURL(/\/associations\/[0-9a-f-]{36}$/);
    const id = page.url().split('/').pop()!;

    // Manager-only settings page with the hand-over card.
    await page.goto(`/associations/${id}/admin/settings`);
    await expect(page.getByRole('heading', { name: 'إعدادات الجمعية' })).toBeVisible();
    // A fresh recipient each run: the recipient's plan must allow one more association.
    const phone = randomPhone();
    const reg = await pwRequest.newContext({ baseURL: test.info().project.use.baseURL });
    expect((await reg.post('/api/auth/register', { data: { fullName: 'مدير مستلم للاختبار', phone, password: 'Recipient-Pass-2026', confirmPassword: 'Recipient-Pass-2026' }, headers: H })).status()).toBe(201);
    await reg.dispose();
    await page.getByLabel('أو رقم هاتف مستخدم مسجّل').fill(phone);
    await page.getByRole('button', { name: 'نقل الإدارة' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('نقل');
    await dialog.getByRole('button', { name: 'نقل الإدارة' }).click();
    // The creator kept his share, so he stays as an ordinary member without admin tools.
    await expect(page).toHaveURL(new RegExp(`/associations/${id}$`));
    await page.goto(`/associations/${id}/admin/payments`);
    await expect(page.getByTestId('admin-forbidden')).toBeVisible();
  });
});

test.describe('platform admin oversight', () => {
  test.use({ storageState: authFile('superAdmin') });

  test('super admin opens and manages an association he is not a member of', async ({ page }) => {
    const list = await apiJson<{ associations: { id: string; name: string }[] }>(page.request, '/api/admin/associations');
    const a = list.associations.find((x) => x.name === 'جمعية الأصدقاء الشهرية');
    expect(a).toBeTruthy();
    await page.goto(`/admin/associations/${a!.id}`);
    await page.getByRole('link', { name: 'فتح لوحة إدارة الجمعية' }).click();
    await expect(page.getByTestId('platform-view-banner')).toBeVisible();
    await page.goto(`/associations/${a!.id}/admin/payments`);
    await expect(page.getByTestId('admin-forbidden')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });
});
