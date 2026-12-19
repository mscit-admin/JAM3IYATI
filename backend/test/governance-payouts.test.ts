import { describe, it, expect, afterAll } from 'vitest';
import { getApp, activeAssociation, runFullDraw, payAndApprove, recipientOf, Multipart, JPEG, type World } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { tally } from '../src/modules/governance.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

async function setupSwap(w: World, roundA = 2, roundB = 3) {
  const a = await recipientOf(w, roundA), b = await recipientOf(w, roundB);
  const r = await a.post(`/api/associations/${w.associationId}/swaps`, { myRoundNo: roundA, targetRoundNo: roundB, reason: 'ظروف عائلية تتطلب تقديم موعد الاستلام' });
  return { a, b, r };
}

describe('Voting rules (pure)', () => {
  it('applies quorum and approval threshold', () => {
    expect(tally(10, [{ choice: 'approve' }, { choice: 'approve' }], 50, 51).result).toBe('no_quorum');
    expect(tally(4, [{ choice: 'approve' }, { choice: 'reject' }], 50, 51).result).toBe('rejected'); // 50% < 51%
    expect(tally(4, [{ choice: 'approve' }, { choice: 'approve' }, { choice: 'reject' }], 50, 51).result).toBe('approved');
    expect(tally(4, [{ choice: 'abstain' }, { choice: 'abstain' }], 50, 51).result).toBe('rejected'); // quorum met, no decisive votes
    expect(tally(3, [{ choice: 'approve' }, { choice: 'approve' }, { choice: 'reject' }], 100, 51).result).toBe('approved');
    expect(tally(3, [{ choice: 'approve' }, { choice: 'approve' }, { choice: 'reject' }], 100, 75).result).toBe('rejected');
  });
});

describe('Swaps & voting', () => {
  it('[QA-15] a swap requires consent of both affected members', async () => {
    const w = await activeAssociation(4);
    await runFullDraw(w);
    const { a, b, r } = await setupSwap(w);
    expect(r.status).toBe(201);
    const sid = r.body.swap.id;
    // Admin cannot advance before the other party consents.
    expect((await w.admin.post(`/api/associations/${w.associationId}/swaps/${sid}/review`, { approve: true })).status).toBe(409);
    // Neither the requester nor a third member can consent on the target's behalf.
    expect((await a.post(`/api/associations/${w.associationId}/swaps/${sid}/consent`, { accept: true })).status).toBe(403);
    const third = [w.admin, ...w.members].find((c) => c !== a && c !== b && c !== w.admin)!;
    expect((await third.post(`/api/associations/${w.associationId}/swaps/${sid}/consent`, { accept: true })).status).toBe(403);
    // A member cannot request a swap of someone else's round.
    expect((await third.post(`/api/associations/${w.associationId}/swaps`, { myRoundNo: 2, targetRoundNo: 3, reason: 'محاولة غير مصرح بها' })).status).toBe(403);
    // Target declines → closed.
    expect((await b.post(`/api/associations/${w.associationId}/swaps/${sid}/consent`, { accept: false })).status).toBe(200);
    const list = await a.get(`/api/associations/${w.associationId}/swaps`);
    expect(list.body.swaps[0].status).toBe('rejected');
  });

  it('[QA-16] voting enforces eligibility, one vote per member, quorum/threshold, then applies the swap atomically preserving original results', async () => {
    const w = await activeAssociation(4, { policy: { quorumPct: 50, approvalPct: 51, allowAbstain: false, durationHours: 24, excludeSwapParties: false } });
    const drawId = await runFullDraw(w);
    const original = (await pool.query(`SELECT slot_id, round_no FROM draw_results WHERE session_id = $1 ORDER BY round_no`, [drawId])).rows;
    const { a, b, r } = await setupSwap(w);
    const sid = r.body.swap.id;
    await b.post(`/api/associations/${w.associationId}/swaps/${sid}/consent`, { accept: true });
    const rev = await w.admin.post(`/api/associations/${w.associationId}/swaps/${sid}/review`, { approve: true });
    expect(rev.status).toBe(200);
    const vid = rev.body.votingSessionId;
    const url = `/api/associations/${w.associationId}/votes/${vid}/ballot`;
    // Admin (0 slots) is not an eligible voter here; abstain disallowed by policy.
    expect((await w.admin.post(url, { choice: 'approve' })).status).toBe(403);
    expect((await a.post(url, { choice: 'abstain' })).status).toBe(400);
    expect((await a.post(url, { choice: 'approve' })).status).toBe(200);
    expect((await a.post(url, { choice: 'reject' })).status).toBe(409); // duplicate vote
    // Votes are immutable at the DB level as well.
    await expect(pool.query(`UPDATE votes SET choice = 'reject' WHERE voting_session_id = $1`, [vid])).rejects.toThrow(/append-only/);
    // Voter identity always comes from the session: body cannot choose a user.
    expect((await b.post(url, { choice: 'approve', userId: w.members[3].user.id })).status).toBe(200);
    const v = await b.get(`/api/associations/${w.associationId}/votes/${vid}`);
    expect(v.body.vote.votesCast).toBe(2);
    expect(v.body.vote.status).toBe('open');
    // Close: 2 of 4 voted (50% quorum met), 2/2 approve → approved and applied.
    const close = await w.admin.post(`/api/associations/${w.associationId}/votes/${vid}/close`);
    expect(close.body.tally.result).toBe('approved');
    const rounds = (await pool.query(`SELECT r.round_no, s.user_id FROM rounds r JOIN participation_slots s ON s.id = r.recipient_slot_id WHERE r.association_id = $1 AND r.round_no IN (2,3) ORDER BY r.round_no`, [w.associationId])).rows;
    expect(rounds[0].user_id).toBe(b.user.id);
    expect(rounds[1].user_id).toBe(a.user.id);
    const after = (await pool.query(`SELECT slot_id, round_no FROM draw_results WHERE session_id = $1 ORDER BY round_no`, [drawId])).rows;
    expect(after).toEqual(original); // original draw preserved
    const changes = await pool.query(`SELECT count(*)::int AS n FROM schedule_changes WHERE association_id = $1 AND reason = 'swap'`, [w.associationId]);
    expect(changes.rows[0].n).toBe(2);
    expect((await w.admin.post(`/api/associations/${w.associationId}/votes/${vid}/close`)).status).toBe(409);
    expect((await w.members[3].post(url, { choice: 'approve' })).status).toBe(409); // closed
    const sched = await a.get(`/api/associations/${w.associationId}/rounds`);
    expect(sched.body.rounds.filter((x: any) => x.changedBySwap).map((x: any) => x.roundNo)).toEqual([2, 3]);
  });

  it('a vote without quorum rejects the swap; expired votes close automatically', async () => {
    const w = await activeAssociation(4, { policy: { quorumPct: 75 } });
    await runFullDraw(w);
    const { b, r } = await setupSwap(w);
    await b.post(`/api/associations/${w.associationId}/swaps/${r.body.swap.id}/consent`, { accept: true });
    const rev = await w.admin.post(`/api/associations/${w.associationId}/swaps/${r.body.swap.id}/review`, { approve: true });
    await b.post(`/api/associations/${w.associationId}/votes/${rev.body.votingSessionId}/ballot`, { choice: 'approve' });
    await pool.query(`UPDATE voting_sessions SET opens_at = now() - interval '2 days', closes_at = now() - interval '1 second' WHERE id = $1`, [rev.body.votingSessionId]);
    const v = await b.get(`/api/associations/${w.associationId}/votes/${rev.body.votingSessionId}`);
    expect(v.body.vote.status).toBe('closed');
    expect(v.body.vote.result).toBe('no_quorum');
    expect(v.body.swap.status).toBe('rejected');
  });

  it('completed/paid-out positions cannot be swapped', async () => {
    const w = await activeAssociation(3, { contribution: '100' });
    await runFullDraw(w);
    for (const m of w.members) await payAndApprove(w, m, 1, '100');
    await w.admin.post(`/api/associations/${w.associationId}/rounds/1/proposals`, { amount: '300' });
    const r1 = await recipientOf(w, 1);
    const res = await r1.post(`/api/associations/${w.associationId}/swaps`, { myRoundNo: 1, targetRoundNo: 2, reason: 'أرغب في تأجيل دوري' });
    expect(res.status).toBe(409);
  });
});

describe('Partial payouts & recipient confirmation', () => {
  async function shortfallWorld() {
    // 10 slots × 1000 = 10,000 expected. 9 pay in full, one pays 700 → 9,700 collected.
    const w = await activeAssociation(10, { contribution: '1000' });
    await runFullDraw(w);
    const recipient = await recipientOf(w, 1);
    const late = w.members.find((m) => m !== recipient)!;
    for (const m of w.members) await payAndApprove(w, m, 1, m === late ? '700' : '1000');
    return { w, recipient, late };
  }

  it('[QA-12][QA-13][QA-14] partial payout needs recipient consent, only the recipient confirms, and the remainder stays owed until settled', async () => {
    const { w, recipient, late } = await shortfallWorld();
    const base = `/api/associations/${w.associationId}`;
    const st = await w.admin.get(`${base}/rounds/1/payout`);
    expect(st.body.state).toEqual(expect.objectContaining({ expected: '10000.000', collected: '9700.000', available: '9700.000', uncollected: '300.000', remainingEntitlement: '10000.000' }));
    expect(st.body.outstanding).toEqual([expect.objectContaining({ fullName: late.user.fullName, remaining: '300.000' })]);
    // Cannot propose more than collected, nor below the policy minimum (50%).
    expect((await w.admin.post(`${base}/rounds/1/proposals`, { amount: '10000' })).status).toBe(409);
    expect((await w.admin.post(`${base}/rounds/1/proposals`, { amount: '4000' })).status).toBe(409);
    const p = await w.admin.post(`${base}/rounds/1/proposals`, { amount: '9700' });
    expect(p.status).toBe(201);
    expect(p.body.proposal).toEqual(expect.objectContaining({ kind: 'partial', status: 'pending_recipient' }));
    // [QA-12] Disbursement before recipient consent is refused.
    expect((await w.admin.post(`${base}/proposals/${p.body.proposal.id}/disburse`, { method: 'bank_transfer' })).status).toBe(409);
    // Only the recipient may decide.
    expect((await late.post(`${base}/proposals/${p.body.proposal.id}/respond`, { accept: true })).status).toBe(403);
    expect((await w.admin.post(`${base}/proposals/${p.body.proposal.id}/respond`, { accept: true })).status).toBe(403);
    expect((await recipient.post(`${base}/proposals/${p.body.proposal.id}/respond`, { accept: true, note: 'أوافق على استلام المتاح' })).status).toBe(200);
    const dis = await w.admin.post(`${base}/proposals/${p.body.proposal.id}/disburse`, { method: 'bank_transfer', reference: 'OUT-001' });
    expect(dis.status).toBe(201);
    expect((await w.admin.post(`${base}/proposals/${p.body.proposal.id}/disburse`, { method: 'bank_transfer' })).status).toBe(409);
    const did = dis.body.disbursement.id;
    // [QA-13] Only the scheduled recipient can confirm receipt.
    const form = () => new Multipart().field('amountReceived', '9700').field('note', 'وصلني المبلغ').file('evidence', 'bank.jpg', JPEG);
    expect((await late.post(`${base}/disbursements/${did}/confirm`, form())).status).toBe(403);
    expect((await w.admin.post(`${base}/disbursements/${did}/confirm`, form())).status).toBe(403);
    expect((await w.superAdmin.post(`${base}/disbursements/${did}/confirm`, form())).status).toBe(403); // oversight, not proxy
    expect((await recipient.post(`${base}/disbursements/${did}/confirm`, new Multipart().field('amountReceived', '9700.001'))).status).toBe(400);
    const conf = await recipient.post(`${base}/disbursements/${did}/confirm`, form());
    expect(conf.status).toBe(200);
    expect(conf.body.roundStatus).toBe('partially_paid_out'); // [QA-14] turn not closed
    expect((await recipient.post(`${base}/disbursements/${did}/confirm`, form())).status).toBe(409);
    let s2 = await recipient.get(`${base}/rounds/1/payout`);
    expect(s2.body.state).toEqual(expect.objectContaining({ disbursed: '9700.000', confirmed: '9700.000', remainingEntitlement: '300.000', available: '0.000', status: 'partially_paid_out' }));
    expect(s2.body.outstanding).toBeUndefined(); // recipient never sees who owes
    // Late member pays the remaining 300 → admin is told settlement is possible.
    await payAndApprove(w, late, 1, '300');
    const an = await w.admin.get('/api/notifications');
    expect(an.body.notifications.some((n: any) => n.type === 'settlement_available')).toBe(true);
    const settle = await w.admin.post(`${base}/rounds/1/proposals`, { amount: '300' });
    expect(settle.body.proposal).toEqual(expect.objectContaining({ kind: 'settlement', status: 'accepted' }));
    const d2 = await w.admin.post(`${base}/proposals/${settle.body.proposal.id}/disburse`, { method: 'cash' });
    const c2 = await recipient.post(`${base}/disbursements/${d2.body.disbursement.id}/confirm`, new Multipart().field('amountReceived', '300'));
    expect(c2.body.roundStatus).toBe('settled');
    s2 = await recipient.get(`${base}/rounds/1/payout`);
    expect(s2.body.state).toEqual(expect.objectContaining({ disbursed: '10000.000', confirmed: '10000.000', remainingEntitlement: '0.000', status: 'settled' }));
    // Ledger reconciles: contributions in − payouts out = 0 for the round.
    const led = await pool.query(`SELECT sum(amount_minor)::text AS s FROM financial_ledger fl JOIN rounds r ON r.id = fl.round_id WHERE r.association_id = $1 AND r.round_no = 1`, [w.associationId]);
    expect(led.rows[0].s).toBe('0');
  });

  it('recipient can reject a partial proposal and can dispute a lower received amount', async () => {
    const { w, recipient } = await shortfallWorld();
    const base = `/api/associations/${w.associationId}`;
    const p = await w.admin.post(`${base}/rounds/1/proposals`, { amount: '9000' });
    expect((await recipient.post(`${base}/proposals/${p.body.proposal.id}/respond`, { accept: false, note: 'أفضل انتظار اكتمال المبلغ' })).status).toBe(200);
    expect((await w.admin.post(`${base}/proposals/${p.body.proposal.id}/disburse`, { method: 'cash' })).status).toBe(409);
    const p2 = await w.admin.post(`${base}/rounds/1/proposals`, { amount: '9700' });
    await recipient.post(`${base}/proposals/${p2.body.proposal.id}/respond`, { accept: true });
    const d = await w.admin.post(`${base}/proposals/${p2.body.proposal.id}/disburse`, { method: 'bank_transfer' });
    const c = await recipient.post(`${base}/disbursements/${d.body.disbursement.id}/confirm`, new Multipart().field('amountReceived', '9500').field('note', 'وصلني أقل من المسجل'));
    expect(c.body.status).toBe('partially_confirmed');
    const an = await w.admin.get('/api/notifications');
    expect(an.body.notifications.some((n: any) => n.type === 'payout_disputed')).toBe(true);
    // Reconciliation: the recipient re-confirms after the bank trace.
    const c2 = await recipient.post(`${base}/disbursements/${d.body.disbursement.id}/confirm`, new Multipart().field('amountReceived', '9700').field('note', 'تبين وصول المبلغ كاملاً'));
    expect(c2.body.status).toBe('confirmed');
    const audit = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE entity_id = $1 AND action LIKE 'payout.receipt%'`, [d.body.disbursement.id]);
    expect(audit.rows[0].n).toBe(2);
  });
});
