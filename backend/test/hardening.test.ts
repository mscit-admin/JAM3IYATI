import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, Client, Multipart, PNG } from './helpers.js';
import { pool } from '../src/lib/db.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

describe('Hardening', () => {
  it('ignores spoofed X-Forwarded-For from untrusted clients (rate limits & audit IPs hold)', async () => {
    const app = await getApp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '203.0.113.7',
        headers: { 'x-requested-with': 'jam3iyati', 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${i}` },
        payload: JSON.stringify({ phone: '0900000099', password: 'wrong-pass-1' }) });
      statuses.push(r.statusCode);
    }
    expect(statuses).toContain(429);
  });

  it('enforces the platform minimum password length setting', async () => {
    await pool.query(`INSERT INTO platform_settings(key, value) VALUES ('minPasswordLength', '14') ON CONFLICT (key) DO UPDATE SET value = '14'`);
    try {
      const c = new Client({ id: '', phone: '', fullName: '' });
      const weak = await c.post('/api/auth/register', { fullName: 'اختبار السياسة', phone: '0947770001', password: 'Abcdef12345', confirmPassword: 'Abcdef12345' });
      expect(weak.status).toBe(400);
      expect(weak.body.error.code).toBe('WEAK_PASSWORD');
      expect((await c.post('/api/auth/register', { fullName: 'اختبار السياسة', phone: '0947770001', password: 'Abcdef12345678', confirmPassword: 'Abcdef12345678' })).status).toBe(201);
    } finally {
      await pool.query(`DELETE FROM platform_settings WHERE key = 'minPasswordLength'`);
    }
  });

  it('draft advertisement banners are not visible to ordinary users', async () => {
    const sa = await createUser('مدير', { superAdmin: true });
    const adv = await sa.post('/api/admin/advertisers', { name: 'معلن سري' });
    const ad = await sa.post('/api/admin/ads', { advertiserId: adv.body.id, title: 'حملة لم تُعتمد', placement: 'home_top', sizeCode: 'horizontal', unitPrice: '10',
      startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 86400_000).toISOString(), pricingUnit: 'day' });
    await sa.post(`/api/admin/ads/${ad.body.id}/banner`, new Multipart().file('f', 'b.png', PNG, 'image/png'));
    const user = await createUser('مستخدم');
    expect((await user.get(`/api/ads/${ad.body.id}/banner`)).status).toBe(404);
    expect((await sa.get(`/api/ads/${ad.body.id}/banner`)).status).toBe(200);
    await sa.post(`/api/admin/ads/${ad.body.id}/approve`);
    expect((await user.get(`/api/ads/${ad.body.id}/banner`)).status).toBe(200);
  });
});
