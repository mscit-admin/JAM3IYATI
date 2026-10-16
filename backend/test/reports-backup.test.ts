import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import pg from 'pg';
import ExcelJS from 'exceljs';
import { getApp, activeAssociation, runFullDraw, payAndApprove, createUser, Multipart, PNG } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { toCsv } from '../src/modules/reports.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });

describe('Reports & exports', () => {
  it('association reports export to JSON, CSV, XLSX and Arabic PDF with permission checks', async () => {
    const w = await activeAssociation(3, { contribution: '1000' });
    await runFullDraw(w);
    await payAndApprove(w, w.members[0], 1, '1000');
    const base = `/api/associations/${w.associationId}/reports`;
    const list = await w.members[0].get(base);
    expect(list.body.reports.sort()).toEqual(['draws', 'member-history', 'swaps', 'votes']);
    expect((await w.admin.get(base)).body.reports).toHaveLength(12);
    const json = await w.admin.get(`${base}/settlement`);
    expect(json.body.rows).toHaveLength(3);
    const csv = await w.admin.get(`${base}/contributions?format=csv`);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.raw.toString('utf8').startsWith('﻿')).toBe(true);
    const xlsx = await w.admin.get(`${base}/summary?format=xlsx`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.raw as any);
    expect(wb.worksheets[0].views[0].rightToLeft).toBe(true);
    expect(wb.worksheets[0].getCell('A1').value).toBe('ملخص الجمعية');
    const pdf = await w.admin.get(`${base}/outstanding?format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.raw.subarray(0, 5).toString()).toBe('%PDF-');
    const pdfMember = await w.members[1].get(`${base}/draws?format=pdf`);
    expect(pdfMember.raw.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('CSV export neutralises spreadsheet formula injection', () => {
    const csv = toCsv({ title: 't', columns: [{ key: 'a', label: 'A' }], rows: [{ a: '=HYPERLINK("http://x")' }, { a: '-12.500' }] });
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain('-12.500');
  });

  it('advertising invoice renders as a printable Arabic PDF; ad reports export', async () => {
    const sa = await createUser('مدير', { superAdmin: true });
    const adv = await sa.post('/api/admin/advertisers', { name: 'شركة ليبيانا' });
    const now = Date.now();
    const ad = await sa.post('/api/admin/ads', { advertiserId: adv.body.id, title: 'عرض الصيف', placement: 'notifications', sizeCode: 'square', unitPrice: '800',
      startsAt: new Date(now).toISOString(), endsAt: new Date(now + 31 * 86400_000).toISOString(), pricingUnit: 'month' });
    await sa.post(`/api/admin/ads/${ad.body.id}/banner`, new Multipart().file('f', 'b.png', PNG, 'image/png'));
    await sa.post(`/api/admin/ads/${ad.body.id}/approve`);
    const inv = await sa.post(`/api/admin/ads/${ad.body.id}/invoices`, {});
    const pdf = await sa.get(`/api/admin/invoices/${inv.body.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.raw.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.raw.length).toBeGreaterThan(5000);
    for (const key of ['advertisers', 'campaigns', 'active', 'expired', 'invoices', 'collections', 'outstanding', 'by-method', 'monthly', 'annual']) {
      expect((await sa.get(`/api/admin/reports/ads/${key}`)).status, key).toBe(200);
    }
    expect((await sa.get(`/api/admin/reports/ads/invoices?format=xlsx`)).status).toBe(200);
  });
});

describe('[QA-24] database backup and restore', () => {
  it('backup.sh + restore.sh round-trip preserves data and integrity constraints', async () => {
    const w = await activeAssociation(2);
    await runFullDraw(w);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'j3-backup-'));
    const scripts = path.resolve(__dirname, '../../deploy/scripts');
    const env = { ...process.env, DATABASE_URL: process.env.DATABASE_URL!, BACKUP_DIR: dir, BACKUP_PASSPHRASE: 'test-backup-passphrase', STORAGE_DIR: process.env.STORAGE_DIR! };
    const stamp = execFileSync(path.join(scripts, 'backup.sh'), { env }).toString().trim().split('\n').pop()!;
    expect(fs.readdirSync(dir).some((f) => f.endsWith('.dump.enc'))).toBe(true);
    const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    await admin.query('DROP DATABASE IF EXISTS jam3iyati_restore_test');
    await admin.query('CREATE DATABASE jam3iyati_restore_test');
    await admin.end();
    const target = process.env.DATABASE_URL!.replace(/\/[^/]+$/, '/jam3iyati_restore_test');
    execFileSync(path.join(scripts, 'restore.sh'), { env: { ...env, TARGET_DATABASE_URL: target, STAMP: stamp, STORAGE_DIR: path.join(dir, 'restored-files') } });
    const r = new pg.Client({ connectionString: target });
    await r.connect();
    try {
      for (const t of ['users', 'associations', 'contributions', 'draw_results', 'financial_ledger', 'audit_logs']) {
        const a = (await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
        const b = (await r.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
        expect(b, t).toBe(a);
      }
      // Append-only triggers survive the restore.
      await expect(r.query(`DELETE FROM draw_results`)).rejects.toThrow(/append-only/);
    } finally {
      await r.end();
    }
  });
});
