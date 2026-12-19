import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import { config } from './config.js';
import { AppError } from './lib/errors.js';
import { loadSessionUser, SESSION_COOKIE } from './modules/auth.js';
import authRoutes from './modules/auth.js';
import associationRoutes from './modules/associations.js';
import membershipRoutes from './modules/membership.js';
import paymentRoutes from './modules/payments.js';
import drawRoutes from './modules/draws.js';
import governanceRoutes from './modules/governance.js';
import payoutRoutes from './modules/payouts.js';
import adRoutes from './modules/ads.js';
import reportRoutes from './modules/reports.js';
import notificationRoutes from './modules/notifications.js';
import platformRoutes from './modules/platform.js';
import liveRoutes from './modules/live.js';
import whatsappRoutes from './modules/whatsapp.js';
import planRoutes from './modules/plans.js';

export async function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({
    logger: opts.logger ? { level: config.isProd ? 'info' : 'debug', redact: ['req.headers.cookie', 'req.headers.authorization'] } : false,
    // Only trust X-Forwarded-For from known proxy hops (Caddy / Next.js on private networks), never from clients.
    trustProxy: config.trustProxy,
    bodyLimit: 256 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-site' },
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
  await app.register(cors, { origin: config.corsOrigins, credentials: true, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Requested-With', 'Idempotency-Key'] });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: config.isTest ? 100000 : config.rateLimitMax, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes, files: 3 } });

  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  app.addHook('onRequest', async (req) => {
    // CSRF defence for cookie-authenticated, state-changing requests: a custom header cannot be set
    // cross-origin without a CORS preflight, and CORS only allows the configured front-end origins.
    // Meta's webhook calls are authenticated by their HMAC signature instead (see modules/whatsapp.ts).
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.url.startsWith('/api/whatsapp/webhook')) {
      if (req.headers['x-requested-with'] !== 'jam3iyati') throw new AppError(403, 'CSRF', 'طلب غير مسموح');
      const origin = req.headers.origin;
      if (origin && !config.corsOrigins.includes(origin)) throw new AppError(403, 'CSRF', 'مصدر الطلب غير مسموح');
    }
    const s = await loadSessionUser(req.cookies?.[SESSION_COOKIE]);
    if (s) { req.user = s.user; req.sessionId = s.sessionId; }
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    if (!reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err.statusCode === 429) return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'عدد كبير من الطلبات. حاول بعد قليل' } });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE' || err.code === 'FST_FILES_LIMIT') return reply.code(413).send({ error: { code: 'FILE_TOO_LARGE', message: 'حجم الملف أكبر من المسموح' } });
    if (err.validation || err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || err.statusCode === 400) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'طلب غير صالح' } });
    if (err.code === '23505') return reply.code(409).send({ error: { code: 'DUPLICATE', message: 'العملية مكررة أو تتعارض مع سجل موجود' } });
    if (err.code === '40001') return reply.code(409).send({ error: { code: 'CONCURRENT_UPDATE', message: 'تم تنفيذ عملية متزامنة. أعد المحاولة' } });
    if (err.code === '23514') return reply.code(409).send({ error: { code: 'CONSTRAINT', message: 'العملية تخالف قواعد سلامة البيانات' } });
    req.log.error(err);
    // Generic message: no stack traces or SQL details leak to clients.
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'حدث خطأ غير متوقع' } });
  });

  app.get('/api/health', async () => ({ ok: true }));

  await app.register(async (api) => {
    for (const r of [authRoutes, associationRoutes, membershipRoutes, paymentRoutes, drawRoutes, governanceRoutes, payoutRoutes, adRoutes, reportRoutes, notificationRoutes, platformRoutes, liveRoutes, whatsappRoutes, planRoutes]) {
      await api.register(r);
    }
  }, { prefix: '/api' });

  return app;
}
