import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireMembership, uuid } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { emitToAssociation } from '../lib/realtime.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';

/** Swap is only possible when neither round has had any payout activity. */
async function roundLocked(c: Db, associationId: string, roundNo: number) {
  const r = await one(c, `SELECT r.status, (SELECT count(*)::int FROM payout_proposals p WHERE p.round_id = r.id AND p.status NOT IN ('rejected','cancelled')) AS proposals
    FROM rounds r WHERE r.association_id = $1 AND r.round_no = $2`, [associationId, roundNo]);
  return !r || r.status !== 'open' || r.proposals > 0;
}

export function tally(eligible: number, votes: { choice: string }[], quorumPct: number, approvalPct: number) {
  const approve = votes.filter((v) => v.choice === 'approve').length;
  const reject = votes.filter((v) => v.choice === 'reject').length;
  const abstain = votes.filter((v) => v.choice === 'abstain').length;
  const cast = approve + reject + abstain;
  const quorumMet = cast * 100 >= quorumPct * eligible;
  const decisive = approve + reject;
  const approved = quorumMet && decisive > 0 && approve * 100 >= approvalPct * decisive;
  return { eligible, approve, reject, abstain, cast, quorumMet, result: (!quorumMet ? 'no_quorum' : approved ? 'approved' : 'rejected') as 'approved' | 'rejected' | 'no_quorum' };
}

/** Applies an approved swap atomically. Original draw_results are never modified. */
async function applySwap(c: Db, swap: any, n: Notifier) {
  for (const rn of [swap.requester_round_no, swap.target_round_no]) {
    if (await roundLocked(c, swap.association_id, rn)) {
      await c.query(`UPDATE swap_requests SET status = 'rejected', rejection_reason = 'تم بدء صرف إحدى الدورتين قبل التطبيق' WHERE id = $1`, [swap.id]);
      return false;
    }
  }
  const r1 = await one(c, `SELECT * FROM rounds WHERE association_id = $1 AND round_no = $2 FOR UPDATE`, [swap.association_id, swap.requester_round_no]);
  const r2 = await one(c, `SELECT * FROM rounds WHERE association_id = $1 AND round_no = $2 FOR UPDATE`, [swap.association_id, swap.target_round_no]);
  if (r1.recipient_slot_id !== swap.requester_slot_id || r2.recipient_slot_id !== swap.target_slot_id) {
    await c.query(`UPDATE swap_requests SET status = 'rejected', rejection_reason = 'تغير الجدول منذ تقديم الطلب' WHERE id = $1`, [swap.id]);
    return false;
  }
  // rounds_unique_recipient is DEFERRABLE INITIALLY DEFERRED, so both updates commit together.
  await c.query(`UPDATE rounds SET recipient_slot_id = $2 WHERE id = $1`, [r1.id, swap.target_slot_id]);
  await c.query(`UPDATE rounds SET recipient_slot_id = $2 WHERE id = $1`, [r2.id, swap.requester_slot_id]);
  await c.query(`INSERT INTO schedule_changes(association_id, round_id, old_slot_id, new_slot_id, reason, source_id) VALUES ($1,$2,$3,$4,'swap',$5),($1,$6,$4,$3,'swap',$5)`,
    [swap.association_id, r1.id, swap.requester_slot_id, swap.target_slot_id, swap.id, r2.id]);
  await c.query(`UPDATE swap_requests SET status = 'applied', applied_at = now() WHERE id = $1`, [swap.id]);
  await audit(c, { actor: null, associationId: swap.association_id, action: 'swap.applied', entityType: 'swap_request', entityId: swap.id,
    data: { rounds: [swap.requester_round_no, swap.target_round_no] } });
  await n.addMany([swap.requester_user_id, swap.target_user_id], { associationId: swap.association_id, type: 'swap_applied', title: 'تم تطبيق تبديل الدور',
    body: `تم تبديل الدورتين ${swap.requester_round_no} و ${swap.target_round_no}`, link: `/associations/${swap.association_id}/schedule` });
  return true;
}

/** Closes a voting session (deadline reached, all voted, or admin close) and applies the outcome. */
export async function closeVoting(c: Db, votingId: string, actorId: string | null) {
  const v = await one(c, `SELECT * FROM voting_sessions WHERE id = $1 FOR UPDATE`, [votingId]);
  if (!v || v.status !== 'open') return null;
  const votes = await many(c, `SELECT choice FROM votes WHERE voting_session_id = $1`, [votingId]);
  const t = tally(v.eligible_user_ids.length, votes, v.quorum_pct, v.approval_pct);
  await c.query(`UPDATE voting_sessions SET status = 'closed', result = $2, tally = $3, closed_at = now() WHERE id = $1`, [votingId, t.result, JSON.stringify(t)]);
  await audit(c, { actor: actorId, associationId: v.association_id, action: 'voting.close', entityType: 'voting_session', entityId: votingId, data: t });
  const n = new Notifier(c);
  const RES_AR = { approved: 'تمت الموافقة', rejected: 'مرفوض', no_quorum: 'لم يكتمل النصاب' } as const;
  await n.addMany(v.eligible_user_ids, { associationId: v.association_id, type: 'voting_result', title: `نتيجة التصويت: ${RES_AR[t.result]}`,
    body: `${v.title} — موافق ${t.approve}، رافض ${t.reject}، ممتنع ${t.abstain}`, link: `/associations/${v.association_id}/votes/${votingId}` });
  if (v.subject_type === 'swap' && v.subject_id) {
    const swap = await one(c, `SELECT * FROM swap_requests WHERE id = $1 FOR UPDATE`, [v.subject_id]);
    if (swap && swap.status === 'voting') {
      if (t.result === 'approved') await applySwap(c, swap, n);
      else await c.query(`UPDATE swap_requests SET status = 'rejected', rejection_reason = $2 WHERE id = $1`, [swap.id, `نتيجة التصويت: ${RES_AR[t.result]}`]);
    }
  }
  return { n, tally: t, associationId: v.association_id };
}

function swapDto(r: any) {
  return { id: r.id, status: r.status, reason: r.reason, createdAt: r.created_at, rejectionReason: r.rejection_reason, votingSessionId: r.voting_session_id,
    requester: { userId: r.requester_user_id, fullName: r.requester_name, roundNo: r.requester_round_no },
    target: { userId: r.target_user_id, fullName: r.target_name, roundNo: r.target_round_no, consentedAt: r.target_consent_at }, appliedAt: r.applied_at };
}
const SWAP_SELECT = `SELECT sw.*, ru.full_name AS requester_name, tu.full_name AS target_name FROM swap_requests sw
  JOIN users ru ON ru.id = sw.requester_user_id JOIN users tu ON tu.id = sw.target_user_id`;

function votingDto(v: any, myVote: string | null) {
  return { id: v.id, subjectType: v.subject_type, subjectId: v.subject_id, title: v.title, description: v.description, opensAt: v.opens_at, closesAt: v.closes_at,
    quorumPct: v.quorum_pct, approvalPct: v.approval_pct, allowAbstain: v.allow_abstain, eligibleCount: v.eligible_user_ids.length, status: v.status,
    result: v.result, tally: v.tally, myVote, votesCast: v.votes_cast };
}

export default async function governanceRoutes(app: FastifyInstance) {
  // ───── Swaps ─────
  app.get('/associations/:id/swaps', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    const m = await requireMembership(pool, u, id);
    const rows = await many(pool, `${SWAP_SELECT} WHERE sw.association_id = $1 AND ($2 OR sw.requester_user_id = $3 OR sw.target_user_id = $3 OR sw.status IN ('voting','applied'))
      ORDER BY sw.created_at DESC`, [id, m.role === 'admin', u.id]);
    return { swaps: rows.map(swapDto) };
  });

  app.post('/associations/:id/swaps', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await requireMembership(pool, u, id);
    const d = parse(z.object({ myRoundNo: z.number().int().min(1), targetRoundNo: z.number().int().min(1), reason: z.string().trim().min(5).max(1000) }), req.body);
    if (d.myRoundNo === d.targetRoundNo) throw badRequest('SAME_ROUND', 'يجب اختيار دورتين مختلفتين');
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT status, name FROM associations WHERE id = $1 FOR UPDATE`, [id]);
      if (a.status !== 'active') throw conflict('ASSOCIATION_NOT_ACTIVE', 'الجمعية غير نشطة');
      const mine = await one(c, `SELECT r.round_no, s.id AS slot_id, s.user_id FROM rounds r JOIN participation_slots s ON s.id = r.recipient_slot_id WHERE r.association_id = $1 AND r.round_no = $2`, [id, d.myRoundNo]);
      if (!mine || mine.user_id !== u.id) throw forbidden('هذه الدورة ليست مخصصة لك');
      const target = await one(c, `SELECT r.round_no, s.id AS slot_id, s.user_id, u.full_name FROM rounds r JOIN participation_slots s ON s.id = r.recipient_slot_id JOIN users u ON u.id = s.user_id
        WHERE r.association_id = $1 AND r.round_no = $2`, [id, d.targetRoundNo]);
      if (!target) throw badRequest('TARGET_NOT_ASSIGNED', 'الدورة المطلوبة غير مخصصة لأي عضو بعد');
      if (target.user_id === u.id) throw badRequest('SAME_MEMBER', 'لا يمكن التبديل مع نفسك');
      if (await roundLocked(c, id, d.myRoundNo) || await roundLocked(c, id, d.targetRoundNo)) throw conflict('ROUND_PAID', 'لا يمكن تبديل دورة بدأ صرفها أو اكتمل');
      const open = await one(c, `SELECT id FROM swap_requests WHERE association_id = $1 AND status IN ('pending_consent','pending_admin','voting')
        AND (requester_slot_id IN ($2,$3) OR target_slot_id IN ($2,$3))`, [id, mine.slot_id, target.slot_id]);
      if (open) throw conflict('SWAP_PENDING', 'يوجد طلب تبديل مفتوح على إحدى الدورتين');
      const sw = await one(c, `INSERT INTO swap_requests(association_id, requester_user_id, requester_slot_id, target_user_id, target_slot_id, requester_round_no, target_round_no, reason)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [id, u.id, mine.slot_id, target.user_id, target.slot_id, d.myRoundNo, d.targetRoundNo, d.reason]);
      await audit(c, { actor: u.id, associationId: id, action: 'swap.request', entityType: 'swap_request', entityId: sw.id, data: d, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: target.user_id, associationId: id, type: 'swap_proposal', title: 'طلب تبديل دور',
        body: `يطلب ${u.fullName} تبديل دورته (${d.myRoundNo}) مع دورتك (${d.targetRoundNo})`, link: `/associations/${id}/swaps` });
      return { sw, n };
    });
    res.n.flush();
    return reply.code(201).send({ swap: { id: res.sw.id, status: res.sw.status } });
  });

  // Affected (target) member consents or declines. Requester consent is implied by creating the request.
  app.post('/associations/:id/swaps/:sid/consent', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const d = parse(z.object({ accept: z.boolean() }), req.body);
    const n = await tx(async (c) => {
      const sw = await one(c, `SELECT * FROM swap_requests WHERE id = $1 AND association_id = $2 FOR UPDATE`, [sid, id]);
      if (!sw) throw notFound();
      if (sw.target_user_id !== u.id) throw forbidden('الموافقة متاحة للعضو المعني بالتبديل فقط');
      if (sw.status !== 'pending_consent') throw conflict('INVALID_STATUS', 'تم الرد على هذا الطلب مسبقاً');
      await c.query(`UPDATE swap_requests SET status = $2, target_consent_at = CASE WHEN $3 THEN now() END, rejection_reason = CASE WHEN $3 THEN NULL ELSE 'رفض العضو المعني' END WHERE id = $1`,
        [sid, d.accept ? 'pending_admin' : 'rejected', d.accept]);
      await audit(c, { actor: u.id, associationId: id, action: d.accept ? 'swap.consent' : 'swap.decline', entityType: 'swap_request', entityId: sid, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: sw.requester_user_id, associationId: id, type: 'swap_consent', title: d.accept ? 'وافق العضو على التبديل' : 'رفض العضو طلب التبديل',
        body: d.accept ? 'الطلب الآن بانتظار مراجعة مدير الجمعية' : 'تم إغلاق طلب التبديل', link: `/associations/${id}/swaps` });
      if (d.accept) {
        const admin = await one(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND role = 'admin' AND status = 'active'`, [id]);
        if (admin) await n.add({ userId: admin.user_id, associationId: id, type: 'swap_review', title: 'طلب تبديل بانتظار المراجعة',
          body: `تبديل الدورتين ${sw.requester_round_no} و ${sw.target_round_no}`, link: `/associations/${id}/admin/swaps` });
      }
      return n;
    });
    n.flush();
    return { ok: true };
  });

  app.post('/associations/:id/swaps/:sid/cancel', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const r = await pool.query(`UPDATE swap_requests SET status = 'cancelled' WHERE id = $1 AND association_id = $2 AND requester_user_id = $3 AND status IN ('pending_consent','pending_admin')`, [sid, id, u.id]);
    if (!r.rowCount) throw conflict('CANNOT_CANCEL', 'لا يمكن إلغاء هذا الطلب');
    await audit(pool, { actor: u.id, associationId: id, action: 'swap.cancel', entityType: 'swap_request', entityId: sid, ip: req.ip });
    return { ok: true };
  });

  // Admin review: reject, or approve and open a vote according to the association policy.
  app.post('/associations/:id/swaps/:sid/review', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }), req.body);
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM associations WHERE id = $1 FOR UPDATE`, [id]);
      const sw = await one(c, `SELECT * FROM swap_requests WHERE id = $1 AND association_id = $2 FOR UPDATE`, [sid, id]);
      if (!sw) throw notFound();
      if (sw.status !== 'pending_admin') throw conflict('INVALID_STATUS', 'الطلب ليس بانتظار مراجعة المدير');
      const n = new Notifier(c);
      if (!d.approve) {
        await c.query(`UPDATE swap_requests SET status = 'rejected', admin_reviewed_by = $2, admin_reviewed_at = now(), rejection_reason = $3 WHERE id = $1`, [sid, u.id, d.note ?? 'رفض مدير الجمعية']);
        await n.addMany([sw.requester_user_id, sw.target_user_id], { associationId: id, type: 'swap_rejected', title: 'تم رفض طلب التبديل', body: d.note ?? 'رفض مدير الجمعية الطلب', link: `/associations/${id}/swaps` });
        await audit(c, { actor: u.id, associationId: id, action: 'swap.admin_reject', entityType: 'swap_request', entityId: sid, data: d, ip: req.ip });
        return { n, votingId: null };
      }
      const policy = a.voting_policy;
      let eligible = (await many(c, `SELECT DISTINCT user_id FROM participation_slots WHERE association_id = $1`, [id])).map((r) => r.user_id);
      if (policy.excludeSwapParties) eligible = eligible.filter((x: string) => x !== sw.requester_user_id && x !== sw.target_user_id);
      if (eligible.length === 0) throw conflict('NO_VOTERS', 'لا يوجد أعضاء مؤهلون للتصويت');
      const v = await one(c, `INSERT INTO voting_sessions(association_id, subject_type, subject_id, title, description, closes_at, quorum_pct, approval_pct, allow_abstain, eligible_user_ids, created_by)
        VALUES ($1,'swap',$2,$3,$4, now() + make_interval(hours => $5), $6,$7,$8,$9,$10) RETURNING *`,
        [id, sid, `تبديل الدورتين ${sw.requester_round_no} و ${sw.target_round_no}`, sw.reason, policy.durationHours, policy.quorumPct, policy.approvalPct, policy.allowAbstain, eligible, u.id]);
      await c.query(`UPDATE swap_requests SET status = 'voting', admin_reviewed_by = $2, admin_reviewed_at = now(), voting_session_id = $3 WHERE id = $1`, [sid, u.id, v.id]);
      await audit(c, { actor: u.id, associationId: id, action: 'swap.admin_approve', entityType: 'swap_request', entityId: sid, data: { votingSessionId: v.id }, ip: req.ip });
      await n.addMany(eligible, { associationId: id, type: 'voting_request', title: 'تصويت جديد', body: v.title, link: `/associations/${id}/votes/${v.id}` });
      return { n, votingId: v.id };
    });
    res.n.flush();
    if (res.votingId) emitToAssociation(id, 'voting:opened', { votingId: res.votingId });
    return { ok: true, votingSessionId: res.votingId };
  });

  // ───── Voting ─────
  app.get('/associations/:id/votes', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id);
    await closeExpiredVotes(id);
    const rows = await many(pool, `SELECT v.*, (SELECT count(*)::int FROM votes x WHERE x.voting_session_id = v.id) AS votes_cast,
      (SELECT choice FROM votes x WHERE x.voting_session_id = v.id AND x.user_id = $2) AS my_vote
      FROM voting_sessions v WHERE v.association_id = $1 ORDER BY v.created_at DESC`, [id, u.id]);
    return { votes: rows.map((v) => ({ ...votingDto(v, v.my_vote), eligible: v.eligible_user_ids.includes(u.id) })) };
  });

  app.get('/associations/:id/votes/:vid', async (req) => {
    const u = requireUser(req);
    const { id, vid } = parse(z.object({ id: uuid, vid: uuid }), req.params);
    await requireMembership(pool, u, id);
    await closeExpiredVotes(id);
    const v = await one(pool, `SELECT v.*, (SELECT count(*)::int FROM votes x WHERE x.voting_session_id = v.id) AS votes_cast,
      (SELECT choice FROM votes x WHERE x.voting_session_id = v.id AND x.user_id = $3) AS my_vote FROM voting_sessions v WHERE v.id = $1 AND v.association_id = $2`, [vid, id, u.id]);
    if (!v) throw notFound();
    let swap = null;
    if (v.subject_type === 'swap') swap = swapDto(await one(pool, `${SWAP_SELECT} WHERE sw.id = $1`, [v.subject_id]));
    return { vote: { ...votingDto(v, v.my_vote), eligible: v.eligible_user_ids.includes(u.id) }, swap };
  });

  app.post('/associations/:id/votes/:vid/ballot', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const { id, vid } = parse(z.object({ id: uuid, vid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const d = parse(z.object({ choice: z.enum(['approve', 'reject', 'abstain']) }), req.body);
    const res = await tx(async (c) => {
      const v = await one(c, `SELECT * FROM voting_sessions WHERE id = $1 AND association_id = $2 FOR UPDATE`, [vid, id]);
      if (!v) throw notFound();
      if (v.status !== 'open' || new Date(v.closes_at) <= new Date()) throw conflict('VOTING_CLOSED', 'انتهى التصويت');
      // Voter identity always comes from the authenticated session; no proxy voting.
      if (!v.eligible_user_ids.includes(u.id)) throw forbidden('لست مؤهلاً للتصويت في هذا الاقتراح');
      if (d.choice === 'abstain' && !v.allow_abstain) throw badRequest('ABSTAIN_NOT_ALLOWED', 'الامتناع غير مسموح في هذا التصويت');
      try {
        await c.query(`INSERT INTO votes(voting_session_id, user_id, choice) VALUES ($1,$2,$3)`, [vid, u.id, d.choice]);
      } catch (e: any) {
        if (e.code === '23505') throw conflict('ALREADY_VOTED', 'لقد صوّتّ مسبقاً في هذا الاقتراح');
        throw e;
      }
      await audit(c, { actor: u.id, associationId: id, action: 'voting.ballot', entityType: 'voting_session', entityId: vid, ip: req.ip });
      const cnt = await one(c, `SELECT count(*)::int AS n FROM votes WHERE voting_session_id = $1`, [vid]);
      // Close early once every eligible member has voted.
      if (cnt.n >= v.eligible_user_ids.length) return closeVoting(c, vid, null);
      return null;
    });
    res?.n.flush();
    emitToAssociation(id, 'voting:updated', { votingId: vid, closed: !!res, result: res?.tally.result });
    return { ok: true, closed: !!res, result: res?.tally.result ?? null };
  });

  app.post('/associations/:id/votes/:vid/close', async (req) => {
    const u = requireUser(req);
    const { id, vid } = parse(z.object({ id: uuid, vid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const res = await tx(async (c) => {
      const v = await one(c, `SELECT id FROM voting_sessions WHERE id = $1 AND association_id = $2`, [vid, id]);
      if (!v) throw notFound();
      const r = await closeVoting(c, vid, u.id);
      if (!r) throw conflict('ALREADY_CLOSED', 'التصويت مغلق مسبقاً');
      return r;
    });
    res.n.flush();
    emitToAssociation(id, 'voting:updated', { votingId: vid, closed: true, result: res.tally.result });
    return { ok: true, tally: res.tally };
  });

  // General proposals (policy-permitted) created by the admin.
  app.post('/associations/:id/votes', async (req, reply) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ title: z.string().trim().min(3).max(200), description: z.string().trim().max(3000).optional(), durationHours: z.number().int().min(1).max(720).optional() }), req.body);
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT voting_policy FROM associations WHERE id = $1`, [id]);
      const p = a.voting_policy;
      const eligible = (await many(c, `SELECT DISTINCT user_id FROM participation_slots WHERE association_id = $1`, [id])).map((r) => r.user_id);
      if (eligible.length === 0) throw conflict('NO_VOTERS', 'لا يوجد أعضاء مؤهلون للتصويت');
      const v = await one(c, `INSERT INTO voting_sessions(association_id, subject_type, title, description, closes_at, quorum_pct, approval_pct, allow_abstain, eligible_user_ids, created_by)
        VALUES ($1,'general',$2,$3, now() + make_interval(hours => $4), $5,$6,$7,$8,$9) RETURNING id`, [id, d.title, d.description ?? null, d.durationHours ?? p.durationHours, p.quorumPct, p.approvalPct, p.allowAbstain, eligible, u.id]);
      await audit(c, { actor: u.id, associationId: id, action: 'voting.create', entityType: 'voting_session', entityId: v.id, data: d, ip: req.ip });
      const n = new Notifier(c);
      await n.addMany(eligible, { associationId: id, type: 'voting_request', title: 'تصويت جديد', body: d.title, link: `/associations/${id}/votes/${v.id}` });
      return { v, n };
    });
    res.n.flush();
    return reply.code(201).send({ id: res.v.id });
  });
}

export async function closeExpiredVotes(associationId?: string) {
  const rows = await many(pool, `SELECT id, association_id FROM voting_sessions WHERE status = 'open' AND closes_at <= now() AND ($1::uuid IS NULL OR association_id = $1)`, [associationId ?? null]);
  for (const r of rows) {
    const res = await tx((c) => closeVoting(c, r.id, null));
    if (res) { res.n.flush(); emitToAssociation(r.association_id, 'voting:updated', { votingId: r.id, closed: true, result: res.tally.result }); }
  }
}
