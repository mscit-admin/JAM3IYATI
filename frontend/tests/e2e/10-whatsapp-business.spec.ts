import { test, expect } from '@playwright/test';
import http from 'node:http';
import { authFile, apiJson } from './helpers';

// Runs only when the backend is started with WHATSAPP_API_BASE=http://127.0.0.1:4099 (local stand-in for Meta).
test.use({ storageState: authFile('admin') });

test('manager sends official WhatsApp Business invitations and sees the log', async ({ page }, info) => {
  const cfg = await apiJson<{ enabled: boolean }>(page.request, '/api/whatsapp/config');
  test.skip(!cfg.enabled, 'WhatsApp Business not configured on this backend');
  test.skip(info.project.name !== 'pixel-7', 'one device is enough for this flow');
  const received: { to: string; button: string }[] = [];
  const mock = http.createServer((req, res) => {
    let d = ''; req.on('data', (c) => (d += c));
    req.on('end', () => {
      const b = JSON.parse(d || '{}');
      received.push({ to: b.to, button: b.template?.components?.[1]?.parameters?.[0]?.text });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ messages: [{ id: `wamid.e2e.${Date.now()}.${received.length}` }] }));
    });
  });
  await new Promise<void>((r) => mock.listen(4099, '127.0.0.1', r));
  try {
    const mine = await apiJson<{ associations: { id: string; name: string }[] }>(page.request, '/api/me/associations');
    const a = mine.associations.find((x) => x.name === 'جمعية موظفي المستشفى')!;
    await page.goto(`/associations/${a.id}`);
    const box = page.getByTestId('wa-business');
    await expect(box).toBeVisible();
    await box.getByRole('textbox').fill('0912345678\n0921234567\nxyz');
    await box.getByRole('button', { name: /إرسال 3 دعوة/ }).click();
    const results = page.getByTestId('wa-results');
    await expect(results).toContainText('تم الإرسال');
    await expect(results).toContainText('رقم غير صالح');
    expect(received.map((r) => r.to).sort()).toEqual(['218912345678', '218921234567']);
    expect(received.every((r) => r.button === 'HOSP2026')).toBe(true);
    await box.getByText(/سجل الدعوات المرسلة/).click();
    await expect(box).toContainText('+218912345678');
  } finally {
    mock.close();
  }
});
