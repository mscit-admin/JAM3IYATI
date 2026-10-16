import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx } from '../lib/db.js';
import { parse, requireUser, requireMembership, uuid } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { badRequest, conflict, notFound, forbidden } from '../lib/errors.js';

const STATUS_AR: Record<string, string> = { approved: 'مقبول', rejected: 'مرفوض', cancelled: 'ملغى', pending: 'قيد المراجعة' };

export default async function membershipRoutes(app: FastifyInstance) {
  // Public-ish lookup of an invitation: only name + basic terms, no member data.
  app.get('/invitations/:code', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    requireUser(req);
    const { code } = req.params as { code: string };
    if (!/^[A-Z0-9]{6,12}$/.test(code)) throw notFound('رمز الدعوة غير صالح');
    const a = await one(pool, `SELECT id, name, description, contribution_minor, slots_count, currency, start_date, status, draw_method FROM associations WHERE invite_code = $1`, [code]);
    if (!a || a.status === 'archived') throw notFound('رمز الدعوة غير صالح');
    const { formatMoney } = await import('../lib/money.js');
    return { association: { id: a.id, name: a.name, description: a.description, contribution: formatMoney(a.contribution_minor), currency: a.currency,
      slotsCount: a.slots_count, expectedPayout: formatMoney(BigInt(a.contribution_minor) * BigInt(a.slots_count)), startDate: a.start_date,
      drawMethod: a.draw_method, registrationOpen: a.status === 'registration_open' } };
  });

  app.post('/applications', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    const d = parse(z.object({ inviteCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/), message: z.string().trim().max(500).optional() }), req.body);
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM associations WHERE invite_code = $1 FOR UPDATE`, [d.inviteCode]);
      if (!a) throw notFound('رمز الدعوة غير صالح');
      if (a.status !== 'registration_open' || a.roster_locked_at) throw conflict('REGISTRATION_CLOSED', 'التسجيل في هذه الجمعية مغلق حالياً');
      const mem = await one(c, `SELECT id FROM memberships WHERE association_id = $1 AND user_id = $2 AND status = 'active'`, [a.id, u.id]);
      if (mem) throw conflict('ALREADY_MEMBER', 'أنت عضو في هذه الجمعية بالفعل');
      const pending = await one(c, `SELECT id FROM membership_applications WHERE association_id = $1 AND user_id = $2 AND status = 'pending'`, [a.id, u.id]);
      if (pending) throw conflict('ALREADY_APPLIED', 'لديك طلب انضمام قيد المراجعة لهذه الجمعية');
      const cnt = await one(c, `SELECT count(*)::int AS n FROM memberships WHERE association_id = $1 AND status = 'active' AND slots > 0`, [a.id]);
      if (cnt.n >= a.capacity) throw conflict('ASSOCIATION_FULL', 'اكتمل عدد أعضاء الجمعية');
      const row = await one(c, `INSERT INTO membership_applications(association_id, user_id, message) VALUES ($1,$2,$3) RETURNING *`, [a.id, u.id, d.message ?? null]);
      await audit(c, { actor: u.id, associationId: a.id, action: 'application.create', entityType: 'membership_application', entityId: row.id, ip: req.ip });
      const admin = await one(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND role = 'admin' AND status = 'active'`, [a.id]);
      const n = new Notifier(c);
      if (admin) await n.add({ userId: admin.user_id, associationId: a.id, type: 'application_new', title: 'طلب انضمام جديد', body: `قدّم ${u.fullName} طلب انضمام إلى "${a.name}"`, link: `/associations/${a.id}/admin/applications` });
      return { row, a, n };
    });
    res.n.flush();
    return reply.code(201).send({ application: { id: res.row.id, status: res.row.status, association: { id: res.a.id, name: res.a.name } } });
  });

  app.post('/applications/:appId/cancel', async (req) => {
    const u = requireUser(req);
    const { appId } = parse(z.object({ appId: uuid }), req.params);
    const r = await pool.query(`UPDATE membership_applications SET status = 'cancelled', decided_at = now() WHERE id = $1 AND user_id = $2 AND status = 'pending' RETURNING association_id`, [appId, u.id]);
    if (!r.rowCount) throw notFound();
    await audit(pool, { actor: u.id, associationId: r.rows[0].association_id, action: 'application.cancel', entityType: 'membership_application', entityId: appId, ip: req.ip });
    return { ok: true };
  });

  app.get('/associations/:id/applications', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id, 'admin');
    const q = parse(z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional() }), req.query);
    const rows = await many(pool, `SELECT ap.*, u.full_name, u.phone, u.phone_verified_at FROM membership_applications ap JOIN users u ON u.id = ap.user_id
      WHERE ap.association_id = $1 AND ($2::text IS NULL OR ap.status = $2) ORDER BY ap.created_at DESC`, [id, q.status ?? null]);
    return { applications: rows.map((r) => ({ id: r.id, status: r.status, message: r.message, createdAt: r.created_at, decidedAt: r.decided_at, decisionNote: r.decision_note,
      applicant: { id: r.user_id, fullName: r.full_name, phone: r.phone, phoneVerified: !!r.phone_verified_at } })) };
  });

  app.post('/associations/:id/applications/:appId/decision', async (req) => {
    const u = requireUser(req);
    const { id, appId } = parse(z.object({ id: uuid, appId: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).optional(), slots: z.number().int().min(1).max(10).default(1) }), req.body);
    const n = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM associations WHERE id = $1 FOR UPDATE`, [id]);
      const ap = await one(c, `SELECT * FROM membership_applications WHERE id = $1 AND association_id = $2 FOR UPDATE`, [appId, id]);
      if (!ap) throw notFound();
      if (ap.status !== 'pending') throw conflict('ALREADY_DECIDED', 'تم اتخاذ قرار بشأن هذا الطلب مسبقاً');
      if (d.decision === 'approve') {
        if (a.roster_locked_at) throw conflict('ROSTER_LOCKED', 'قائمة الأعضاء مقفلة');
        const taken = await one(c, `SELECT COALESCE(SUM(slots),0)::int AS s, count(*) FILTER (WHERE slots > 0)::int AS n FROM memberships WHERE association_id = $1 AND status = 'active'`, [id]);
        if (taken.s + d.slots > a.slots_count) throw conflict('SLOTS_FULL', 'لا توجد حصص كافية متاحة في الجمعية');
        if (taken.n + 1 > a.capacity) throw conflict('ASSOCIATION_FULL', 'اكتمل عدد أعضاء الجمعية');
        const existing = await one(c, `SELECT id, role FROM memberships WHERE association_id = $1 AND user_id = $2`, [id, ap.user_id]);
        if (existing) await c.query(`UPDATE memberships SET status = 'active', slots = $2 WHERE id = $1`, [existing.id, d.slots]);
        else await c.query(`INSERT INTO memberships(association_id, user_id, role, slots) VALUES ($1,$2,'member',$3)`, [id, ap.user_id, d.slots]);
      }
      const status = d.decision === 'approve' ? 'approved' : 'rejected';
      await c.query(`UPDATE membership_applications SET status = $2, decision_note = $3, decided_by = $4, decided_at = now() WHERE id = $1`, [appId, status, d.note ?? null, u.id]);
      await audit(c, { actor: u.id, associationId: id, action: `application.${status}`, entityType: 'membership_application', entityId: appId, data: { slots: d.slots }, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: ap.user_id, associationId: id, type: `application_${status}`, title: `طلب الانضمام ${STATUS_AR[status]}`,
        body: d.decision === 'approve' ? `تمت الموافقة على انضمامك إلى "${a.name}"` : `تم رفض طلب انضمامك إلى "${a.name}"${d.note ? `: ${d.note}` : ''}`,
        link: d.decision === 'approve' ? `/associations/${id}` : '/associations' });
      return n;
    });
    n.flush();
    return { ok: true };
  });

  app.get('/associations/:id/members', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    const m = await requireMembership(pool, u, id);
    const rows = await many(pool, `SELECT m.id, m.role, m.slots, m.joined_at, u.id AS user_id, u.full_name, u.phone, u.email
      FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.association_id = $1 AND m.status = 'active' ORDER BY m.role, m.joined_at`, [id]);
    const isAdmin = m.role === 'admin';
    // Members see only names & roles; contact details are visible to the association admin only.
    return { members: rows.map((r) => ({ membershipId: r.id, userId: r.user_id, fullName: r.full_name, role: r.role, slots: r.slots, joinedAt: r.joined_at,
      ...(isAdmin ? { phone: r.phone, email: r.email } : {}) })) };
  });

  app.patch('/associations/:id/members/:membershipId', async (req) => {
    const u = requireUser(req);
    const { id, membershipId } = parse(z.object({ id: uuid, membershipId: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ slots: z.number().int().min(0).max(10).optional(), remove: z.boolean().optional() }), req.body);
    await tx(async (c) => {
      const a = await one(c, `SELECT * FROM associations WHERE id = $1 FOR UPDATE`, [id]);
      if (a.roster_locked_at) throw conflict('ROSTER_LOCKED', 'لا يمكن تعديل الأعضاء بعد قفل القائمة');
      const mem = await one(c, `SELECT * FROM memberships WHERE id = $1 AND association_id = $2 AND status = 'active'`, [membershipId, id]);
      if (!mem) throw notFound();
      if (d.remove) {
        if (mem.role === 'admin') throw forbidden('لا يمكن إزالة مدير الجمعية. يتم تغييره من إدارة المنصة');
        await c.query(`UPDATE memberships SET status = 'removed' WHERE id = $1`, [membershipId]);
      } else if (d.slots !== undefined) {
        const taken = await one(c, `SELECT COALESCE(SUM(slots),0)::int AS s FROM memberships WHERE association_id = $1 AND status = 'active' AND id <> $2`, [id, membershipId]);
        if (taken.s + d.slots > a.slots_count) throw conflict('SLOTS_FULL', 'لا توجد حصص كافية متاحة');
        await c.query(`UPDATE memberships SET slots = $2 WHERE id = $1`, [membershipId, d.slots]);
      } else throw badRequest('NOTHING_TO_DO', 'لا يوجد تعديل');
      await audit(c, { actor: u.id, associationId: id, action: d.remove ? 'membership.remove' : 'membership.slots', entityType: 'membership', entityId: membershipId, data: d, ip: req.ip });
    });
    return { ok: true };
  });
}
