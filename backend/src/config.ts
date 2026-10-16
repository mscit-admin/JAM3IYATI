import path from 'node:path';

function required(name: string, fallbackForDev?: string): string {
  const v = process.env[name];
  if (v && v.length > 0) return v;
  if (process.env.NODE_ENV !== 'production' && fallbackForDev !== undefined) return fallbackForDev;
  throw new Error(`Missing required environment variable ${name}`);
}

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT ?? 4000),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl: required('DATABASE_URL', 'postgres://jam3iyati:devpass@localhost:5432/jam3iyati_dev'),
  // Used to HMAC session tokens & verification codes. Never hardcoded in production.
  appSecret: required('APP_SECRET', 'dev-only-secret-change-me-0123456789abcdef'),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()),
  storageDir: path.resolve(process.env.STORAGE_DIR ?? './storage'),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 72),
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 8 * 1024 * 1024),
  timezone: 'Africa/Tripoli',
  chromiumPath: process.env.CHROMIUM_PATH ?? '',
  livekit: {
    url: process.env.LIVEKIT_URL ?? '',
    apiKey: process.env.LIVEKIT_API_KEY ?? '',
    apiSecret: process.env.LIVEKIT_API_SECRET ?? '',
  },
  trustProxy: process.env.TRUST_PROXY ?? 'loopback,uniquelocal',
  exposeDevCodes: !isProd && process.env.EXPOSE_DEV_CODES !== 'false',
};
