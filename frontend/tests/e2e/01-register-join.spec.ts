import { test, expect } from '@playwright/test';
import { randomPhone } from './helpers';

test('register → verify with dev code → join HOSP2026 → pending application', async ({ page }) => {
  const phone = randomPhone();
  await page.goto('/register');
  await page.getByLabel('الاسم الكامل').fill('سارة اختبار الأتمتة');
  await page.getByLabel('رقم الهاتف').fill(phone);
  await page.locator('input[name="password"]').fill('Test-Pass-2026');
  await page.locator('input[name="confirmPassword"]').fill('Test-Pass-2026');
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();

  await expect(page).toHaveURL(/\/verify$/);
  const dev = page.getByTestId('dev-code');
  await expect(dev).toBeVisible();
  const code = (await dev.locator('span[dir="ltr"]').innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);
  await page.getByLabel('رمز التفعيل').fill(code);
  await page.getByRole('button', { name: 'تفعيل', exact: true }).click();
  await expect(page).toHaveURL(/\/associations$/);

  await page.getByLabel('الانضمام بكود دعوة').fill('HOSP2026');
  await page.getByRole('button', { name: 'عرض الجمعية' }).click();
  await expect(page).toHaveURL(/\/join\/HOSP2026$/);
  await expect(page.getByRole('heading', { name: 'جمعية موظفي المستشفى' })).toBeVisible();
  await page.getByRole('button', { name: 'إرسال طلب الانضمام' }).click();

  await expect(page).toHaveURL(/\/associations$/);
  const apps = page.getByTestId('applications');
  await expect(apps).toContainText('جمعية موظفي المستشفى');
  await expect(apps).toContainText('قيد المراجعة');
});
