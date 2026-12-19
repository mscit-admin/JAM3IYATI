import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, Client } from './helpers.js';
import { pool } from '../src/lib/db.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

const assocBody = (name: string, extra: Record<string, unknown> = {}) => ({
  name, contribution: '250', slotsCount: 3, startDate: '2027-01-05', dueDay: 5, drawMethod: 'monthly', status: 'registration_open', ...extra,
});

async function joinAndApprove(owner: Client, id: string, code: string, member: Client, slots = 1) {
  const ap = await member.post('/api/applications', { inviteCode: code });
  expect(ap.status).toBe(201);
  expect((await owner.post(`/api/associations/${id}/applications/${ap.body.application.id}/decision`, { decision: 'approve', slots })).status).toBe(200);
}

describe('Any user can create and manage their own associations', () => {
  it('creator becomes the manager, manages it end to end, and cannot manage anyone else\'s association', async () => {
    const yahya = await createUser('يحيى المستخدم');
    const r = await yahya.post('/api/associations', assocBody('جمعية يحيى', { adminSlots: 1 }));
    expect(r.status).toBe(201);
    const id = r.body.association.id, code = r.body.association.inviteCode;
    const dash = await yahya.get(`/api/associations/${id}`);
    expect(dash.body.myRole).toBe('admin');
    expect(dash.body.platformView).toBe(false);
    // Edits his own association's settings (financial terms allowed before activation).
    expect((await yahya.patch(`/api/associations/${id}`, { name: 'جمعية يحيى العائلية', contribution: '300' })).status).toBe(200);
    // Runs it: approves members, closes registration, activates.
    const a = await createUser('عضو أ'), b = await createUser('عضو ب');
    await joinAndApprove(yahya, id, code, a);
    await joinAndApprove(yahya, id, code, b);
    await yahya.post(`/api/associations/${id}/registration`, { open: false });
    expect((await yahya.post(`/api/associations/${id}/activate`, {})).status).toBe(200);
    expect((await yahya.patch(`/api/associations/${id}`, { contribution: '400' })).status).toBe(409); // frozen after activation
    expect((await yahya.patch(`/api/associations/${id}`, { description: 'وصف جديد' })).status).toBe(200);
    expect((await yahya.get(`/api/associations/${id}/my-contributions`)).body.contributions[0].amountDue).toBe('300.000');

    // A member of his association cannot manage it.
    expect((await a.patch(`/api/associations/${id}`, { name: 'محاولة' })).status).toBe(403);
    expect((await a.post(`/api/associations/${id}/admin`, { userId: a.user.id })).status).toBe(403);
    // He cannot see or manage another user's association.
    const other = await (await createUser('مستخدم آخر')).post('/api/associations', assocBody('جمعية أخرى'));
    expect((await yahya.get(`/api/associations/${other.body.association.id}`)).status).toBe(404);
    expect((await yahya.patch(`/api/associations/${other.body.association.id}`, { name: 'x' })).status).toBe(404);
    // Still no access to platform administration.
    expect((await yahya.get('/api/admin/associations')).status).toBe(403);
    // Platform admins are notified of new associations.
    const sa = await createUser('مراقب', { superAdmin: true });
    await (await createUser('منشئ ثالث')).post('/api/associations', assocBody('جمعية للمراقبة'));
    expect((await sa.get('/api/notifications')).body.notifications.some((n: any) => n.type === 'association_created')).toBe(true);
  });

  it('respects the platform switch and the per-user limit', async () => {
    const u = await createUser('مستخدم محدود');
    await pool.query(`INSERT INTO platform_settings(key, value) VALUES ('maxAssociationsPerUser', '2') ON CONFLICT (key) DO UPDATE SET value = '2'`);
    try {
      expect((await u.post('/api/associations', assocBody('أولى'))).status).toBe(201);
      expect((await u.post('/api/associations', assocBody('ثانية'))).status).toBe(201);
      const third = await u.post('/api/associations', assocBody('ثالثة'));
      expect(third.status).toBe(409);
      expect(third.body.error.code).toBe('ASSOCIATION_LIMIT');
      await pool.query(`INSERT INTO platform_settings(key, value) VALUES ('usersCanCreateAssociations', 'false') ON CONFLICT (key) DO UPDATE SET value = 'false'`);
      const blocked = await (await createUser('مستخدم جديد')).post('/api/associations', assocBody('ممنوعة'));
      expect(blocked.status).toBe(403);
      expect((await u.get('/api/me/dashboard')).body.summary.canCreateAssociations).toBe(false);
      // Platform admins are never limited.
      expect((await (await createUser('مدير', { superAdmin: true })).post('/api/associations', assocBody('للمدير'))).status).toBe(201);
    } finally {
      await pool.query(`DELETE FROM platform_settings WHERE key IN ('maxAssociationsPerUser','usersCanCreateAssociations')`);
    }
  });
});

describe('Handing over management', () => {
  it('the manager assigns management to a member or to any user by phone; the new manager can manage', async () => {
    const owner = await createUser('المنشئ');
    const r = await owner.post('/api/associations', assocBody('جمعية للتسليم', { adminSlots: 1 }));
    const id = r.body.association.id;
    const m = await createUser('عضو سيصبح مديراً');
    await joinAndApprove(owner, id, r.body.association.inviteCode, m);

    // To a member: owner keeps his share as an ordinary member.
    expect((await owner.post(`/api/associations/${id}/admin`, { userId: m.user.id })).status).toBe(200);
    expect((await m.get(`/api/associations/${id}`)).body.myRole).toBe('admin');
    expect((await m.patch(`/api/associations/${id}`, { description: 'المدير الجديد' })).status).toBe(200);
    expect((await owner.get(`/api/associations/${id}`)).body.myRole).toBe('member');
    expect((await owner.patch(`/api/associations/${id}`, { description: 'x' })).status).toBe(403);
    expect((await m.get('/api/notifications')).body.notifications.some((n: any) => n.type === 'admin_assigned')).toBe(true);

    // To a non-member by phone number: works; unknown phone is refused; a non-member userId is refused.
    const outsider = await createUser('مستخدم من خارج الجمعية');
    expect((await m.post(`/api/associations/${id}/admin`, { userId: outsider.user.id })).status).toBe(400);
    expect((await m.post(`/api/associations/${id}/admin`, { phone: '0999999999' })).status).toBe(404);
    expect((await m.post(`/api/associations/${id}/admin`, { phone: outsider.user.phone })).status).toBe(200);
    expect((await outsider.get(`/api/associations/${id}`)).body.myRole).toBe('admin');
    // The previous manager (m) had one share, so stays as a member.
    expect((await m.get(`/api/associations/${id}`)).body.myRole).toBe('member');
    // Exactly one active manager at any time.
    const admins = await pool.query(`SELECT count(*)::int AS n FROM memberships WHERE association_id = $1 AND role = 'admin' AND status = 'active'`, [id]);
    expect(admins.rows[0].n).toBe(1);
    const log = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE association_id = $1 AND action = 'association.assign_admin'`, [id]);
    expect(log.rows[0].n).toBe(2);
  });

  it('a manager without shares leaves the association after handing it over', async () => {
    const owner = await createUser('منشئ بلا حصة');
    const r = await owner.post('/api/associations', assocBody('جمعية إدارة فقط', { adminSlots: 0 }));
    const next = await createUser('المدير التالي');
    await owner.post(`/api/associations/${r.body.association.id}/admin`, { phone: next.user.phone });
    expect((await owner.get(`/api/associations/${r.body.association.id}`)).status).toBe(404);
    expect((await next.get(`/api/associations/${r.body.association.id}`)).body.myRole).toBe('admin');
  });
});
