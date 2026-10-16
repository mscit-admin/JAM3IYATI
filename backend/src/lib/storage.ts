import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { badRequest } from './errors.js';

/**
 * Private file storage. Files live outside any web root under random keys and are only
 * ever streamed through endpoints that perform object-level authorization.
 * The interface is intentionally small so an S3-compatible private bucket can replace it.
 */
const ALLOWED: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'image/heic': (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|mif1|msf1|heif)$/.test(b.subarray(8, 12).toString('latin1')),
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
};

export function sniffMime(buf: Buffer): string | null {
  for (const [mime, test] of Object.entries(ALLOWED)) if (buf.length >= 12 && test(buf)) return mime;
  return null;
}

export async function saveFile(buf: Buffer, opts: { allowPdf?: boolean; folder: string }) {
  if (buf.length === 0) throw badRequest('EMPTY_FILE', 'الملف فارغ');
  if (buf.length > config.maxUploadBytes) throw badRequest('FILE_TOO_LARGE', 'حجم الملف أكبر من المسموح');
  const mime = sniffMime(buf);
  if (!mime || (mime === 'application/pdf' && !opts.allowPdf)) {
    throw badRequest('UNSUPPORTED_FILE', 'نوع الملف غير مدعوم. المسموح: JPG, PNG, WEBP, HEIC' + (opts.allowPdf ? ', PDF' : ''));
  }
  const key = `${opts.folder}/${crypto.randomUUID()}`;
  const full = path.join(config.storageDir, key);
  await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
  await fs.writeFile(full, buf, { mode: 0o600 });
  return { key, mime, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}

export async function readFile(key: string): Promise<Buffer> {
  if (!/^[a-z-]+\/[0-9a-f-]{36}$/.test(key)) throw badRequest('BAD_KEY', 'مفتاح غير صالح');
  return fs.readFile(path.join(config.storageDir, key));
}
