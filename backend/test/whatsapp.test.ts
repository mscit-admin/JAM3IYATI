import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { getApp, createUser, assignPlan } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { config } from '../src/config.js';
import { toWhatsAppNumber } from '../src/modules/whatsapp.js';

// A stand-in for graph.facebook.com that records requests.
const calls: { url: string; auth: string; body: any }[] = [];
let mock: http.Server;
beforeAll(async () => {
  mock = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      const body = JSON.parse(data || '{}');
      calls.push({ url: req.url!, auth: String(req.headers.authorization), body });
      res.setHeader('content-type', 'application/json');
      if (body.to === '218900000000') { res.statusCode = 400; res.end(JSON.stringify({ error: { message: 'Recipient phone number not in allowed list', code: 131030 } })); return; }
      res.end(JSON.stringify({ messaging_product: 'whatsapp', contacts: [{ wa_id: body.to }], messages: [{ id: `wamid.${body.to}.${calls.length}` }] }));
    });
  });
  await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
});
afterAll(async () => {
  Object.assign(config.whatsapp, { token: '', phoneNumberId: '', appSecret: '', verifyToken: '' });
  mock.close();
  await (await getApp()).close(); await pool.end();
});

const configure = () => Object.assign(config.whatsapp, {
  apiBase: `http://127.0.0.1:${(mock.address() as AddressInfo).port}`, apiVersion: 'v21.0', token: 'test-token', phoneNumberId: '1234567890',
  inviteTemplate: 'jam3iyati_invite', templateLanguage: 'ar', appSecret: 'app-secret-for-tests', verifyToken: 'verify-me',
});

describe('WhatsApp Business invitations', () => {
  it('normalises Libyan and international numbers', () => {
    expect(toWhatsAppNumber('091 234 5678')).toBe('218912345678');
    expect(toWhatsAppNumber('+218-92-1234567')).toBe('218921234567');
    expect(toWhatsAppNumber('00218912345678')).toBe('218912345678');
    expect(toWhatsAppNumber('12')).toBeNull();
  });

  it('sends approved template messages with the invite code in the button, records and tracks delivery', async () => {
    const owner = await createUser('مدير يرسل الدعوات');
    const created = await owner.post('/api/associations', { name: 'جمعية واتساب', contribution: '1000', slotsCount: 10, startDate: '2027-03-05', dueDay: 5, drawMethod: 'full', status: 'registration_open', adminSlots: 1 });
    const id = created.body.association.id, code = created.body.association.inviteCode;

    // Free plan: official WhatsApp invitations are not included.
    configure();
    const blocked = await owner.post(`/api/associations/${id}/invitations/whatsapp`, { phones: ['0912345678'] });
    expect(blocked.body.error.code).toBe('PLAN_LIMIT_WHATSAPP');
    await assignPlan(await createUser('مدير المنصة', { superAdmin: true }), owner.user.id, 'basic');
    Object.assign(config.whatsapp, { token: '', phoneNumberId: '' });
    // Not configured → clear 503, nothing sent.
    expect((await owner.post(`/api/associations/${id}/invitations/whatsapp`, { phones: ['0912345678'] })).status).toBe(503);
    configure();
    expect((await owner.get('/api/whatsapp/config')).body.enabled).toBe(true);

    const r = await owner.post(`/api/associations/${id}/invitations/whatsapp`, { phones: ['0912345678', '091-234-5678', 'abc', '0900000000', '+218921112233'] });
    expect(r.status).toBe(200);
    expect(r.body.sent).toBe(2);
    expect(r.body.results.map((x: any) => x.status)).toEqual(['accepted', 'duplicate', 'invalid', 'failed', 'accepted']);
    expect(r.body.results[3].error).toContain('not in allowed list');

    const first = calls.find((c) => c.body.to === '218912345678')!;
    expect(first.url).toBe('/v21.0/1234567890/messages');
    expect(first.auth).toBe('Bearer test-token');
    expect(first.body.type).toBe('template');
    expect(first.body.template.name).toBe('jam3iyati_invite');
    expect(first.body.template.language.code).toBe('ar');
    const [bodyComp, buttonComp] = first.body.template.components;
    expect(bodyComp.parameters.map((p: any) => p.text)).toEqual(['جمعية واتساب', '1,000.000 د.ل', '10,000.000 د.ل', code]);
    expect(buttonComp).toEqual({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] });

    // Members cannot send invitations through the platform.
    const member = await createUser('عضو عادي');
    const ap = await member.post('/api/applications', { inviteCode: code });
    await owner.post(`/api/associations/${id}/applications/${ap.body.application.id}/decision`, { decision: 'approve', slots: 1 });
    expect((await member.post(`/api/associations/${id}/invitations/whatsapp`, { phones: ['0912345678'] })).status).toBe(403);

    // Delivery receipts from Meta update the log (signed webhook).
    const msgId = (await pool.query(`SELECT wa_message_id FROM whatsapp_messages WHERE to_phone = '218912345678'`)).rows[0].wa_message_id;
    const app = await getApp();
    const send = (payload: object, secret = 'app-secret-for-tests') => {
      const raw = JSON.stringify(payload);
      return app.inject({ method: 'POST', url: '/api/whatsapp/webhook', payload: raw,
        headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}` } });
    };
    const status = (s: string) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: msgId, status: s }] } }] }] });
    expect((await send(status('read'), 'wrong-secret')).statusCode).toBe(401);
    expect((await send(status('delivered'))).statusCode).toBe(200);
    expect((await send(status('read'))).statusCode).toBe(200);
    expect((await send(status('sent'))).statusCode).toBe(200); // late, out-of-order: must not downgrade
    const log = await owner.get(`/api/associations/${id}/invitations/whatsapp`);
    expect(log.body.messages.find((m: any) => m.to === '218912345678').status).toBe('read');
    expect(log.body.messages.find((m: any) => m.to === '218900000000').status).toBe('failed');

    // Webhook verification handshake.
    const ok = await app.inject({ method: 'GET', url: '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('12345');
    expect((await app.inject({ method: 'GET', url: '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1' })).statusCode).toBe(403);
    // The CSRF exemption is limited to the signed webhook path.
    expect((await app.inject({ method: 'POST', url: `/api/associations/${id}/invitations/whatsapp`, headers: { cookie: owner.cookie, 'content-type': 'application/json' }, payload: '{"phones":["0912345678"]}' })).statusCode).toBe(403);
  });

  it('refuses to send when registration is closed', async () => {
    configure();
    const owner = await createUser('مدير جمعية مغلقة');
    const c = await owner.post('/api/associations', { name: 'جمعية مسودة', contribution: '100', slotsCount: 2, startDate: '2027-03-05', dueDay: 5, drawMethod: 'full', status: 'draft' });
    expect((await owner.post(`/api/associations/${c.body.association.id}/invitations/whatsapp`, { phones: ['0912345678'] })).status).toBe(409);
  });
});
