import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool, one, many } from '../lib/db.js';
import { config } from '../config.js';
import { parse, requireUser, requireMembership, uuid } from '../lib/http.js';
import { formatMoney } from '../lib/money.js';
import { audit } from '../lib/audit.js';
import { AppError, badRequest, conflict } from '../lib/errors.js';
import { assertWhatsappQuota } from './plans.js';

/**
 * WhatsApp Business Platform (Cloud API) integration.
 *
 * Invitations are sent as an approved *template* message (business-initiated messages must use templates).
 * The template is created in Meta's WhatsApp Manager — see docs/WHATSAPP.md — with:
 *   body:   {{1}} association name, {{2}} monthly contribution, {{3}} payout, {{4}} invite code
 *   button: "Visit website" URL https://<your-domain>/join/{{1}}  → the invite code is passed as the button parameter
 */
export const waEnabled = () => !!(config.whatsapp.token && config.whatsapp.phoneNumberId);

/** Local or international number → digits as WhatsApp expects (Libya: 09xxxxxxxx → 2189xxxxxxxx). */
export function toWhatsAppNumber(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `218${d.slice(1)}`;
  return /^\d{9,15}$/.test(d) ? d : null;
}

/** 1000000 minor → "1,000.000" for human-readable message text. */
const plain = (minor: string | bigint) => {
  const [int, frac] = formatMoney(minor).split('.');
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
};

async function sendTemplate(to: string, a: { name: string; contribution_minor: string; slots_count: number; invite_code: string }) {
  const w = config.whatsapp;
  const body = {
    messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
    template: {
      name: w.inviteTemplate, language: { code: w.templateLanguage },
      components: [
        { type: 'body', parameters: [
          { type: 'text', text: a.name.slice(0, 100) },
          { type: 'text', text: `${plain(a.contribution_minor)} د.ل` },
          { type: 'text', text: `${plain(BigInt(a.contribution_minor) * BigInt(a.slots_count))} د.ل` },
          { type: 'text', text: a.invite_code },
        ] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: a.invite_code }] },
      ],
    },
  };
  try {
    const res = await fetch(`${w.apiBase}/${w.apiVersion}/${w.phoneNumberId}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${w.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => ({})) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok || !json.messages?.[0]?.id) return { ok: false as const, error: json.error?.message ?? `HTTP ${res.status}` };
    return { ok: true as const, id: json.messages[0].id };
  } catch (e) {
    return { ok: false as const, error: (e as Error).name === 'TimeoutError' ? 'انتهت مهلة الاتصال بخدمة واتساب' : 'تعذر الاتصال بخدمة واتساب' };
  }
}

const STATUS_RANK: Record<string, number> = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

export default async function whatsappRoutes(app: FastifyInstance) {
  app.get('/whatsapp/config', async (req) => {
    requireUser(req);
    return { enabled: waEnabled() };
  });

  // Manager (or platform admin) sends official template invitations to up to 50 numbers.
  app.post('/associations/:id/invitations/whatsapp', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    if (!waEnabled()) throw new AppError(503, 'WHATSAPP_NOT_CONFIGURED', 'إرسال واتساب للأعمال غير مهيأ على الخادم. استخدم زر «إرسال عبر واتساب» العادي');
    const d = parse(z.object({ phones: z.array(z.string().max(30)).min(1).max(50) }), req.body);
    const a = await one(pool, `SELECT id, name, status, contribution_minor, slots_count, invite_code, roster_locked_at FROM associations WHERE id = $1`, [id]);
    if (a.status !== 'registration_open' || a.roster_locked_at) throw conflict('REGISTRATION_CLOSED', 'افتح التسجيل في الجمعية قبل إرسال الدعوات');
    const valid = new Set(d.phones.map(toWhatsAppNumber).filter((x): x is string => !!x));
    await assertWhatsappQuota(pool, u, valid.size);
    const results: { input: string; to: string | null; status: 'accepted' | 'failed' | 'invalid' | 'duplicate'; error?: string }[] = [];
    const seen = new Set<string>();
    for (const raw of d.phones) {
      const to = toWhatsAppNumber(raw);
      if (!to) { results.push({ input: raw, to: null, status: 'invalid', error: 'رقم غير صالح' }); continue; }
      if (seen.has(to)) { results.push({ input: raw, to, status: 'duplicate' }); continue; }
      seen.add(to);
      const r = await sendTemplate(to, a);
      await pool.query(`INSERT INTO whatsapp_messages(association_id, to_phone, wa_message_id, status, error, sent_by) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, to, r.ok ? r.id : null, r.ok ? 'accepted' : 'failed', r.ok ? null : r.error, u.id]);
      results.push(r.ok ? { input: raw, to, status: 'accepted' } : { input: raw, to, status: 'failed', error: r.error });
    }
    const sent = results.filter((r) => r.status === 'accepted').length;
    await audit(pool, { actor: u.id, associationId: id, action: 'invite.whatsapp', entityType: 'association', entityId: id,
      data: { requested: d.phones.length, sent, failed: results.filter((r) => r.status === 'failed').length }, ip: req.ip });
    return { sent, results };
  });

  app.get('/associations/:id/invitations/whatsapp', async (req) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await requireMembership(pool, u, id, 'admin');
    const rows = await many(pool, `SELECT to_phone, status, error, created_at, updated_at FROM whatsapp_messages WHERE association_id = $1 ORDER BY created_at DESC LIMIT 200`, [id]);
    return { enabled: waEnabled(), messages: rows.map((r) => ({ to: r.to_phone, status: r.status, error: r.error, sentAt: r.created_at, updatedAt: r.updated_at })) };
  });

  // ───── Meta webhook (delivery / read receipts). Authenticated by X-Hub-Signature-256, not by cookies. ─────
  await app.register(async (hook) => {
    hook.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 1024 * 1024 }, (req, body, done) => {
      (req as unknown as { rawBody: string }).rawBody = body as string;
      try { done(null, JSON.parse(body as string)); } catch { done(badRequest('BAD_JSON', 'invalid json'), undefined); }
    });

    hook.get('/whatsapp/webhook', async (req, reply) => {
      const q = req.query as Record<string, string | undefined>;
      if (config.whatsapp.verifyToken && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === config.whatsapp.verifyToken) {
        return reply.type('text/plain').send(q['hub.challenge'] ?? '');
      }
      return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'verification failed' } });
    });

    hook.post('/whatsapp/webhook', async (req, reply) => {
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? '';
      const sig = String(req.headers['x-hub-signature-256'] ?? '');
      if (!config.whatsapp.appSecret) return reply.code(503).send({ error: { code: 'NOT_CONFIGURED', message: 'webhook not configured' } });
      const expected = `sha256=${crypto.createHmac('sha256', config.whatsapp.appSecret).update(raw).digest('hex')}`;
      const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
      if (!ok) return reply.code(401).send({ error: { code: 'BAD_SIGNATURE', message: 'invalid signature' } });
      const payload = req.body as { entry?: { changes?: { value?: { statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[] } }[] }[] };
      for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
          for (const s of change.value?.statuses ?? []) {
            if (!(s.status in STATUS_RANK)) continue;
            const err = s.errors?.[0] ? (s.errors[0].message ?? s.errors[0].title ?? null) : null;
            // Statuses may arrive out of order: never move backwards (except to failed).
            await pool.query(`UPDATE whatsapp_messages SET status = $2, error = COALESCE($3, error), updated_at = now()
              WHERE wa_message_id = $1 AND (CASE status WHEN 'accepted' THEN 0 WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'read' THEN 3 ELSE 4 END) < $4`,
              [s.id, s.status, err, STATUS_RANK[s.status]]);
          }
        }
      }
      return { ok: true };
    });
  });
}
