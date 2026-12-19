import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireSuperAdmin, uuid, money, isoDate, type AuthUser } from '../lib/http.js';
import { parseMoney, formatMoney } from '../lib/money.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { todayTripoli } from '../lib/time.js';

export type Plan = {
  id: string; code: string; name_ar: string; description: string | null;
  max_open_associations: number | null; max_slots_per_association: number | null; whatsapp_invites_per_month: number | null;
  live_video: boolean; price_minor: string | null; period: 'month' | 'year' | 'lifetime'; is_default: boolean; is_active: boolean; sort_order: number;
};

/** The plan in force for a user: their active, unexpired subscription, otherwise the default (free) plan. */
export async function effectivePlan(db: Db, userId: string): Promise<{ plan: Plan; subscription: { id: string; starts_at: string; ends_at: string | null } | null }> {
  const sub = await one(db, `SELECT p.*, s.id AS sub_id, s.starts_at AS sub_starts_at, s.ends_at AS sub_ends_at FROM subscriptions s JOIN plans p ON p.id = s.plan_id
    WHERE s.user_id = $1 AND s.status = 'active' AND (s.ends_at IS NULL OR s.ends_at > now())`, [userId]);
  if (sub) {
    const { sub_id, sub_starts_at, sub_ends_at, ...plan } = sub;
    return { plan: plan as Plan, subscription: { id: sub_id, starts_at: sub_starts_at, ends_at: sub_ends_at } };
  }
  const def = await one<Plan>(db, `SELECT * FROM plans WHERE is_default`);
  if (!def) throw new AppError(500, 'NO_DEFAULT_PLAN', 'لا توجد باقة افتراضية');
  return { plan: def, subscription: null };
}

/** Open associations a user currently manages (completed/archived don't count; handing over frees the slot). */
export async function openManagedCount(db: Db, userId: string): Promise<number> {
  const r = await one(db, `SELECT count(*)::int AS n FROM memberships m JOIN associations a ON a.id = m.association_id
    WHERE m.user_id = $1 AND m.role = 'admin' AND m.status = 'active' AND a.status NOT IN ('completed','archived')`, [userId]);
  return r.n;
}

export async function whatsappSentThisMonth(db: Db, userId: string): Promise<number> {
  const month = todayTripoli().slice(0, 7);
  const r = await one(db, `SELECT count(*)::int AS n FROM whatsapp_messages WHERE sent_by = $1 AND status <> 'failed'
    AND to_char(created_at AT TIME ZONE 'Africa/Tripoli', 'YYYY-MM') = $2`, [userId, month]);
  return r.n;
}

const upgradeHint = 'يمكنك ترقية باقتك من صفحة «باقتي»';

/** Throws when creating (or taking over) one more open association would exceed the user's plan. */
export async function assertCanManageAnother(db: Db, user: { id: string; isSuperAdmin?: boolean }, extra = 1) {
  if (user.isSuperAdmin) return;
  const { plan } = await effectivePlan(db, user.id);
  if (plan.max_open_associations === null) return;
  const n = await openManagedCount(db, user.id);
  if (n + extra > plan.max_open_associations) {
    throw new AppError(409, 'PLAN_LIMIT_ASSOCIATIONS', `وصلت إلى الحد الأقصى للجمعيات المفتوحة في باقتك «${plan.name_ar}» (${plan.max_open_associations}). ${upgradeHint}`);
  }
}

export async function assertSlotsAllowed(db: Db, user: { id: string; isSuperAdmin?: boolean }, slots: number) {
  if (user.isSuperAdmin) return;
  const { plan } = await effectivePlan(db, user.id);
  if (plan.max_slots_per_association !== null && slots > plan.max_slots_per_association) {
    throw new AppError(409, 'PLAN_LIMIT_SLOTS', `باقتك «${plan.name_ar}» تسمح بجمعيات حتى ${plan.max_slots_per_association} حصة. ${upgradeHint}`);
  }
}

export async function assertWhatsappQuota(db: Db, user: { id: string; isSuperAdmin?: boolean }, count: number) {
  if (user.isSuperAdmin) return;
  const { plan } = await effectivePlan(db, user.id);
  if (plan.whatsapp_invites_per_month === null) return;
  const used = await whatsappSentThisMonth(db, user.id);
  const left = Math.max(0, plan.whatsapp_invites_per_month - used);
  if (count > left) {
    throw new AppError(409, 'PLAN_LIMIT_WHATSAPP', plan.whatsapp_invites_per_month === 0
      ? `الدعوات الرسمية عبر واتساب غير متاحة في باقتك «${plan.name_ar}». ${upgradeHint}`
      : `المتبقي من دعوات واتساب هذا الشهر في باقتك: ${left} من ${plan.whatsapp_invites_per_month}. ${upgradeHint}`);
  }
}

export async function planAllowsLiveVideo(db: Db, user: AuthUser) {
  if (user.isSuperAdmin) return true;
  return (await effectivePlan(db, user.id)).plan.live_video;
}

export function planDto(p: Plan) {
  return { id: p.id, code: p.code, name: p.name_ar, description: p.description, maxOpenAssociations: p.max_open_associations,
    maxSlotsPerAssociation: p.max_slots_per_association, whatsappInvitesPerMonth: p.whatsapp_invites_per_month, liveVideo: p.live_video,
    price: p.price_minor === null ? null : formatMoney(p.price_minor), period: p.period, isDefault: p.is_default, isActive: p.is_active, sortOrder: p.sort_order };
}

function addPeriod(start: Date, period: Plan['period'], quantity: number): Date | null {
  if (period === 'lifetime') return null;
  const d = new Date(start);
  d.setUTCMonth(d.getUTCMonth() + (period === 'year' ? 12 : 1) * quantity);
  return d;
}

const planSchema = z.object({
  code: z.string().regex(/^[a-z0-9_]{2,30}$/), name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).nullable().optional(),
  maxOpenAssociations: z.number().int().min(0).max(10000).nullable(), maxSlotsPerAssociation: z.number().int().min(2).max(120).nullable(),
  whatsappInvitesPerMonth: z.number().int().min(0).max(1_000_000).nullable(), liveVideo: z.boolean(),
  price: money.nullable(), period: z.enum(['month', 'year', 'lifetime']), isActive: z.boolean().default(true), sortOrder: z.number().int().min(0).max(1000).default(0),
});

export default async function planRoutes(app: FastifyInstance) {
  // ───── The signed-in user's plan, usage and the catalogue ─────
  app.get('/me/plan', async (req) => {
    const u = requireUser(req);
    const { plan, subscription } = await effectivePlan(pool, u.id);
    const plans = await many<Plan>(pool, `SELECT * FROM plans WHERE is_active ORDER BY sort_order, created_at`);
    const support = await one(pool, `SELECT value FROM platform_settings WHERE key = 'supportPhone'`);
    return {
      plan: planDto(plan), unlimited: u.isSuperAdmin,
      subscription: subscription ? { startsAt: subscription.starts_at, endsAt: subscription.ends_at } : null,
      usage: { openAssociations: await openManagedCount(pool, u.id), whatsappInvitesThisMonth: await whatsappSentThisMonth(pool, u.id) },
      plans: plans.map(planDto), supportPhone: (support?.value as string | undefined) ?? null,
    };
  });

  // ───── Platform admin: catalogue ─────
  app.get('/admin/plans', async (req) => {
    requireSuperAdmin(req);
    const rows = await many(pool, `SELECT p.*, (SELECT count(*)::int FROM subscriptions s WHERE s.plan_id = p.id AND s.status = 'active' AND (s.ends_at IS NULL OR s.ends_at > now())) AS subscribers
      FROM plans p ORDER BY sort_order, created_at`);
    return { plans: rows.map((p) => ({ ...planDto(p as Plan), subscribers: p.subscribers })) };
  });

  app.post('/admin/plans', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const d = parse(planSchema, req.body);
    try {
      const r = await one(pool, `INSERT INTO plans(code, name_ar, description, max_open_associations, max_slots_per_association, whatsapp_invites_per_month, live_video, price_minor, period, is_active, sort_order)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [d.code, d.name, d.description ?? null, d.maxOpenAssociations, d.maxSlotsPerAssociation, d.whatsappInvitesPerMonth, d.liveVideo,
          d.price === null ? null : parseMoney(d.price).toString(), d.period, d.isActive, d.sortOrder]);
      await audit(pool, { actor: u.id, action: 'plan.create', entityType: 'plan', entityId: r.id, data: d, ip: req.ip });
      return reply.code(201).send({ id: r.id });
    } catch (e: any) {
      if (e.code === '23505') throw conflict('PLAN_CODE_TAKEN', 'رمز الباقة مستخدم');
      throw e;
    }
  });

  app.patch('/admin/plans/:id', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(planSchema.omit({ code: true }).partial(), req.body);
    const p = await one<Plan>(pool, `SELECT * FROM plans WHERE id = $1`, [id]);
    if (!p) throw notFound();
    if (p.is_default && d.isActive === false) throw badRequest('DEFAULT_PLAN', 'لا يمكن إيقاف الباقة الافتراضية');
    const m = {
      name: d.name ?? p.name_ar, description: d.description !== undefined ? d.description : p.description,
      maxOpen: d.maxOpenAssociations !== undefined ? d.maxOpenAssociations : p.max_open_associations,
      maxSlots: d.maxSlotsPerAssociation !== undefined ? d.maxSlotsPerAssociation : p.max_slots_per_association,
      wa: d.whatsappInvitesPerMonth !== undefined ? d.whatsappInvitesPerMonth : p.whatsapp_invites_per_month,
      live: d.liveVideo ?? p.live_video, price: d.price !== undefined ? (d.price === null ? null : parseMoney(d.price).toString()) : p.price_minor,
      period: d.period ?? p.period, active: d.isActive ?? p.is_active, sort: d.sortOrder ?? p.sort_order,
    };
    await pool.query(`UPDATE plans SET name_ar=$2, description=$3, max_open_associations=$4, max_slots_per_association=$5, whatsapp_invites_per_month=$6,
      live_video=$7, price_minor=$8, period=$9, is_active=$10, sort_order=$11, updated_at=now() WHERE id=$1`,
      [id, m.name, m.description, m.maxOpen, m.maxSlots, m.wa, m.live, m.price, m.period, m.active, m.sort]);
    await audit(pool, { actor: u.id, action: 'plan.update', entityType: 'plan', entityId: id, data: { before: planDto(p), changes: d }, ip: req.ip });
    return { ok: true };
  });

  // ───── Platform admin: subscriptions & payments ─────
  app.get('/admin/subscriptions', async (req) => {
    requireSuperAdmin(req);
    const q = parse(z.object({ userId: uuid.optional() }), req.query);
    const rows = await many(pool, `SELECT s.*, p.name_ar AS plan_name, u.full_name, u.phone, pp.amount_minor, pp.paid_on, pp.method, pp.reference,
        (s.status = 'active' AND s.ends_at IS NOT NULL AND s.ends_at <= now()) AS lapsed
      FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN users u ON u.id = s.user_id LEFT JOIN plan_payments pp ON pp.id = s.payment_id
      WHERE ($1::uuid IS NULL OR s.user_id = $1) ORDER BY s.created_at DESC LIMIT 500`, [q.userId ?? null]);
    const revenue = await one(pool, `SELECT COALESCE(SUM(amount_minor) FILTER (WHERE paid_on >= date_trunc('month', now())),0)::text AS month,
      COALESCE(SUM(amount_minor),0)::text AS total FROM plan_payments`);
    return {
      revenue: { thisMonth: formatMoney(revenue.month), total: formatMoney(revenue.total) },
      subscriptions: rows.map((s) => ({ id: s.id, user: { id: s.user_id, fullName: s.full_name, phone: s.phone }, plan: { id: s.plan_id, name: s.plan_name },
        startsAt: s.starts_at, endsAt: s.ends_at, status: s.lapsed ? 'expired' : s.status, notes: s.notes, createdAt: s.created_at,
        payment: s.payment_id ? { amount: formatMoney(s.amount_minor), paidOn: s.paid_on, method: s.method, reference: s.reference } : null })),
    };
  });

  // Assign a plan to a user (typically after they paid). Replaces their current subscription.
  app.post('/admin/subscriptions', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const d = parse(z.object({
      userId: uuid, planId: uuid, quantity: z.number().int().min(1).max(120).default(1), startsOn: isoDate.optional(), endsOn: isoDate.optional(),
      notes: z.string().trim().max(500).optional(),
      payment: z.object({ amount: money, paidOn: isoDate, method: z.enum(['cash', 'bank_deposit', 'bank_transfer', 'visa', 'other']), reference: z.string().trim().max(120).optional(), notes: z.string().trim().max(500).optional() }).optional(),
    }), req.body);
    const res = await tx(async (c) => {
      const target = await one(c, `SELECT id, full_name FROM users WHERE id = $1 AND status = 'active'`, [d.userId]);
      if (!target) throw badRequest('INVALID_USER', 'المستخدم غير موجود أو غير نشط');
      const plan = await one<Plan>(c, `SELECT * FROM plans WHERE id = $1 AND is_active`, [d.planId]);
      if (!plan) throw badRequest('INVALID_PLAN', 'الباقة غير موجودة أو غير مفعّلة');
      const starts = d.startsOn ? new Date(`${d.startsOn}T00:00:00+02:00`) : new Date();
      const ends = d.endsOn ? new Date(`${d.endsOn}T23:59:59+02:00`) : addPeriod(starts, plan.period, d.quantity);
      if (ends && ends <= starts) throw badRequest('INVALID_PERIOD', 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البدء');
      if (d.payment && d.payment.paidOn > todayTripoli()) throw badRequest('FUTURE_DATE', 'تاريخ الدفع لا يمكن أن يكون في المستقبل');
      let paymentId: string | null = null;
      if (d.payment) {
        const p = await one(c, `INSERT INTO plan_payments(user_id, plan_id, amount_minor, paid_on, method, reference, notes, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [d.userId, d.planId, parseMoney(d.payment.amount).toString(), d.payment.paidOn, d.payment.method, d.payment.reference ?? null, d.payment.notes ?? null, u.id]);
        paymentId = p.id;
      }
      await c.query(`UPDATE subscriptions SET status = 'cancelled' WHERE user_id = $1 AND status = 'active'`, [d.userId]);
      const s = await one(c, `INSERT INTO subscriptions(user_id, plan_id, starts_at, ends_at, payment_id, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [d.userId, d.planId, starts.toISOString(), ends?.toISOString() ?? null, paymentId, d.notes ?? null, u.id]);
      await audit(c, { actor: u.id, action: 'subscription.assign', entityType: 'subscription', entityId: s.id,
        data: { userId: d.userId, plan: plan.code, endsAt: ends?.toISOString() ?? null, payment: d.payment ?? null }, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: d.userId, type: 'plan_activated', title: `تم تفعيل باقة «${plan.name_ar}»`,
        body: ends ? `صالحة حتى ${ends.toLocaleDateString('ar-LY', { timeZone: 'Africa/Tripoli', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions)}` : 'بدون تاريخ انتهاء', link: '/plan' });
      return { id: s.id, n };
    });
    res.n.flush();
    return reply.code(201).send({ id: res.id });
  });

  app.post('/admin/subscriptions/:id/cancel', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body ?? {});
    const r = await pool.query(`UPDATE subscriptions SET status = 'cancelled' WHERE id = $1 AND status = 'active' RETURNING user_id`, [id]);
    if (!r.rowCount) throw conflict('NOT_ACTIVE', 'الاشتراك غير نشط');
    await audit(pool, { actor: u.id, action: 'subscription.cancel', entityType: 'subscription', entityId: id, data: d, ip: req.ip });
    return { ok: true };
  });
}

/** Daily job: mark lapsed subscriptions expired and warn users 7 days before expiry. */
export async function syncSubscriptions(db: Db, once: (key: string) => Promise<boolean>) {
  const expired = await many(db, `UPDATE subscriptions SET status = 'expired' WHERE status = 'active' AND ends_at IS NOT NULL AND ends_at <= now()
    RETURNING user_id, (SELECT name_ar FROM plans WHERE id = plan_id) AS plan_name`);
  const n = new Notifier(db);
  for (const e of expired) {
    await n.add({ userId: e.user_id, type: 'plan_expired', title: 'انتهت باقتك', body: `انتهت باقة «${e.plan_name}» وعدت إلى الباقة المجانية. جمعياتك القائمة مستمرة.`, link: '/plan' });
  }
  const soon = await many(db, `SELECT s.id, s.user_id, s.ends_at, p.name_ar FROM subscriptions s JOIN plans p ON p.id = s.plan_id
    WHERE s.status = 'active' AND s.ends_at BETWEEN now() AND now() + interval '7 days'`);
  for (const s of soon) {
    if (await once(`plan-expiring:${s.id}`)) {
      await n.add({ userId: s.user_id, type: 'plan_expiring', title: 'باقتك تنتهي قريباً', body: `تنتهي باقة «${s.name_ar}» خلال أيام. تواصل مع إدارة المنصة للتجديد.`, link: '/plan' });
    }
  }
  n.flush();
  return expired.length;
}
