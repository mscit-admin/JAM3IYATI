import type { Db } from './db.js';
import { emitToUser } from './realtime.js';

export type NotificationInput = {
  userId: string; associationId?: string | null; type: string; title: string; body: string; link?: string | null;
};

/**
 * Notifications are written in the same transaction as the business change.
 * Realtime delivery happens after commit via `flush`.
 */
export class Notifier {
  private pending: (NotificationInput & { id: string; createdAt: string })[] = [];
  constructor(private db: Db) {}
  async add(n: NotificationInput) {
    const r = await this.db.query(
      `INSERT INTO notifications(user_id, association_id, type, title, body, link) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
      [n.userId, n.associationId ?? null, n.type, n.title, n.body, n.link ?? null],
    );
    this.pending.push({ ...n, id: r.rows[0].id, createdAt: new Date(r.rows[0].created_at).toISOString() });
  }
  async addMany(userIds: string[], n: Omit<NotificationInput, 'userId'>) {
    for (const u of new Set(userIds)) await this.add({ ...n, userId: u });
  }
  flush() {
    for (const n of this.pending) emitToUser(n.userId, 'notification', { id: n.id, createdAt: n.createdAt, associationId: n.associationId ?? null, type: n.type, title: n.title, body: n.body, link: n.link });
    this.pending = [];
  }
}
