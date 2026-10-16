import { describe, it, expect, afterAll } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { getApp, activeAssociation, createUser, runFullDraw } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { seededShuffle, seededPick, SeededStream, verificationRef } from '../src/lib/rng.js';
import { sha256 } from '../src/lib/crypto.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Draw randomness primitives', () => {
  it('uniform sampling is unbiased enough and deterministic for a seed', () => {
    const seed = Buffer.alloc(32, 9);
    const a = seededShuffle([1, 2, 3, 4, 5, 6], seed), b = seededShuffle([1, 2, 3, 4, 5, 6], seed);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    // Chi-square-ish sanity check over 60k draws in [0,6).
    const s = new SeededStream(Buffer.alloc(32, 1));
    const counts = Array(6).fill(0);
    for (let i = 0; i < 60000; i++) counts[s.uniform(6)]++;
    for (const c of counts) expect(Math.abs(c - 10000)).toBeLessThan(400);
  });
});

describe('Full draw', () => {
  it('[QA-8] produces exactly one unique position per slot, persisted permanently and verifiable', async () => {
    const w = await activeAssociation(7);
    const sid = await runFullDraw(w);
    const rows = (await pool.query(`SELECT slot_id, round_no FROM draw_results WHERE session_id = $1`, [sid])).rows;
    expect(rows).toHaveLength(7);
    expect(new Set(rows.map((r) => r.slot_id)).size).toBe(7);
    expect(rows.map((r) => r.round_no).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const rounds = (await pool.query(`SELECT recipient_slot_id FROM rounds WHERE association_id = $1`, [w.associationId])).rows;
    expect(new Set(rounds.map((r) => r.recipient_slot_id)).size).toBe(7);
    // Results are append-only.
    await expect(pool.query(`UPDATE draw_results SET round_no = 1 WHERE session_id = $1`, [sid])).rejects.toThrow(/append-only/);
    await expect(pool.query(`DELETE FROM draw_results WHERE session_id = $1`, [sid])).rejects.toThrow(/append-only/);
    // Independent verification from the published bundle.
    await pool.query(`UPDATE draw_sessions SET reveal_starts_at = now() - interval '1 hour' WHERE id = $1`, [sid]);
    const v = await w.members[0].get(`/api/associations/${w.associationId}/draws/${sid}/verification`);
    expect(v.status).toBe(200);
    expect(sha256(v.body.snapshotText)).toBe(v.body.snapshotHash);
    const recomputed = seededShuffle(v.body.snapshot.map((p: any) => p.slotId), Buffer.from(v.body.seedHex, 'hex'));
    expect(recomputed).toEqual(v.body.results.map((r: any) => r.slot_id));
    expect(verificationRef(sid, v.body.snapshotHash, v.body.seedHex, recomputed)).toBe(v.body.verificationRef);
  });

  it('[QA-10] a draw cannot be repeated (sequentially or concurrently)', async () => {
    const w = await activeAssociation(4);
    const created = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full' });
    const url = `/api/associations/${w.associationId}/draws/${created.body.session.id}/start`;
    const results = await Promise.all([1, 2, 3].map(() => w.admin.post(url)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await w.admin.post(url)).status).toBe(409);
    // A second full-draw session cannot even be created.
    expect((await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full' })).status).toBe(409);
    // Cancelling an executed draw is impossible.
    expect((await w.admin.post(`/api/associations/${w.associationId}/draws/${created.body.session.id}/cancel`)).status).toBe(409);
    // Members cannot trigger draws.
    expect((await w.members[0].post(url)).status).toBe(403);
    const cnt = await pool.query(`SELECT count(*)::int AS n FROM draw_results WHERE association_id = $1`, [w.associationId]);
    expect(cnt.rows[0].n).toBe(4);
  });

  it('draw type must match the association configuration', async () => {
    const w = await activeAssociation(3, { drawMethod: 'full' });
    expect((await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'monthly' })).status).toBe(400);
  });

  it('idempotency key returns the same draw session', async () => {
    const w = await activeAssociation(3);
    const a = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full' }, { 'idempotency-key': 'k1' });
    const b = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full' }, { 'idempotency-key': 'k1' });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.session.id).toBe(a.body.session.id);
  });
});

describe('Monthly draw', () => {
  it('[QA-9] never selects an already-assigned slot and cannot run twice for a round', async () => {
    const w = await activeAssociation(5, { drawMethod: 'monthly' });
    const winners: string[] = [];
    for (let round = 1; round <= 5; round++) {
      // Out-of-order rounds are refused.
      if (round < 5) expect((await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'monthly', roundNo: round + 1 })).status).toBe(409);
      const s = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'monthly', countdownSeconds: 3 });
      expect(s.status).toBe(201);
      expect(s.body.session.roundNo).toBe(round);
      expect(s.body.session.participants).toHaveLength(5 - round + 1); // eligible = not yet assigned
      expect((await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'monthly', roundNo: round })).status).toBe(409);
      expect((await w.admin.post(`/api/associations/${w.associationId}/draws/${s.body.session.id}/start`)).status).toBe(200);
      const r = (await pool.query(`SELECT slot_id FROM draw_results WHERE session_id = $1`, [s.body.session.id])).rows;
      expect(r).toHaveLength(1);
      expect(winners).not.toContain(r[0].slot_id);
      winners.push(r[0].slot_id);
      expect((await w.admin.post(`/api/associations/${w.associationId}/draws/${s.body.session.id}/start`)).status).toBe(409);
    }
    expect(new Set(winners).size).toBe(5);
    expect((await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'monthly' })).status).toBe(409);
  });
});

describe('Live draw (server-authoritative)', () => {
  it('hides unrevealed results from everyone, including late joiners', async () => {
    const w = await activeAssociation(4);
    const s = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full', countdownSeconds: 60 });
    await w.admin.post(`/api/associations/${w.associationId}/draws/${s.body.session.id}/start`);
    const v = await w.members[0].get(`/api/associations/${w.associationId}/draws/${s.body.session.id}`);
    expect(v.body.session.phase).toBe('countdown');
    expect(v.body.session.results).toHaveLength(0);
    expect(v.body.session.verification).toBeNull();
    const admin = await w.admin.get(`/api/associations/${w.associationId}/draws/${s.body.session.id}`);
    expect(admin.body.session.results).toHaveLength(0); // the host sees no more than viewers
  });

  it('[QA-11] real-time updates reach all authorized viewers; outsiders are refused', async () => {
    const app = await getApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { attachSocket } = await import('../src/socket.js');
    const io = attachSocket(app.server);
    const sockets: any[] = [];
    try {
      const w = await activeAssociation(3);
      const outsider = await createUser('دخيل');
      const port = (app.server.address() as any).port;
      const s = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full', countdownSeconds: 3, revealIntervalMs: 500 });
      const sid = s.body.session.id;
      const connect = (cookie: string) => { const c = ioClient(`http://127.0.0.1:${port}`, { path: '/api/socket.io', extraHeaders: { cookie }, transports: ['websocket'] }); sockets.push(c); return c; };
      // Unauthenticated sockets are rejected.
      const anon = connect('');
      const anonErr = await new Promise<string>((res) => anon.on('connect_error', (e: any) => res(e.message)));
      expect(anonErr).toBe('UNAUTHENTICATED');
      const bad = connect(outsider.cookie);
      const badAck = await new Promise<any>((res) => bad.emit('draw:join', { associationId: w.associationId, sessionId: sid }, res));
      expect(badAck.ok).toBe(false);
      const viewers = [connect(w.members[0].cookie), connect(w.members[1].cookie)];
      const events: Record<number, any[]> = { 0: [], 1: [] };
      for (const [i, v] of viewers.entries()) {
        const ack = await new Promise<any>((res) => v.emit('draw:join', { associationId: w.associationId, sessionId: sid }, res));
        expect(ack.ok).toBe(true);
        expect(ack.session.phase).toBe('waiting');
        v.on('draw:started', (e: any) => events[i].push(['started', e]));
        v.on('draw:reveal', (e: any) => events[i].push(['reveal', e.result]));
        v.on('draw:completed', () => events[i].push(['completed']));
      }
      let badGot = false;
      bad.on('draw:reveal', () => { badGot = true; });
      await w.admin.post(`/api/associations/${w.associationId}/draws/${sid}/start`);
      await wait(3000 + 3 * 500 + 800);
      for (const i of [0, 1]) {
        expect(events[i][0][0]).toBe('started');
        expect(events[i].filter((e) => e[0] === 'reveal')).toHaveLength(3);
        expect(events[i].at(-1)![0]).toBe('completed');
      }
      // Both viewers saw exactly the same sequence.
      expect(JSON.stringify(events[0].filter((e) => e[0] === 'reveal'))).toBe(JSON.stringify(events[1].filter((e) => e[0] === 'reveal')));
      expect(badGot).toBe(false);
      // A late joiner gets the final authoritative state.
      const late = connect(w.members[2].cookie);
      const lateAck = await new Promise<any>((res) => late.emit('draw:join', { associationId: w.associationId, sessionId: sid }, res));
      expect(lateAck.session.phase).toBe('done');
      expect(lateAck.session.results).toHaveLength(3);
      expect(lateAck.session.verification.seedHex).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      sockets.forEach((s) => s.close());
      io.close();
      await app.close();
    }
  });
});
