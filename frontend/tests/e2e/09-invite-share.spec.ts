import { test, expect } from '@playwright/test';
import { authFile, apiJson, expectNoHorizontalOverflow } from './helpers';

test.describe('invitation sharing (manager)', () => {
  test.use({ storageState: authFile('admin') });

  test('invite card shows a QR code and prepares WhatsApp messages', async ({ page }) => {
    // Record window.open instead of leaving the app (wa.me is an external site).
    await page.addInitScript(() => { (window as any).__opened = []; window.open = ((u: string) => { (window as any).__opened.push(u); return null; }) as any; });
    const mine = await apiJson<{ associations: { id: string; name: string }[] }>(page.request, '/api/me/associations');
    const a = mine.associations.find((x) => x.name === 'جمعية موظفي المستشفى')!;
    await page.goto(`/associations/${a.id}`);
    const box = page.getByTestId('invite-share');
    await expect(box).toBeVisible();
    await expect(page.getByTestId('invite-code')).toHaveText('HOSP2026');

    await box.getByRole('button', { name: 'عرض رمز QR' }).click();
    const img = page.getByTestId('invite-qr').locator('img');
    await expect(img).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect(page.getByTestId('invite-qr').getByRole('button', { name: 'تنزيل بطاقة الدعوة' })).toBeVisible();

    await page.getByTestId('whatsapp-share').click();
    await box.getByLabel('أو أرسل مباشرة إلى رقم واتساب').fill('091 234 5678');
    await box.getByRole('button', { name: 'إرسال', exact: true }).click();
    const opened: string[] = await page.evaluate(() => (window as any).__opened);
    expect(opened).toHaveLength(2);
    expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(opened[1]).toMatch(/^https:\/\/wa\.me\/218912345678\?text=/);
    const text = decodeURIComponent(opened[0].split('text=')[1]);
    expect(text).toContain('جمعية موظفي المستشفى');
    expect(text).toContain('/join/HOSP2026');
    expect(text).toContain('رمز الدعوة: HOSP2026');
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('invitation link for someone without an account', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('scanning the QR keeps the invitation through login → register', async ({ page }) => {
    await page.goto('/join/HOSP2026');
    await expect(page).toHaveURL(/\/login\?next=%2Fjoin%2FHOSP2026/);
    await page.getByRole('link', { name: 'أنشئ حساباً' }).click();
    await expect(page).toHaveURL(/\/register\?next=%2Fjoin%2FHOSP2026/);
  });
});
