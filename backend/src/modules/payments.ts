import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireMembership, uuid, money, isoDate, sendFile } from '../lib/http.js';
import { parseMoney, formatMoney } from '../lib/money.js';
import { readBody } from '../lib/multipart.js';
import { saveFile, readFile } from '../lib/storage.js';
import { audit } from '../lib/audit.js';
import { Notifier } from '../lib/notify.js';
import { emitToAssociation, emitToAssociationAdmins } from '../lib/realtime.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { todayTripoli } from '../lib/time.js';
import { roundSummary } from './associations.js';

const METHODS = ['bank_transfer', 'bank_deposit', 'cash', 'card', 'other'] as const;

/** Derives a contribution's status from amounts, pending submissions and due date. */
export async function refreshContributionStatus(c: Db, contributionId: string) {
  await c.query(`
    UPDATE contributions ct SET status = CASE
      WHEN ct.status = 'disputed' AND ct.amount_paid_minor < ct.amount_due_minor THEN 'disputed'
      WHEN ct.amount_paid_minor >= ct.amount_due_minor THEN 'fully_paid'
      WHEN EXISTS (SELECT 1 FROM payment_submissions p WHERE p.contribution_id = ct.id AND p.status = 'under_review') THEN 'under_review'
      WHEN EXISTS (SELECT 1 FROM payment_submissions p WHERE p.contribution_id = ct.id AND p.status = 'submitted') THEN 'payment_submitted'
      WHEN ct.due_date < $2::date THEN 'overdue'
      WHEN ct.amount_paid_minor > 0 THEN 'partially_paid'
      ELSE 'unpaid' END,
    updated_at = now()
    WHERE ct.id = $1`, [contributionId, todayTripoli()]);
}

function contributionDto(r: any) {
  return { id: r.id, roundNo: r.round_no, slotNo: r.slot_no, amountDue: formatMoney(r.amount_due_minor), amountPaid: formatMoney(r.amount_paid_minor),
    amountRemaining: formatMoney(BigInt(r.amount_due_minor) - BigInt(r.amount_paid_minor)), dueDate: r.due_date, status: r.status };
}
function submissionDto(r: any, includePrivate: boolean) {
  return { id: r.id, contributionId: r.contribution_id, roundNo: r.round_no, amount: formatMoney(r.amount_minor), paymentDate: r.payment_date, bankName: r.bank_name,
    transferRef: r.transfer_ref, method: r.method, notes: r.notes, status: r.status, reviewNote: r.review_note, reviewedAt: r.reviewed_at, createdAt: r.created_at,
    evidence: (r.evidence ?? []).filter(Boolean), ...(includePrivate ? { member: { id: r.user_id, fullName: r.full_name, phone: r.phone } } : {}) };
}

const SUBMISSION_SELECT = `
  SELECT p.*, r.round_no, u.full_name, u.phone,
    (SELECT json_agg(json_build_object('id', e.id, 'mimeType', e.mime_type, 'size', e.size_bytes) ORDER BY e.created_at) FROM payment_evidence e WHERE e.submission_id = p.id) AS evidence
  FROM payment_submissions p JOIN contributions ct ON ct.id = p.contribution_id JOIN rounds r ON r.id = ct.round_id JOIN users u ON u.id = p.user_id`;

export default async function paymentRoutes(app: FastifyInstance) {
  app.get('/associations/:id/my-contributions', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id);
    const rows = await many(pool, `SELECT ct.*, r.round_no, s.slot_no FROM contributions ct JOIN rounds r ON r.id = ct.round_id JOIN participation_slots s ON s.id = ct.slot_id
      WHERE ct.association_id = $1 AND ct.user_id = $2 ORDER BY r.round_no, s.slot_no`, [id, u.id]);
    const totals = rows.reduce((t, r) => ({ due: t.due + BigInt(r.amount_due_minor), paid: t.paid + BigInt(r.amount_paid_minor) }), { due: 0n, paid: 0n });
    return { contributions: rows.map(contributionDto), totals: { due: formatMoney(totals.due), paid: formatMoney(totals.paid), remaining: formatMoney(totals.due - totals.paid) } };
  });

  app.get('/associations/:id/my-payments', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id);
    const rows = await many(pool, `${SUBMISSION_SELECT} WHERE p.association_id = $1 AND p.user_id = $2 ORDER BY p.created_at DESC`, [id, u.id]);
    return { payments: rows.map((r) => submissionDto(r, false)) };
  });

  // Member submits a payment with receipt evidence (multipart: fields + "receipt" file(s)).
  app.post('/associations/:id/contributions/:cid/payments', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    const { id, cid } = parse(z.object({ id: uuid, cid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const { fields, files } = await readBody(req, 3);
    const d = parse(z.object({
      amount: money, paymentDate: isoDate, bankName: z.string().trim().max(100).optional(), transferRef: z.string().trim().max(100).optional(),
      method: z.enum(METHODS), notes: z.string().trim().max(1000).optional(),
    }), fields);
    const amount = parseMoney(d.amount);
    if (amount <= 0n) throw badRequest('INVALID_AMOUNT', 'المبلغ يجب أن يكون أكبر من صفر');
    if (d.paymentDate > todayTripoli()) throw badRequest('FUTURE_DATE', 'تاريخ الدفع لا يمكن أن يكون في المستقبل');
    if (d.method !== 'cash' && files.length === 0) throw badRequest('RECEIPT_REQUIRED', 'يرجى إرفاق صورة إيصال التحويل');
    const idem = typeof req.headers['idempotency-key'] === 'string' ? `${u.id}:${req.headers['idempotency-key'].slice(0, 80)}` : null;
    if (idem) {
      const prev = await one(pool, `SELECT id, status FROM payment_submissions WHERE idempotency_key = $1`, [idem]);
      if (prev) return reply.code(200).send({ payment: { id: prev.id, status: prev.status }, idempotent: true });
    }
    // Validate & store files before the transaction (magic-byte sniffing, private storage).
    const stored: Awaited<ReturnType<typeof saveFile>>[] = [];
    for (const f of files) stored.push(await saveFile(f.buffer, { folder: 'receipts', allowPdf: true }));

    const res = await tx(async (c) => {
      const a = await one(c, `SELECT id, name, status FROM associations WHERE id = $1`, [id]);
      if (a.status !== 'active') throw conflict('ASSOCIATION_NOT_ACTIVE', 'الجمعية غير نشطة حالياً');
      const ct = await one(c, `SELECT ct.*, r.round_no FROM contributions ct JOIN rounds r ON r.id = ct.round_id WHERE ct.id = $1 AND ct.association_id = $2 FOR UPDATE OF ct`, [cid, id]);
      if (!ct || ct.user_id !== u.id) throw notFound('الالتزام غير موجود');
      const remaining = BigInt(ct.amount_due_minor) - BigInt(ct.amount_paid_minor);
      if (remaining <= 0n) throw conflict('ALREADY_PAID', 'هذا القسط مدفوع بالكامل');
      const pending = await one(c, `SELECT COALESCE(SUM(amount_minor),0)::text AS s FROM payment_submissions WHERE contribution_id = $1 AND status IN ('submitted','under_review','clarification_requested')`, [cid]);
      if (amount + BigInt(pending.s) > remaining) {
        throw badRequest('AMOUNT_EXCEEDS_REMAINING', `المبلغ يتجاوز الرصيد المتبقي (${formatMoney(remaining - BigInt(pending.s))} مع احتساب الدفعات قيد المراجعة)`);
      }
      const p = await one(c, `INSERT INTO payment_submissions(association_id, contribution_id, user_id, amount_minor, payment_date, bank_name, transfer_ref, method, notes, idempotency_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [id, cid, u.id, amount.toString(), d.paymentDate, d.bankName ?? null, d.transferRef ?? null, d.method, d.notes ?? null, idem]);
      for (const s of stored) {
        await c.query(`INSERT INTO payment_evidence(submission_id, association_id, storage_key, mime_type, size_bytes, sha256) VALUES ($1,$2,$3,$4,$5,$6)`,
          [p.id, id, s.key, s.mime, s.size, s.sha256]);
      }
      await refreshContributionStatus(c, cid);
      await audit(c, { actor: u.id, associationId: id, action: 'payment.submit', entityType: 'payment_submission', entityId: p.id, data: { amount: formatMoney(amount), contributionId: cid, files: stored.map((s) => s.sha256) }, ip: req.ip });
      const admin = await one(c, `SELECT user_id FROM memberships WHERE association_id = $1 AND role = 'admin' AND status = 'active'`, [id]);
      const n = new Notifier(c);
      if (admin) await n.add({ userId: admin.user_id, associationId: id, type: 'payment_submitted', title: 'دفعة جديدة بانتظار المراجعة',
        body: `${u.fullName}: ${formatMoney(amount)} د.ل عن الدورة ${ct.round_no}`, link: `/associations/${id}/admin/payments/${p.id}` });
      return { p, n };
    });
    res.n.flush();
    emitToAssociationAdmins(id, 'payments:changed', { id: res.p.id });
    return reply.code(201).send({ payment: { id: res.p.id, status: res.p.status } });
  });

  app.post('/associations/:id/payments/:pid/respond', async (req) => {
    const u = requireUser(req);
    const { id, pid } = parse(z.object({ id: uuid, pid: uuid }), req.params);
    await requireMembership(pool, u, id);
    const { fields, files } = await readBody(req, 3);
    const d = parse(z.object({ notes: z.string().trim().min(2).max(1000), transferRef: z.string().trim().max(100).optional() }), fields);
    const stored: Awaited<ReturnType<typeof saveFile>>[] = [];
    for (const f of files) stored.push(await saveFile(f.buffer, { folder: 'receipts', allowPdf: true }));
    await tx(async (c) => {
      const p = await one(c, `SELECT * FROM payment_submissions WHERE id = $1 AND association_id = $2 FOR UPDATE`, [pid, id]);
      if (!p || p.user_id !== u.id) throw notFound();
      if (p.status !== 'clarification_requested') throw conflict('INVALID_STATUS', 'لا يوجد طلب توضيح على هذه الدفعة');
      await c.query(`UPDATE payment_submissions SET status = 'submitted', notes = concat_ws(E'\n', notes, $2::text), transfer_ref = COALESCE($3, transfer_ref) WHERE id = $1`, [pid, d.notes, d.transferRef ?? null]);
      for (const s of stored) await c.query(`INSERT INTO payment_evidence(submission_id, association_id, storage_key, mime_type, size_bytes, sha256) VALUES ($1,$2,$3,$4,$5,$6)`, [pid, id, s.key, s.mime, s.size, s.sha256]);
      await refreshContributionStatus(c, p.contribution_id);
      await audit(c, { actor: u.id, associationId: id, action: 'payment.clarify_response', entityType: 'payment_submission', entityId: pid, ip: req.ip });
    });
    emitToAssociationAdmins(id, 'payments:changed', { id: pid });
    return { ok: true };
  });

  app.get('/associations/:id/payments', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id, 'admin');
    const q = parse(z.object({ status: z.enum(['submitted', 'under_review', 'approved', 'rejected', 'clarification_requested', 'pending']).optional() }), req.query);
    const filter = q.status === 'pending' ? `AND p.status IN ('submitted','under_review')` : q.status ? `AND p.status = $2` : '';
    const params: unknown[] = [id];
    if (q.status && q.status !== 'pending') params.push(q.status);
    const rows = await many(pool, `${SUBMISSION_SELECT} WHERE p.association_id = $1 ${filter} ORDER BY p.created_at DESC LIMIT 500`, params);
    return { payments: rows.map((r) => submissionDto(r, true)) };
  });

  app.get('/associations/:id/payments/:pid', async (req) => {
    const u = requireUser(req);
    const { id, pid } = parse(z.object({ id: uuid, pid: uuid }), req.params);
    const m = await requireMembership(pool, u, id);
    const r = await one(pool, `${SUBMISSION_SELECT} WHERE p.id = $1 AND p.association_id = $2`, [pid, id]);
    if (!r || (m.role !== 'admin' && r.user_id !== u.id)) throw notFound();
    const ct = await one(pool, `SELECT ct.*, r.round_no, s.slot_no FROM contributions ct JOIN rounds r ON r.id = ct.round_id JOIN participation_slots s ON s.id = ct.slot_id WHERE ct.id = $1`, [r.contribution_id]);
    return { payment: submissionDto(r, m.role === 'admin'), contribution: contributionDto(ct) };
  });

  // Private evidence download: only the submitting member or the association admin.
  app.get('/associations/:id/payments/:pid/evidence/:eid', async (req, reply) => {
    const u = requireUser(req);
    const { id, pid, eid } = parse(z.object({ id: uuid, pid: uuid, eid: uuid }), req.params);
    const m = await requireMembership(pool, u, id);
    const e = await one(pool, `SELECT e.*, p.user_id FROM payment_evidence e JOIN payment_submissions p ON p.id = e.submission_id
      WHERE e.id = $1 AND e.submission_id = $2 AND e.association_id = $3`, [eid, pid, id]);
    if (!e || (m.role !== 'admin' && e.user_id !== u.id)) throw notFound();
    await audit(pool, { actor: u.id, associationId: id, action: 'payment.evidence_view', entityType: 'payment_evidence', entityId: eid, ip: req.ip });
    return sendFile(reply, await readFile(e.storage_key), e.mime_type, `receipt-${eid}`);
  });

  app.post('/associations/:id/payments/:pid/review', async (req) => {
    const u = requireUser(req);
    const { id, pid } = parse(z.object({ id: uuid, pid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ action: z.enum(['start_review', 'approve', 'reject', 'clarify']), note: z.string().trim().max(1000).optional() })
      .refine((x) => x.action === 'approve' || x.action === 'start_review' || (x.note && x.note.length >= 2), { message: 'يرجى كتابة سبب الرفض أو التوضيح المطلوب', path: ['note'] }), req.body);
    const res = await tx(async (c) => {
      const p = await one(c, `SELECT * FROM payment_submissions WHERE id = $1 AND association_id = $2 FOR UPDATE`, [pid, id]);
      if (!p) throw notFound();
      if (!['submitted', 'under_review', 'clarification_requested'].includes(p.status)) throw conflict('ALREADY_REVIEWED', 'تمت مراجعة هذه الدفعة مسبقاً');
      const ct = await one(c, `SELECT ct.*, r.round_no FROM contributions ct JOIN rounds r ON r.id = ct.round_id WHERE ct.id = $1 FOR UPDATE OF ct`, [p.contribution_id]);
      const n = new Notifier(c);
      const amount = BigInt(p.amount_minor);
      if (d.action === 'start_review') {
        await c.query(`UPDATE payment_submissions SET status = 'under_review' WHERE id = $1`, [pid]);
      } else if (d.action === 'approve') {
        const remaining = BigInt(ct.amount_due_minor) - BigInt(ct.amount_paid_minor);
        if (amount > remaining) throw conflict('OVER_CREDIT', `لا يمكن اعتماد مبلغ يتجاوز المتبقي على الالتزام (${formatMoney(remaining)})`);
        await c.query(`UPDATE payment_submissions SET status = 'approved', reviewed_by = $2, reviewed_at = now(), review_note = $3 WHERE id = $1`, [pid, u.id, d.note ?? null]);
        // Unique (entry_type, source_table, source_id) makes a second posting impossible.
        await c.query(`INSERT INTO financial_ledger(association_id, round_id, entry_type, amount_minor, source_table, source_id, created_by)
          VALUES ($1,$2,'contribution_received',$3,'payment_submissions',$4,$5)`, [id, ct.round_id, amount.toString(), pid, u.id]);
        await c.query(`UPDATE contributions SET amount_paid_minor = amount_paid_minor + $2 WHERE id = $1`, [ct.id, amount.toString()]);
        await n.add({ userId: p.user_id, associationId: id, type: 'payment_approved', title: 'تم اعتماد دفعتك',
          body: `تم اعتماد ${formatMoney(amount)} د.ل عن الدورة ${ct.round_no}`, link: `/associations/${id}/my/payments` });
      } else {
        const status = d.action === 'reject' ? 'rejected' : 'clarification_requested';
        await c.query(`UPDATE payment_submissions SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4 WHERE id = $1`, [pid, status, u.id, d.note]);
        await n.add({ userId: p.user_id, associationId: id, type: d.action === 'reject' ? 'payment_rejected' : 'payment_clarification',
          title: d.action === 'reject' ? 'تم رفض الدفعة' : 'مطلوب توضيح بخصوص دفعتك', body: `${d.note}`, link: `/associations/${id}/my/payments` });
      }
      await refreshContributionStatus(c, ct.id);
      await audit(c, { actor: u.id, associationId: id, action: `payment.${d.action}`, entityType: 'payment_submission', entityId: pid, data: { amount: formatMoney(amount), note: d.note, selfApproval: p.user_id === u.id }, ip: req.ip });
      const summary = await roundSummary(c, ct.round_id);
      // Settlement hint: collected amount exceeds what was disbursed for a partially paid-out round.
      if (d.action === 'approve' && summary.status === 'partially_paid_out') {
        await n.add({ userId: u.id, associationId: id, type: 'settlement_available', title: 'مبلغ متاح للتسوية',
          body: `تم تحصيل مبالغ إضافية للدورة ${ct.round_no} ويمكن تحويلها لمستحق الدورة`, link: `/associations/${id}/admin/payouts` });
      }
      return { n, roundId: ct.round_id, summary };
    });
    res.n.flush();
    if (d.action === 'approve') {
      const s = res.summary;
      // Aggregate-only broadcast.
      emitToAssociation(id, 'collection:updated', { roundNo: s.round_no, expected: formatMoney(s.due_total), collected: formatMoney(s.paid_total), remaining: formatMoney(BigInt(s.due_total) - BigInt(s.paid_total)) });
    }
    emitToAssociationAdmins(id, 'payments:changed', { id: pid });
    return { ok: true };
  });

  // Admin-only: member-level outstanding obligations (private).
  app.get('/associations/:id/outstanding', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id, 'admin');
    const q = parse(z.object({ roundNo: z.coerce.number().int().min(1).optional() }), req.query);
    const rows = await many(pool, `SELECT ct.*, r.round_no, s.slot_no, u.full_name, u.phone FROM contributions ct JOIN rounds r ON r.id = ct.round_id
      JOIN participation_slots s ON s.id = ct.slot_id JOIN users u ON u.id = ct.user_id
      WHERE ct.association_id = $1 AND ct.amount_paid_minor < ct.amount_due_minor AND ($2::int IS NULL OR r.round_no = $2)
        AND (ct.due_date <= $3::date + 31)
      ORDER BY r.round_no, u.full_name`, [id, q.roundNo ?? null, todayTripoli()]);
    const total = rows.reduce((s, r) => s + BigInt(r.amount_due_minor) - BigInt(r.amount_paid_minor), 0n);
    return { total: formatMoney(total), items: rows.map((r) => ({ ...contributionDto(r), adminNote: r.admin_note, member: { id: r.user_id, fullName: r.full_name, phone: r.phone } })) };
  });

  app.patch('/associations/:id/contributions/:cid', async (req) => {
    const u = requireUser(req);
    const { id, cid } = parse(z.object({ id: uuid, cid: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ adminNote: z.string().trim().max(1000).nullable().optional(), disputed: z.boolean().optional() }), req.body);
    await tx(async (c) => {
      const ct = await one(c, `SELECT id FROM contributions WHERE id = $1 AND association_id = $2 FOR UPDATE`, [cid, id]);
      if (!ct) throw notFound();
      if (d.adminNote !== undefined) await c.query(`UPDATE contributions SET admin_note = $2 WHERE id = $1`, [cid, d.adminNote]);
      if (d.disputed === true) await c.query(`UPDATE contributions SET status = 'disputed' WHERE id = $1 AND amount_paid_minor < amount_due_minor`, [cid]);
      if (d.disputed === false) { await c.query(`UPDATE contributions SET status = 'unpaid' WHERE id = $1 AND status = 'disputed'`, [cid]); await refreshContributionStatus(c, cid); }
      await audit(c, { actor: u.id, associationId: id, action: 'contribution.admin_update', entityType: 'contribution', entityId: cid, data: d, ip: req.ip });
    });
    return { ok: true };
  });

  // Private, individual reminders. Each member only learns about their own balance.
  app.post('/associations/:id/reminders', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    await requireMembership(pool, u, id, 'admin');
    const d = parse(z.object({ contributionIds: z.array(uuid).max(500).optional() }), req.body ?? {});
    const n = await tx(async (c) => {
      const rows = await many(c, `SELECT ct.id, ct.user_id, ct.due_date, ct.amount_due_minor - ct.amount_paid_minor AS rem, r.round_no, a.name FROM contributions ct
        JOIN rounds r ON r.id = ct.round_id JOIN associations a ON a.id = ct.association_id
        WHERE ct.association_id = $1 AND ct.amount_paid_minor < ct.amount_due_minor AND ct.due_date <= $2::date + 7
          AND ($3::uuid[] IS NULL OR ct.id = ANY($3))`, [id, todayTripoli(), d.contributionIds ?? null]);
      const n = new Notifier(c);
      for (const r of rows) {
        await n.add({ userId: r.user_id, associationId: id, type: 'contribution_reminder', title: 'تذكير بقسط مستحق',
          body: `عليك مبلغ ${formatMoney(r.rem)} د.ل عن الدورة ${r.round_no} في "${r.name}" مستحق بتاريخ ${r.due_date}`, link: `/associations/${id}/my/contributions` });
      }
      await audit(c, { actor: u.id, associationId: id, action: 'contribution.reminders', entityType: 'association', entityId: id, data: { count: rows.length }, ip: req.ip });
      return { n, count: rows.length };
    });
    n.n.flush();
    return { sent: n.count };
  });
}
