import type { FastifyReply, FastifyRequest } from 'fastify';
import { z, type ZodTypeAny } from 'zod';
import { badRequest, unauthorized, forbidden, notFound } from './errors.js';
import { one, type Db } from './db.js';

export type AuthUser = { id: string; fullName: string; phone: string; email: string | null; isSuperAdmin: boolean; phoneVerified: boolean };

declare module 'fastify' {
  interface FastifyRequest { user: AuthUser | null; sessionId: string | null }
}

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw badRequest('VALIDATION_ERROR', 'البيانات المدخلة غير صحيحة', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return r.data;
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
export function requireSuperAdmin(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (!u.isSuperAdmin) throw forbidden();
  return u;
}

export type Membership = { id: string | null; association_id: string; user_id: string; role: 'admin' | 'member'; status: string; slots: number; platformView?: boolean };

/**
 * Object-level, tenant-scoped authorization. Every association-scoped endpoint calls this.
 * Non-members get 404 (not 403) so association existence is not leaked across tenants.
 *
 * Super administrators have unrestricted oversight: they can open and manage every association
 * (role 'admin', platformView = true) without being a member. Member-only actions (paying, voting,
 * consenting, accepting a payout, confirming receipt) are still checked against the acting user's own
 * records in each handler, so nobody — including a super administrator — can act on a member's behalf.
 */
export async function requireMembership(db: Db, user: AuthUser, associationId: string, need: 'member' | 'admin' = 'member'): Promise<Membership> {
  if (!/^[0-9a-f-]{36}$/i.test(associationId)) throw notFound();
  if (user.isSuperAdmin) {
    const row = await one<{ id: string; m_id: string | null; slots: number | null }>(db,
      `SELECT a.id, m.id AS m_id, m.slots FROM associations a
       LEFT JOIN memberships m ON m.association_id = a.id AND m.user_id = $2 AND m.status = 'active'
       WHERE a.id = $1`, [associationId, user.id]);
    if (!row) throw notFound('الجمعية غير موجودة');
    return { id: row.m_id, association_id: associationId, user_id: user.id, role: 'admin', status: 'active', slots: row.slots ?? 0, platformView: true };
  }
  const m = await one<Membership>(db,
    `SELECT m.* FROM memberships m JOIN associations a ON a.id = m.association_id
     WHERE m.association_id = $1 AND m.user_id = $2 AND m.status = 'active' AND a.status <> 'archived'`, [associationId, user.id]);
  if (!m) throw notFound('الجمعية غير موجودة أو ليست لديك صلاحية الوصول إليها');
  if (need === 'admin' && m.role !== 'admin') throw forbidden('هذا الإجراء متاح لمدير الجمعية فقط');
  return m;
}

export const uuid = z.string().uuid();
export const money = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).trim();
  if (!/^\d{1,12}(\.\d{1,3})?$/.test(s)) { ctx.addIssue({ code: 'custom', message: 'مبلغ غير صالح' }); return z.NEVER; }
  return s;
});
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صالح');

export function clientIp(req: FastifyRequest) { return req.ip; }
export function sendFile(reply: FastifyReply, buf: Buffer, mime: string, filename?: string) {
  reply.header('Content-Type', mime);
  reply.header('Cache-Control', 'private, no-store');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Content-Disposition', `${mime === 'application/pdf' || !mime.startsWith('image/') ? 'attachment' : 'inline'}; filename="${filename ?? 'file'}"`);
  return reply.send(buf);
}
