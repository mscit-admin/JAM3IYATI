import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireMembership, uuid } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { emitToAssociation } from '../lib/realtime.js';
import { conflict, notFound, badRequest } from '../lib/errors.js';
import { newSeed, seededShuffle, seededPick, verificationRef } from '../lib/rng.js';
import { sha256 } from '../lib/crypto.js';

type SnapshotEntry = { slotId: string; slotNo: number; userId: string; fullName: string };

/**
 * Executes a draw. All randomness is generated here, on the server, inside a single
 * transaction holding row locks on the association and session. The client animation
 * only displays results that are already persisted.
 */
export async function executeDraw(c: Db, associationId: string, sessionId: string, actorId: string, ip: string | null) {
  await c.query(`SELECT id FROM associations WHERE id = $1 FOR UPDATE`, [associationId]);
  const s = await one(c, `SELECT * FROM draw_sessions WHERE id = $1 AND association_id = $2 FOR UPDATE`, [sessionId, associationId]);
  if (!s) throw notFound();
  if (s.status !== 'scheduled') throw conflict('DRAW_ALREADY_EXECUTED', 'تم تنفيذ هذه القرعة مسبقاً ولا يمكن إعادتها');

  let eligible: SnapshotEntry[];
  let roundNos: number[];
  if (s.draw_type === 'full') {
    const assigned = await one(c, `SELECT count(*)::int AS n FROM rounds WHERE association_id = $1 AND recipient_slot_id IS NOT NULL`, [associationId]);
    if (assigned.n > 0) throw conflict('ORDER_EXISTS', 'تم تحديد ترتيب الاستلام مسبقاً');
    eligible = (await many(c, `SELECT s.id AS "slotId", s.slot_no AS "slotNo", s.user_id AS "userId", u.full_name AS "fullName"
      FROM participation_slots s JOIN users u ON u.id = s.user_id WHERE s.association_id = $1 ORDER BY s.slot_no`, [associationId]));
    roundNos = (await many(c, `SELECT round_no FROM rounds WHERE association_id = $1 ORDER BY round_no`, [associationId])).map((r) => r.round_no);
    if (roundNos.length !== eligible.length) throw conflict('INCONSISTENT', 'عدد الدورات لا يساوي عدد الحصص');
  } else {
    const round = await one(c, `SELECT * FROM rounds WHERE association_id = $1 AND round_no = $2 FOR UPDATE`, [associationId, s.round_no]);
    if (!round) throw notFound('الدورة غير موجودة');
    if (round.recipient_slot_id) throw conflict('ROUND_ASSIGNED', 'تم تحديد مستلم هذه الدورة مسبقاً');
    // Only slots that have not yet been assigned a turn are eligible.
    eligible = await many(c, `SELECT s.id AS "slotId", s.slot_no AS "slotNo", s.user_id AS "userId", u.full_name AS "fullName"
      FROM participation_slots s JOIN users u ON u.id = s.user_id
      WHERE s.association_id = $1 AND NOT EXISTS (SELECT 1 FROM rounds r WHERE r.recipient_slot_id = s.id) ORDER BY s.slot_no`, [associationId]);
    roundNos = [s.round_no];
  }
  if (eligible.length === 0) throw conflict('NO_ELIGIBLE', 'لا يوجد مشاركون مؤهلون للقرعة');

  const snapshotJson = JSON.stringify(eligible);
  const snapshotHash = sha256(snapshotJson);
  const seed = newSeed();
  const ordered = s.draw_type === 'full' ? seededShuffle(eligible, seed) : [seededPick(eligible, seed)];
  const ref = verificationRef(s.id, snapshotHash, seed.toString('hex'), ordered.map((o) => o.slotId));

  for (let i = 0; i < ordered.length; i++) {
    const roundNo = roundNos[i];
    await c.query(`INSERT INTO draw_results(session_id, association_id, slot_id, round_no, reveal_order) VALUES ($1,$2,$3,$4,$5)`,
      [s.id, associationId, ordered[i].slotId, roundNo, i + 1]);
    const r = await one(c, `UPDATE rounds SET recipient_slot_id = $3 WHERE association_id = $1 AND round_no = $2 RETURNING id`, [associationId, roundNo, ordered[i].slotId]);
    await c.query(`INSERT INTO schedule_changes(association_id, round_id, old_slot_id, new_slot_id, reason, source_id) VALUES ($1,$2,NULL,$3,'draw',$4)`,
      [associationId, r.id, ordered[i].slotId, s.id]);
  }
  const updated = await one(c, `UPDATE draw_sessions SET status = 'live', participant_snapshot = $2::jsonb, snapshot_text = $7::text, snapshot_hash = $3, seed_hex = $4, verification_ref = $5,
      started_by = $6, executed_at = now(), reveal_starts_at = now() + make_interval(secs => countdown_seconds) WHERE id = $1 RETURNING *`,
    [s.id, snapshotJson, snapshotHash, seed.toString('hex'), ref, actorId, snapshotJson]);
  await audit(c, { actor: actorId, associationId, action: 'draw.execute', entityType: 'draw_session', entityId: s.id,
    data: { drawType: s.draw_type, roundNo: s.round_no, participants: eligible.length, snapshotHash, verificationRef: ref }, ip });
  return updated;
}

/** Server-authoritative view of a session: only results whose reveal time has passed are exposed. */
export async function sessionView(db: Db, sessionId: string, now = Date.now()) {
  const s = await one(db, `SELECT * FROM draw_sessions WHERE id = $1`, [sessionId]);
  if (!s) return null;
  const results = await many(db, `SELECT dr.reveal_order, dr.round_no, ps.slot_no, u.full_name FROM draw_results dr
    JOIN participation_slots ps ON ps.id = dr.slot_id JOIN users u ON u.id = ps.user_id WHERE dr.session_id = $1 ORDER BY dr.reveal_order`, [sessionId]);
  const total = results.length;
  let revealed = 0;
  let phase: 'waiting' | 'countdown' | 'revealing' | 'done' | 'cancelled' = 'waiting';
  if (s.status === 'cancelled') phase = 'cancelled';
  else if (s.reveal_starts_at) {
    const start = new Date(s.reveal_starts_at).getTime();
    if (now < start) phase = 'countdown';
    else {
      revealed = Math.min(total, Math.floor((now - start) / s.reveal_interval_ms) + 1);
      phase = revealed >= total ? 'done' : 'revealing';
    }
  }
  if (phase === 'done' && s.status === 'live') {
    await db.query(`UPDATE draw_sessions SET status = 'completed', completed_at = now() WHERE id = $1 AND status = 'live'`, [sessionId]);
    s.status = 'completed';
  }
  const snapshot: SnapshotEntry[] | null = s.participant_snapshot;
  const participants = snapshot
    ? snapshot.map((p) => ({ slotNo: p.slotNo, fullName: p.fullName }))
    : (await many(db, `SELECT ps.slot_no, u.full_name FROM participation_slots ps JOIN users u ON u.id = ps.user_id
        WHERE ps.association_id = $1 AND ($2 = 'full' OR NOT EXISTS (SELECT 1 FROM rounds r WHERE r.recipient_slot_id = ps.id)) ORDER BY ps.slot_no`,
        [s.association_id, s.draw_type])).map((p) => ({ slotNo: p.slot_no, fullName: p.full_name }));
  return {
    id: s.id, associationId: s.association_id, drawType: s.draw_type, roundNo: s.round_no, status: s.status, phase,
    scheduledAt: s.scheduled_at, executedAt: s.executed_at, revealStartsAt: s.reveal_starts_at, revealIntervalMs: s.reveal_interval_ms,
    countdownSeconds: s.countdown_seconds, serverNow: new Date(now).toISOString(), participants, totalResults: total,
    results: results.slice(0, revealed).map((r) => ({ revealOrder: r.reveal_order, roundNo: r.round_no, slotNo: r.slot_no, fullName: r.full_name })),
    verification: s.status === 'completed' ? { snapshotHash: s.snapshot_hash, seedHex: s.seed_hex, verificationRef: s.verification_ref } : null,
  };
}

// In-process reveal broadcaster. Clients also poll GET so a server restart never loses state.
const timers = new Map<string, NodeJS.Timeout[]>();
export function scheduleRevealBroadcast(associationId: string, sessionId: string, revealStartsAt: Date, intervalMs: number, total: number) {
  const list: NodeJS.Timeout[] = [];
  const base = revealStartsAt.getTime() - Date.now();
  for (let i = 0; i < total; i++) {
    const t = setTimeout(async () => {
      const v = await sessionView(pool, sessionId).catch(() => null);
      if (!v) return;
      const r = v.results[i];
      if (r) emitToAssociation(associationId, 'draw:reveal', { sessionId, index: i, result: r, phase: v.phase, total });
      if (i === total - 1) { emitToAssociation(associationId, 'draw:completed', { sessionId }); timers.delete(sessionId); }
    }, Math.max(0, base + i * intervalMs + 50));
    t.unref?.();
    list.push(t);
  }
  timers.set(sessionId, list);
}

export default async function drawRoutes(app: FastifyInstance) {
  app.get('/associations/:id/draws', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id);
    const rows = await many(pool, `SELECT id FROM draw_sessions WHERE association_id = $1 ORDER BY created_at DESC LIMIT 100`, [id]);
    const sessions = [];
    for (const r of rows) sessions.push(await sessionView(pool, r.id));
    return { sessions };
  });

  app.post('/associations/:id/draws', async (req, reply) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({
      drawType: z.enum(['full', 'monthly']), roundNo: z.number().int().min(1).optional(), scheduledAt: z.string().datetime({ offset: true }).optional(),
      countdownSeconds: z.number().int().min(3).max(120).default(10), revealIntervalMs: z.number().int().min(500).max(15000).default(2500),
    }), req.body);
    const idem = typeof req.headers['idempotency-key'] === 'string' ? `${id}:${req.headers['idempotency-key'].slice(0, 80)}` : null;
    if (idem) {
      const prev = await one(pool, `SELECT id FROM draw_sessions WHERE idempotency_key = $1`, [idem]);
      if (prev) return reply.code(200).send({ session: await sessionView(pool, prev.id), idempotent: true });
    }
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM associations WHERE id = $1 FOR UPDATE`, [id]);
      if (a.status !== 'active') throw conflict('ASSOCIATION_NOT_ACTIVE', 'يجب أن تكون الجمعية نشطة لإجراء القرعة');
      if (d.drawType !== a.draw_method) throw badRequest('WRONG_DRAW_TYPE', 'نوع القرعة لا يطابق إعدادات الجمعية');
      let roundNo: number | null = null;
      if (d.drawType === 'monthly') {
        // Default to the earliest round without a recipient; rounds must be drawn in order.
        const next = await one(c, `SELECT round_no FROM rounds WHERE association_id = $1 AND recipient_slot_id IS NULL ORDER BY round_no LIMIT 1`, [id]);
        if (!next) throw conflict('ALL_ASSIGNED', 'تم تحديد مستلمي جميع الدورات');
        roundNo = d.roundNo ?? next.round_no;
        if (roundNo !== next.round_no) throw conflict('OUT_OF_ORDER', `يجب إجراء قرعة الدورة ${next.round_no} أولاً`);
      }
      let s;
      try {
        s = await one(c, `INSERT INTO draw_sessions(association_id, draw_type, round_no, scheduled_at, countdown_seconds, reveal_interval_ms, idempotency_key, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [id, d.drawType, roundNo, d.scheduledAt ?? null, d.countdownSeconds, d.revealIntervalMs, idem, u.id]);
      } catch (e: any) {
        if (e.code === '23505') throw conflict('DRAW_EXISTS', 'توجد قرعة لهذه الجمعية/الدورة مسبقاً ولا يمكن تكرارها');
        throw e;
      }
      await audit(c, { actor: u.id, associationId: id, action: 'draw.schedule', entityType: 'draw_session', entityId: s.id, data: d, ip: req.ip });
      const members = await many(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND status = 'active'`, [id]);
      const n = new Notifier(c);
      await n.addMany(members.map((m) => m.user_id), { associationId: id, type: 'draw_scheduled', title: 'تمت جدولة قرعة',
        body: `${d.drawType === 'full' ? 'قرعة كاملة لترتيب الاستلام' : `قرعة الدورة ${roundNo}`} في "${a.name}"${d.scheduledAt ? ` بتاريخ ${new Date(d.scheduledAt).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli' })}` : ''}`,
        link: `/associations/${id}/draws/${s.id}` });
      return { s, n };
    });
    res.n.flush();
    emitToAssociation(id, 'draw:scheduled', { sessionId: res.s.id });
    return reply.code(201).send({ session: await sessionView(pool, res.s.id) });
  });

  app.get('/associations/:id/draws/:sid', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const v = await sessionView(pool, sid);
    if (!v || v.associationId !== id) throw notFound();
    return { session: v };
  });

  app.post('/associations/:id/draws/:sid/start', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const res = await tx(async (c) => {
      const s = await executeDraw(c, id, sid, u.id, req.ip);
      const a = await one(c, `SELECT name FROM associations WHERE id = $1`, [id]);
      const members = await many(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND status = 'active'`, [id]);
      const n = new Notifier(c);
      await n.addMany(members.map((m) => m.user_id), { associationId: id, type: 'draw_live', title: 'بدأت القرعة المباشرة الآن',
        body: `انضم لمشاهدة قرعة "${a.name}" مباشرة`, link: `/associations/${id}/draws/${sid}` });
      const total = (await one(c, `SELECT count(*)::int AS n FROM draw_results WHERE session_id = $1`, [sid])).n;
      return { s, n, total };
    }, 'SERIALIZABLE');
    res.n.flush();
    const view = await sessionView(pool, sid);
    emitToAssociation(id, 'draw:started', { sessionId: sid, revealStartsAt: res.s.reveal_starts_at, revealIntervalMs: res.s.reveal_interval_ms, total: res.total, serverNow: new Date().toISOString() });
    scheduleRevealBroadcast(id, sid, new Date(res.s.reveal_starts_at), res.s.reveal_interval_ms, res.total);
    return { session: view };
  });

  app.post('/associations/:id/draws/:sid/cancel', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const r = await pool.query(`UPDATE draw_sessions SET status = 'cancelled' WHERE id = $1 AND association_id = $2 AND status = 'scheduled'`, [sid, id]);
    if (!r.rowCount) throw conflict('CANNOT_CANCEL', 'لا يمكن إلغاء قرعة تم تنفيذها');
    await audit(pool, { actor: u.id, associationId: id, action: 'draw.cancel', entityType: 'draw_session', entityId: sid, ip: req.ip });
    emitToAssociation(id, 'draw:cancelled', { sessionId: sid });
    return { ok: true };
  });

  // Public verification bundle for a completed draw.
  app.get('/associations/:id/draws/:sid/verification', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const v = await sessionView(pool, sid);
    if (!v || v.associationId !== id) throw notFound();
    if (v.status !== 'completed') throw conflict('NOT_COMPLETED', 'بيانات التحقق متاحة بعد اكتمال القرعة');
    const s = await one(pool, `SELECT participant_snapshot, snapshot_text FROM draw_sessions WHERE id = $1`, [sid]);
    const results = await many(pool, `SELECT slot_id AS "slotId", round_no AS "roundNo", reveal_order AS "revealOrder" FROM draw_results WHERE session_id = $1 ORDER BY reveal_order`, [sid]);
    return {
      algorithm: 'HMAC-SHA256 counter stream (key = seed, msg = "jam3iyati-draw:<n>"), 32-bit rejection sampling, Fisher–Yates from last index',
      snapshot: (JSON.parse(s.snapshot_text) as SnapshotEntry[]).map((p) => ({ slotId: p.slotId, slotNo: p.slotNo, fullName: p.fullName })),
      // Exact text that was hashed: sha256(snapshotText) === snapshotHash.
      snapshotText: s.snapshot_text,
      results, ...v.verification,
    };
  });
}
