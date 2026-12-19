import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool, one } from '../lib/db.js';
import { config } from '../config.js';
import { parse, requireUser, requireMembership, uuid } from '../lib/http.js';
import { AppError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { planAllowsLiveVideo } from './plans.js';

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** Mints a LiveKit-compatible access token (HS256 JWT). */
export function mintLiveKitToken(p: { identity: string; name: string; room: string; canPublish: boolean; ttlSeconds?: number }) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = { iss: config.livekit.apiKey, sub: p.identity, name: p.name, nbf: now - 5, exp: now + (p.ttlSeconds ?? 2 * 3600),
    video: { room: p.room, roomJoin: true, canPublish: p.canPublish, canPublishData: false, canSubscribe: true } };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.createHmac('sha256', config.livekit.apiSecret).update(data).digest();
  return `${data}.${b64url(sig)}`;
}

/**
 * Live audio/video broadcast for draw sessions via an SFU (LiveKit).
 * The SFU is an external service; this endpoint only issues room-scoped tokens:
 * the association admin may publish camera/microphone, members may only subscribe.
 * Draw results are NEVER derived from the video stream — they come from the
 * server-authoritative Socket.IO channel.
 */
export default async function liveRoutes(app: FastifyInstance) {
  app.get('/live/config', async () => ({ enabled: !!(config.livekit.url && config.livekit.apiKey && config.livekit.apiSecret), url: config.livekit.url || null }));

  app.post('/associations/:id/draws/:sid/live-token', async (req) => {
    const u = requireUser(req);
    const { id, sid } = parse(z.object({ id: uuid, sid: uuid }), req.params);
    const m = await requireMembership(pool, u, id);
    if (!(config.livekit.url && config.livekit.apiKey && config.livekit.apiSecret)) {
      throw new AppError(503, 'LIVE_VIDEO_NOT_CONFIGURED', 'البث المرئي غير مفعّل على هذا الخادم. القرعة المباشرة تعمل بدون فيديو');
    }
    const s = await one(pool, `SELECT id, status FROM draw_sessions WHERE id = $1 AND association_id = $2`, [sid, id]);
    if (!s || s.status === 'cancelled') throw new AppError(404, 'NOT_FOUND', 'الجلسة غير موجودة');
    // Broadcasting (publishing) is a plan feature for the manager; watching is open to every member.
    const planAllows = m.role === 'admin' ? await planAllowsLiveVideo(pool, u) : false;
    const canPublish = m.role === 'admin' && planAllows;
    await audit(pool, { actor: u.id, associationId: id, action: 'live.token', entityType: 'draw_session', entityId: sid, data: { canPublish }, ip: req.ip });
    return { url: config.livekit.url, token: mintLiveKitToken({ identity: u.id, name: u.fullName, room: `draw-${sid}`, canPublish }), canPublish,
      ...(m.role === 'admin' && !planAllows ? { broadcastBlocked: 'البث المرئي متاح في الباقة الاحترافية وما فوقها. يمكنك ترقية باقتك من صفحة «باقتي»' } : {}) };
  });
}
