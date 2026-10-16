import { test, expect } from '@playwright/test';
import { authFile, expectNoHorizontalOverflow } from './helpers';

test.use({ storageState: authFile('superAdmin') });

test('platform dashboard loads', async ({ page }) => {
  await page.goto('/admin');
  const d = page.getByTestId('platform-dashboard');
  await expect(d).toBeVisible();
  await expect(d).toContainText('المستخدمون');
  await expect(d).toContainText('الجمعيات');
  await expectNoHorizontalOverflow(page);
});

test('ad quote shows calculated total before approval', async ({ page }) => {
  await page.goto('/admin/ads/new');
  await expect(page.getByRole('heading', { name: 'إعلان جديد' })).toBeVisible();
  // Defaults: placement home_top, size horizontal, unit day → rate card 50.000 / day (seeded).
  const dates = page.locator('input[type="date"]');
  const times = page.locator('input[type="time"]');
  await dates.nth(0).fill('2027-03-01');
  await times.nth(0).fill('09:00');
  await dates.nth(1).fill('2027-03-04');
  await times.nth(1).fill('09:00');
  const q = page.getByTestId('ad-quote');
  await expect(q).toBeVisible();
  await expect(q).toContainText('3'); // billable days
  await expect(q).toContainText('150.000'); // 3 × 50.000
  await page.getByLabel('الخصم').fill('20');
  await expect(q).toContainText('130.000');
  await expectNoHorizontalOverflow(page);
});
