import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, many, one } from '../lib/db.js';
import { parse, requireUser, uuid } from '../lib/http.js';

export default async function notificationRoutes(app: FastifyInstance) {
  app.get('/notifications', async (req) => {
    const u = requireUser(req);
    const q = parse(z.object({ before: z.string().datetime({ offset: true }).optional(), unreadOnly: z.enum(['true', 'false']).optional() }), req.query);
    const rows = await many(pool, `SELECT n.*, a.name AS association_name FROM notifications n LEFT JOIN associations a ON a.id = n.association_id
      WHERE n.user_id = $1 AND ($2::timestamptz IS NULL OR n.created_at < $2) AND ($3::boolean IS NOT TRUE OR n.read_at IS NULL)
      ORDER BY n.created_at DESC LIMIT 50`, [u.id, q.before ?? null, q.unreadOnly === 'true']);
    const unread = await one(pool, `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [u.id]);
    return { unread: unread.n, notifications: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, read: !!n.read_at, createdAt: n.created_at,
      association: n.association_id ? { id: n.association_id, name: n.association_name } : null })) };
  });

  app.post('/notifications/read', async (req) => {
    const u = requireUser(req);
    const d = parse(z.object({ ids: z.array(uuid).max(200).optional(), all: z.boolean().optional() }), req.body);
    if (d.all) await pool.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [u.id]);
    else if (d.ids?.length) await pool.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL`, [u.id, d.ids]);
    return { ok: true };
  });

  // Web Push subscription storage. Delivery requires VAPID keys (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).
  app.get('/push/config', async () => ({ enabled: !!process.env.VAPID_PUBLIC_KEY, publicKey: process.env.VAPID_PUBLIC_KEY ?? null }));
  app.post('/push/subscribe', async (req) => {
    const u = requireUser(req);
    const d = parse(z.object({ endpoint: z.string().url().startsWith('https://').max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }), req.body);
    await pool.query(`INSERT INTO push_subscriptions(user_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4)
      ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`, [u.id, d.endpoint, d.keys.p256dh, d.keys.auth]);
    return { ok: true };
  });
}
