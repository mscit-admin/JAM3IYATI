import { test, expect } from '@playwright/test';
import { authFile, expectNoHorizontalOverflow } from './helpers';

test.use({ storageState: authFile('superAdmin') });

test('super admin creates an association, appoints himself with a share, and sees it on his personal dashboard', async ({ page }) => {
  const name = `جمعية يحيى ${Date.now() % 100000}`;
  await page.goto('/admin/associations/new');
  await page.getByLabel('اسم الجمعية').fill(name);
  await page.getByLabel('القسط الشهري لكل حصة').fill('300');
  await page.getByLabel('عدد الحصص').fill('4');
  await page.locator('input[type="date"]').first().fill('2027-01-05');
  await page.getByTestId('pick-me').click();
  // Choosing himself pre-fills one participation share (he is manager AND member).
  await expect(page.getByLabel('حصص المدير في الجمعية')).toHaveValue('1');
  await page.getByRole('button', { name: 'إنشاء الجمعية' }).click();
  await page.getByRole('button', { name: 'إنشاء', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/associations\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('link', { name: 'فتح لوحة إدارة الجمعية' })).toBeVisible();

  // Personal dashboard reachable from the platform header (also on phones).
  await page.goto('/admin');
  await page.getByRole('link', { name: /لوحتي الشخصية: جمعياتي ومشاركاتي/ }).click();
  const d = page.getByTestId('my-dashboard');
  await expect(d).toBeVisible();
  await expect(d).toContainText('جمعيات أديرها');
  await expect(d).toContainText(name);
  await expect(d).toContainText('عضو بـ 1 حصة');
  await expectNoHorizontalOverflow(page);
});
