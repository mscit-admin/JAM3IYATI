import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config.js';

const scrypt = promisify(crypto.scrypt) as (pw: crypto.BinaryLike, salt: crypto.BinaryLike, keylen: number, opts: crypto.ScryptOptions) => Promise<Buffer>;

// scrypt parameters (OWASP: N=2^17, r=8, p=1). Lower cost only in tests for speed.
const N = config.isTest ? 2 ** 12 : 2 ** 17;
const R = 8, P = 1, KEYLEN = 64;

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: 256 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(pw.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 256 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(key, expected);
}

// A dummy hash used to equalise timing when the user does not exist.
let dummy: string | null = null;
export async function dummyVerify(pw: string) {
  dummy ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(pw, dummy);
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}
export function hmac(value: string) {
  return crypto.createHmac('sha256', config.appSecret).update(value).digest('hex');
}
export function sha256(data: string | Buffer) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
export function numericCode(digits = 6) {
  return crypto.randomInt(0, 10 ** digits).toString().padStart(digits, '0');
}
export function inviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[crypto.randomInt(alphabet.length)];
  return s;
}
