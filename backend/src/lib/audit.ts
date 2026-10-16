import type { Db } from './db.js';

export async function audit(db: Db, e: {
  actor: string | null; associationId?: string | null; action: string; entityType: string; entityId?: string | null; data?: unknown; ip?: string | null;
}) {
  await db.query(
    `INSERT INTO audit_logs(actor_user_id, association_id, action, entity_type, entity_id, data, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [e.actor, e.associationId ?? null, e.action, e.entityType, e.entityId ?? null, e.data === undefined ? null : JSON.stringify(e.data), e.ip ?? null],
  );
}
