import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, assignPlan, type Client } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { syncSubscriptions } from '../src/modules/plans.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

const body = (name: string, slots = 5) => ({ name, contribution: '100', slotsCount: slots, startDate: '2027-04-05', dueDay: 5, drawMethod: 'monthly', status: 'registration_open' });
const create = (u: Client, name: string, slots?: number) => u.post('/api/associations', body(name, slots));

describe('Plans (packages)', () => {
  it('free plan: 3 open associations and up to 12 shares; handing over frees a slot', async () => {
    const u = await createUser('مستخدم مجاني');
    const me = await u.get('/api/me/plan');
    expect(me.body.plan).toEqual(expect.objectContaining({ code: 'free', maxOpenAssociations: 3, maxSlotsPerAssociation: 12, whatsappInvitesPerMonth: 0, liveVideo: false }));
    expect(me.body.plans.map((p: any) => p.code)).toEqual(['free', 'basic', 'pro', 'enterprise']);
    const big = await create(u, 'كبيرة', 13);
    expect(big.status).toBe(409);
    expect(big.body.error.code).toBe('PLAN_LIMIT_SLOTS');
    const ids: string[] = [];
    for (const n of ['1', '2', '3']) { const r = await create(u, `جمعية ${n}`); expect(r.status).toBe(201); ids.push(r.body.association.id); }
    const fourth = await create(u, 'رابعة');
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.code).toBe('PLAN_LIMIT_ASSOCIATIONS');
    expect((await u.get('/api/me/plan')).body.usage.openAssociations).toBe(3);
    // Raising shares above the plan on an existing association is refused too.
    expect((await u.patch(`/api/associations/${ids[0]}`, { slotsCount: 20 })).status).toBe(409);
    // Handing one over frees a slot.
    const other = await createUser('مستلم الإدارة');
    expect((await u.post(`/api/associations/${ids[0]}/admin`, { phone: other.user.phone })).status).toBe(200);
    expect((await create(u, 'رابعة بعد التسليم')).status).toBe(201);
    // A user already at their limit cannot be handed another association.
    const full = await createUser('ممتلئ');
    for (const n of ['أ', 'ب', 'ج']) await create(full, `جمعية ${n}`);
    expect((await u.post(`/api/associations/${ids[1]}/admin`, { phone: full.user.phone })).body.error.code).toBe('TARGET_PLAN_LIMIT');
  });

  it('platform admin assigns a paid plan with a recorded payment; limits rise; expiry returns the user to free', async () => {
    const sa = await createUser('مدير المنصة', { superAdmin: true });
    const u = await createUser('مشترك');
    for (const n of ['1', '2', '3']) await create(u, `جمعية ${n}`);
    const plans = (await sa.get('/api/admin/plans')).body.plans;
    const basic = plans.find((p: any) => p.code === 'basic');
    const r = await sa.post('/api/admin/subscriptions', { userId: u.user.id, planId: basic.id, quantity: 3,
      payment: { amount: '150', paidOn: '2026-12-01', method: 'bank_transfer', reference: 'TRX-PLAN-1' } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const me = await u.get('/api/me/plan');
    expect(me.body.plan.code).toBe('basic');
    expect(new Date(me.body.subscription.endsAt).getTime() - Date.now()).toBeGreaterThan(80 * 86400_000); // ≈ 3 months
    expect((await create(u, 'جمعية 4')).status).toBe(201);
    expect((await create(u, 'جمعية 5', 24)).status).toBe(201);
    expect((await create(u, 'جمعية 6')).status).toBe(409); // basic = 5
    expect((await u.get('/api/notifications')).body.notifications.some((n: any) => n.type === 'plan_activated')).toBe(true);
    const subs = await sa.get(`/api/admin/subscriptions?userId=${u.user.id}`);
    expect(subs.body.subscriptions[0]).toEqual(expect.objectContaining({ status: 'active', payment: expect.objectContaining({ amount: '150.000', method: 'bank_transfer' }) }));
    expect(Number(subs.body.revenue.total)).toBeGreaterThanOrEqual(150);
    // Payments are immutable.
    await expect(pool.query(`UPDATE plan_payments SET amount_minor = 0 WHERE user_id = $1`, [u.user.id])).rejects.toThrow(/append-only/);
    // Upgrading replaces the active subscription (only one active at a time).
    await assignPlan(sa, u.user.id, 'pro');
    const active = await pool.query(`SELECT count(*)::int AS n FROM subscriptions WHERE user_id = $1 AND status = 'active'`, [u.user.id]);
    expect(active.rows[0].n).toBe(1);
    // Expiry: back to the free plan; existing associations keep running, new ones blocked.
    await pool.query(`UPDATE subscriptions SET starts_at = now() - interval '2 months', ends_at = now() - interval '1 minute' WHERE user_id = $1 AND status = 'active'`, [u.user.id]);
    expect((await u.get('/api/me/plan')).body.plan.code).toBe('free');
    await syncSubscriptions(pool, async () => true);
    expect((await u.get('/api/notifications')).body.notifications.some((n: any) => n.type === 'plan_expired')).toBe(true);
    expect((await u.get('/api/me/dashboard')).body.summary.managedCount).toBe(5);
    expect((await create(u, 'بعد الانتهاء')).status).toBe(409);
  });

  it('platform admin manages the catalogue; others cannot; platform admins are unlimited', async () => {
    const sa = await createUser('مدير', { superAdmin: true });
    const u = await createUser('عادي');
    expect((await u.get('/api/admin/plans')).status).toBe(403);
    expect((await u.post('/api/admin/subscriptions', {})).status).toBe(403);
    const free = (await sa.get('/api/admin/plans')).body.plans.find((p: any) => p.code === 'free');
    expect((await sa.patch(`/api/admin/plans/${free.id}`, { isActive: false })).status).toBe(400);
    const created = await sa.post('/api/admin/plans', { code: 'charity', name: 'خيرية', maxOpenAssociations: 10, maxSlotsPerAssociation: 30, whatsappInvitesPerMonth: 50, liveVideo: false, price: null, period: 'year' });
    expect(created.status).toBe(201);
    expect((await sa.post('/api/admin/plans', { code: 'charity', name: 'مكرر', maxOpenAssociations: 1, maxSlotsPerAssociation: 2, whatsappInvitesPerMonth: 0, liveVideo: false, price: '0', period: 'month' })).status).toBe(409);
    // Editing a plan's limits applies to its subscribers immediately.
    expect((await sa.patch(`/api/admin/plans/${free.id}`, { maxOpenAssociations: 4 })).status).toBe(200);
    try {
      expect((await u.get('/api/me/plan')).body.plan.maxOpenAssociations).toBe(4);
    } finally {
      await sa.patch(`/api/admin/plans/${free.id}`, { maxOpenAssociations: 3 });
    }
    for (let i = 0; i < 5; i++) expect((await sa.post('/api/associations', body(`للمدير ${i}`, 40))).status).toBe(201);
  });
});
