import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireSuperAdmin, requireMembership, uuid, money, isoDate, type AuthUser } from '../lib/http.js';
import { parseMoney, formatMoney } from '../lib/money.js';
import { inviteCode } from '../lib/crypto.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { addMonthsDate, todayTripoli } from '../lib/time.js';
import { emitToAssociation } from '../lib/realtime.js';
import { assertCanManageAnother, assertSlotsAllowed, effectivePlan, planDto } from './plans.js';

export const DEFAULT_VOTING_POLICY = {
  quorumPct: 50,          // % of eligible voters that must cast a ballot (abstentions count toward quorum)
  approvalPct: 51,        // % of decisive (approve + reject) ballots that must approve
  allowAbstain: true,
  durationHours: 72,
  excludeSwapParties: false,
};
export const DEFAULT_PARTIAL_PAYOUT_POLICY = {
  enabled: true,
  minPercentOfExpected: 50, // admin cannot propose less than this share of the expected payout
};

const votingPolicySchema = z.object({
  quorumPct: z.number().int().min(1).max(100),
  approvalPct: z.number().int().min(1).max(100),
  allowAbstain: z.boolean(),
  durationHours: z.number().int().min(1).max(24 * 30),
  excludeSwapParties: z.boolean(),
});
const partialPolicySchema = z.object({
  enabled: z.boolean(),
  minPercentOfExpected: z.number().int().min(1).max(100),
});

const STATUSES = ['draft', 'registration_open', 'registration_closed', 'active', 'suspended', 'completed', 'archived'] as const;
const TRANSITIONS: Record<string, string[]> = {
  draft: ['registration_open', 'archived'],
  registration_open: ['registration_closed', 'draft'],
  registration_closed: ['registration_open'], // -> active only via /activate
  active: ['suspended'],                       // -> completed automatically
  suspended: ['active', 'archived'],
  completed: ['archived'],
  archived: [],
};

const baseSchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  contribution: money,
  currency: z.string().regex(/^[A-Z]{3}$/).optional(), // default applied on creation only: on edits, absent = unchanged
  slotsCount: z.number().int().min(2).max(120),
  startDate: isoDate,
  dueDay: z.number().int().min(1).max(28),
  drawMethod: z.enum(['full', 'monthly']),
  capacity: z.number().int().min(2).max(500).optional(),
  votingPolicy: votingPolicySchema.partial().optional(),
  partialPayoutPolicy: partialPolicySchema.partial().optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export function assocDto(a: any) {
  return {
    id: a.id, name: a.name, description: a.description,
    contribution: formatMoney(a.contribution_minor),
    expectedPayout: formatMoney(BigInt(a.contribution_minor) * BigInt(a.slots_count)),
    currency: a.currency, slotsCount: a.slots_count, startDate: a.start_date, dueDay: a.due_day,
    durationMonths: a.duration_months, drawMethod: a.draw_method, capacity: a.capacity,
    votingPolicy: a.voting_policy, partialPayoutPolicy: a.partial_payout_policy,
    status: a.status, rosterLocked: !!a.roster_locked_at, createdAt: a.created_at,
  };
}

async function getAssoc(db: Db, id: string, lock = false) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  const a = await one(db, `SELECT * FROM associations WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!a) throw notFound('الجمعية غير موجودة');
  return a;
}

/** Locks the roster: generates participation slots, rounds and monthly obligations. */
export async function activateAssociation(c: Db, assocId: string, actor: AuthUser, ip: string) {
  const a = await getAssoc(c, assocId, true);
  if (a.status !== 'registration_closed') throw conflict('INVALID_STATUS', 'يجب إغلاق التسجيل قبل تفعيل الجمعية');
  if (a.roster_locked_at) throw conflict('ALREADY_LOCKED', 'قائمة الأعضاء مقفلة مسبقاً');
  const members = await many(c, `SELECT * FROM memberships WHERE association_id = $1 AND status = 'active' AND slots > 0 ORDER BY joined_at, id`, [assocId]);
  const total = members.reduce((s, m) => s + m.slots, 0);
  if (total !== a.slots_count) {
    throw conflict('SLOT_MISMATCH', `مجموع حصص الأعضاء (${total}) لا يساوي عدد الحصص المحدد للجمعية (${a.slots_count})`);
  }
  const slots: { id: string; user_id: string }[] = [];
  let n = 1;
  for (const m of members) {
    for (let i = 0; i < m.slots; i++) {
      const s = await one(c, `INSERT INTO participation_slots(association_id, membership_id, user_id, slot_no) VALUES ($1,$2,$3,$4) RETURNING id, user_id`,
        [assocId, m.id, m.user_id, n++]);
      slots.push(s);
    }
  }
  const payout = BigInt(a.contribution_minor) * BigInt(a.slots_count);
  for (let r = 1; r <= a.duration_months; r++) {
    const due = addMonthsDate(a.start_date, r - 1, a.due_day);
    const round = await one(c, `INSERT INTO rounds(association_id, round_no, due_date, expected_payout_minor) VALUES ($1,$2,$3,$4) RETURNING id`,
      [assocId, r, due, payout.toString()]);
    for (const s of slots) {
      await c.query(`INSERT INTO contributions(association_id, round_id, slot_id, user_id, amount_due_minor, due_date) VALUES ($1,$2,$3,$4,$5,$6)`,
        [assocId, round.id, s.id, s.user_id, a.contribution_minor, due]);
    }
  }
  await c.query(`UPDATE associations SET status = 'active', roster_locked_at = now(), updated_at = now() WHERE id = $1`, [assocId]);
  await audit(c, { actor: actor.id, associationId: assocId, action: 'association.activate', entityType: 'association', entityId: assocId, data: { slots: slots.length }, ip });
  const notifier = new Notifier(c);
  await notifier.addMany(members.map((m) => m.user_id), {
    associationId: assocId, type: 'association_activated', title: 'تم تفعيل الجمعية',
    body: `بدأت جمعية "${a.name}". أول قسط مستحق بتاريخ ${addMonthsDate(a.start_date, 0, a.due_day)}`, link: `/associations/${assocId}`,
  });
  return notifier;
}

export async function roundSummary(db: Db, roundId: string) {
  const r = await one(db, `
    SELECT r.*, COALESCE(SUM(c.amount_due_minor),0)::text AS due_total, COALESCE(SUM(c.amount_paid_minor),0)::text AS paid_total,
      (SELECT COALESCE(SUM(d.amount_minor),0) FROM disbursements d WHERE d.round_id = r.id)::text AS disbursed_total,
      (SELECT COALESCE(SUM(rc.amount_received_minor),0) FROM receipt_confirmations rc JOIN disbursements d ON d.id = rc.disbursement_id WHERE d.round_id = r.id)::text AS confirmed_total
    FROM rounds r LEFT JOIN contributions c ON c.round_id = r.id WHERE r.id = $1 GROUP BY r.id`, [roundId]);
  return r;
}

async function dashboard(db: Db, a: any, m: { role: string; user_id: string }) {
  const rounds = await many(db, `
    SELECT r.id, r.round_no, r.due_date, r.status, r.expected_payout_minor, r.recipient_slot_id, u.full_name AS recipient_name, u.id AS recipient_user_id
    FROM rounds r LEFT JOIN participation_slots s ON s.id = r.recipient_slot_id LEFT JOIN users u ON u.id = s.user_id
    WHERE r.association_id = $1 ORDER BY r.round_no`, [a.id]);
  const current = rounds.find((r) => r.status !== 'settled') ?? null;
  const next = current ? rounds.find((r) => r.round_no === current.round_no + 1) ?? null : null;
  let collection = null;
  if (current) {
    const s = await roundSummary(db, current.id);
    const expected = BigInt(s.due_total), paid = BigInt(s.paid_total);
    collection = {
      expected: formatMoney(expected), collected: formatMoney(paid), remaining: formatMoney(expected - paid),
      progressPct: expected > 0n ? Number((paid * 10000n) / expected) / 100 : 0,
      disbursed: formatMoney(s.disbursed_total),
    };
  }
  const members = await one(db, `SELECT count(*)::int AS n FROM memberships WHERE association_id = $1 AND status = 'active' AND slots > 0`, [a.id]);
  const upcomingDraw = await one(db, `SELECT id, draw_type, round_no, status, scheduled_at FROM draw_sessions
    WHERE association_id = $1 AND status IN ('scheduled','live') ORDER BY created_at DESC LIMIT 1`, [a.id]);
  const announcements = await many(db, `SELECT id, title, body, created_at FROM announcements WHERE association_id = $1 ORDER BY created_at DESC LIMIT 5`, [a.id]);
  const mySlots = await many(db, `SELECT s.id, s.slot_no, r.round_no AS assigned_round FROM participation_slots s
    LEFT JOIN rounds r ON r.recipient_slot_id = s.id WHERE s.association_id = $1 AND s.user_id = $2 ORDER BY s.slot_no`, [a.id, m.user_id]);
  const myDue = current ? await one(db, `SELECT COALESCE(SUM(amount_due_minor - amount_paid_minor),0)::text AS remaining FROM contributions
    WHERE round_id = $1 AND user_id = $2`, [current.id, m.user_id]) : null;

  const out: any = {
    association: assocDto(a),
    myRole: m.role,
    membersCount: members.n,
    totalRounds: rounds.length,
    currentRound: current ? { id: current.id, roundNo: current.round_no, dueDate: current.due_date, status: current.status, recipientName: current.recipient_name, isMine: current.recipient_user_id === m.user_id } : null,
    nextRound: next ? { roundNo: next.round_no, dueDate: next.due_date, recipientName: next.recipient_name } : null,
    collection, // aggregate only — no member identities
    upcomingDraw: upcomingDraw ? { id: upcomingDraw.id, drawType: upcomingDraw.draw_type, roundNo: upcomingDraw.round_no, status: upcomingDraw.status, scheduledAt: upcomingDraw.scheduled_at } : null,
    announcements: announcements.map((x) => ({ id: x.id, title: x.title, body: x.body, createdAt: x.created_at })),
    mySlots: mySlots.map((s) => ({ id: s.id, slotNo: s.slot_no, assignedRound: s.assigned_round })),
    myRemainingThisRound: myDue ? formatMoney(myDue.remaining) : null,
  };
  if (m.role === 'admin') {
    const pend = await one(db, `SELECT
      (SELECT count(*)::int FROM membership_applications WHERE association_id = $1 AND status = 'pending') AS applications,
      (SELECT count(*)::int FROM payment_submissions WHERE association_id = $1 AND status IN ('submitted','under_review')) AS submissions,
      (SELECT count(*)::int FROM contributions WHERE association_id = $1 AND status = 'overdue') AS overdue,
      (SELECT count(*)::int FROM swap_requests WHERE association_id = $1 AND status = 'pending_admin') AS swaps`, [a.id]);
    out.admin = { pendingApplications: pend.applications, pendingSubmissions: pend.submissions, overdueContributions: pend.overdue, pendingSwaps: pend.swaps };
  }
  return out;
}

const createSchema = baseSchema.extend({
  currency: z.string().regex(/^[A-Z]{3}$/).default('LYD'),
  adminSlots: z.number().int().min(0).max(10).default(0),
  status: z.enum(['draft', 'registration_open']).default('draft'),
});

/** Creates an association with `adminUserId` as its manager. Used by the platform and by any user creating their own. */
async function createAssociationRecord(c: Db, actor: AuthUser, d: z.infer<typeof createSchema>, adminUserId: string, ip: string) {
  const contribution = parseMoney(d.contribution);
  if (contribution <= 0n) throw badRequest('INVALID_AMOUNT', 'قيمة القسط يجب أن تكون أكبر من صفر');
  const admin = await one(c, `SELECT id, status FROM users WHERE id = $1`, [adminUserId]);
  if (!admin || admin.status !== 'active') throw badRequest('INVALID_ADMIN', 'مدير الجمعية غير موجود أو غير نشط');
  const a = await one(c, `INSERT INTO associations(name, description, contribution_minor, currency, slots_count, start_date, due_day, duration_months,
      draw_method, capacity, voting_policy, partial_payout_policy, status, invite_code, notes, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$5,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
    [d.name, d.description ?? null, contribution.toString(), d.currency, d.slotsCount, d.startDate, d.dueDay, d.drawMethod,
      d.capacity ?? d.slotsCount, JSON.stringify({ ...DEFAULT_VOTING_POLICY, ...d.votingPolicy }),
      JSON.stringify({ ...DEFAULT_PARTIAL_PAYOUT_POLICY, ...d.partialPayoutPolicy }), d.status, inviteCode(), d.notes ?? null, actor.id]);
  await c.query(`INSERT INTO memberships(association_id, user_id, role, slots) VALUES ($1,$2,'admin',$3)`, [a.id, adminUserId, d.adminSlots]);
  await audit(c, { actor: actor.id, associationId: a.id, action: 'association.create', entityType: 'association', entityId: a.id, data: { ...d, adminUserId }, ip });
  const n = new Notifier(c);
  if (adminUserId !== actor.id) {
    await n.add({ userId: adminUserId, associationId: a.id, type: 'admin_assigned', title: 'تم تعيينك مديراً لجمعية', body: `أصبحت مديراً لجمعية "${a.name}"`, link: `/associations/${a.id}` });
  }
  // Oversight: platform administrators are told about every new association.
  const supers = (await many(c, `SELECT id FROM users WHERE is_super_admin AND status = 'active' AND id <> $1`, [actor.id])).map((r) => r.id);
  await n.addMany(supers, { associationId: a.id, type: 'association_created', title: 'جمعية جديدة على المنصة',
    body: `أنشأ ${actor.fullName} جمعية "${a.name}" (${d.slotsCount} حصة × ${formatMoney(contribution)})`, link: `/associations/${a.id}` });
  return { a, n };
}

/** Edits association settings; financial terms are frozen once the roster is locked. */
async function updateAssociationRecord(c: Db, actor: AuthUser, id: string, d: Partial<z.infer<typeof baseSchema>>, ip: string) {
  const a = await getAssoc(c, id, true);
  const financialFields = ['contribution', 'currency', 'slotsCount', 'startDate', 'dueDay', 'drawMethod'] as const;
  if (a.roster_locked_at && financialFields.some((f) => d[f] !== undefined)) {
    throw conflict('ROSTER_LOCKED', 'لا يمكن تعديل الإعدادات المالية بعد قفل قائمة الأعضاء وبدء الجمعية');
  }
  const merged = {
    name: d.name ?? a.name, description: d.description !== undefined ? d.description : a.description,
    contribution: d.contribution !== undefined ? parseMoney(d.contribution).toString() : a.contribution_minor,
    currency: d.currency ?? a.currency, slotsCount: d.slotsCount ?? a.slots_count, startDate: d.startDate ?? a.start_date,
    dueDay: d.dueDay ?? a.due_day, drawMethod: d.drawMethod ?? a.draw_method, capacity: d.capacity ?? a.capacity,
    votingPolicy: { ...a.voting_policy, ...d.votingPolicy }, partialPayoutPolicy: { ...a.partial_payout_policy, ...d.partialPayoutPolicy },
    notes: d.notes !== undefined ? d.notes : a.notes,
  };
  if (BigInt(merged.contribution) <= 0n) throw badRequest('INVALID_AMOUNT', 'قيمة القسط يجب أن تكون أكبر من صفر');
  const r = await one(c, `UPDATE associations SET name=$2, description=$3, contribution_minor=$4, currency=$5, slots_count=$6, duration_months=$6,
    start_date=$7, due_day=$8, draw_method=$9, capacity=$10, voting_policy=$11, partial_payout_policy=$12, notes=$13, updated_at=now() WHERE id=$1 RETURNING *`,
    [id, merged.name, merged.description, merged.contribution, merged.currency, merged.slotsCount, merged.startDate, merged.dueDay,
      merged.drawMethod, merged.capacity, JSON.stringify(merged.votingPolicy), JSON.stringify(merged.partialPayoutPolicy), merged.notes]);
  await audit(c, { actor: actor.id, associationId: id, action: 'association.update', entityType: 'association', entityId: id, data: { before: assocDto(a), changes: d }, ip });
  return r;
}

/**
 * Hands management of an association to `targetUserId`. The previous manager keeps any participation
 * shares as an ordinary member; without shares they leave the association.
 */
async function assignAdminRecord(c: Db, actor: AuthUser, id: string, targetUserId: string, ip: string) {
  const a = await getAssoc(c, id, true);
  const target = await one(c, `SELECT id, full_name FROM users WHERE id = $1 AND status = 'active'`, [targetUserId]);
  if (!target) throw badRequest('INVALID_USER', 'المستخدم غير موجود أو غير نشط');
  const old = await one(c, `SELECT * FROM memberships WHERE association_id = $1 AND role = 'admin' AND status = 'active'`, [id]);
  if (old?.user_id === targetUserId) return null;
  if (old) await c.query(`UPDATE memberships SET role = 'member', status = CASE WHEN slots > 0 THEN 'active' ELSE 'removed' END WHERE id = $1`, [old.id]);
  const existing = await one(c, `SELECT * FROM memberships WHERE association_id = $1 AND user_id = $2`, [id, targetUserId]);
  if (existing) await c.query(`UPDATE memberships SET role = 'admin', status = 'active' WHERE id = $1`, [existing.id]);
  else await c.query(`INSERT INTO memberships(association_id, user_id, role, slots) VALUES ($1,$2,'admin',0)`, [id, targetUserId]);
  await audit(c, { actor: actor.id, associationId: id, action: 'association.assign_admin', entityType: 'association', entityId: id, data: { from: old?.user_id ?? null, to: targetUserId }, ip });
  const n = new Notifier(c);
  await n.add({ userId: targetUserId, associationId: id, type: 'admin_assigned', title: 'تم تعيينك مديراً لجمعية', body: `أصبحت مديراً لجمعية "${a.name}"`, link: `/associations/${id}` });
  if (old && old.user_id !== actor.id) {
    await n.add({ userId: old.user_id, associationId: id, type: 'admin_replaced', title: 'تم نقل إدارة الجمعية', body: `أصبح ${target.full_name} مديراً لجمعية "${a.name}"`, link: old.slots > 0 ? `/associations/${id}` : '/associations' });
  }
  return n;
}

async function platformSetting<T>(db: Db, key: string, fallback: T): Promise<T> {
  const r = await one(db, `SELECT value FROM platform_settings WHERE key = $1`, [key]);
  return (r?.value ?? fallback) as T;
}

export default async function associationRoutes(app: FastifyInstance) {
  // ───── Super administrator: platform association management ─────
  app.post('/admin/associations', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const d = parse(createSchema.extend({ adminUserId: uuid }), req.body);
    const created = await tx((c) => createAssociationRecord(c, u, d, d.adminUserId, req.ip));
    created.n.flush();
    return reply.code(201).send({ association: { ...assocDto(created.a), inviteCode: created.a.invite_code } });
  });

  // Any signed-in user can create an association; the creator becomes its manager.
  app.post('/associations', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    const d = parse(createSchema, req.body);
    if (!u.isSuperAdmin && !(await platformSetting(pool, 'usersCanCreateAssociations', true))) throw forbidden('إنشاء الجمعيات متاح حالياً لإدارة المنصة فقط');
    // Plan limits (platform admins are unlimited).
    await assertCanManageAnother(pool, u);
    await assertSlotsAllowed(pool, u, d.slotsCount);
    const created = await tx((c) => createAssociationRecord(c, u, d, u.id, req.ip));
    created.n.flush();
    return reply.code(201).send({ association: { ...assocDto(created.a), inviteCode: created.a.invite_code } });
  });

  app.get('/admin/associations', async (req) => {
    requireSuperAdmin(req);
    const q = parse(z.object({ status: z.enum(STATUSES).optional(), search: z.string().max(100).optional() }), req.query);
    const rows = await many(pool, `
      SELECT a.*, u.full_name AS admin_name, u.id AS admin_id,
        (SELECT count(*)::int FROM memberships m2 WHERE m2.association_id = a.id AND m2.status = 'active' AND m2.slots > 0) AS members_count
      FROM associations a
      LEFT JOIN memberships m ON m.association_id = a.id AND m.role = 'admin' AND m.status = 'active'
      LEFT JOIN users u ON u.id = m.user_id
      WHERE ($1::text IS NULL OR a.status = $1) AND ($2::text IS NULL OR a.name ILIKE '%' || $2 || '%')
      ORDER BY a.created_at DESC LIMIT 500`, [q.status ?? null, q.search ?? null]);
    return { associations: rows.map((a) => ({ ...assocDto(a), inviteCode: a.invite_code, admin: a.admin_id ? { id: a.admin_id, fullName: a.admin_name } : null, membersCount: a.members_count })) };
  });

  app.get('/admin/associations/:id', async (req) => {
    requireSuperAdmin(req);
    const { id } = req.params as { id: string };
    const a = await getAssoc(pool, id);
    const admin = await one(pool, `SELECT u.id, u.full_name, u.phone FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.association_id = $1 AND m.role = 'admin' AND m.status = 'active'`, [id]);
    const stats = await one(pool, `SELECT
      (SELECT count(*)::int FROM memberships WHERE association_id = $1 AND status = 'active' AND slots > 0) AS members,
      (SELECT COALESCE(SUM(slots),0)::int FROM memberships WHERE association_id = $1 AND status = 'active') AS slots_taken,
      (SELECT count(*)::int FROM membership_applications WHERE association_id = $1 AND status = 'pending') AS pending_applications`, [id]);
    return { association: { ...assocDto(a), inviteCode: a.invite_code, notes: a.notes }, admin: admin ? { id: admin.id, fullName: admin.full_name, phone: admin.phone } : null, stats };
  });

  app.patch('/admin/associations/:id', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = req.params as { id: string };
    const d = parse(baseSchema.partial(), req.body);
    const updated = await tx((c) => updateAssociationRecord(c, u, id, d, req.ip));
    return { association: assocDto(updated) };
  });

  // The association's manager edits its settings.
  app.patch('/associations/:id', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id, 'admin');
    const d = parse(baseSchema.partial(), req.body);
    if (d.slotsCount !== undefined) await assertSlotsAllowed(pool, u, d.slotsCount);
    const updated = await tx((c) => updateAssociationRecord(c, u, id, d, req.ip));
    emitToAssociation(id, 'association:updated', { id });
    return { association: assocDto(updated) };
  });

  app.post('/admin/associations/:id/status', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = req.params as { id: string };
    const d = parse(z.object({ status: z.enum(STATUSES), reason: z.string().max(500).optional() }), req.body);
    await tx(async (c) => {
      const a = await getAssoc(c, id, true);
      if (!TRANSITIONS[a.status]?.includes(d.status)) throw conflict('INVALID_TRANSITION', `لا يمكن تغيير الحالة من ${a.status} إلى ${d.status}`);
      await c.query(`UPDATE associations SET status = $2, updated_at = now() WHERE id = $1`, [id, d.status]);
      await audit(c, { actor: u.id, associationId: id, action: 'association.status', entityType: 'association', entityId: id, data: { from: a.status, to: d.status, reason: d.reason }, ip: req.ip });
    });
    return { ok: true };
  });

  app.post('/admin/associations/:id/admin', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = req.params as { id: string };
    const d = parse(z.object({ userId: uuid }), req.body);
    const n = await tx((c) => assignAdminRecord(c, u, id, d.userId, req.ip));
    n?.flush();
    return { ok: true };
  });

  // The current manager (or a super admin) hands management to a member, or to any user by exact phone number.
  app.post('/associations/:id/admin', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ userId: uuid.optional(), phone: z.string().trim().transform((s) => s.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\+?[0-9]{8,15}$/, 'رقم الهاتف غير صالح')).optional() })
      .refine((x) => !!x.userId !== !!x.phone, { message: 'اختر عضواً أو أدخل رقم هاتف' }), req.body);
    let targetId: string;
    if (d.userId) {
      const m = await one(pool, `SELECT user_id FROM memberships WHERE association_id = $1 AND user_id = $2 AND status = 'active'`, [id, d.userId]);
      if (!m) throw badRequest('NOT_A_MEMBER', 'هذا المستخدم ليس عضواً في الجمعية. استخدم رقم هاتفه بدلاً من ذلك');
      targetId = d.userId;
    } else {
      const t = await one(pool, `SELECT id FROM users WHERE phone = $1 AND status = 'active'`, [d.phone]);
      if (!t) throw notFound('لا يوجد حساب نشط بهذا الرقم. اطلب من الشخص التسجيل في المنصة أولاً');
      targetId = t.id;
    }
    if (!u.isSuperAdmin && targetId !== u.id) {
      const t = await one(pool, `SELECT is_super_admin FROM users WHERE id = $1`, [targetId]);
      try { await assertCanManageAnother(pool, { id: targetId, isSuperAdmin: t?.is_super_admin }); }
      catch { throw conflict('TARGET_PLAN_LIMIT', 'باقة المستخدم المختار لا تسمح له بإدارة جمعية إضافية'); }
    }
    const n = await tx((c) => assignAdminRecord(c, u, id, targetId, req.ip));
    n?.flush();
    emitToAssociation(id, 'association:updated', { id });
    return { ok: true, changed: !!n };
  });

  // ───── Association administrator (or super admin) activation / roster lock ─────
  app.post('/associations/:id/activate', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    if (!u.isSuperAdmin) await requireMembership(pool, u, id, 'admin');
    const n = await tx((c) => activateAssociation(c, id, u, req.ip));
    n.flush();
    emitToAssociation(id, 'association:updated', { id });
    return { ok: true };
  });

  app.post('/associations/:id/registration', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    if (!u.isSuperAdmin) await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ open: z.boolean() }), req.body);
    await tx(async (c) => {
      const a = await getAssoc(c, id, true);
      const from = d.open ? ['draft', 'registration_closed'] : ['registration_open'];
      if (!from.includes(a.status)) throw conflict('INVALID_STATUS', 'لا يمكن تغيير حالة التسجيل في الوضع الحالي');
      await c.query(`UPDATE associations SET status = $2, updated_at = now() WHERE id = $1`, [id, d.open ? 'registration_open' : 'registration_closed']);
      await audit(c, { actor: u.id, associationId: id, action: d.open ? 'association.registration_open' : 'association.registration_close', entityType: 'association', entityId: id, ip: req.ip });
    });
    return { ok: true };
  });

  // ───── Member views ─────
  app.get('/me/associations', async (req) => {
    const u = requireUser(req);
    const rows = await many(pool, `
      SELECT a.*, m.role, m.slots FROM memberships m JOIN associations a ON a.id = m.association_id
      WHERE m.user_id = $1 AND m.status = 'active' AND a.status <> 'archived' ORDER BY a.created_at DESC`, [u.id]);
    const apps = await many(pool, `
      SELECT ap.id, ap.status, ap.created_at, ap.decision_note, a.id AS association_id, a.name
      FROM membership_applications ap JOIN associations a ON a.id = ap.association_id
      WHERE ap.user_id = $1 ORDER BY ap.created_at DESC LIMIT 50`, [u.id]);
    return {
      canCreateAssociations: u.isSuperAdmin || !!(await platformSetting(pool, 'usersCanCreateAssociations', true)),
      associations: rows.map((a) => ({ ...assocDto(a), myRole: a.role, mySlots: a.slots })),
      applications: apps.map((x) => ({ id: x.id, status: x.status, createdAt: x.created_at, decisionNote: x.decision_note, association: { id: x.association_id, name: x.name } })),
    };
  });

  // Personal dashboard: every association the user belongs to, in whatever role(s) — manager, participant, or both.
  // Only the user's own figures plus aggregates members may already see; admin queues only where role = admin.
  app.get('/me/dashboard', async (req) => {
    const u = requireUser(req);
    const rows = await many(pool, `
      SELECT a.*, m.role, m.slots FROM memberships m JOIN associations a ON a.id = m.association_id
      WHERE m.user_id = $1 AND m.status = 'active' AND a.status <> 'archived' ORDER BY a.created_at DESC`, [u.id]);
    const today = todayTripoli();
    const associations = [];
    let dueNow = 0n, overdue = 0n, paidTotal = 0n;
    let nextDue: string | null = null;
    for (const a of rows) {
      const current = await one(pool, `SELECT id, round_no, due_date, status, recipient_slot_id FROM rounds WHERE association_id = $1 AND status <> 'settled' ORDER BY round_no LIMIT 1`, [a.id]);
      let collection = null;
      if (current) {
        const s = await one(pool, `SELECT COALESCE(SUM(amount_due_minor),0)::text AS due, COALESCE(SUM(amount_paid_minor),0)::text AS paid FROM contributions WHERE round_id = $1`, [current.id]);
        const due = BigInt(s.due), paid = BigInt(s.paid);
        collection = { expected: formatMoney(due), collected: formatMoney(paid), progressPct: due > 0n ? Number((paid * 10000n) / due) / 100 : 0 };
      }
      const mine = await one(pool, `SELECT
          COALESCE(SUM(amount_due_minor - amount_paid_minor) FILTER (WHERE due_date < $3::date),0)::text AS overdue,
          COALESCE(SUM(amount_due_minor - amount_paid_minor) FILTER (WHERE due_date >= $3::date AND round_id = $4),0)::text AS current_due,
          COALESCE(SUM(amount_paid_minor),0)::text AS paid,
          MIN(due_date) FILTER (WHERE amount_paid_minor < amount_due_minor AND due_date >= $3::date)::text AS next_due
        FROM contributions WHERE association_id = $1 AND user_id = $2`, [a.id, u.id, today, current?.id ?? null]);
      overdue += BigInt(mine.overdue); dueNow += BigInt(mine.current_due); paidTotal += BigInt(mine.paid);
      if (mine.next_due && (!nextDue || mine.next_due < nextDue)) nextDue = mine.next_due;
      const turns = await many(pool, `SELECT r.round_no, r.due_date, r.status FROM rounds r JOIN participation_slots s ON s.id = r.recipient_slot_id
        WHERE r.association_id = $1 AND s.user_id = $2 ORDER BY r.round_no`, [a.id, u.id]);
      let admin = null;
      if (a.role === 'admin') {
        admin = await one(pool, `SELECT
          (SELECT count(*)::int FROM membership_applications WHERE association_id = $1 AND status = 'pending') AS "pendingApplications",
          (SELECT count(*)::int FROM payment_submissions WHERE association_id = $1 AND status IN ('submitted','under_review')) AS "pendingSubmissions",
          (SELECT count(*)::int FROM contributions WHERE association_id = $1 AND status = 'overdue') AS "overdueContributions",
          (SELECT count(*)::int FROM swap_requests WHERE association_id = $1 AND status = 'pending_admin') AS "pendingSwaps",
          (SELECT count(*)::int FROM memberships WHERE association_id = $1 AND status = 'active' AND slots > 0) AS "members"`, [a.id]);
      }
      associations.push({
        id: a.id, name: a.name, status: a.status, contribution: formatMoney(a.contribution_minor), currency: a.currency,
        expectedPayout: formatMoney(BigInt(a.contribution_minor) * BigInt(a.slots_count)), slotsCount: a.slots_count,
        myRole: a.role, mySlots: a.slots, isParticipant: a.slots > 0,
        currentRound: current ? { roundNo: current.round_no, dueDate: current.due_date } : null, totalRounds: a.duration_months,
        collection, myOverdue: formatMoney(mine.overdue), myCurrentDue: formatMoney(mine.current_due), myPaid: formatMoney(mine.paid),
        myTurns: turns.map((t) => ({ roundNo: t.round_no, dueDate: t.due_date, status: t.status, isCurrent: current?.round_no === t.round_no })),
        admin,
      });
    }
    const ids = rows.map((a) => a.id);
    const actions = ids.length === 0 ? { votes: [], proposals: [], confirmations: [], swaps: [], draws: [] } : {
      votes: (await many(pool, `SELECT v.id, v.association_id, v.title, v.closes_at, a.name FROM voting_sessions v JOIN associations a ON a.id = v.association_id
          WHERE v.association_id = ANY($1) AND v.status = 'open' AND v.closes_at > now() AND $2 = ANY(v.eligible_user_ids)
            AND NOT EXISTS (SELECT 1 FROM votes x WHERE x.voting_session_id = v.id AND x.user_id = $2) ORDER BY v.closes_at`, [ids, u.id]))
        .map((x) => ({ id: x.id, associationId: x.association_id, associationName: x.name, title: x.title, closesAt: x.closes_at })),
      proposals: (await many(pool, `SELECT p.id, p.association_id, p.proposed_minor, r.round_no, a.name FROM payout_proposals p JOIN rounds r ON r.id = p.round_id
          JOIN associations a ON a.id = p.association_id WHERE p.recipient_user_id = $1 AND p.status = 'pending_recipient'`, [u.id]))
        .map((x) => ({ id: x.id, associationId: x.association_id, associationName: x.name, roundNo: x.round_no, amount: formatMoney(x.proposed_minor) })),
      confirmations: (await many(pool, `SELECT d.id, d.association_id, d.amount_minor, r.round_no, a.name FROM disbursements d JOIN rounds r ON r.id = d.round_id
          JOIN associations a ON a.id = d.association_id WHERE d.recipient_user_id = $1 AND d.status = 'awaiting_confirmation'`, [u.id]))
        .map((x) => ({ id: x.id, associationId: x.association_id, associationName: x.name, roundNo: x.round_no, amount: formatMoney(x.amount_minor) })),
      swaps: (await many(pool, `SELECT sw.id, sw.association_id, sw.requester_round_no, sw.target_round_no, a.name FROM swap_requests sw JOIN associations a ON a.id = sw.association_id
          WHERE sw.target_user_id = $1 AND sw.status = 'pending_consent'`, [u.id]))
        .map((x) => ({ id: x.id, associationId: x.association_id, associationName: x.name, myRoundNo: x.target_round_no, theirRoundNo: x.requester_round_no })),
      draws: (await many(pool, `SELECT ds.id, ds.association_id, ds.draw_type, ds.round_no, ds.status, ds.scheduled_at, a.name FROM draw_sessions ds
          JOIN associations a ON a.id = ds.association_id WHERE ds.association_id = ANY($1) AND ds.status IN ('scheduled','live') ORDER BY ds.scheduled_at NULLS LAST`, [ids]))
        .map((x) => ({ id: x.id, associationId: x.association_id, associationName: x.name, drawType: x.draw_type, roundNo: x.round_no, status: x.status, scheduledAt: x.scheduled_at })),
    };
    const pendingApplications = (await one(pool, `SELECT count(*)::int AS n FROM membership_applications WHERE user_id = $1 AND status = 'pending'`, [u.id])).n;
    return {
      summary: {
        managedCount: rows.filter((a) => a.role === 'admin').length,
        participatingCount: rows.filter((a) => a.slots > 0).length,
        pendingApplications,
        myCurrentDue: formatMoney(dueNow), myOverdue: formatMoney(overdue), myPaidTotal: formatMoney(paidTotal), nextDueDate: nextDue,
        canCreateAssociations: u.isSuperAdmin || !!(await platformSetting(pool, 'usersCanCreateAssociations', true)),
        isPlatformAdmin: u.isSuperAdmin,
        plan: planDto((await effectivePlan(pool, u.id)).plan),
      },
      associations, actions,
    };
  });

  app.get('/associations/:id', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    const m = await requireMembership(pool, u, id);
    const a = await getAssoc(pool, id);
    const res = await dashboard(pool, a, m);
    if (m.role === 'admin') res.association.inviteCode = a.invite_code;
    // A super administrator viewing an association they do not personally manage.
    res.platformView = !!m.platformView && !(await one(pool, `SELECT 1 FROM memberships WHERE association_id = $1 AND user_id = $2 AND role = 'admin' AND status = 'active'`, [id, u.id]));
    return res;
  });

  app.get('/associations/:id/rounds', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id);
    const rows = await many(pool, `
      SELECT r.round_no, r.due_date, r.status, r.expected_payout_minor, u.full_name AS recipient_name, s.slot_no,
        EXISTS (SELECT 1 FROM swap_requests sw WHERE sw.association_id = r.association_id AND sw.status = 'applied'
                AND r.round_no IN (sw.requester_round_no, sw.target_round_no)) AS changed_by_swap
      FROM rounds r LEFT JOIN participation_slots s ON s.id = r.recipient_slot_id LEFT JOIN users u ON u.id = s.user_id
      WHERE r.association_id = $1 ORDER BY r.round_no`, [id]);
    return { rounds: rows.map((r) => ({ roundNo: r.round_no, dueDate: r.due_date, status: r.status, expectedPayout: formatMoney(r.expected_payout_minor),
      recipientName: r.recipient_name, slotNo: r.slot_no, changedBySwap: r.changed_by_swap })) };
  });

  app.post('/associations/:id/announcements', async (req, reply) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ title: z.string().trim().min(2).max(150), body: z.string().trim().min(2).max(3000), notify: z.boolean().default(true) }), req.body);
    const n = await tx(async (c) => {
      const row = await one(c, `INSERT INTO announcements(association_id, title, body, created_by) VALUES ($1,$2,$3,$4) RETURNING id`, [id, d.title, d.body, u.id]);
      await audit(c, { actor: u.id, associationId: id, action: 'announcement.create', entityType: 'announcement', entityId: row.id, ip: req.ip });
      const n = new Notifier(c);
      if (d.notify) {
        const members = await many(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND status = 'active' AND user_id <> $2`, [id, u.id]);
        await n.addMany(members.map((m) => m.user_id), { associationId: id, type: 'announcement', title: d.title, body: d.body.slice(0, 300), link: `/associations/${id}` });
      }
      return n;
    });
    n.flush();
    return reply.code(201).send({ ok: true });
  });
}
