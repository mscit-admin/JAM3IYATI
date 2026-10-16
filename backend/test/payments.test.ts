import { describe, it, expect, afterAll } from 'vitest';
import { getApp, activeAssociation, Multipart, JPEG, PNG, payAndApprove, runFullDraw } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { io as ioClient } from 'socket.io-client';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

async function firstContribution(w: any, m: any, roundNo = 1) {
  const r = await m.get(`/api/associations/${w.associationId}/my-contributions`);
  return r.body.contributions.find((c: any) => c.roundNo === roundNo);
}

describe('Contribution payments', () => {
  it('generates one obligation per slot per round', async () => {
    const w = await activeAssociation(3, { contribution: '250.5' });
    const r = await w.members[0].get(`/api/associations/${w.associationId}/my-contributions`);
    expect(r.body.contributions).toHaveLength(3);
    expect(r.body.contributions[0].amountDue).toBe('250.500');
    expect(r.body.totals.due).toBe('751.500');
    const cnt = await pool.query('SELECT count(*)::int AS n FROM contributions WHERE association_id = $1', [w.associationId]);
    expect(cnt.rows[0].n).toBe(9);
  });

  it('[QA-4] receipt upload (mobile camera JPEG / PNG) is accepted, stored privately, and spoofed files are rejected', async () => {
    const w = await activeAssociation(2);
    const m = w.members[0];
    const ct = await firstContribution(w, m);
    // A file named .jpg that is actually HTML must be rejected (magic-byte sniffing).
    const bad = new Multipart().field('amount', '100').field('paymentDate', '2026-01-02').field('method', 'bank_transfer').file('receipt', 'photo.jpg', Buffer.from('<html><script>alert(1)</script></html>'));
    expect((await m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, bad)).status).toBe(400);
    // Receipt required for transfers.
    const none = new Multipart().field('amount', '100').field('paymentDate', '2026-01-02').field('method', 'bank_transfer');
    expect((await m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, none)).status).toBe(400);
    const ok = new Multipart().field('amount', '100').field('paymentDate', '2026-01-02').field('method', 'bank_transfer').field('bankName', 'مصرف الجمهورية')
      .field('transferRef', 'TRX-778899').file('receipt', 'IMG_0001.JPG', JPEG).file('receipt', 'screenshot.png', PNG, 'image/png');
    const r = await m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, ok, { 'idempotency-key': 'abc-1' });
    expect(r.status).toBe(201);
    // Same idempotency key → no duplicate submission.
    const again = await m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, ok, { 'idempotency-key': 'abc-1' });
    expect(again.status).toBe(200);
    expect(again.body.payment.id).toBe(r.body.payment.id);
    const detail = await m.get(`/api/associations/${w.associationId}/payments/${r.body.payment.id}`);
    expect(detail.body.payment.evidence).toHaveLength(2);
    expect(detail.body.contribution.status).toBe('payment_submitted');
    const eid = detail.body.payment.evidence[0].id;
    // Owner and admin can download; another member cannot; storage key never exposed.
    const own = await m.get(`/api/associations/${w.associationId}/payments/${r.body.payment.id}/evidence/${eid}`);
    expect(own.status).toBe(200);
    expect(own.headers['content-type']).toBe('image/jpeg');
    expect(own.headers['cache-control']).toContain('no-store');
    expect((await w.admin.get(`/api/associations/${w.associationId}/payments/${r.body.payment.id}/evidence/${eid}`)).status).toBe(200);
    expect((await w.members[1].get(`/api/associations/${w.associationId}/payments/${r.body.payment.id}/evidence/${eid}`)).status).toBe(404);
    expect((await w.members[1].get(`/api/associations/${w.associationId}/payments/${r.body.payment.id}`)).status).toBe(404);
    expect(JSON.stringify(detail.body)).not.toContain('receipts/');
  });

  it('[QA-5] a payment approval cannot be duplicated, even concurrently', async () => {
    const w = await activeAssociation(2);
    const m = w.members[0];
    const ct = await firstContribution(w, m);
    const form = new Multipart().field('amount', '1000').field('paymentDate', '2026-01-02').field('method', 'bank_transfer').file('receipt', 'r.jpg', JPEG);
    const sub = await m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, form);
    const url = `/api/associations/${w.associationId}/payments/${sub.body.payment.id}/review`;
    const results = await Promise.all([1, 2, 3, 4].map(() => w.admin.post(url, { action: 'approve' })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);
    expect((await w.admin.post(url, { action: 'approve' })).status).toBe(409);
    const ledger = await pool.query(`SELECT count(*)::int AS n, sum(amount_minor)::text AS s FROM financial_ledger WHERE source_id = $1`, [sub.body.payment.id]);
    expect(ledger.rows[0]).toEqual({ n: 1, s: '1000000' });
    const after = await firstContribution(w, m);
    expect(after.amountPaid).toBe('1000.000');
    expect(after.status).toBe('fully_paid');
    // DB-level guarantee: ledger is append-only and unique per source.
    await expect(pool.query(`UPDATE financial_ledger SET amount_minor = 1 WHERE source_id = $1`, [sub.body.payment.id])).rejects.toThrow(/append-only/);
    await expect(pool.query(`INSERT INTO financial_ledger(association_id, entry_type, amount_minor, source_table, source_id, created_by) SELECT association_id, entry_type, amount_minor, source_table, source_id, created_by FROM financial_ledger WHERE source_id = $1`, [sub.body.payment.id])).rejects.toThrow(/duplicate key/);
  });

  it('[QA-6] partial payments accumulate exactly and over-crediting is impossible', async () => {
    const w = await activeAssociation(2, { contribution: '1000' });
    const m = w.members[0];
    const ct = await firstContribution(w, m);
    const submit = (amount: string) => m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`,
      new Multipart().field('amount', amount).field('paymentDate', '2026-01-02').field('method', 'cash'));
    const p1 = await submit('400.125');
    expect(p1.status).toBe(201);
    const p2 = await submit('349.875');
    expect(p2.status).toBe(201);
    // 400.125 + 349.875 pending = 750 → only 250 more may be submitted.
    expect((await submit('250.001')).status).toBe(400);
    expect((await submit('0')).status).toBe(400);
    expect((await submit('12.3456')).status).toBe(400);
    await w.admin.post(`/api/associations/${w.associationId}/payments/${p1.body.payment.id}/review`, { action: 'approve' });
    let c = await firstContribution(w, m);
    expect(c.amountPaid).toBe('400.125');
    expect(c.amountRemaining).toBe('599.875');
    await w.admin.post(`/api/associations/${w.associationId}/payments/${p2.body.payment.id}/review`, { action: 'approve' });
    c = await firstContribution(w, m);
    expect(c.amountPaid).toBe('750.000');
    expect(c.amountRemaining).toBe('250.000');
    expect(c.status).toBe('overdue'); // due date passed and not fully paid
    const p3 = await submit('250');
    // Rejection & clarification flows
    expect((await w.admin.post(`/api/associations/${w.associationId}/payments/${p3.body.payment.id}/review`, { action: 'clarify' })).status).toBe(400); // note required
    expect((await w.admin.post(`/api/associations/${w.associationId}/payments/${p3.body.payment.id}/review`, { action: 'clarify', note: 'الإيصال غير واضح' })).status).toBe(200);
    const resp = await m.post(`/api/associations/${w.associationId}/payments/${p3.body.payment.id}/respond`, new Multipart().field('notes', 'أرفقت صورة أوضح').file('receipt', 'clear.jpg', JPEG));
    expect(resp.status).toBe(200);
    await w.admin.post(`/api/associations/${w.associationId}/payments/${p3.body.payment.id}/review`, { action: 'approve' });
    c = await firstContribution(w, m);
    expect(c.amountPaid).toBe('1000.000');
    expect(c.status).toBe('fully_paid');
    expect((await submit('1')).status).toBe(409);
    // Even a direct DB write cannot over-credit (CHECK constraint).
    await expect(pool.query(`UPDATE contributions SET amount_paid_minor = amount_due_minor + 1 WHERE id = $1`, [ct.id])).rejects.toThrow(/check constraint/);
  });

  it('rejecting a payment does not credit anything', async () => {
    const w = await activeAssociation(2);
    const m = w.members[0];
    const ct = await firstContribution(w, m);
    const s = await m.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, new Multipart().field('amount', '500').field('paymentDate', '2026-01-02').field('method', 'cash'));
    expect((await w.admin.post(`/api/associations/${w.associationId}/payments/${s.body.payment.id}/review`, { action: 'reject', note: 'لم يصل المبلغ للحساب' })).status).toBe(200);
    expect((await firstContribution(w, m)).amountPaid).toBe('0.000');
    const n = await m.get('/api/notifications');
    expect(n.body.notifications.some((x: any) => x.type === 'payment_rejected')).toBe(true);
  });

  it('[QA-7] unpaid member identities and balances stay private (screens, APIs, reports, live events)', async () => {
    const w = await activeAssociation(3, { contribution: '1000' });
    const [payer, debtor, viewer] = w.members;
    await payAndApprove(w, payer, 1, '1000');
    // Viewer sees only aggregates.
    const d = await viewer.get(`/api/associations/${w.associationId}`);
    expect(d.body.collection).toEqual(expect.objectContaining({ expected: '3000.000', collected: '1000.000', remaining: '2000.000' }));
    expect(JSON.stringify(d.body)).not.toContain(debtor.user.fullName);
    expect(d.body.admin).toBeUndefined();
    // Member list exposes names but never phones or balances to members.
    const ml = await viewer.get(`/api/associations/${w.associationId}/members`);
    expect(ml.body.members.every((x: any) => x.phone === undefined)).toBe(true);
    expect(JSON.stringify(ml.body)).not.toMatch(/amount|remaining|paid/i);
    // Admin-only endpoints & reports.
    expect((await viewer.get(`/api/associations/${w.associationId}/outstanding`)).status).toBe(403);
    expect((await viewer.get(`/api/associations/${w.associationId}/payments`)).status).toBe(403);
    expect((await viewer.get(`/api/associations/${w.associationId}/rounds/1/payout`)).status).toBe(404);
    for (const rep of ['outstanding', 'contributions', 'members', 'summary', 'settlement', 'audit']) {
      expect((await viewer.get(`/api/associations/${w.associationId}/reports/${rep}`)).status, rep).toBe(403);
      expect((await viewer.get(`/api/associations/${w.associationId}/reports/${rep}?format=csv`)).status, rep).toBe(403);
    }
    // Member history report only returns the requesting member's own data even if a userId is supplied.
    const h = await viewer.get(`/api/associations/${w.associationId}/reports/member-history?userId=${payer.user.id}`);
    expect(h.status).toBe(200);
    expect(h.body.rows).toHaveLength(0);
    // Admin does see member-level detail.
    const out = await w.admin.get(`/api/associations/${w.associationId}/outstanding?roundNo=1`);
    expect(out.body.items.map((i: any) => i.member.fullName).sort()).toEqual([debtor.user.fullName, viewer.user.fullName].sort());
    // Reminders go privately to each debtor only.
    await w.admin.post(`/api/associations/${w.associationId}/reminders`, {});
    const vn = await viewer.get('/api/notifications');
    const reminder = vn.body.notifications.find((n: any) => n.type === 'contribution_reminder');
    expect(reminder.body).not.toContain(debtor.user.fullName);
    const pn = await payer.get('/api/notifications');
    expect(pn.body.notifications.filter((n: any) => n.type === 'contribution_reminder').every((n: any) => !n.body.includes('الدورة 1 '))).toBe(true);
  });

  it('[QA-7b] live collection events broadcast aggregates only', async () => {
    const app = await getApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { attachSocket } = await import('../src/socket.js');
    const io = attachSocket(app.server);
    try {
      const w = await activeAssociation(2, { contribution: '1000' });
      const port = (app.server.address() as any).port;
      const viewer = w.members[1];
      const s = ioClient(`http://127.0.0.1:${port}`, { path: '/api/socket.io', extraHeaders: { cookie: viewer.cookie }, transports: ['websocket'] });
      await new Promise<void>((res) => s.emit('association:join', w.associationId, () => res()));
      const got = new Promise<any>((res) => s.on('collection:updated', res));
      await payAndApprove(w, w.members[0], 1, '1000');
      const evt = await got;
      expect(evt).toEqual({ roundNo: 1, expected: '2000.000', collected: '1000.000', remaining: '1000.000' });
      s.close();
    } finally {
      io.close();
      await app.close();
    }
  });
});
