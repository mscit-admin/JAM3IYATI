import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, Client } from './helpers.js';
import { pool } from '../src/lib/db.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

describe('Verification codes on the platform admin screen', () => {
  it('admin sees pending verification/reset codes, can issue a new one and verify an account by hand', async () => {
    const sa = await createUser('مدير المنصة', { superAdmin: true });
    const newcomer = new Client({ id: '', phone: '0941112233', fullName: '' });
    const reg = await newcomer.post('/api/auth/register', { fullName: 'مستخدم جديد', phone: '0941112233', password: 'Newcomer-pass-1', confirmPassword: 'Newcomer-pass-1' });
    expect(reg.status).toBe(201);
    const list = await sa.get('/api/admin/verification-codes');
    expect(list.status).toBe(200);
    const mine = list.body.codes.find((c: any) => c.user.phone === '0941112233');
    expect(mine).toEqual(expect.objectContaining({ purpose: 'verify_phone', code: reg.body.devVerificationCode }));
    expect((await sa.get('/api/admin/dashboard')).body.pendingCodes).toBeGreaterThanOrEqual(1);

    // Once used, a code disappears from the list.
    expect((await newcomer.post('/api/auth/verify', { code: mine.code })).status).toBe(200);
    expect((await sa.get('/api/admin/verification-codes')).body.codes.some((c: any) => c.id === mine.id)).toBe(false);

    // Admin issues a password-reset code for a user who called support; it works on the reset screen.
    const userId = reg.body.user.id;
    const issued = await sa.post(`/api/admin/users/${userId}/verification-code`, { purpose: 'reset_password' });
    expect(issued.status).toBe(200);
    expect(issued.body).toEqual(expect.objectContaining({ code: expect.stringMatching(/^\d{6}$/), validMinutes: 60 }));
    const anon = new Client({ id: '', phone: '', fullName: '' });
    expect((await anon.post('/api/auth/password/reset', { phone: '0941112233', code: issued.body.code, password: 'Changed-pass-22', confirmPassword: 'Changed-pass-22' })).status).toBe(200);
    expect((await sa.post(`/api/admin/users/${userId}/verification-code`, { purpose: 'verify_phone' })).status).toBe(409); // already verified

    // Manual verification of another account.
    const other = new Client({ id: '', phone: '0941112244', fullName: '' });
    const r2 = await other.post('/api/auth/register', { fullName: 'مستخدم ثانٍ', phone: '0941112244', password: 'Second-pass-11', confirmPassword: 'Second-pass-11' });
    expect((await sa.post(`/api/admin/users/${r2.body.user.id}/verify-phone`, {})).status).toBe(200);
    expect((await other.get('/api/auth/me')).body.user.phoneVerified).toBe(true);
    expect((await sa.post(`/api/admin/users/${r2.body.user.id}/verify-phone`, {})).status).toBe(409);

    // Audited, and closed to everyone else.
    const actions = (await pool.query(`SELECT action FROM audit_logs WHERE actor_user_id = $1`, [sa.user.id])).rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['admin.verification_codes_view', 'admin.verification_code_issue', 'admin.verify_phone']));
    const plain = await createUser('مستخدم عادي');
    expect((await plain.get('/api/admin/verification-codes')).status).toBe(403);
    expect((await plain.post(`/api/admin/users/${userId}/verification-code`, { purpose: 'reset_password' })).status).toBe(403);
    expect((await plain.post(`/api/admin/users/${userId}/verify-phone`, {})).status).toBe(403);
  });
});
