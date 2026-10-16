import { test as setup, expect } from '@playwright/test';
import fs from 'node:fs';
import { AUTH_DIR, authFile, H, PASSWORD, PHONES } from './helpers';

// Logs in each demo role ONCE (the backend allows 10 logins/min per IP) and stores the session cookie.
for (const role of Object.keys(PHONES) as (keyof typeof PHONES)[]) {
  setup(`login as ${role}`, async ({ request }) => {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const r = await request.post('/api/auth/login', { headers: H, data: { phone: PHONES[role], password: PASSWORD } });
    expect(r.status(), await r.text()).toBe(200);
    await request.storageState({ path: authFile(role) });
  });
}
