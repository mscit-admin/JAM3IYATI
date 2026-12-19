import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { pool, one } from '../src/lib/db.js';
import { hashPassword } from '../src/lib/crypto.js';

let app: FastifyInstance | null = null;
export async function getApp() {
  app ??= await buildApp();
  return app;
}

let phoneSeq = Math.floor(Math.random() * 1e6);
export const PASSWORD = 'Test-Password-123';
let pwHash: string | null = null;

/** Minimal HTTP client over fastify.inject with a cookie jar. */
export class Client {
  cookie = '';
  // Each simulated device gets its own IP so per-IP rate limits behave like production.
  ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  constructor(public user: { id: string; phone: string; fullName: string }) {}
  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const a = await getApp();
    const isForm = body instanceof Multipart;
    const res = await a.inject({
      method: method as any, url, remoteAddress: this.ip,
      headers: { 'x-requested-with': 'jam3iyati', ...(this.cookie ? { cookie: this.cookie } : {}), ...(isForm ? body.headers() : body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      payload: isForm ? body.payload() : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers['set-cookie'];
    if (set) { const c = (Array.isArray(set) ? set : [set]).find((s) => s.startsWith('j3_session=')); if (c) this.cookie = c.split(';')[0]; }
    let json: any = null;
    try { json = res.json(); } catch { /* binary */ }
    return { status: res.statusCode, body: json, raw: res.rawPayload, headers: res.headers };
  }
  get(url: string) { return this.req('GET', url); }
  post(url: string, body: unknown = {}, headers?: Record<string, string>) { return this.req('POST', url, body, headers); }
  patch(url: string, body: unknown) { return this.req('PATCH', url, body); }
  put(url: string, body: unknown) { return this.req('PUT', url, body); }
}

export class Multipart {
  boundary = '----j3' + Math.random().toString(16).slice(2);
  parts: Buffer[] = [];
  field(name: string, value: string) {
    this.parts.push(Buffer.from(`--${this.boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
    return this;
  }
  file(name: string, filename: string, data: Buffer, type = 'image/jpeg') {
    this.parts.push(Buffer.concat([Buffer.from(`--${this.boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`), data, Buffer.from('\r\n')]));
    return this;
  }
  headers() { return { 'content-type': `multipart/form-data; boundary=${this.boundary}` }; }
  payload() { return Buffer.concat([...this.parts, Buffer.from(`--${this.boundary}--\r\n`)]); }
}

/** A tiny but valid-looking JPEG (magic bytes are what the server checks). */
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);

export async function createUser(fullName: string, opts: { superAdmin?: boolean } = {}) {
  pwHash ??= await hashPassword(PASSWORD);
  const phone = `09${String(++phoneSeq).padStart(8, '0')}`;
  const u = await one(pool, `INSERT INTO users(full_name, phone, password_hash, is_super_admin, phone_verified_at) VALUES ($1,$2,$3,$4, now()) RETURNING id`, [fullName, phone, pwHash, !!opts.superAdmin]);
  const c = new Client({ id: u.id, phone, fullName });
  const r = await c.post('/api/auth/login', { phone, password: PASSWORD });
  if (r.status !== 200) throw new Error('login failed ' + JSON.stringify(r.body));
  return c;
}

export type World = { superAdmin: Client; admin: Client; members: Client[]; associationId: string; inviteCode: string };

/**
 * Builds an ACTIVE association through the public API:
 * super admin creates it → members apply with invite code → admin approves → registration closes → admin activates.
 */
export async function activeAssociation(n = 4, opts: { drawMethod?: 'full' | 'monthly'; contribution?: string; adminSlots?: number; policy?: any; partialPolicy?: any } = {}): Promise<World> {
  const superAdmin = await createUser('مدير المنصة', { superAdmin: true });
  const admin = await createUser('مدير الجمعية');
  const adminSlots = opts.adminSlots ?? 0;
  const created = await superAdmin.post('/api/admin/associations', {
    name: 'جمعية اختبار ' + Math.random().toString(36).slice(2, 7), contribution: opts.contribution ?? '1000', slotsCount: n + adminSlots, startDate: '2026-01-05', dueDay: 5,
    drawMethod: opts.drawMethod ?? 'full', adminUserId: admin.user.id, adminSlots, status: 'registration_open', votingPolicy: opts.policy, partialPayoutPolicy: opts.partialPolicy,
  });
  if (created.status !== 201) throw new Error('create association failed ' + JSON.stringify(created.body));
  const associationId = created.body.association.id, inviteCode = created.body.association.inviteCode;
  const members: Client[] = [];
  for (let i = 0; i < n; i++) {
    const m = await createUser(`عضو ${i + 1}`);
    const ap = await m.post('/api/applications', { inviteCode });
    if (ap.status !== 201) throw new Error('apply failed ' + JSON.stringify(ap.body));
    const d = await admin.post(`/api/associations/${associationId}/applications/${ap.body.application.id}/decision`, { decision: 'approve', slots: 1 });
    if (d.status !== 200) throw new Error('approve failed ' + JSON.stringify(d.body));
    members.push(m);
  }
  let r = await admin.post(`/api/associations/${associationId}/registration`, { open: false });
  if (r.status !== 200) throw new Error('close reg failed ' + JSON.stringify(r.body));
  r = await admin.post(`/api/associations/${associationId}/activate`, {});
  if (r.status !== 200) throw new Error('activate failed ' + JSON.stringify(r.body));
  return { superAdmin, admin, members, associationId, inviteCode };
}

export async function runFullDraw(w: World) {
  const s = await w.admin.post(`/api/associations/${w.associationId}/draws`, { drawType: 'full', countdownSeconds: 3, revealIntervalMs: 500 });
  if (s.status !== 201) throw new Error('draw create failed ' + JSON.stringify(s.body));
  const st = await w.admin.post(`/api/associations/${w.associationId}/draws/${s.body.session.id}/start`);
  if (st.status !== 200) throw new Error('draw start failed ' + JSON.stringify(st.body));
  return s.body.session.id as string;
}

/** Member submits a payment for their round-N obligation, admin approves. */
export async function payAndApprove(w: World, member: Client, roundNo: number, amount: string) {
  const mine = await member.get(`/api/associations/${w.associationId}/my-contributions`);
  const ct = mine.body.contributions.find((c: any) => c.roundNo === roundNo);
  const form = new Multipart().field('amount', amount).field('paymentDate', '2026-01-03').field('method', 'bank_transfer').field('transferRef', 'TRX-' + Math.random()).file('receipt', 'r.jpg', JPEG);
  const sub = await member.post(`/api/associations/${w.associationId}/contributions/${ct.id}/payments`, form);
  if (sub.status !== 201) throw new Error('submit failed ' + JSON.stringify(sub.body));
  const ap = await w.admin.post(`/api/associations/${w.associationId}/payments/${sub.body.payment.id}/review`, { action: 'approve' });
  if (ap.status !== 200) throw new Error('approve failed ' + JSON.stringify(ap.body));
  return sub.body.payment.id as string;
}

export async function recipientOf(w: World, roundNo: number) {
  const r = await one(pool, `SELECT s.user_id FROM rounds r JOIN participation_slots s ON s.id = r.recipient_slot_id WHERE r.association_id = $1 AND r.round_no = $2`, [w.associationId, roundNo]);
  return [w.admin, ...w.members].find((c) => c.user.id === r.user_id)!;
}

/** Platform admin assigns a plan (by code) to a user. */
export async function assignPlan(superAdmin: Client, userId: string, code: string, extra: Record<string, unknown> = {}) {
  const plans = await superAdmin.get('/api/admin/plans');
  const plan = plans.body.plans.find((p: any) => p.code === code);
  const r = await superAdmin.post('/api/admin/subscriptions', { userId, planId: plan.id, ...extra });
  if (r.status !== 201) throw new Error('assign plan failed ' + JSON.stringify(r.body));
  return r.body.id as string;
}
