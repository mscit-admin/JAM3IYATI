import { describe, it, expect, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { getApp, activeAssociation, createUser, assignPlan } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { config } from '../src/config.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

describe('Live video token issuance (SFU itself not tested)', () => {
  it('returns 503 when no SFU is configured, then issues role-scoped tokens when configured', async () => {
    const w = await activeAssociation(2);
    const s = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full' });
    const url = `/api/associations/${w.associationId}/draws/${s.body.session.id}/live-token`;
    expect((await w.members[0].post(url)).status).toBe(503);
    Object.assign(config.livekit, { url: 'wss://live.example.ly', apiKey: 'APIkey', apiSecret: 'secret-for-tests-0123456789' });
    try {
      // Free plan: the manager gets a viewer token plus an explanation.
      const free = await w.admin.post(url);
      expect(free.body.canPublish).toBe(false);
      expect(free.body.broadcastBlocked).toContain('الباقة الاحترافية');
      await assignPlan(w.superAdmin, w.admin.user.id, 'pro');
      const admin = await w.admin.post(url);
      const member = await w.members[0].post(url);
      const outsider = await (await createUser('غريب')).post(url);
      expect(outsider.status).toBe(404);
      const decode = (t: string) => {
        const [h, p, sig] = t.split('.');
        const expected = crypto.createHmac('sha256', 'secret-for-tests-0123456789').update(`${h}.${p}`).digest('base64url');
        expect(sig).toBe(expected);
        return JSON.parse(Buffer.from(p, 'base64url').toString());
      };
      const a = decode(admin.body.token), m = decode(member.body.token);
      expect(a.video).toEqual(expect.objectContaining({ room: `draw-${s.body.session.id}`, canPublish: true, canSubscribe: true, roomJoin: true }));
      expect(m.video.canPublish).toBe(false);
      expect(m.sub).toBe(w.members[0].user.id);
      expect(m.exp - m.nbf).toBeLessThanOrEqual(2 * 3600 + 5);
    } finally {
      Object.assign(config.livekit, { url: '', apiKey: '', apiSecret: '' });
    }
  });
});
