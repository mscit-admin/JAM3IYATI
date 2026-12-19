import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { config } from './config.js';
import { pool, one } from './lib/db.js';
import { setIo } from './lib/realtime.js';
import { loadSessionUser, SESSION_COOKIE } from './modules/auth.js';
import { sessionView } from './modules/draws.js';

/**
 * Real-time channel. Authorization is enforced here, server-side, on every room join:
 *  - user:<id>          private notifications for that user only
 *  - assoc:<id>         aggregate, non-private association events (members only)
 *  - assoc-admin:<id>   private admin events (association admin only)
 *  - draw:<sid>         live draw viewers (members only)
 */
export function attachSocket(server: HttpServer) {
  const io = new Server(server, {
    path: '/api/socket.io',
    cors: { origin: config.corsOrigins, credentials: true },
    serveClient: false,
    maxHttpBufferSize: 10_000,
  });

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
      const s = await loadSessionUser(cookies[SESSION_COOKIE]);
      if (!s) return next(new Error('UNAUTHENTICATED'));
      socket.data.user = s.user;
      next();
    } catch (e) { next(e as Error); }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);

    const membership = async (associationId: unknown) => {
      if (typeof associationId !== 'string' || !/^[0-9a-f-]{36}$/i.test(associationId)) return null;
      // Super administrators oversee every association.
      if (user.isSuperAdmin) return (await one(pool, `SELECT id FROM associations WHERE id = $1`, [associationId])) ? { role: 'admin' } : null;
      return one(pool, `SELECT m.role FROM memberships m JOIN associations a ON a.id = m.association_id
        WHERE m.association_id = $1 AND m.user_id = $2 AND m.status = 'active' AND a.status <> 'archived'`, [associationId, user.id]);
    };

    socket.on('association:join', async (associationId: unknown, ack?: (r: unknown) => void) => {
      const m = await membership(associationId).catch(() => null);
      if (!m) return ack?.({ ok: false });
      socket.join(`assoc:${associationId}`);
      if (m.role === 'admin') socket.join(`assoc-admin:${associationId}`);
      ack?.({ ok: true });
    });

    socket.on('draw:join', async (p: { associationId?: unknown; sessionId?: unknown }, ack?: (r: unknown) => void) => {
      const m = await membership(p?.associationId).catch(() => null);
      if (!m || typeof p.sessionId !== 'string') return ack?.({ ok: false });
      const view = await sessionView(pool, p.sessionId).catch(() => null);
      if (!view || view.associationId !== p.associationId) return ack?.({ ok: false });
      socket.join(`assoc:${p.associationId}`);
      socket.join(`draw:${p.sessionId}`);
      const viewers = (await io.in(`draw:${p.sessionId}`).fetchSockets()).length;
      io.to(`draw:${p.sessionId}`).emit('draw:viewers', { sessionId: p.sessionId, count: viewers });
      ack?.({ ok: true, session: view, viewers }); // late joiners receive the current authoritative state
    });

    socket.on('disconnecting', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('draw:')) {
          const sid = room.slice(5);
          setTimeout(async () => {
            const viewers = (await io.in(room).fetchSockets()).length;
            io.to(room).emit('draw:viewers', { sessionId: sid, count: viewers });
          }, 100);
        }
      }
    });
  });

  setIo(io);
  return io;
}
