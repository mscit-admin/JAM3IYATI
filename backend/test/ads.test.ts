import { describe, it, expect, afterAll } from 'vitest';
import { getApp, createUser, Multipart, PNG, Client } from './helpers.js';
import { pool } from '../src/lib/db.js';
import { billableQuantityMilli, computePrice, addCalendarMonths, formatQty } from '../src/lib/adpricing.js';

afterAll(async () => { await (await getApp()).close(); await pool.end(); });
const T = (s: string) => new Date(s);

describe('[QA-17] advertising duration calculations', () => {
  it('hours and days, with round-up and prorate policies', () => {
    expect(formatQty(billableQuantityMilli(T('2026-03-01T10:00:00+02:00'), T('2026-03-01T13:00:00+02:00'), 'hour'))).toBe('3');
    expect(formatQty(billableQuantityMilli(T('2026-03-01T10:00:00+02:00'), T('2026-03-01T13:30:00+02:00'), 'hour', 'round_up'))).toBe('4');
    expect(formatQty(billableQuantityMilli(T('2026-03-01T10:00:00+02:00'), T('2026-03-01T13:30:00+02:00'), 'hour', 'prorate'))).toBe('3.5');
    expect(formatQty(billableQuantityMilli(T('2026-03-01T00:00:00+02:00'), T('2026-03-08T00:00:00+02:00'), 'day'))).toBe('7');
    expect(formatQty(billableQuantityMilli(T('2026-03-01T00:00:00+02:00'), T('2026-03-08T06:00:00+02:00'), 'day', 'prorate'))).toBe('7.25');
    expect(formatQty(billableQuantityMilli(T('2026-03-01T00:00:00+02:00'), T('2026-03-08T06:00:00+02:00'), 'day', 'round_up'))).toBe('8');
  });
  it('calendar-aware months & years (end-of-month clamping, leap years)', () => {
    expect(addCalendarMonths(T('2026-01-31T12:00:00+02:00'), 1).toISOString()).toBe(T('2026-02-28T12:00:00+02:00').toISOString());
    expect(addCalendarMonths(T('2028-01-31T12:00:00+02:00'), 1).toISOString()).toBe(T('2028-02-29T12:00:00+02:00').toISOString());
    expect(formatQty(billableQuantityMilli(T('2026-01-15T00:00:00+02:00'), T('2026-04-15T00:00:00+02:00'), 'month'))).toBe('3');
    // February has 28 days in 2026: 1 Feb → 15 Feb is exactly half of the next month-period.
    expect(formatQty(billableQuantityMilli(T('2026-02-01T00:00:00+02:00'), T('2026-02-15T00:00:00+02:00'), 'month', 'prorate'))).toBe('0.5');
    expect(formatQty(billableQuantityMilli(T('2026-01-01T00:00:00+02:00'), T('2026-02-01T00:00:01+02:00'), 'month', 'round_up'))).toBe('2');
    expect(formatQty(billableQuantityMilli(T('2026-01-01T00:00:00+02:00'), T('2027-01-01T00:00:00+02:00'), 'year'))).toBe('1');
    expect(formatQty(billableQuantityMilli(T('2026-01-01T00:00:00+02:00'), T('2027-07-02T12:00:00+02:00'), 'year', 'prorate'))).toBe('1.5');
    expect(formatQty(billableQuantityMilli(T('2028-02-29T00:00:00+02:00'), T('2029-02-28T00:00:00+02:00'), 'year'))).toBe('1');
  });
  it('rejects end ≤ start', () => {
    expect(() => billableQuantityMilli(T('2026-03-02T00:00:00Z'), T('2026-03-01T00:00:00Z'), 'day')).toThrow();
    expect(() => billableQuantityMilli(T('2026-03-02T00:00:00Z'), T('2026-03-02T00:00:00Z'), 'day')).toThrow();
  });
});

describe('[QA-18] advertising price calculations', () => {
  it('gross = qty × unit price; final = gross − discount + charges; exact decimals', () => {
    expect(computePrice({ unitPriceMinor: 50000n, qtyMilli: 7000n, discountMinor: 25000n, chargesMinor: 10000n })).toEqual({ grossMinor: 350000n, totalMinor: 335000n });
    expect(computePrice({ unitPriceMinor: 33333n, qtyMilli: 1500n, discountMinor: 0n, chargesMinor: 0n }).grossMinor).toBe(50000n); // 49999.5 → half-up
    expect(computePrice({ unitPriceMinor: 100n, qtyMilli: 333n, discountMinor: 0n, chargesMinor: 0n }).grossMinor).toBe(33n);
    expect(() => computePrice({ unitPriceMinor: 1000n, qtyMilli: 1000n, discountMinor: 2000n, chargesMinor: 0n })).toThrow();
  });
});

async function adWorld() {
  const sa = await createUser('مدير المنصة', { superAdmin: true });
  const adv = await sa.post('/api/admin/advertisers', { name: 'مصرف الوحدة', contactPerson: 'هالة', phone: '0913334455', email: 'ads@bank.ly' });
  await sa.put('/api/admin/ads/rate-cards', { placement: 'home_top', sizeCode: 'horizontal', pricingUnit: 'day', unitPrice: '50' });
  return { sa, advertiserId: adv.body.id as string };
}
async function createAd(sa: Client, advertiserId: string, extra: any = {}) {
  const now = Date.now();
  const r = await sa.post('/api/admin/ads', { advertiserId, title: 'حملة التمويل الشخصي', placement: 'home_top', sizeCode: 'horizontal',
    startsAt: new Date(now - 3600_000).toISOString(), endsAt: new Date(now - 3600_000 + 10 * 86400_000).toISOString(), pricingUnit: 'day',
    discount: '50', charges: '0', destinationUrl: 'https://bank.example.ly/loans', ...extra });
  expect(r.status).toBe(201);
  const b = await sa.post(`/api/admin/ads/${r.body.id}/banner`, new Multipart().file('file', 'banner.png', PNG, 'image/png'));
  expect(b.status).toBe(200);
  return r.body.id as string;
}

describe('Advertising contracts, invoices & collections', () => {
  it('quote validates the period and uses the rate card', async () => {
    const { sa } = await adWorld();
    const bad = await sa.post('/api/admin/ads/quote', { placement: 'home_top', sizeCode: 'horizontal', startsAt: '2026-05-02T10:00:00+02:00', endsAt: '2026-05-01T10:00:00+02:00', pricingUnit: 'day' });
    expect(bad.status).toBe(400);
    const q = await sa.post('/api/admin/ads/quote', { placement: 'home_top', sizeCode: 'horizontal', startsAt: '2026-05-01T10:00:00+02:00', endsAt: '2026-05-11T10:00:00+02:00', pricingUnit: 'day', discount: '25.5' });
    expect(q.body.quote).toEqual(expect.objectContaining({ billableQuantity: '10', unitPrice: '50.000', gross: '500.000', discount: '25.500', total: '474.500' }));
  });

  it('[QA-19][QA-20] invoice totals reconcile with the frozen contract; partial collections compute balances; over-collection blocked', async () => {
    const { sa, advertiserId } = await adWorld();
    const id = await createAd(sa, advertiserId);
    expect((await sa.post(`/api/admin/ads/${id}/invoices`, {})).status).toBe(409); // not approved yet
    expect((await sa.post(`/api/admin/ads/${id}/approve`)).status).toBe(200);
    expect((await sa.post(`/api/admin/ads/${id}/approve`)).status).toBe(409);
    // Rate card change after approval does not affect the contract.
    await sa.put('/api/admin/ads/rate-cards', { placement: 'home_top', sizeCode: 'horizontal', pricingUnit: 'day', unitPrice: '80' });
    // Financial edits after approval must go through an amendment.
    expect((await sa.patch(`/api/admin/ads/${id}`, { discount: '0' })).status).toBe(409);
    expect((await sa.patch(`/api/admin/ads/${id}`, { title: 'حملة التمويل الشخصي 2026' })).status).toBe(200);
    const inv = await sa.post(`/api/admin/ads/${id}/invoices`, { dueDate: '2099-01-01' });
    expect(inv.status).toBe(201);
    expect((await sa.post(`/api/admin/ads/${id}/invoices`, {})).status).toBe(409); // nothing left to invoice
    let i = (await sa.get(`/api/admin/invoices/${inv.body.id}`)).body.invoice;
    expect(i).toEqual(expect.objectContaining({ billableQuantity: '10', unitPrice: '50.000', gross: '500.000', discount: '50.000', total: '450.000', collected: '0.000', outstanding: '450.000', status: 'unpaid', width: 1200, height: 400 }));
    const col = (amount: string, key?: string) => sa.post(`/api/admin/invoices/${inv.body.id}/collections`, { amount, collectedOn: '2026-10-01', method: 'bank_transfer', reference: 'DEP-1', collectedBy: 'قسم المالية' }, key ? { 'idempotency-key': key } : {});
    expect((await col('100.250', 'c1')).status).toBe(201);
    expect((await col('100.250', 'c1')).status).toBe(200); // idempotent replay
    expect((await col('200')).status).toBe(201);
    i = (await sa.get(`/api/admin/invoices/${inv.body.id}`)).body.invoice;
    expect(i).toEqual(expect.objectContaining({ collected: '300.250', outstanding: '149.750', status: 'partially_paid' }));
    expect((await col('149.751')).status).toBe(409);
    expect((await col('149.750')).status).toBe(201);
    i = (await sa.get(`/api/admin/invoices/${inv.body.id}`)).body.invoice;
    expect(i).toEqual(expect.objectContaining({ collected: '450.000', outstanding: '0.000', status: 'fully_paid' }));
    expect((await col('1')).status).toBe(409);
    expect((await sa.post(`/api/admin/invoices/${inv.body.id}/void`, { reason: 'خطأ' })).status).toBe(409); // has collections
    // Amendment (extension by 5 days) → new contract version; supplementary invoice bills only the difference.
    const ad = (await sa.get(`/api/admin/ads/${id}`)).body.ad;
    const am = await sa.post(`/api/admin/ads/${id}/amend`, { endsAt: new Date(new Date(ad.endsAt).getTime() + 5 * 86400_000).toISOString(), reason: 'تمديد الحملة 5 أيام' });
    expect(am.body).toEqual(expect.objectContaining({ version: 2, total: '700.000', uninvoiced: '250.000' }));
    const inv2 = await sa.post(`/api/admin/ads/${id}/invoices`, {});
    expect((await sa.get(`/api/admin/invoices/${inv2.body.id}`)).body.invoice.total).toBe('250.000');
    const detail = await sa.get(`/api/admin/ads/${id}`);
    expect(detail.body.contracts.map((c: any) => c.total)).toEqual(['450.000', '700.000']);
    const sum = detail.body.invoices.reduce((s: number, x: any) => s + Math.round(Number(x.total) * 1000), 0);
    expect(sum).toBe(700000);
    // Contracts and collections are immutable at the DB level.
    await expect(pool.query(`UPDATE ad_contracts SET total_minor = 0 WHERE advertisement_id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(pool.query(`DELETE FROM ad_collections WHERE invoice_id = $1`, [inv.body.id])).rejects.toThrow(/append-only/);
    // Analytics roll-up.
    const an = await sa.get('/api/admin/ads/analytics');
    expect(Number(an.body.totalCollected)).toBeGreaterThanOrEqual(450);
  });

  it('[QA-21] expired advertisements stop displaying, even before the scheduler runs', async () => {
    const { sa, advertiserId } = await adWorld();
    const id = await createAd(sa, advertiserId);
    await sa.post(`/api/admin/ads/${id}/approve`);
    // Serving picks one random eligible ad per placement; isolate this ad from earlier tests' ads.
    await pool.query(`UPDATE advertisements SET publication_status = 'cancelled' WHERE id <> $1`, [id]);
    const viewer = await createUser('مشاهد');
    let served = await viewer.get('/api/ads/serve?placement=home_top');
    expect(served.body.ads.map((a: any) => a.id)).toContain(id);
    // Simulate the end time passing while status still says 'active'.
    await pool.query(`UPDATE advertisements SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 second' WHERE id = $1`, [id]);
    served = await viewer.get('/api/ads/serve?placement=home_top');
    expect(served.body.ads.map((a: any) => a.id)).not.toContain(id);
    expect((await viewer.post(`/api/ads/${id}/click`)).status).toBe(404);
    const { syncAdSchedules } = await import('../src/modules/ads.js');
    await syncAdSchedules();
    expect((await sa.get(`/api/admin/ads/${id}`)).body.ad.publicationStatus).toBe('expired');
    // Paused ads are not served either; impressions recorded only as aggregates.
    const id2 = await createAd(sa, advertiserId);
    await sa.post(`/api/admin/ads/${id2}/approve`);
    await sa.post(`/api/admin/ads/${id2}/status`, { action: 'pause' });
    served = await viewer.get('/api/ads/serve?placement=home_top');
    expect(served.body.ads.map((a: any) => a.id)).not.toContain(id2);
    const cols = (await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'ad_daily_stats'`)).rows.map((r) => r.column_name);
    expect(cols.sort()).toEqual(['advertisement_id', 'clicks', 'day', 'impressions']);
  });

  it('[QA-22] unauthorized users cannot change advertising financial records', async () => {
    const { sa, advertiserId } = await adWorld();
    const id = await createAd(sa, advertiserId);
    await sa.post(`/api/admin/ads/${id}/approve`);
    const inv = await sa.post(`/api/admin/ads/${id}/invoices`, {});
    const member = await createUser('عضو عادي');
    const attempts = [
      member.post('/api/admin/advertisers', { name: 'x' }), member.patch(`/api/admin/ads/${id}`, { title: 'x' }), member.post(`/api/admin/ads/${id}/approve`),
      member.post(`/api/admin/ads/${id}/amend`, { reason: 'xxxx', discount: '0' }), member.post(`/api/admin/ads/${id}/invoices`, {}),
      member.post(`/api/admin/invoices/${inv.body.id}/collections`, { amount: '1', collectedOn: '2026-10-01', method: 'cash', collectedBy: 'x' }),
      member.post(`/api/admin/invoices/${inv.body.id}/void`, { reason: 'xxxx' }), member.put('/api/admin/ads/rate-cards', { placement: 'home_top', sizeCode: 'horizontal', pricingUnit: 'day', unitPrice: '1' }),
      member.get('/api/admin/invoices'), member.get(`/api/admin/invoices/${inv.body.id}/pdf`), member.get('/api/admin/reports/ads/collections'),
    ];
    for (const r of await Promise.all(attempts)) expect(r.status).toBe(403);
    const anon = new Client({ id: '', phone: '', fullName: '' });
    expect((await anon.get('/api/admin/invoices')).status).toBe(401);
    expect((await anon.get('/api/ads/serve?placement=home_top')).status).toBe(401);
    // Every financial change by the super admin is audited.
    const actions = (await pool.query(`SELECT action FROM audit_logs WHERE entity_id IN ($1, $2)`, [id, inv.body.id])).rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['ad.create', 'ad.contract_approve', 'ad.invoice_issue']));
  });

  it('invoices default to 15-day terms and become overdue when unpaid past due', async () => {
    const { sa, advertiserId } = await adWorld();
    const id = await createAd(sa, advertiserId);
    await sa.post(`/api/admin/ads/${id}/approve`);
    const inv = await sa.post(`/api/admin/ads/${id}/invoices`, { invoiceDate: '2026-10-01' });
    let i = (await sa.get(`/api/admin/invoices/${inv.body.id}`)).body.invoice;
    expect(i.dueDate).toBe('2026-10-16');
    await pool.query(`UPDATE ad_invoices SET due_date = '2026-01-01' WHERE id = $1`, [inv.body.id]);
    const { syncAdSchedules } = await import('../src/modules/ads.js');
    await syncAdSchedules();
    i = (await sa.get(`/api/admin/invoices/${inv.body.id}`)).body.invoice;
    expect(i.status).toBe('overdue');
    await sa.post(`/api/admin/invoices/${inv.body.id}/collections`, { amount: '100', collectedOn: '2026-10-02', method: 'cash', collectedBy: 'المحاسب' });
    expect((await sa.get(`/api/admin/invoices/${inv.body.id}`)).body.invoice.status).toBe('overdue');
  });

  it('advertising funds are fully separate from association funds', async () => {
    const fk = (await pool.query(`SELECT conrelid::regclass::text AS t, confrelid::regclass::text AS r FROM pg_constraint WHERE contype = 'f'
      AND conrelid::regclass::text LIKE 'ad%'`)).rows;
    expect(fk.every((x) => !['associations', 'financial_ledger', 'contributions', 'rounds'].includes(x.r))).toBe(true);
  });
});
