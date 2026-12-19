import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many } from '../lib/db.js';
import { parse, requireSuperAdmin, uuid } from '../lib/http.js';
import { hashPassword, randomToken } from '../lib/crypto.js';
import { audit } from '../lib/audit.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { formatMoney } from '../lib/money.js';
import { phone, issueCode } from './auth.js';
import { Notifier } from '../lib/notify.js';

const SETTINGS_SCHEMA = z.object({
  platformName: z.string().trim().min(2).max(80).optional(),
  supportPhone: z.string().trim().max(20).optional(),
  defaultCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  adsEnabled: z.boolean().optional(),
  maintenanceMessage: z.string().trim().max(300).nullable().optional(),
  minPasswordLength: z.number().int().min(10).max(64).optional(),
  usersCanCreateAssociations: z.boolean().optional(),
});

export default async function platformRoutes(app: FastifyInstance) {
  app.get('/admin/dashboard', async (req) => {
    requireSuperAdmin(req);
    const s = await one(pool, `SELECT
      (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM associations WHERE status = 'active') AS active_associations,
      (SELECT count(*)::int FROM associations) AS associations,
      (SELECT count(*)::int FROM associations WHERE status = 'registration_open') AS open_registration,
      (SELECT COALESCE(SUM(amount_minor),0) FROM financial_ledger WHERE entry_type = 'contribution_received')::text AS contributions_total,
      (SELECT count(*)::int FROM advertisements WHERE publication_status = 'active') AS active_ads,
      (SELECT COALESCE(SUM(total_minor - collected_minor),0) FROM ad_invoices WHERE status IN ('unpaid','partially_paid','overdue'))::text AS ad_receivables,
      (SELECT COALESCE(SUM(amount_minor),0) FROM ad_collections WHERE collected_on >= date_trunc('month', now()))::text AS ad_revenue_month,
      (SELECT count(*)::int FROM verification_codes WHERE used_at IS NULL AND expires_at > now() AND attempts < 5) AS pending_codes`);
    const recent = await many(pool, `SELECT l.created_at, l.action, u.full_name FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_user_id ORDER BY l.id DESC LIMIT 10`);
    return { users: s.users, associations: s.associations, activeAssociations: s.active_associations, openRegistration: s.open_registration,
      contributionsTotal: formatMoney(s.contributions_total), activeAds: s.active_ads, adReceivables: formatMoney(s.ad_receivables), adRevenueThisMonth: formatMoney(s.ad_revenue_month), pendingCodes: s.pending_codes,
      recentActivity: recent.map((r) => ({ at: r.created_at, action: r.action, actor: r.full_name })) };
  });

  app.get('/admin/users', async (req) => {
    requireSuperAdmin(req);
    const q = parse(z.object({ search: z.string().max(100).optional() }), req.query);
    const rows = await many(pool, `SELECT u.id, u.full_name, u.phone, u.email, u.status, u.is_super_admin, u.phone_verified_at, u.created_at,
      (SELECT count(*)::int FROM memberships m WHERE m.user_id = u.id AND m.status = 'active') AS memberships
      FROM users u WHERE ($1::text IS NULL OR u.full_name ILIKE '%' || $1 || '%' OR u.phone LIKE '%' || $1 || '%') ORDER BY u.created_at DESC LIMIT 200`, [q.search ?? null]);
    return { users: rows.map((r) => ({ id: r.id, fullName: r.full_name, phone: r.phone, email: r.email, status: r.status, isSuperAdmin: r.is_super_admin,
      phoneVerified: !!r.phone_verified_at, createdAt: r.created_at, memberships: r.memberships })) };
  });

  // Creates an account with a random one-time password that is shown once; the user must reset it.
  app.post('/admin/users', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const d = parse(z.object({ fullName: z.string().trim().min(3).max(120), phone, email: z.string().email().optional() }), req.body);
    const tempPassword = `${randomToken(9)}9a`;
    try {
      const r = await one(pool, `INSERT INTO users(full_name, phone, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING id`, [d.fullName, d.phone, d.email ?? null, await hashPassword(tempPassword)]);
      await audit(pool, { actor: u.id, action: 'user.create_by_admin', entityType: 'user', entityId: r.id, ip: req.ip });
      return reply.code(201).send({ id: r.id, temporaryPassword: tempPassword, notice: 'كلمة مرور مؤقتة تُعرض مرة واحدة فقط. يجب على المستخدم تغييرها فور الدخول' });
    } catch (e: any) {
      if (e.code === '23505') throw new AppError(409, 'ALREADY_REGISTERED', 'رقم الهاتف أو البريد مسجل مسبقاً');
      throw e;
    }
  });

  app.post('/admin/users/:id/status', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ status: z.enum(['active', 'suspended']), reason: z.string().max(300).optional() }), req.body);
    if (id === u.id) throw forbidden('لا يمكنك تغيير حالة حسابك');
    const r = await pool.query(`UPDATE users SET status = $2, updated_at = now() WHERE id = $1`, [id, d.status]);
    if (!r.rowCount) throw notFound();
    if (d.status === 'suspended') await pool.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
    await audit(pool, { actor: u.id, action: `user.${d.status}`, entityType: 'user', entityId: id, data: d, ip: req.ip });
    return { ok: true };
  });

  app.post('/admin/users/:id/super-admin', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ grant: z.boolean() }), req.body);
    if (id === u.id && !d.grant) throw forbidden('لا يمكنك إزالة صلاحيتك بنفسك');
    if (!d.grant) {
      const cnt = await one(pool, `SELECT count(*)::int AS n FROM users WHERE is_super_admin AND status = 'active'`);
      if (cnt.n <= 1) throw conflict('LAST_SUPER_ADMIN', 'يجب وجود مدير منصة واحد على الأقل');
    }
    await pool.query(`UPDATE users SET is_super_admin = $2 WHERE id = $1`, [id, d.grant]);
    await audit(pool, { actor: u.id, action: d.grant ? 'user.grant_super_admin' : 'user.revoke_super_admin', entityType: 'user', entityId: id, ip: req.ip });
    return { ok: true };
  });

  // ───── Verification & reset codes (no SMS provider): the platform admin hands them over ─────
  app.get('/admin/verification-codes', async (req) => {
    const u = requireSuperAdmin(req);
    const rows = await many(pool, `SELECT vc.id, vc.purpose, vc.expires_at, vc.created_at, vc.attempts, usr.id AS user_id, usr.full_name, usr.phone, usr.phone_verified_at, o.body
      FROM verification_codes vc JOIN users usr ON usr.id = vc.user_id JOIN message_outbox o ON o.verification_code_id = vc.id
      WHERE vc.used_at IS NULL AND vc.expires_at > now() AND vc.attempts < 5 ORDER BY vc.created_at DESC LIMIT 100`);
    await audit(pool, { actor: u.id, action: 'admin.verification_codes_view', entityType: 'verification_code', data: { count: rows.length }, ip: req.ip });
    return { codes: rows.map((r) => ({ id: r.id, purpose: r.purpose, code: /(\d{6})/.exec(r.body)?.[1] ?? null, expiresAt: r.expires_at, createdAt: r.created_at,
      attempts: r.attempts, user: { id: r.user_id, fullName: r.full_name, phone: r.phone, phoneVerified: !!r.phone_verified_at } })) };
  });

  // Issues a fresh code for a user (e.g. they called support). Valid 60 minutes; shown to the admin once.
  app.post('/admin/users/:id/verification-code', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ purpose: z.enum(['verify_phone', 'reset_password']) }), req.body);
    const target = await one(pool, `SELECT id, phone, phone_verified_at, status FROM users WHERE id = $1`, [id]);
    if (!target || target.status !== 'active') throw notFound('المستخدم غير موجود أو موقوف');
    if (d.purpose === 'verify_phone' && target.phone_verified_at) throw conflict('ALREADY_VERIFIED', 'الحساب مفعّل مسبقاً');
    const code = await issueCode(id, d.purpose, target.phone, 60);
    await audit(pool, { actor: u.id, action: 'admin.verification_code_issue', entityType: 'user', entityId: id, data: { purpose: d.purpose }, ip: req.ip });
    return { code, purpose: d.purpose, validMinutes: 60, phone: target.phone };
  });

  // Manual verification of a user's phone by the platform admin.
  app.post('/admin/users/:id/verify-phone', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const r = await pool.query(`UPDATE users SET phone_verified_at = now(), updated_at = now() WHERE id = $1 AND phone_verified_at IS NULL`, [id]);
    if (!r.rowCount) throw conflict('ALREADY_VERIFIED', 'الحساب مفعّل مسبقاً أو غير موجود');
    await pool.query(`UPDATE verification_codes SET used_at = now() WHERE user_id = $1 AND purpose = 'verify_phone' AND used_at IS NULL`, [id]);
    await audit(pool, { actor: u.id, action: 'admin.verify_phone', entityType: 'user', entityId: id, ip: req.ip });
    const n = new Notifier(pool);
    await n.add({ userId: id, type: 'account_verified', title: 'تم تفعيل حسابك', body: 'فعّلت إدارة المنصة حسابك. يمكنك الآن استخدام جميع الخدمات.', link: '/associations' });
    n.flush();
    return { ok: true };
  });

  app.get('/admin/settings', async (req) => {
    requireSuperAdmin(req);
    const rows = await many(pool, `SELECT key, value FROM platform_settings`);
    return { settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  });

  app.patch('/admin/settings', async (req) => {
    const u = requireSuperAdmin(req);
    const d = parse(SETTINGS_SCHEMA, req.body);
    if (Object.keys(d).length === 0) throw badRequest('NOTHING_TO_DO', 'لا توجد تغييرات');
    for (const [k, v] of Object.entries(d)) {
      await pool.query(`INSERT INTO platform_settings(key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [k, JSON.stringify(v), u.id]);
    }
    await audit(pool, { actor: u.id, action: 'platform.settings', entityType: 'platform_settings', data: d, ip: req.ip });
    return { ok: true };
  });

  app.get('/admin/audit', async (req) => {
    requireSuperAdmin(req);
    const q = parse(z.object({ associationId: uuid.optional(), action: z.string().max(60).optional(), beforeId: z.coerce.number().int().optional() }), req.query);
    const rows = await many(pool, `SELECT l.*, u.full_name, a.name AS association_name FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_user_id LEFT JOIN associations a ON a.id = l.association_id
      WHERE ($1::uuid IS NULL OR l.association_id = $1) AND ($2::text IS NULL OR l.action LIKE $2 || '%') AND ($3::bigint IS NULL OR l.id < $3)
      ORDER BY l.id DESC LIMIT 100`, [q.associationId ?? null, q.action ?? null, q.beforeId ?? null]);
    return { entries: rows.map((r) => ({ id: Number(r.id), at: r.created_at, actor: r.full_name, action: r.action, entityType: r.entity_type, entityId: r.entity_id,
      association: r.association_name, ip: r.ip, data: r.data })) };
  });

  app.get('/admin/system', async (req) => {
    requireSuperAdmin(req);
    const db = await one(pool, `SELECT pg_database_size(current_database())::text AS size, now() AS now, (SELECT max(applied_at) FROM schema_migrations) AS last_migration`);
    const outbox = await one(pool, `SELECT count(*) FILTER (WHERE status = 'no_provider')::int AS no_provider, count(*) FILTER (WHERE status = 'pending')::int AS pending FROM message_outbox`);
    return { databaseBytes: Number(db.size), serverTime: db.now, lastMigration: db.last_migration, smsProviderConfigured: !!process.env.SMS_PROVIDER,
      pushConfigured: !!process.env.VAPID_PUBLIC_KEY, liveVideoConfigured: !!process.env.LIVEKIT_URL, outbox,
      backups: { strategy: 'pg_dump مجدول عبر deploy/scripts/backup.sh مع تشفير ونسخ خارجي — راجع docs/OPERATIONS.md' } };
  });
}
