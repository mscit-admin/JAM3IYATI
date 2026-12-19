import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { pool, one, tx } from '../lib/db.js';
import { config } from '../config.js';
import { hashPassword, verifyPassword, dummyVerify, randomToken, hmac, numericCode } from '../lib/crypto.js';
import { parse, requireUser, type AuthUser } from '../lib/http.js';
import { AppError, badRequest, unauthorized } from '../lib/errors.js';
import { audit } from '../lib/audit.js';

export const SESSION_COOKIE = 'j3_session';

/** Platform setting `minPasswordLength` (≥10, enforced by the schema) tightens the policy further. */
async function enforcePasswordPolicy(pw: string) {
  const r = await one(pool, `SELECT value FROM platform_settings WHERE key = 'minPasswordLength'`);
  const min = Math.max(10, Number(r?.value ?? 10));
  if (pw.length < min) throw badRequest('WEAK_PASSWORD', `كلمة المرور يجب أن تكون ${min} أحرف على الأقل`);
}

export const phone = z.string().trim().transform((s) => s.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\+?[0-9]{8,15}$/, 'رقم الهاتف غير صالح'));
const password = z.string().min(10, 'كلمة المرور يجب أن تكون 10 أحرف على الأقل').max(128)
  .refine((p) => /[A-Za-z؀-ۿ]/.test(p) && /\d/.test(p), 'يجب أن تحتوي كلمة المرور على حروف وأرقام');

const registerSchema = z.object({
  fullName: z.string().trim().min(3).max(120),
  phone,
  email: z.string().trim().toLowerCase().email().optional().or(z.literal('').transform(() => undefined)),
  password,
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, { message: 'كلمتا المرور غير متطابقتين', path: ['confirmPassword'] });

export async function loadSessionUser(token: string | undefined): Promise<{ user: AuthUser; sessionId: string } | null> {
  if (!token || token.length > 100) return null;
  const row = await one(pool,
    `SELECT s.id AS session_id, u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status = 'active'`, [hmac(token)]);
  if (!row) return null;
  return {
    sessionId: row.session_id,
    user: { id: row.id, fullName: row.full_name, phone: row.phone, email: row.email, isSuperAdmin: row.is_super_admin, phoneVerified: !!row.phone_verified_at },
  };
}

async function createSession(reply: FastifyReply, req: FastifyRequest, userId: string) {
  const token = randomToken();
  await pool.query(
    `INSERT INTO sessions(user_id, token_hash, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4, now() + make_interval(hours => $5))`,
    [userId, hmac(token), req.ip, String(req.headers['user-agent'] ?? '').slice(0, 300), config.sessionTtlHours],
  );
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/', maxAge: config.sessionTtlHours * 3600,
  });
}

export async function issueCode(userId: string, purpose: 'verify_phone' | 'reset_password', recipient: string, ttlMinutes = 15) {
  const code = numericCode(6);
  await pool.query(`UPDATE verification_codes SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`, [userId, purpose]);
  const vc = await one(pool,
    `INSERT INTO verification_codes(user_id, purpose, code_hash, expires_at) VALUES ($1,$2,$3, now() + make_interval(mins => $4)) RETURNING id`,
    [userId, purpose, hmac(`${userId}:${code}`), ttlMinutes],
  );
  const text = purpose === 'verify_phone' ? `رمز تفعيل حسابك في جمعيتي: ${code}` : `رمز استعادة كلمة المرور في جمعيتي: ${code}`;
  // No SMS provider is assumed: the message is queued (status no_provider) and the platform admin can
  // hand the code over from the «رموز التفعيل» screen.
  await pool.query(`INSERT INTO message_outbox(channel, recipient, body, status, user_id, verification_code_id) VALUES ('sms',$1,$2,$3,$4,$5)`,
    [recipient, text, process.env.SMS_PROVIDER ? 'pending' : 'no_provider', userId, vc.id]);
  return code;
}

async function consumeCode(userId: string, purpose: string, code: string) {
  return tx(async (c) => {
    const row = await one(c, `SELECT * FROM verification_codes WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
                              ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [userId, purpose]);
    if (!row) return false;
    if (row.attempts >= 5) { await c.query(`UPDATE verification_codes SET used_at = now() WHERE id = $1`, [row.id]); return false; }
    if (row.code_hash !== hmac(`${userId}:${code}`)) { await c.query(`UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1`, [row.id]); return false; }
    await c.query(`UPDATE verification_codes SET used_at = now() WHERE id = $1`, [row.id]);
    return true;
  });
}

export function publicUser(u: AuthUser) {
  return { id: u.id, fullName: u.fullName, phone: u.phone, email: u.email, isSuperAdmin: u.isSuperAdmin, phoneVerified: u.phoneVerified };
}

export default async function authRoutes(app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/auth/register', strict, async (req, reply) => {
    const d = parse(registerSchema, req.body);
    await enforcePasswordPolicy(d.password);
    const pwHash = await hashPassword(d.password);
    let user;
    try {
      user = await one(pool, `INSERT INTO users(full_name, phone, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING *`,
        [d.fullName, d.phone, d.email ?? null, pwHash]);
    } catch (e: any) {
      if (e.code === '23505') throw new AppError(409, 'ALREADY_REGISTERED', 'رقم الهاتف أو البريد الإلكتروني مسجل مسبقاً');
      throw e;
    }
    const code = await issueCode(user.id, 'verify_phone', d.phone);
    await audit(pool, { actor: user.id, action: 'user.register', entityType: 'user', entityId: user.id, ip: req.ip });
    await createSession(reply, req, user.id);
    return reply.code(201).send({ user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, isSuperAdmin: false, phoneVerified: false },
      ...(config.exposeDevCodes ? { devVerificationCode: code } : {}) });
  });

  app.post('/auth/login', strict, async (req, reply) => {
    const d = parse(z.object({ phone, password: z.string().min(1).max(128) }), req.body);
    const u = await one(pool, `SELECT * FROM users WHERE phone = $1`, [d.phone]);
    const fail = () => new AppError(401, 'INVALID_CREDENTIALS', 'رقم الهاتف أو كلمة المرور غير صحيحة');
    if (!u) { await dummyVerify(d.password); throw fail(); }
    if (u.locked_until && new Date(u.locked_until) > new Date()) throw new AppError(423, 'ACCOUNT_LOCKED', 'تم قفل الحساب مؤقتاً بسبب محاولات متكررة. حاول لاحقاً');
    const ok = await verifyPassword(d.password, u.password_hash);
    if (!ok) {
      await pool.query(`UPDATE users SET
        locked_until = CASE WHEN failed_logins + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END,
        failed_logins = CASE WHEN failed_logins + 1 >= 5 THEN 0 ELSE failed_logins + 1 END WHERE id = $1`, [u.id]);
      await audit(pool, { actor: u.id, action: 'auth.login_failed', entityType: 'user', entityId: u.id, ip: req.ip });
      throw fail();
    }
    if (u.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'الحساب موقوف. تواصل مع إدارة المنصة');
    await pool.query(`UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1`, [u.id]);
    await createSession(reply, req, u.id);
    await audit(pool, { actor: u.id, action: 'auth.login', entityType: 'user', entityId: u.id, ip: req.ip });
    return { user: { id: u.id, fullName: u.full_name, phone: u.phone, email: u.email, isSuperAdmin: u.is_super_admin, phoneVerified: !!u.phone_verified_at } };
  });

  app.post('/auth/logout', async (req, reply) => {
    if (req.sessionId) await pool.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, [req.sessionId]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/auth/logout-all', async (req, reply) => {
    const u = requireUser(req);
    await pool.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [u.id]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/auth/me', async (req) => {
    const u = requireUser(req);
    return { user: publicUser(u) };
  });

  app.post('/auth/verify/resend', strict, async (req) => {
    const u = requireUser(req);
    if (u.phoneVerified) return { ok: true };
    const code = await issueCode(u.id, 'verify_phone', u.phone);
    return { ok: true, ...(config.exposeDevCodes ? { devVerificationCode: code } : {}) };
  });

  app.post('/auth/verify', strict, async (req) => {
    const u = requireUser(req);
    const d = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
    if (!(await consumeCode(u.id, 'verify_phone', d.code))) throw badRequest('INVALID_CODE', 'الرمز غير صحيح أو منتهي الصلاحية');
    await pool.query(`UPDATE users SET phone_verified_at = now() WHERE id = $1`, [u.id]);
    await audit(pool, { actor: u.id, action: 'user.verify_phone', entityType: 'user', entityId: u.id, ip: req.ip });
    return { ok: true };
  });

  app.post('/auth/password/forgot', strict, async (req) => {
    const d = parse(z.object({ phone }), req.body);
    const u = await one(pool, `SELECT id, phone FROM users WHERE phone = $1 AND status = 'active'`, [d.phone]);
    let code: string | undefined;
    if (u) code = await issueCode(u.id, 'reset_password', u.phone);
    // Same response whether or not the account exists (no user enumeration).
    return { ok: true, message: 'إذا كان الرقم مسجلاً فسيصلك رمز الاستعادة', ...(config.exposeDevCodes && code ? { devResetCode: code } : {}) };
  });

  app.post('/auth/password/reset', strict, async (req) => {
    const d = parse(z.object({ phone, code: z.string().regex(/^\d{6}$/), password, confirmPassword: z.string() })
      .refine((x) => x.password === x.confirmPassword, { message: 'كلمتا المرور غير متطابقتين', path: ['confirmPassword'] }), req.body);
    await enforcePasswordPolicy(d.password);
    const u = await one(pool, `SELECT id FROM users WHERE phone = $1`, [d.phone]);
    if (!u || !(await consumeCode(u.id, 'reset_password', d.code))) throw badRequest('INVALID_CODE', 'الرمز غير صحيح أو منتهي الصلاحية');
    await pool.query(`UPDATE users SET password_hash = $2, failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = $1`, [u.id, await hashPassword(d.password)]);
    await pool.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [u.id]);
    await audit(pool, { actor: u.id, action: 'user.password_reset', entityType: 'user', entityId: u.id, ip: req.ip });
    return { ok: true };
  });

  app.patch('/auth/profile', async (req) => {
    const u = requireUser(req);
    const d = parse(z.object({
      fullName: z.string().trim().min(3).max(120).optional(),
      email: z.string().trim().toLowerCase().email().nullable().optional(),
    }), req.body);
    try {
      await pool.query(`UPDATE users SET full_name = COALESCE($2, full_name), email = CASE WHEN $3::boolean THEN $4 ELSE email END, updated_at = now() WHERE id = $1`,
        [u.id, d.fullName ?? null, d.email !== undefined, d.email ?? null]);
    } catch (e: any) {
      if (e.code === '23505') throw new AppError(409, 'EMAIL_TAKEN', 'البريد الإلكتروني مستخدم');
      throw e;
    }
    await audit(pool, { actor: u.id, action: 'user.profile_update', entityType: 'user', entityId: u.id, ip: req.ip });
    return { ok: true };
  });

  app.post('/auth/password/change', strict, async (req) => {
    const u = requireUser(req);
    const d = parse(z.object({ currentPassword: z.string(), password, confirmPassword: z.string() })
      .refine((x) => x.password === x.confirmPassword, { message: 'كلمتا المرور غير متطابقتين', path: ['confirmPassword'] }), req.body);
    await enforcePasswordPolicy(d.password);
    const row = await one(pool, `SELECT password_hash FROM users WHERE id = $1`, [u.id]);
    if (!(await verifyPassword(d.currentPassword, row.password_hash))) throw unauthorized('كلمة المرور الحالية غير صحيحة');
    await pool.query(`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, [u.id, await hashPassword(d.password)]);
    await pool.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`, [u.id, req.sessionId]);
    await audit(pool, { actor: u.id, action: 'user.password_change', entityType: 'user', entityId: u.id, ip: req.ip });
    return { ok: true };
  });
}
