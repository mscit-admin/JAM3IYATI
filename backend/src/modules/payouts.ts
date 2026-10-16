import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireMembership, uuid, money, sendFile } from '../lib/http.js';
import { parseMoney, formatMoney } from '../lib/money.js';
import { readBody } from '../lib/multipart.js';
import { saveFile, readFile } from '../lib/storage.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { roundSummary } from './associations.js';

export type PayoutState = {
  roundId: string; roundNo: number; status: string; recipientUserId: string | null; recipientName: string | null;
  expected: bigint; collected: bigint; disbursed: bigint; confirmed: bigint; available: bigint; remainingEntitlement: bigint; uncollected: bigint;
};

export async function payoutState(c: Db, associationId: string, roundNo: number): Promise<PayoutState> {
  const r = await one(c, `SELECT r.id, r.round_no, r.status, s.user_id, u.full_name FROM rounds r LEFT JOIN participation_slots s ON s.id = r.recipient_slot_id
    LEFT JOIN users u ON u.id = s.user_id WHERE r.association_id = $1 AND r.round_no = $2`, [associationId, roundNo]);
  if (!r) throw notFound('الدورة غير موجودة');
  const s = await roundSummary(c, r.id);
  const expected = BigInt(s.expected_payout_minor), collected = BigInt(s.paid_total), disbursed = BigInt(s.disbursed_total);
  return {
    roundId: r.id, roundNo: r.round_no, status: r.status, recipientUserId: r.user_id, recipientName: r.full_name,
    expected, collected, disbursed, confirmed: BigInt(s.confirmed_total),
    available: collected - disbursed,               // collected funds not yet paid out for this round
    remainingEntitlement: expected - disbursed,     // still owed to the recipient
    uncollected: BigInt(s.due_total) - collected,   // outstanding member obligations for this round
  };
}

function stateDto(s: PayoutState) {
  return { roundNo: s.roundNo, status: s.status, recipientName: s.recipientName, expected: formatMoney(s.expected), collected: formatMoney(s.collected),
    disbursed: formatMoney(s.disbursed), confirmed: formatMoney(s.confirmed), available: formatMoney(s.available),
    remainingEntitlement: formatMoney(s.remainingEntitlement), uncollected: formatMoney(s.uncollected) };
}

/** Round is settled only when the full entitlement was disbursed AND every disbursement is confirmed without dispute. */
async function refreshRoundStatus(c: Db, roundId: string) {
  const r = await one(c, `SELECT r.expected_payout_minor,
      COALESCE((SELECT SUM(amount_minor) FROM disbursements WHERE round_id = r.id),0)::text AS disbursed,
      (SELECT count(*)::int FROM disbursements WHERE round_id = r.id AND status <> 'confirmed') AS unconfirmed
    FROM rounds r WHERE r.id = $1`, [roundId]);
  const disbursed = BigInt(r.disbursed);
  const status = disbursed === 0n ? 'open' : disbursed >= BigInt(r.expected_payout_minor) && r.unconfirmed === 0 ? 'settled' : 'partially_paid_out';
  await c.query(`UPDATE rounds SET status = $2 WHERE id = $1`, [roundId, status]);
  if (status === 'settled') {
    // Association completes when every round is settled.
    await c.query(`UPDATE associations a SET status = 'completed', updated_at = now() WHERE a.id = (SELECT association_id FROM rounds WHERE id = $1)
      AND a.status = 'active' AND NOT EXISTS (SELECT 1 FROM rounds r2 WHERE r2.association_id = a.id AND r2.status <> 'settled')`, [roundId]);
  }
  return status;
}

function proposalDto(p: any) {
  return { id: p.id, roundNo: p.round_no, kind: p.kind, expected: formatMoney(p.expected_minor), proposed: formatMoney(p.proposed_minor), note: p.note, status: p.status,
    recipientNote: p.recipient_note, recipientDecidedAt: p.recipient_decided_at, createdAt: p.created_at, recipientName: p.recipient_name,
    disbursement: p.d_id ? { id: p.d_id, amount: formatMoney(p.d_amount), method: p.d_method, reference: p.d_reference, disbursedAt: p.d_at, status: p.d_status,
      confirmation: p.rc_id ? { amountReceived: formatMoney(p.rc_amount), isDispute: p.rc_dispute, note: p.rc_note, confirmedAt: p.rc_at, hasEvidence: !!p.rc_evidence } : null } : null };
}
const PROPOSAL_SELECT = `SELECT p.*, r.round_no, u.full_name AS recipient_name,
    d.id AS d_id, d.amount_minor AS d_amount, d.method AS d_method, d.reference AS d_reference, d.disbursed_at AS d_at, d.status AS d_status,
    rc.id AS rc_id, rc.amount_received_minor AS rc_amount, rc.is_dispute AS rc_dispute, rc.note AS rc_note, rc.confirmed_at AS rc_at, rc.evidence_key AS rc_evidence
  FROM payout_proposals p JOIN rounds r ON r.id = p.round_id JOIN users u ON u.id = p.recipient_user_id
  LEFT JOIN disbursements d ON d.proposal_id = p.id LEFT JOIN receipt_confirmations rc ON rc.disbursement_id = d.id`;

export default async function payoutRoutes(app: FastifyInstance) {
  app.get('/associations/:id/payouts', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    const m = await requireMembership(pool, u, id);
    const rounds = await many(pool, `SELECT r.round_no, s.user_id FROM rounds r LEFT JOIN participation_slots s ON s.id = r.recipient_slot_id WHERE r.association_id = $1 ORDER BY r.round_no`, [id]);
    const visible = m.role === 'admin' ? rounds : rounds.filter((r) => r.user_id === u.id);
    const out = [];
    for (const r of visible) out.push(stateDto(await payoutState(pool, id, r.round_no)));
    const proposals = await many(pool, `${PROPOSAL_SELECT} WHERE p.association_id = $1 AND ($2 OR p.recipient_user_id = $3) ORDER BY p.created_at DESC`, [id, m.role === 'admin', u.id]);
    return { rounds: out, proposals: proposals.map(proposalDto) };
  });

  app.get('/associations/:id/rounds/:roundNo/payout', async (req) => {
    const u = requireUser(req);
    const { id, roundNo } = parse(z.object({ id: uuid, roundNo: z.coerce.number().int().min(1) }), req.params);
    const m = await requireMembership(pool, u, id);
    const s = await payoutState(pool, id, roundNo);
    if (m.role !== 'admin' && s.recipientUserId !== u.id) throw notFound();
    const proposals = await many(pool, `${PROPOSAL_SELECT} WHERE p.round_id = $1 ORDER BY p.created_at`, [s.roundId]);
    const res: any = { state: stateDto(s), proposals: proposals.map(proposalDto) };
    if (m.role === 'admin') {
      // Private: who still owes for this round (admin only).
      res.outstanding = (await many(pool, `SELECT ct.id, ct.amount_due_minor - ct.amount_paid_minor AS rem, ct.status, u.full_name FROM contributions ct JOIN users u ON u.id = ct.user_id
        WHERE ct.round_id = $1 AND ct.amount_paid_minor < ct.amount_due_minor ORDER BY u.full_name`, [s.roundId]))
        .map((x) => ({ contributionId: x.id, fullName: x.full_name, remaining: formatMoney(x.rem), status: x.status }));
    }
    return res;
  });

  app.post('/associations/:id/rounds/:roundNo/proposals', async (req, reply) => {
    const u = requireUser(req);
    const { id, roundNo } = parse(z.object({ id: uuid, roundNo: z.coerce.number().int().min(1) }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ amount: money, note: z.string().trim().max(1000).optional() }), req.body);
    const amount = parseMoney(d.amount);
    if (amount <= 0n) throw badRequest('INVALID_AMOUNT', 'المبلغ يجب أن يكون أكبر من صفر');
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM associations WHERE id = $1 FOR UPDATE`, [id]);
      if (!['active', 'completed'].includes(a.status)) throw conflict('ASSOCIATION_NOT_ACTIVE', 'الجمعية غير نشطة');
      await c.query(`SELECT id FROM rounds WHERE association_id = $1 AND round_no = $2 FOR UPDATE`, [id, roundNo]);
      const s = await payoutState(c, id, roundNo);
      if (!s.recipientUserId) throw conflict('NO_RECIPIENT', 'لم يتم تحديد مستلم هذه الدورة بعد');
      if (amount > s.remainingEntitlement) throw conflict('EXCEEDS_ENTITLEMENT', `المبلغ يتجاوز المستحق المتبقي (${formatMoney(s.remainingEntitlement)})`);
      if (amount > s.available) throw conflict('INSUFFICIENT_FUNDS', `المبلغ يتجاوز المحصّل المتاح للدورة (${formatMoney(s.available)})`);
      let kind: 'full' | 'partial' | 'settlement';
      if (s.disbursed > 0n) kind = 'settlement';
      else if (amount === s.expected) kind = 'full';
      else {
        kind = 'partial';
        const pol = a.partial_payout_policy;
        if (!pol.enabled) throw forbidden('سياسة الجمعية لا تسمح بالصرف الجزئي');
        if (amount * 100n < BigInt(pol.minPercentOfExpected) * s.expected) throw conflict('BELOW_POLICY_MIN', `الحد الأدنى للصرف الجزئي ${pol.minPercentOfExpected}% من المبلغ المتوقع`);
      }
      // Partial payouts need explicit recipient consent; full payment and settlement of the owed remainder do not.
      const status = kind === 'partial' ? 'pending_recipient' : 'accepted';
      let p;
      try {
        p = await one(c, `INSERT INTO payout_proposals(association_id, round_id, recipient_user_id, kind, expected_minor, proposed_minor, note, status, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [id, s.roundId, s.recipientUserId, kind, s.expected.toString(), amount.toString(), d.note ?? null, status, u.id]);
      } catch (e: any) {
        if (e.code === '23505') throw conflict('PROPOSAL_OPEN', 'يوجد مقترح صرف مفتوح لهذه الدورة');
        throw e;
      }
      await audit(c, { actor: u.id, associationId: id, action: 'payout.propose', entityType: 'payout_proposal', entityId: p.id, data: { kind, amount: formatMoney(amount), state: stateDto(s) }, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: s.recipientUserId, associationId: id, type: kind === 'partial' ? 'partial_payout_request' : 'payout_scheduled',
        title: kind === 'partial' ? 'مقترح صرف جزئي بانتظار موافقتك' : 'سيتم تحويل مستحقاتك',
        body: kind === 'partial' ? `المتاح ${formatMoney(amount)} د.ل من أصل ${formatMoney(s.expected)} د.ل للدورة ${roundNo}. يبقى الفرق مستحقاً لك.` : `مبلغ ${formatMoney(amount)} د.ل للدورة ${roundNo}`,
        link: `/associations/${id}/payouts/${roundNo}` });
      return { p, n };
    });
    res.n.flush();
    return reply.code(201).send({ proposal: { id: res.p.id, kind: res.p.kind, status: res.p.status } });
  });

  app.post('/associations/:id/proposals/:pid/respond', async (req) => {
    const u = requireUser(req);
    const { id, pid } = parse(z.object({ id: uuid, pid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const d = parse(z.object({ accept: z.boolean(), note: z.string().trim().max(1000).optional() }), req.body);
    const n = await tx(async (c) => {
      const p = await one(c, `SELECT p.*, r.round_no FROM payout_proposals p JOIN rounds r ON r.id = p.round_id WHERE p.id = $1 AND p.association_id = $2 FOR UPDATE OF p`, [pid, id]);
      if (!p) throw notFound();
      if (p.recipient_user_id !== u.id) throw forbidden('القرار متاح لمستحق الدورة فقط');
      if (p.status !== 'pending_recipient') throw conflict('INVALID_STATUS', 'تم الرد على هذا المقترح مسبقاً');
      await c.query(`UPDATE payout_proposals SET status = $2, recipient_decided_at = now(), recipient_note = $3 WHERE id = $1`, [pid, d.accept ? 'accepted' : 'rejected', d.note ?? null]);
      await audit(c, { actor: u.id, associationId: id, action: d.accept ? 'payout.recipient_accept' : 'payout.recipient_reject', entityType: 'payout_proposal', entityId: pid, data: d, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: p.created_by, associationId: id, type: 'partial_payout_response', title: d.accept ? 'وافق المستحق على الصرف الجزئي' : 'رفض المستحق الصرف الجزئي',
        body: `الدورة ${p.round_no}: ${formatMoney(p.proposed_minor)} د.ل${d.note ? ` — ${d.note}` : ''}`, link: `/associations/${id}/admin/payouts` });
      return n;
    });
    n.flush();
    return { ok: true };
  });

  app.post('/associations/:id/proposals/:pid/cancel', async (req) => {
    const u = requireUser(req);
    const { id, pid } = parse(z.object({ id: uuid, pid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const r = await pool.query(`UPDATE payout_proposals SET status = 'cancelled' WHERE id = $1 AND association_id = $2 AND status IN ('pending_recipient','accepted')`, [pid, id]);
    if (!r.rowCount) throw conflict('CANNOT_CANCEL', 'لا يمكن إلغاء هذا المقترح');
    await audit(pool, { actor: u.id, associationId: id, action: 'payout.cancel', entityType: 'payout_proposal', entityId: pid, ip: req.ip });
    return { ok: true };
  });

  // Admin records the actual transfer of funds to the recipient.
  app.post('/associations/:id/proposals/:pid/disburse', async (req, reply) => {
    const u = requireUser(req);
    const { id, pid } = parse(z.object({ id: uuid, pid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ method: z.enum(['bank_transfer', 'cash', 'cheque', 'other']), reference: z.string().trim().max(120).optional(),
      disbursedAt: z.string().datetime({ offset: true }).optional() }), req.body);
    const res = await tx(async (c) => {
      const p = await one(c, `SELECT p.*, r.round_no FROM payout_proposals p JOIN rounds r ON r.id = p.round_id WHERE p.id = $1 AND p.association_id = $2 FOR UPDATE OF p`, [pid, id]);
      if (!p) throw notFound();
      if (p.status !== 'accepted') throw conflict('NOT_AUTHORIZED', p.status === 'pending_recipient' ? 'يجب الحصول على موافقة المستحق أولاً' : 'لا يمكن تنفيذ الصرف لهذا المقترح');
      await c.query(`SELECT id FROM rounds WHERE id = $1 FOR UPDATE`, [p.round_id]);
      const s = await payoutState(c, id, p.round_no);
      const amount = BigInt(p.proposed_minor);
      if (amount > s.available || amount > s.remainingEntitlement) throw conflict('INSUFFICIENT_FUNDS', 'الرصيد المتاح تغيّر ولم يعد يغطي المبلغ');
      if (s.recipientUserId !== p.recipient_user_id) throw conflict('RECIPIENT_CHANGED', 'تغيّر مستحق الدورة');
      const dis = await one(c, `INSERT INTO disbursements(association_id, round_id, proposal_id, recipient_user_id, amount_minor, method, reference, disbursed_at, recorded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [id, p.round_id, pid, p.recipient_user_id, amount.toString(), d.method, d.reference ?? null, d.disbursedAt ?? new Date().toISOString(), u.id]);
      await c.query(`INSERT INTO financial_ledger(association_id, round_id, entry_type, amount_minor, source_table, source_id, created_by) VALUES ($1,$2,'payout_disbursed',$3,'disbursements',$4,$5)`,
        [id, p.round_id, (-amount).toString(), dis.id, u.id]);
      await c.query(`UPDATE payout_proposals SET status = 'disbursed' WHERE id = $1`, [pid]);
      await refreshRoundStatus(c, p.round_id);
      await audit(c, { actor: u.id, associationId: id, action: 'payout.disburse', entityType: 'disbursement', entityId: dis.id, data: { amount: formatMoney(amount), ...d }, ip: req.ip });
      const n = new Notifier(c);
      await n.add({ userId: p.recipient_user_id, associationId: id, type: 'receipt_confirmation_request', title: 'يرجى تأكيد استلام المبلغ',
        body: `تم تسجيل تحويل ${formatMoney(amount)} د.ل لك عن الدورة ${p.round_no}. يرجى تأكيد المبلغ المستلم فعلياً.`, link: `/associations/${id}/payouts/${p.round_no}` });
      return { dis, n };
    });
    res.n.flush();
    return reply.code(201).send({ disbursement: { id: res.dis.id, status: res.dis.status } });
  });

  // Only the scheduled recipient may confirm receipt (multipart: amountReceived, note, isDispute, evidence file).
  app.post('/associations/:id/disbursements/:did/confirm', async (req) => {
    const u = requireUser(req);
    const { id, did } = parse(z.object({ id: uuid, did: uuid }), req.params);
    await requireMembership(pool, u, id);
    const { fields, files } = await readBody(req, 1);
    const d = parse(z.object({ amountReceived: money, note: z.string().trim().max(1000).optional(), isDispute: z.union([z.boolean(), z.enum(['true', 'false'])]).optional() }), fields);
    const received = parseMoney(d.amountReceived);
    const evidence = files[0] ? await saveFile(files[0].buffer, { folder: 'payout-receipts', allowPdf: true }) : null;
    const res = await tx(async (c) => {
      const dis = await one(c, `SELECT d.*, r.round_no FROM disbursements d JOIN rounds r ON r.id = d.round_id WHERE d.id = $1 AND d.association_id = $2 FOR UPDATE OF d`, [did, id]);
      if (!dis) throw notFound();
      if (dis.recipient_user_id !== u.id) throw forbidden('تأكيد الاستلام متاح لمستحق الدورة فقط');
      const existing = await one(c, `SELECT * FROM receipt_confirmations WHERE disbursement_id = $1 FOR UPDATE`, [did]);
      if (existing && !existing.is_dispute) throw conflict('ALREADY_CONFIRMED', 'تم تأكيد الاستلام مسبقاً');
      const amount = BigInt(dis.amount_minor);
      if (received > amount) throw badRequest('EXCEEDS_DISBURSED', `المبلغ المستلم لا يمكن أن يتجاوز المبلغ المحوّل (${formatMoney(amount)})`);
      const isDispute = d.isDispute === true || d.isDispute === 'true' || received < amount;
      if (existing) {
        // Re-confirmation after a dispute (reconciliation). History is preserved in the audit log.
        await c.query(`UPDATE receipt_confirmations SET amount_received_minor = $2, is_dispute = $3, note = $4, evidence_key = COALESCE($5, evidence_key),
          evidence_mime = COALESCE($6, evidence_mime), confirmed_at = now() WHERE id = $1`, [existing.id, received.toString(), isDispute, d.note ?? null, evidence?.key ?? null, evidence?.mime ?? null]);
      } else {
        await c.query(`INSERT INTO receipt_confirmations(disbursement_id, association_id, recipient_user_id, amount_received_minor, is_dispute, note, evidence_key, evidence_mime)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [did, id, u.id, received.toString(), isDispute, d.note ?? null, evidence?.key ?? null, evidence?.mime ?? null]);
      }
      const status = isDispute ? (received > 0n ? 'partially_confirmed' : 'disputed') : 'confirmed';
      await c.query(`UPDATE disbursements SET status = $2 WHERE id = $1`, [did, status]);
      const roundStatus = await refreshRoundStatus(c, dis.round_id);
      await audit(c, { actor: u.id, associationId: id, action: isDispute ? 'payout.receipt_dispute' : 'payout.receipt_confirm', entityType: 'disbursement', entityId: did,
        data: { received: formatMoney(received), disbursed: formatMoney(amount), previous: existing ? formatMoney(existing.amount_received_minor) : null, evidence: evidence?.sha256 }, ip: req.ip });
      const admin = await one(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND role = 'admin' AND status = 'active'`, [id]);
      const n = new Notifier(c);
      if (admin) await n.add({ userId: admin.user_id, associationId: id, type: isDispute ? 'payout_disputed' : 'payout_confirmed',
        title: isDispute ? 'اعتراض على مبلغ مستلم' : 'تم تأكيد الاستلام', body: `الدورة ${dis.round_no}: استلم المستحق ${formatMoney(received)} من ${formatMoney(amount)} د.ل`, link: `/associations/${id}/admin/payouts` });
      return { n, status, roundStatus };
    });
    res.n.flush();
    return { ok: true, status: res.status, roundStatus: res.roundStatus };
  });

  app.get('/associations/:id/disbursements/:did/evidence', async (req, reply) => {
    const u = requireUser(req);
    const { id, did } = parse(z.object({ id: uuid, did: uuid }), req.params);
    const m = await requireMembership(pool, u, id);
    const rc = await one(pool, `SELECT * FROM receipt_confirmations WHERE disbursement_id = $1 AND association_id = $2`, [did, id]);
    if (!rc || !rc.evidence_key || (m.role !== 'admin' && rc.recipient_user_id !== u.id)) throw notFound();
    return sendFile(reply, await readFile(rc.evidence_key), rc.evidence_mime, `payout-receipt-${did}`);
  });
}
