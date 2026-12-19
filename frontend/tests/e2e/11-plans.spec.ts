import { test, expect } from '@playwright/test';
import { authFile, apiJson, expectNoHorizontalOverflow } from './helpers';

test.describe('my plan (member)', () => {
  test.use({ storageState: authFile('member') });
  test('member sees the current plan, usage and the catalogue', async ({ page }) => {
    await page.goto('/profile');
    await page.getByTestId('my-plan-link').click();
    const box = page.getByTestId('my-plan');
    await expect(box).toBeVisible();
    await expect(box).toContainText('الجمعيات المفتوحة التي تديرها');
    for (const name of ['مجانية', 'أساسية', 'احترافية', 'مؤسسات']) await expect(box.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(box).toContainText('حسب الاتفاق');
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('plan activation (platform admin)', () => {
  test.use({ storageState: authFile('superAdmin') });
  test('platform admin activates a paid plan for a user with a recorded payment', async ({ page }, info) => {
    test.skip(info.project.name !== 'pixel-7', 'one device is enough for this flow');
    await page.goto('/admin/plans');
    await expect(page.getByTestId('admin-plans')).toContainText('مجانية');
    await page.goto('/admin/subscriptions');
    await page.getByLabel('المستخدم').fill('0920000003');
    await page.getByRole('listbox', { name: 'نتائج البحث' }).getByRole('option').first().click();
    const planSelect = page.getByLabel('الباقة');
    const basicValue = await planSelect.locator('option', { hasText: 'أساسية' }).getAttribute('value');
    await planSelect.selectOption(basicValue!);
    await expect(page.getByLabel('المبلغ المدفوع')).toHaveValue('50.000');
    await page.getByLabel('رقم المرجع').fill('TRX-E2E');
    await page.getByRole('button', { name: 'تفعيل الباقة' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'تفعيل' }).click();
    await expect(page.getByText('تم تفعيل الباقة وإشعار المستخدم')).toBeVisible();
    const list = await apiJson<{ subscriptions: { user: { phone: string }; plan: { name: string }; status: string }[] }>(page.request, '/api/admin/subscriptions');
    expect(list.subscriptions.find((s) => s.user.phone === '0920000003')).toEqual(expect.objectContaining({ status: 'active', plan: expect.objectContaining({ name: 'أساسية' }) }));
  });
});
