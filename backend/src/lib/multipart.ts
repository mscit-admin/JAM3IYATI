import type { FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { badRequest } from './errors.js';

export type UploadedFile = { field: string; filename: string; buffer: Buffer };

/** Reads a multipart body fully (fields + up to `maxFiles` files) with size limits. JSON bodies are passed through. */
export async function readBody(req: FastifyRequest, maxFiles = 3): Promise<{ fields: Record<string, any>; files: UploadedFile[] }> {
  if (!req.isMultipart()) return { fields: (req.body as any) ?? {}, files: [] };
  const fields: Record<string, any> = {};
  const files: UploadedFile[] = [];
  for await (const part of req.parts({ limits: { fileSize: config.maxUploadBytes, files: maxFiles, fields: 30, fieldSize: 10_000 } })) {
    if (part.type === 'file') {
      const buffer = await part.toBuffer();
      if ((part.file as any).truncated) throw badRequest('FILE_TOO_LARGE', 'حجم الملف أكبر من المسموح');
      if (buffer.length) files.push({ field: part.fieldname, filename: part.filename, buffer });
    } else {
      fields[part.fieldname] = part.value;
    }
  }
  return { fields, files };
}
