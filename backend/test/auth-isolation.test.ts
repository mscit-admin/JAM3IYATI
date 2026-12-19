import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, activeAssociation, Client, PASSWORD, Multipart } from './helpers.js';
import { pool } from '../src/lib/db.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

describe('Authentication & sessions', () => {
  it('registers with validation, logs in, logs out', async () => {
    const c = new Client({ id: '', phone: '0931234567', fullName: '' });
    let r = await c.post('/api/auth/register', { fullName: 'سارة', phone: '0931234567', password: 'short', confirmPassword: 'short' });
    expect(r.status).toBe(400);
    r = await c.post('/api/auth/register', { fullName: 'سارة الهوني', phone: '0931234567', password: 'Strong-pass-2026', confirmPassword: 'Strong-pass-2026' });
    expect(r.status).toBe(201);
    expect(r.body.user.phoneVerified).toBe(false);
    expect(r.body.devVerificationCode).toMatch(/^\d{6}$/);
    expect((await c.post('/api/auth/verify', { code: '000000' === r.body.devVerificationCode ? '111111' : '000000' })).status).toBe(400);
    expect((await c.post('/api/auth/verify', { code: r.body.devVerificationCode })).status).toBe(200);
    expect((await c.get('/api/auth/me')).body.user.phoneVerified).toBe(true);
    // duplicate phone
    expect((await new Client(c.user).post('/api/auth/register', { fullName: 'سارة', phone: '0931234567', password: 'Strong-pass-2026', confirmPassword: 'Strong-pass-2026' })).status).toBe(409);
    expect((await c.post('/api/auth/logout')).status).toBe(200);
    expect((await c.get('/api/auth/me')).status).toBe(401);
  });

  it('stores passwords hashed with scrypt, never in plain text', async () => {
    const c = await createUser('مستخدم');
    const row = (await pool.query('SELECT password_hash FROM users WHERE id = $1', [c.user.id])).rows[0];
    expect(row.password_hash.startsWith('scrypt$')).toBe(true);
    expect(row.password_hash).not.toContain(PASSWORD);
  });

  it('locks the account after 5 failed logins and does not reveal whether a phone exists', async () => {
    const c = await createUser('هدف');
    const anon = new Client(c.user);
    for (let i = 0; i < 5; i++) expect((await anon.post('/api/auth/login', { phone: c.user.phone, password: 'wrong-password-1' })).status).toBe(401);
    const locked = await anon.post('/api/auth/login', { phone: c.user.phone, password: PASSWORD });
    expect(locked.status).toBe(423);
    const unknown = await anon.post('/api/auth/login', { phone: '0999999991', password: 'whatever-1' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.message).toBe((await anon.post('/api/auth/login', { phone: '0999999992', password: 'x' })).body.error.message);
  });

  it('password reset revokes sessions and does not enumerate users', async () => {
    const c = await createUser('نسيان');
    const anon = new Client(c.user);
    const a = await anon.post('/api/auth/password/forgot', { phone: c.user.phone });
    const b = await anon.post('/api/auth/password/forgot', { phone: '0998887776' });
    expect(a.body.message).toBe(b.body.message);
    const r = await anon.post('/api/auth/password/reset', { phone: c.user.phone, code: a.body.devResetCode, password: 'New-password-77', confirmPassword: 'New-password-77' });
    expect(r.status).toBe(200);
    expect((await c.get('/api/auth/me')).status).toBe(401); // old session revoked
    expect((await anon.post('/api/auth/login', { phone: c.user.phone, password: 'New-password-77' })).status).toBe(200);
  });

  it('rejects state-changing requests without the CSRF header or from foreign origins', async () => {
    const c = await createUser('csrf');
    const app = await getApp();
    const noHeader = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: c.cookie } });
    expect(noHeader.statusCode).toBe(403);
    const evil = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: c.cookie, 'x-requested-with': 'jam3iyati', origin: 'https://evil.example' } });
    expect(evil.statusCode).toBe(403);
  });

  it('sets hardened cookie & security headers', async () => {
    const app = await getApp();
    const c = await createUser('headers');
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-requested-with': 'jam3iyati', 'content-type': 'application/json' }, payload: JSON.stringify({ phone: c.user.phone, password: PASSWORD }) });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('Roles & multi-tenant isolation', () => {
  it('[QA-1] member cannot access another association (API returns 404, no existence leak)', async () => {
    const w1 = await activeAssociation(2);
    const w2 = await activeAssociation(2);
    const outsider = w1.members[0];
    for (const path of ['', '/rounds', '/members', '/my-contributions', '/draws', '/votes', '/swaps', '/payouts', '/reports', '/reports/draws']) {
      const r = await outsider.get(`/api/associations/${w2.associationId}${path}`);
      expect(r.status, path).toBe(404);
    }
    // Admin of association 1 has no rights in association 2 either.
    expect((await w1.admin.get(`/api/associations/${w2.associationId}/payments`)).status).toBe(404);
    expect((await w1.admin.get(`/api/associations/${w2.associationId}/outstanding`)).status).toBe(404);
    expect((await w1.admin.post(`/api/associations/${w2.associationId}/draws`, { drawType: 'full' })).status).toBe(404);
  });

  it('[QA-2] pending applicant cannot access private association data', async () => {
    const superAdmin = await createUser('سوبر', { superAdmin: true });
    const admin = await createUser('مدير');
    const a = await superAdmin.post('/api/admin/associations', { name: 'جمعية التسجيل', contribution: '500', slotsCount: 3, startDate: '2026-12-01', dueDay: 1, drawMethod: 'monthly', adminUserId: admin.user.id, status: 'registration_open' });
    const id = a.body.association.id;
    const applicant = await createUser('متقدم');
    const inv = await applicant.get(`/api/invitations/${a.body.association.inviteCode}`);
    expect(inv.status).toBe(200);
    expect(inv.body.association).not.toHaveProperty('members');
    const ap = await applicant.post('/api/applications', { inviteCode: a.body.association.inviteCode });
    expect(ap.status).toBe(201);
    expect((await applicant.post('/api/applications', { inviteCode: a.body.association.inviteCode })).status).toBe(409);
    for (const path of ['', '/members', '/rounds', '/my-contributions', '/draws']) expect((await applicant.get(`/api/associations/${id}${path}`)).status).toBe(404);
    // Rejected applicant: still no access.
    await admin.post(`/api/associations/${id}/applications/${ap.body.application.id}/decision`, { decision: 'reject', note: 'اكتمل العدد' });
    expect((await applicant.get(`/api/associations/${id}`)).status).toBe(404);
    const mine = await applicant.get('/api/me/associations');
    expect(mine.body.applications[0].status).toBe('rejected');
    const notes = await applicant.get('/api/notifications');
    expect(notes.body.notifications.some((n: any) => n.type === 'application_rejected')).toBe(true);
  });

  it('[QA-3, revised] association administrators cannot use platform admin APIs (they create associations only through the user endpoint)', async () => {
    const w = await activeAssociation(2);
    const r = await w.admin.post('/api/admin/associations', { name: 'جمعية غير مصرح بها', contribution: '100', slotsCount: 2, startDate: '2026-12-01', dueDay: 1, drawMethod: 'full', adminUserId: w.admin.user.id });
    expect(r.status).toBe(403);
    for (const p of ['/api/admin/associations', '/api/admin/users', '/api/admin/audit', '/api/admin/dashboard', '/api/admin/settings', '/api/admin/ads']) expect((await w.admin.get(p)).status, p).toBe(403);
    expect((await w.members[0].get('/api/admin/associations')).status).toBe(403);
  });

  it('members cannot perform admin actions in their own association', async () => {
    const w = await activeAssociation(2);
    const m = w.members[0];
    expect((await m.get(`/api/associations/${w.associationId}/payments`)).status).toBe(403);
    expect((await m.get(`/api/associations/${w.associationId}/applications`)).status).toBe(403);
    expect((await m.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full' })).status).toBe(403);
    expect((await m.post(`/api/associations/${w.associationId}/rounds/1/proposals`, { amount: '10' })).status).toBe(403);
    expect((await m.post(`/api/associations/${w.associationId}/reminders`, {})).status).toBe(403);
  });

  it('super admin oversees and can manage every association, but never acts on a member\'s behalf', async () => {
    const w = await activeAssociation(2);
    const base = `/api/associations/${w.associationId}`;
    const outsider = await createUser('مدير منصة آخر', { superAdmin: true }); // not a member of anything
    const dash = await outsider.get(base);
    expect(dash.status).toBe(200);
    expect(dash.body.platformView).toBe(true);
    expect(dash.body.admin).toBeDefined();
    for (const p of ['/payments', '/outstanding', '/members', '/applications', '/votes', '/swaps', '/payouts', '/reports/outstanding', '/reports/audit']) {
      expect((await outsider.get(base + p)).status, p).toBe(200);
    }
    const members = await outsider.get(`${base}/members`);
    expect(members.body.members.every((m: any) => m.phone)).toBe(true); // full detail, incl. contact data
    // Can perform management actions (e.g. send reminders, schedule a draw)…
    expect((await outsider.post(`${base}/reminders`, {})).status).toBe(200);
    expect((await outsider.post(`${base}/draws`, { drawType: 'full' })).status).toBe(201);
    // …but cannot pay, vote or confirm receipt for a member: those check the acting user's own records.
    const ct = (await w.members[0].get(`${base}/my-contributions`)).body.contributions[0];
    expect((await outsider.post(`${base}/contributions/${ct.id}/payments`, new Multipart().field('amount', '1').field('paymentDate', '2026-01-02').field('method', 'cash'))).status).toBe(404);
    expect((await outsider.get(`${base}/my-contributions`)).body.contributions).toHaveLength(0);
  });

  it('locks the roster: financial config and membership cannot change after activation', async () => {
    const w = await activeAssociation(2);
    expect((await w.superAdmin.patch(`/api/admin/associations/${w.associationId}`, { contribution: '2000' })).status).toBe(409);
    const members = await w.admin.get(`/api/associations/${w.associationId}/members`);
    const mem = members.body.members.find((m: any) => m.role === 'member');
    expect((await w.admin.patch(`/api/associations/${w.associationId}/members/${mem.membershipId}`, { remove: true })).status).toBe(409);
    expect((await (await createUser('متأخر')).post('/api/applications', { inviteCode: w.inviteCode })).status).toBe(409);
  });

  it('computes payout = contribution × slots and duration = slots', async () => {
    const w = await activeAssociation(10, { contribution: '1000' });
    const d = await w.members[0].get(`/api/associations/${w.associationId}`);
    expect(d.body.association.expectedPayout).toBe('10000.000');
    expect(d.body.association.durationMonths).toBe(10);
    expect(d.body.totalRounds).toBe(10);
    expect(d.body.collection.expected).toBe('10000.000');
  });
});

describe('Rate limiting', () => {
  it('throttles repeated login attempts from one IP', async () => {
    const c = new Client({ id: '', phone: '0900000000', fullName: '' });
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await c.post('/api/auth/login', { phone: '0900000001', password: 'x-wrong-1' })).status);
    expect(statuses).toContain(429);
  });
});
