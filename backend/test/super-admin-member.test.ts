import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, Multipart, JPEG, activeAssociation } from './helpers.js';
import { pool } from '../src/lib/db.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

describe('Super administrator as manager and participant', () => {
  it('creates and manages own association, holds a share in it, joins another association, and sees it all on a personal dashboard', async () => {
    const sa = await createUser('يحيى مدير المنصة', { superAdmin: true });

    // 1) Creates an association and appoints himself as its manager with one participation share.
    const created = await sa.post('/api/admin/associations', { name: 'جمعية يحيى العائلية', contribution: '500', slotsCount: 3, startDate: '2026-01-05', dueDay: 5,
      drawMethod: 'full', adminUserId: sa.user.id, adminSlots: 1, status: 'registration_open' });
    expect(created.status).toBe(201);
    const own = created.body.association.id;
    const m1 = await createUser('عضو أول'), m2 = await createUser('عضو ثاني');
    for (const m of [m1, m2]) {
      const ap = await m.post('/api/applications', { inviteCode: created.body.association.inviteCode });
      expect((await sa.post(`/api/associations/${own}/applications/${ap.body.application.id}/decision`, { decision: 'approve', slots: 1 })).status).toBe(200);
    }
    await sa.post(`/api/associations/${own}/registration`, { open: false });
    expect((await sa.post(`/api/associations/${own}/activate`, {})).status).toBe(200);

    // As manager: full association-admin screens work for him.
    expect((await sa.get(`/api/associations/${own}/payments`)).status).toBe(200);
    expect((await sa.get(`/api/associations/${own}/outstanding`)).status).toBe(200);
    // As participant: he has his own obligations in the association he manages.
    const myC = await sa.get(`/api/associations/${own}/my-contributions`);
    expect(myC.body.contributions).toHaveLength(3);
    const ct = myC.body.contributions[0];
    const sub = await sa.post(`/api/associations/${own}/contributions/${ct.id}/payments`,
      new Multipart().field('amount', '500').field('paymentDate', '2026-01-03').field('method', 'bank_transfer').file('receipt', 'r.jpg', JPEG));
    expect(sub.status).toBe(201);
    expect((await sa.post(`/api/associations/${own}/payments/${sub.body.payment.id}/review`, { action: 'approve' })).status).toBe(200);
    const audit = await pool.query(`SELECT data FROM audit_logs WHERE entity_id = $1 AND action = 'payment.approve'`, [sub.body.payment.id]);
    expect(audit.rows[0].data.selfApproval).toBe(true); // flagged for oversight

    // 2) Joins someone else's association as an ordinary member.
    const other = await activeAssociation(2);
    // (activeAssociation locks the roster, so build a second open one for him to join)
    const sa2 = await createUser('مدير منصة آخر', { superAdmin: true });
    const otherAdmin = await createUser('مدير جمعية أخرى');
    const o = await sa2.post('/api/admin/associations', { name: 'جمعية الجيران', contribution: '200', slotsCount: 2, startDate: '2026-02-05', dueDay: 5,
      drawMethod: 'monthly', adminUserId: otherAdmin.user.id, adminSlots: 1, status: 'registration_open' });
    const ap = await sa.post('/api/applications', { inviteCode: o.body.association.inviteCode });
    expect(ap.status).toBe(201);
    await otherAdmin.post(`/api/associations/${o.body.association.id}/applications/${ap.body.application.id}/decision`, { decision: 'approve', slots: 1 });
    await otherAdmin.post(`/api/associations/${o.body.association.id}/registration`, { open: false });
    expect((await otherAdmin.post(`/api/associations/${o.body.association.id}/activate`, {})).status).toBe(200);
    // There he is an ordinary member; as platform admin he also has oversight of it.
    expect((await sa.get(`/api/associations/${o.body.association.id}/payments`)).status).toBe(200);
    expect((await sa.get(`/api/associations/${o.body.association.id}/my-contributions`)).body.contributions).toHaveLength(2);
    // Platform oversight extends to associations he is not part of.
    expect((await sa.get(`/api/associations/${other.associationId}`)).body.platformView).toBe(true);

    // 3) Personal dashboard
    const d = await sa.get('/api/me/dashboard');
    expect(d.status).toBe(200);
    expect(d.body.summary).toEqual(expect.objectContaining({ managedCount: 1, participatingCount: 2, canCreateAssociations: true }));
    const mineOwn = d.body.associations.find((a: any) => a.id === own);
    const mineOther = d.body.associations.find((a: any) => a.id === o.body.association.id);
    expect(mineOwn).toEqual(expect.objectContaining({ myRole: 'admin', mySlots: 1, isParticipant: true, myPaid: '500.000' }));
    expect(mineOwn.admin).toEqual(expect.objectContaining({ members: 3 }));
    expect(mineOther).toEqual(expect.objectContaining({ myRole: 'member', mySlots: 1 }));
    expect(mineOther.admin).toBeNull();
    // Other members' identities never appear on his personal dashboard.
    expect(JSON.stringify(d.body)).not.toContain(m1.user.fullName);

    // Ordinary users may create their own associations too (platform setting, on by default), but are not platform admins.
    const md = await m1.get('/api/me/dashboard');
    expect(md.body.summary).toEqual(expect.objectContaining({ managedCount: 0, participatingCount: 1, canCreateAssociations: true, isPlatformAdmin: false }));
  });
});
