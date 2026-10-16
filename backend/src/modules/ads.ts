import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, one, many, tx, type Db } from '../lib/db.js';
import { parse, requireUser, requireSuperAdmin, uuid, money, isoDate, sendFile } from '../lib/http.js';
import { parseMoney, formatMoney } from '../lib/money.js';
import { readBody } from '../lib/multipart.js';
import { saveFile, readFile } from '../lib/storage.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { billableQuantityMilli, computePrice, durationBreakdown, formatQty, type PricingUnit, type PartialPolicy } from '../lib/adpricing.js';
import { todayTripoli, addDaysDate } from '../lib/time.js';

export const INVOICE_DEFAULT_TERMS_DAYS = 15;

const UNITS = ['hour', 'day', 'month', 'year'] as const;
const datetime = z.string().datetime({ offset: true });

function quote(input: { startsAt: string; endsAt: string; pricingUnit: PricingUnit; partialPolicy: PartialPolicy; unitPriceMinor: bigint; discountMinor: bigint; chargesMinor: bigint }) {
  const start = new Date(input.startsAt), end = new Date(input.endsAt);
  if (!(end.getTime() > start.getTime())) throw badRequest('END_BEFORE_START', 'يجب أن يكون تاريخ ووقت النهاية بعد تاريخ ووقت البداية');
  let qty: bigint;
  try { qty = billableQuantityMilli(start, end, input.pricingUnit, input.partialPolicy); } catch { throw badRequest('INVALID_PERIOD', 'فترة الإعلان غير صالحة'); }
  let price;
  try { price = computePrice({ unitPriceMinor: input.unitPriceMinor, qtyMilli: qty, discountMinor: input.discountMinor, chargesMinor: input.chargesMinor }); }
  catch { throw badRequest('DISCOUNT_TOO_LARGE', 'الخصم أكبر من قيمة الإعلان'); }
  return { qtyMilli: qty, ...price, duration: durationBreakdown(start, end) };
}

function quoteDto(q: ReturnType<typeof quote>, unitPriceMinor: bigint, discountMinor: bigint, chargesMinor: bigint) {
  return { billableQuantity: formatQty(q.qtyMilli), unitPrice: formatMoney(unitPriceMinor), gross: formatMoney(q.grossMinor), discount: formatMoney(discountMinor),
    charges: formatMoney(chargesMinor), total: formatMoney(q.totalMinor), duration: q.duration };
}

async function resolveUnitPrice(db: Db, placement: string, size: string, unit: string, explicit?: string) {
  if (explicit !== undefined) return parseMoney(explicit);
  const rc = await one(db, `SELECT unit_price_minor FROM ad_rate_cards WHERE placement_code = $1 AND size_code = $2 AND pricing_unit = $3 AND is_active`, [placement, size, unit]);
  if (!rc) throw badRequest('NO_RATE', 'لا يوجد سعر معتمد لهذا الموضع والمقاس ووحدة التسعير. أدخل سعر الوحدة يدوياً');
  return BigInt(rc.unit_price_minor);
}

function adDto(a: any) {
  return { id: a.id, advertiser: { id: a.advertiser_id, name: a.advertiser_name }, title: a.title, description: a.description, hasBanner: !!a.banner_key,
    destinationUrl: a.destination_url, placement: a.placement_code, sizeCode: a.size_code, width: a.width, height: a.height, startsAt: a.starts_at, endsAt: a.ends_at,
    pricingUnit: a.pricing_unit, partialPolicy: a.partial_policy, unitPrice: formatMoney(a.unit_price_minor), billableQuantity: formatQty(BigInt(a.billable_qty_milli)),
    gross: formatMoney(a.gross_minor), discount: formatMoney(a.discount_minor), charges: formatMoney(a.charges_minor), total: formatMoney(a.total_minor),
    publicationStatus: a.publication_status, contractApproved: !!a.contract_approved_at, contractApprovedAt: a.contract_approved_at, notes: a.notes,
    invoiced: a.invoiced !== undefined ? formatMoney(a.invoiced) : undefined, collected: a.collected !== undefined ? formatMoney(a.collected) : undefined,
    collectionStatus: a.collection_status, createdAt: a.created_at };
}
const AD_SELECT = `SELECT ad.*, adv.name AS advertiser_name,
  COALESCE((SELECT SUM(total_minor) FROM ad_invoices i WHERE i.advertisement_id = ad.id AND i.status <> 'void'),0)::text AS invoiced,
  COALESCE((SELECT SUM(collected_minor) FROM ad_invoices i WHERE i.advertisement_id = ad.id AND i.status <> 'void'),0)::text AS collected,
  CASE WHEN ad.total_minor = 0 THEN 'fully_paid'
       WHEN COALESCE((SELECT SUM(collected_minor) FROM ad_invoices i WHERE i.advertisement_id = ad.id AND i.status <> 'void'),0) >= ad.total_minor THEN 'fully_paid'
       WHEN EXISTS (SELECT 1 FROM ad_invoices i WHERE i.advertisement_id = ad.id AND i.status = 'overdue') THEN 'overdue'
       WHEN COALESCE((SELECT SUM(collected_minor) FROM ad_invoices i WHERE i.advertisement_id = ad.id AND i.status <> 'void'),0) > 0 THEN 'partially_paid'
       ELSE 'unpaid' END AS collection_status
  FROM advertisements ad JOIN advertisers adv ON adv.id = ad.advertiser_id`;

export function invoiceDto(i: any) {
  return { id: i.id, invoiceNo: i.invoice_no, advertiser: { id: i.advertiser_id, name: i.advertiser_name, phone: i.advertiser_phone, address: i.advertiser_address, contactPerson: i.advertiser_contact },
    campaign: { id: i.advertisement_id, title: i.ad_title }, invoiceDate: i.invoice_date, dueDate: i.due_date, periodFrom: i.period_from, periodTo: i.period_to,
    width: i.width, height: i.height, pricingUnit: i.pricing_unit, billableQuantity: formatQty(BigInt(i.billable_qty_milli)), unitPrice: formatMoney(i.unit_price_minor),
    gross: formatMoney(i.gross_minor), discount: formatMoney(i.discount_minor), charges: formatMoney(i.charges_minor), total: formatMoney(i.total_minor),
    collected: formatMoney(i.collected_minor), outstanding: formatMoney(BigInt(i.total_minor) - BigInt(i.collected_minor)), status: i.status, notes: i.notes, createdAt: i.created_at };
}
export const INVOICE_SELECT = `SELECT i.*, adv.name AS advertiser_name, adv.phone AS advertiser_phone, adv.address AS advertiser_address, adv.contact_person AS advertiser_contact, ad.title AS ad_title
  FROM ad_invoices i JOIN advertisers adv ON adv.id = i.advertiser_id JOIN advertisements ad ON ad.id = i.advertisement_id`;

/** Time-based publication state. Serving also checks time directly so an expired ad never displays even if this job lags. */
export async function syncAdSchedules(db: Db = pool) {
  const act = await db.query(`UPDATE advertisements SET publication_status = 'active', updated_at = now()
    WHERE publication_status = 'scheduled' AND contract_approved_at IS NOT NULL AND starts_at <= now() AND ends_at > now() RETURNING id`);
  const exp = await db.query(`UPDATE advertisements SET publication_status = 'expired', updated_at = now()
    WHERE publication_status IN ('scheduled','active','paused') AND ends_at <= now() RETURNING id`);
  const od = await db.query(`UPDATE ad_invoices SET status = 'overdue' WHERE status IN ('unpaid','partially_paid') AND due_date < $1::date RETURNING id`, [todayTripoli()]);
  return { activated: act.rowCount ?? 0, expired: exp.rowCount ?? 0, overdue: od.rowCount ?? 0 };
}

function invoiceStatus(total: bigint, collected: bigint, dueDate: string) {
  if (collected >= total) return 'fully_paid';
  if (dueDate < todayTripoli()) return 'overdue';
  return collected > 0n ? 'partially_paid' : 'unpaid';
}

export default async function adRoutes(app: FastifyInstance) {
  // ───── Advertisers ─────
  const advertiserSchema = z.object({
    name: z.string().trim().min(2).max(160), contactPerson: z.string().trim().max(120).optional().nullable(),
    phone: z.string().trim().max(20).optional().nullable(), email: z.string().trim().email().optional().nullable().or(z.literal('').transform(() => null)),
    address: z.string().trim().max(300).optional().nullable(), notes: z.string().trim().max(2000).optional().nullable(), status: z.enum(['active', 'inactive']).optional(),
  });

  app.get('/admin/advertisers', async (req) => {
    requireSuperAdmin(req);
    const rows = await many(pool, `SELECT adv.*,
      (SELECT count(*)::int FROM advertisements a WHERE a.advertiser_id = adv.id) AS ads_count,
      COALESCE((SELECT SUM(total_minor) FROM ad_invoices i WHERE i.advertiser_id = adv.id AND i.status <> 'void'),0)::text AS invoiced,
      COALESCE((SELECT SUM(collected_minor) FROM ad_invoices i WHERE i.advertiser_id = adv.id AND i.status <> 'void'),0)::text AS collected
      FROM advertisers adv ORDER BY adv.name`);
    return { advertisers: rows.map((r) => ({ id: r.id, name: r.name, contactPerson: r.contact_person, phone: r.phone, email: r.email, address: r.address, notes: r.notes,
      status: r.status, hasLogo: !!r.logo_key, adsCount: r.ads_count, invoiced: formatMoney(r.invoiced), collected: formatMoney(r.collected),
      outstanding: formatMoney(BigInt(r.invoiced) - BigInt(r.collected)) })) };
  });

  app.post('/admin/advertisers', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const d = parse(advertiserSchema, req.body);
    const r = await one(pool, `INSERT INTO advertisers(name, contact_person, phone, email, address, notes, status) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,'active')) RETURNING id`,
      [d.name, d.contactPerson ?? null, d.phone ?? null, d.email ?? null, d.address ?? null, d.notes ?? null, d.status ?? null]);
    await audit(pool, { actor: u.id, action: 'advertiser.create', entityType: 'advertiser', entityId: r.id, data: d, ip: req.ip });
    return reply.code(201).send({ id: r.id });
  });

  app.get('/admin/advertisers/:id', async (req) => {
    requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const r = await one(pool, `SELECT * FROM advertisers WHERE id = $1`, [id]);
    if (!r) throw notFound();
    const ads = await many(pool, `${AD_SELECT} WHERE ad.advertiser_id = $1 ORDER BY ad.starts_at DESC`, [id]);
    const invoices = await many(pool, `${INVOICE_SELECT} WHERE i.advertiser_id = $1 ORDER BY i.invoice_date DESC`, [id]);
    const collections = await many(pool, `SELECT c.*, i.invoice_no FROM ad_collections c JOIN ad_invoices i ON i.id = c.invoice_id WHERE i.advertiser_id = $1 ORDER BY c.collected_on DESC`, [id]);
    return { advertiser: { id: r.id, name: r.name, contactPerson: r.contact_person, phone: r.phone, email: r.email, address: r.address, notes: r.notes, status: r.status, hasLogo: !!r.logo_key },
      ads: ads.map(adDto), invoices: invoices.map(invoiceDto),
      collections: collections.map((c) => ({ id: c.id, invoiceNo: c.invoice_no, amount: formatMoney(c.amount_minor), collectedOn: c.collected_on, method: c.method, reference: c.reference, collectedBy: c.collected_by })) };
  });

  app.patch('/admin/advertisers/:id', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(advertiserSchema.partial(), req.body);
    const before = await one(pool, `SELECT * FROM advertisers WHERE id = $1`, [id]);
    if (!before) throw notFound();
    const m = { ...{ name: before.name, contactPerson: before.contact_person, phone: before.phone, email: before.email, address: before.address, notes: before.notes, status: before.status }, ...d };
    await pool.query(`UPDATE advertisers SET name=$2, contact_person=$3, phone=$4, email=$5, address=$6, notes=$7, status=$8, updated_at=now() WHERE id=$1`,
      [id, m.name, m.contactPerson, m.phone, m.email, m.address, m.notes, m.status]);
    await audit(pool, { actor: u.id, action: 'advertiser.update', entityType: 'advertiser', entityId: id, data: d, ip: req.ip });
    return { ok: true };
  });

  app.post('/admin/advertisers/:id/logo', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const { files } = await readBody(req, 1);
    if (!files[0]) throw badRequest('FILE_REQUIRED', 'يرجى اختيار صورة الشعار');
    const f = await saveFile(files[0].buffer, { folder: 'ad-logos' });
    const r = await pool.query(`UPDATE advertisers SET logo_key = $2, logo_mime = $3, updated_at = now() WHERE id = $1`, [id, f.key, f.mime]);
    if (!r.rowCount) throw notFound();
    await audit(pool, { actor: u.id, action: 'advertiser.logo', entityType: 'advertiser', entityId: id, ip: req.ip });
    return { ok: true };
  });

  app.get('/admin/advertisers/:id/logo', async (req, reply) => {
    requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const r = await one(pool, `SELECT logo_key, logo_mime FROM advertisers WHERE id = $1`, [id]);
    if (!r?.logo_key) throw notFound();
    return sendFile(reply, await readFile(r.logo_key), r.logo_mime, 'logo');
  });

  // ───── Sizes, placements, rate cards ─────
  app.get('/admin/ads/config', async (req) => {
    requireSuperAdmin(req);
    const sizes = await many(pool, `SELECT * FROM ad_banner_sizes ORDER BY width * height DESC`);
    const placements = await many(pool, `SELECT * FROM ad_placements ORDER BY code`);
    const rates = await many(pool, `SELECT * FROM ad_rate_cards ORDER BY placement_code, size_code, pricing_unit`);
    return { sizes: sizes.map((s) => ({ code: s.code, labelAr: s.label_ar, width: s.width, height: s.height, isActive: s.is_active })),
      placements: placements.map((p) => ({ code: p.code, labelAr: p.label_ar, description: p.description, isActive: p.is_active })),
      rateCards: rates.map((r) => ({ id: r.id, placement: r.placement_code, sizeCode: r.size_code, pricingUnit: r.pricing_unit, unitPrice: formatMoney(r.unit_price_minor), isActive: r.is_active })) };
  });

  app.put('/admin/ads/sizes/:code', async (req) => {
    const u = requireSuperAdmin(req);
    const { code } = parse(z.object({ code: z.string().regex(/^[a-z0-9_]{2,30}$/) }), req.params);
    const d = parse(z.object({ labelAr: z.string().trim().min(2).max(60), width: z.number().int().min(50).max(4000), height: z.number().int().min(50).max(4000), isActive: z.boolean().default(true) }), req.body);
    await pool.query(`INSERT INTO ad_banner_sizes(code,label_ar,width,height,is_active) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (code) DO UPDATE SET label_ar = EXCLUDED.label_ar, width = EXCLUDED.width, height = EXCLUDED.height, is_active = EXCLUDED.is_active`, [code, d.labelAr, d.width, d.height, d.isActive]);
    await audit(pool, { actor: u.id, action: 'ads.size_upsert', entityType: 'ad_banner_size', entityId: code, data: d, ip: req.ip });
    return { ok: true };
  });

  app.put('/admin/ads/rate-cards', async (req) => {
    const u = requireSuperAdmin(req);
    const d = parse(z.object({ placement: z.string(), sizeCode: z.string(), pricingUnit: z.enum(UNITS), unitPrice: money, isActive: z.boolean().default(true) }), req.body);
    const before = await one(pool, `SELECT unit_price_minor FROM ad_rate_cards WHERE placement_code = $1 AND size_code = $2 AND pricing_unit = $3`, [d.placement, d.sizeCode, d.pricingUnit]);
    try {
      await pool.query(`INSERT INTO ad_rate_cards(placement_code,size_code,pricing_unit,unit_price_minor,is_active) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (placement_code,size_code,pricing_unit) DO UPDATE SET unit_price_minor = EXCLUDED.unit_price_minor, is_active = EXCLUDED.is_active, updated_at = now()`,
        [d.placement, d.sizeCode, d.pricingUnit, parseMoney(d.unitPrice).toString(), d.isActive]);
    } catch (e: any) { if (e.code === '23503') throw badRequest('INVALID_REF', 'الموضع أو المقاس غير موجود'); throw e; }
    // Rate card changes never affect approved contracts (their rates are frozen in ad_contracts).
    await audit(pool, { actor: u.id, action: 'ads.rate_card_upsert', entityType: 'ad_rate_card', entityId: `${d.placement}/${d.sizeCode}/${d.pricingUnit}`,
      data: { ...d, previous: before ? formatMoney(before.unit_price_minor) : null }, ip: req.ip });
    return { ok: true };
  });

  // ───── Quotes & advertisements ─────
  const adSchema = z.object({
    advertiserId: uuid, title: z.string().trim().min(2).max(200), description: z.string().trim().max(2000).optional().nullable(),
    destinationUrl: z.string().trim().url().regex(/^https:\/\//, 'يجب أن يبدأ الرابط بـ https://').optional().nullable().or(z.literal('').transform(() => null)),
    placement: z.string(), sizeCode: z.string(), width: z.number().int().min(50).max(4000).optional(), height: z.number().int().min(50).max(4000).optional(),
    startsAt: datetime, endsAt: datetime, pricingUnit: z.enum(UNITS), partialPolicy: z.enum(['round_up', 'prorate']),
    unitPrice: money.optional(), discount: money, charges: money, notes: z.string().trim().max(2000).optional().nullable(),
  });
  // Defaults apply on creation/quote only — never on PATCH, where absent means "unchanged".
  const withDefaults = <T extends z.ZodRawShape>(o: z.ZodObject<T>) => o.extend({
    partialPolicy: z.enum(['round_up', 'prorate']).default('round_up'), discount: money.default('0'), charges: money.default('0'),
  });

  app.post('/admin/ads/quote', async (req) => {
    requireSuperAdmin(req);
    const d = parse(withDefaults(adSchema.pick({ placement: true, sizeCode: true, startsAt: true, endsAt: true, pricingUnit: true, unitPrice: true })), req.body);
    const unit = await resolveUnitPrice(pool, d.placement, d.sizeCode, d.pricingUnit, d.unitPrice);
    const disc = parseMoney(d.discount), ch = parseMoney(d.charges);
    return { quote: quoteDto(quote({ ...d, unitPriceMinor: unit, discountMinor: disc, chargesMinor: ch }), unit, disc, ch) };
  });

  app.get('/admin/ads', async (req) => {
    requireSuperAdmin(req);
    await syncAdSchedules();
    const q = parse(z.object({ status: z.string().optional(), advertiserId: uuid.optional() }), req.query);
    const rows = await many(pool, `${AD_SELECT} WHERE ($1::text IS NULL OR ad.publication_status = $1) AND ($2::uuid IS NULL OR ad.advertiser_id = $2) ORDER BY ad.starts_at DESC LIMIT 500`,
      [q.status ?? null, q.advertiserId ?? null]);
    return { ads: rows.map(adDto) };
  });

  app.get('/admin/ads/:id', async (req) => {
    requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const a = await one(pool, `${AD_SELECT} WHERE ad.id = $1`, [id]);
    if (!a) throw notFound();
    const contracts = await many(pool, `SELECT * FROM ad_contracts WHERE advertisement_id = $1 ORDER BY version`, [id]);
    const invoices = await many(pool, `${INVOICE_SELECT} WHERE i.advertisement_id = $1 ORDER BY i.created_at`, [id]);
    const stats = await one(pool, `SELECT COALESCE(SUM(impressions),0)::text AS impressions, COALESCE(SUM(clicks),0)::text AS clicks FROM ad_daily_stats WHERE advertisement_id = $1`, [id]);
    return { ad: adDto(a), contracts: contracts.map((c) => ({ version: c.version, startsAt: c.starts_at, endsAt: c.ends_at, pricingUnit: c.pricing_unit, unitPrice: formatMoney(c.unit_price_minor),
      billableQuantity: formatQty(BigInt(c.billable_qty_milli)), gross: formatMoney(c.gross_minor), discount: formatMoney(c.discount_minor), charges: formatMoney(c.charges_minor),
      total: formatMoney(c.total_minor), reason: c.reason, approvedAt: c.approved_at })), invoices: invoices.map(invoiceDto),
      stats: { impressions: Number(stats.impressions), clicks: Number(stats.clicks) } };
  });

  app.post('/admin/ads', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const d = parse(withDefaults(adSchema), req.body);
    const id = await tx(async (c) => {
      const adv = await one(c, `SELECT status FROM advertisers WHERE id = $1`, [d.advertiserId]);
      if (!adv) throw badRequest('INVALID_ADVERTISER', 'المعلن غير موجود');
      const size = await one(c, `SELECT * FROM ad_banner_sizes WHERE code = $1`, [d.sizeCode]);
      if (d.sizeCode !== 'custom' && !size) throw badRequest('INVALID_SIZE', 'المقاس غير موجود');
      const width = d.sizeCode === 'custom' ? d.width : size.width, height = d.sizeCode === 'custom' ? d.height : size.height;
      if (!width || !height) throw badRequest('SIZE_REQUIRED', 'يرجى إدخال العرض والارتفاع للمقاس المخصص');
      const unit = await resolveUnitPrice(c, d.placement, d.sizeCode, d.pricingUnit, d.unitPrice);
      const disc = parseMoney(d.discount), ch = parseMoney(d.charges);
      const q = quote({ ...d, unitPriceMinor: unit, discountMinor: disc, chargesMinor: ch });
      const r = await one(c, `INSERT INTO advertisements(advertiser_id, title, description, destination_url, placement_code, size_code, width, height, starts_at, ends_at,
          pricing_unit, partial_policy, unit_price_minor, billable_qty_milli, gross_minor, discount_minor, charges_minor, total_minor, notes, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
        [d.advertiserId, d.title, d.description ?? null, d.destinationUrl ?? null, d.placement, d.sizeCode, width, height, d.startsAt, d.endsAt, d.pricingUnit, d.partialPolicy,
          unit.toString(), q.qtyMilli.toString(), q.grossMinor.toString(), disc.toString(), ch.toString(), q.totalMinor.toString(), d.notes ?? null, u.id]);
      await audit(c, { actor: u.id, action: 'ad.create', entityType: 'advertisement', entityId: r.id, data: { ...d, total: formatMoney(q.totalMinor) }, ip: req.ip });
      return r.id;
    });
    return reply.code(201).send({ id });
  });

  app.patch('/admin/ads/:id', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(adSchema.partial(), req.body);
    await tx(async (c) => {
      const a = await one(c, `SELECT * FROM advertisements WHERE id = $1 FOR UPDATE`, [id]);
      if (!a) throw notFound();
      const commercial = ['startsAt', 'endsAt', 'pricingUnit', 'partialPolicy', 'unitPrice', 'discount', 'charges', 'placement', 'sizeCode', 'width', 'height', 'advertiserId'] as const;
      if (a.contract_approved_at && commercial.some((k) => d[k] !== undefined)) throw conflict('CONTRACT_APPROVED', 'العقد معتمد. استخدم "تعديل العقد" لتغيير الشروط المالية أو المدة');
      const m = {
        advertiserId: d.advertiserId ?? a.advertiser_id, title: d.title ?? a.title, description: d.description !== undefined ? d.description : a.description,
        destinationUrl: d.destinationUrl !== undefined ? d.destinationUrl : a.destination_url, placement: d.placement ?? a.placement_code, sizeCode: d.sizeCode ?? a.size_code,
        width: d.width ?? a.width, height: d.height ?? a.height, startsAt: d.startsAt ?? new Date(a.starts_at).toISOString(), endsAt: d.endsAt ?? new Date(a.ends_at).toISOString(),
        pricingUnit: (d.pricingUnit ?? a.pricing_unit) as PricingUnit, partialPolicy: (d.partialPolicy ?? a.partial_policy) as PartialPolicy,
        unit: d.unitPrice !== undefined ? parseMoney(d.unitPrice) : BigInt(a.unit_price_minor), disc: d.discount !== undefined ? parseMoney(d.discount) : BigInt(a.discount_minor),
        ch: d.charges !== undefined ? parseMoney(d.charges) : BigInt(a.charges_minor), notes: d.notes !== undefined ? d.notes : a.notes,
      };
      if (d.sizeCode && d.sizeCode !== 'custom') {
        const s = await one(c, `SELECT * FROM ad_banner_sizes WHERE code = $1`, [d.sizeCode]);
        if (!s) throw badRequest('INVALID_SIZE', 'المقاس غير موجود');
        m.width = s.width; m.height = s.height;
      }
      const q = quote({ ...m, unitPriceMinor: m.unit, discountMinor: m.disc, chargesMinor: m.ch });
      await c.query(`UPDATE advertisements SET advertiser_id=$2, title=$3, description=$4, destination_url=$5, placement_code=$6, size_code=$7, width=$8, height=$9, starts_at=$10, ends_at=$11,
        pricing_unit=$12, partial_policy=$13, unit_price_minor=$14, billable_qty_milli=$15, gross_minor=$16, discount_minor=$17, charges_minor=$18, total_minor=$19, notes=$20, updated_at=now() WHERE id=$1`,
        [id, m.advertiserId, m.title, m.description, m.destinationUrl, m.placement, m.sizeCode, m.width, m.height, m.startsAt, m.endsAt, m.pricingUnit, m.partialPolicy,
          m.unit.toString(), q.qtyMilli.toString(), q.grossMinor.toString(), m.disc.toString(), m.ch.toString(), q.totalMinor.toString(), m.notes]);
      await audit(c, { actor: u.id, action: 'ad.update', entityType: 'advertisement', entityId: id, data: d, ip: req.ip });
    });
    return { ok: true };
  });

  app.post('/admin/ads/:id/banner', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const { files } = await readBody(req, 1);
    if (!files[0]) throw badRequest('FILE_REQUIRED', 'يرجى اختيار صورة البانر');
    const f = await saveFile(files[0].buffer, { folder: 'ad-banners' });
    if (f.mime === 'image/heic') throw badRequest('UNSUPPORTED_FILE', 'صيغة HEIC غير مدعومة للبانرات. استخدم JPG أو PNG أو WEBP');
    const r = await pool.query(`UPDATE advertisements SET banner_key = $2, banner_mime = $3, updated_at = now() WHERE id = $1`, [id, f.key, f.mime]);
    if (!r.rowCount) throw notFound();
    await audit(pool, { actor: u.id, action: 'ad.banner', entityType: 'advertisement', entityId: id, data: { sha256: f.sha256 }, ip: req.ip });
    return { ok: true };
  });

  // Approves the contract: freezes the commercial terms as version 1.
  app.post('/admin/ads/:id/approve', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    await tx(async (c) => {
      const a = await one(c, `SELECT * FROM advertisements WHERE id = $1 FOR UPDATE`, [id]);
      if (!a) throw notFound();
      if (a.contract_approved_at) throw conflict('ALREADY_APPROVED', 'العقد معتمد مسبقاً');
      if (a.publication_status !== 'draft') throw conflict('INVALID_STATUS', 'لا يمكن اعتماد إعلان في هذه الحالة');
      if (!a.banner_key) throw conflict('BANNER_REQUIRED', 'يرجى رفع صورة البانر قبل الاعتماد');
      if (new Date(a.ends_at) <= new Date()) throw conflict('PERIOD_ENDED', 'انتهت فترة الإعلان');
      await c.query(`INSERT INTO ad_contracts(advertisement_id, version, starts_at, ends_at, pricing_unit, unit_price_minor, billable_qty_milli, gross_minor, discount_minor, charges_minor, total_minor, reason, approved_by)
        VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'العقد الأصلي',$11)`, [id, a.starts_at, a.ends_at, a.pricing_unit, a.unit_price_minor, a.billable_qty_milli, a.gross_minor, a.discount_minor, a.charges_minor, a.total_minor, u.id]);
      const status = new Date(a.starts_at) <= new Date() ? 'active' : 'scheduled';
      await c.query(`UPDATE advertisements SET contract_approved_at = now(), contract_approved_by = $2, publication_status = $3, updated_at = now() WHERE id = $1`, [id, u.id, status]);
      await audit(c, { actor: u.id, action: 'ad.contract_approve', entityType: 'advertisement', entityId: id, data: { total: formatMoney(a.total_minor) }, ip: req.ip });
    });
    return { ok: true };
  });

  // Auditable amendment (extension, rate change, discount) → new frozen contract version.
  app.post('/admin/ads/:id/amend', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ startsAt: datetime.optional(), endsAt: datetime.optional(), unitPrice: money.optional(), discount: money.optional(), charges: money.optional(),
      partialPolicy: z.enum(['round_up', 'prorate']).optional(), reason: z.string().trim().min(3).max(500) }), req.body);
    const res = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM advertisements WHERE id = $1 FOR UPDATE`, [id]);
      if (!a) throw notFound();
      if (!a.contract_approved_at) throw conflict('NOT_APPROVED', 'العقد غير معتمد بعد. عدّل الإعلان مباشرة');
      if (a.publication_status === 'cancelled') throw conflict('CANCELLED', 'الإعلان ملغى');
      const last = await one(c, `SELECT * FROM ad_contracts WHERE advertisement_id = $1 ORDER BY version DESC LIMIT 1`, [id]);
      const m = { startsAt: d.startsAt ?? new Date(a.starts_at).toISOString(), endsAt: d.endsAt ?? new Date(a.ends_at).toISOString(), pricingUnit: a.pricing_unit as PricingUnit,
        partialPolicy: (d.partialPolicy ?? a.partial_policy) as PartialPolicy, unit: d.unitPrice !== undefined ? parseMoney(d.unitPrice) : BigInt(a.unit_price_minor),
        disc: d.discount !== undefined ? parseMoney(d.discount) : BigInt(a.discount_minor), ch: d.charges !== undefined ? parseMoney(d.charges) : BigInt(a.charges_minor) };
      const q = quote({ ...m, unitPriceMinor: m.unit, discountMinor: m.disc, chargesMinor: m.ch });
      const invoiced = await one(c, `SELECT COALESCE(SUM(total_minor),0)::text AS t, COALESCE(SUM(collected_minor),0)::text AS col FROM ad_invoices WHERE advertisement_id = $1 AND status <> 'void'`, [id]);
      if (BigInt(invoiced.col) > q.totalMinor) throw conflict('BELOW_COLLECTED', 'القيمة الجديدة أقل من المبالغ المحصلة. يلزم إجراء تسوية معتمدة');
      await c.query(`INSERT INTO ad_contracts(advertisement_id, version, starts_at, ends_at, pricing_unit, unit_price_minor, billable_qty_milli, gross_minor, discount_minor, charges_minor, total_minor, reason, approved_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, last.version + 1, m.startsAt, m.endsAt, m.pricingUnit, m.unit.toString(), q.qtyMilli.toString(), q.grossMinor.toString(),
        m.disc.toString(), m.ch.toString(), q.totalMinor.toString(), d.reason, u.id]);
      const now = new Date();
      let status = a.publication_status;
      if (['scheduled', 'active', 'expired'].includes(status)) status = new Date(m.endsAt) <= now ? 'expired' : new Date(m.startsAt) <= now ? 'active' : 'scheduled';
      await c.query(`UPDATE advertisements SET starts_at=$2, ends_at=$3, partial_policy=$4, unit_price_minor=$5, billable_qty_milli=$6, gross_minor=$7, discount_minor=$8, charges_minor=$9, total_minor=$10,
        publication_status=$11, updated_at=now() WHERE id=$1`, [id, m.startsAt, m.endsAt, m.partialPolicy, m.unit.toString(), q.qtyMilli.toString(), q.grossMinor.toString(), m.disc.toString(), m.ch.toString(), q.totalMinor.toString(), status]);
      await audit(c, { actor: u.id, action: 'ad.contract_amend', entityType: 'advertisement', entityId: id,
        data: { version: last.version + 1, previousTotal: formatMoney(last.total_minor), newTotal: formatMoney(q.totalMinor), ...d }, ip: req.ip });
      return { version: last.version + 1, total: formatMoney(q.totalMinor), uninvoiced: formatMoney(q.totalMinor - BigInt(invoiced.t)) };
    });
    return { ok: true, ...res };
  });

  app.post('/admin/ads/:id/status', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ action: z.enum(['pause', 'resume', 'cancel']), reason: z.string().trim().max(500).optional() }), req.body);
    await tx(async (c) => {
      const a = await one(c, `SELECT * FROM advertisements WHERE id = $1 FOR UPDATE`, [id]);
      if (!a) throw notFound();
      let next: string;
      if (d.action === 'pause') { if (!['active', 'scheduled'].includes(a.publication_status)) throw conflict('INVALID_STATUS', 'لا يمكن إيقاف الإعلان في حالته الحالية'); next = 'paused'; }
      else if (d.action === 'resume') {
        if (a.publication_status !== 'paused') throw conflict('INVALID_STATUS', 'الإعلان ليس موقوفاً');
        next = new Date(a.ends_at) <= new Date() ? 'expired' : new Date(a.starts_at) <= new Date() ? 'active' : 'scheduled';
      } else { if (['cancelled', 'expired'].includes(a.publication_status)) throw conflict('INVALID_STATUS', 'لا يمكن إلغاء الإعلان'); next = 'cancelled'; }
      await c.query(`UPDATE advertisements SET publication_status = $2, updated_at = now() WHERE id = $1`, [id, next]);
      await audit(c, { actor: u.id, action: `ad.${d.action}`, entityType: 'advertisement', entityId: id, data: d, ip: req.ip });
    });
    return { ok: true };
  });

  // Renewal: clone the campaign into a new draft for a new period.
  app.post('/admin/ads/:id/renew', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ startsAt: datetime, endsAt: datetime }), req.body);
    const newId = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM advertisements WHERE id = $1`, [id]);
      if (!a) throw notFound();
      const unit = await resolveUnitPrice(c, a.placement_code, a.size_code, a.pricing_unit).catch(() => BigInt(a.unit_price_minor));
      const q = quote({ startsAt: d.startsAt, endsAt: d.endsAt, pricingUnit: a.pricing_unit, partialPolicy: a.partial_policy, unitPriceMinor: unit, discountMinor: 0n, chargesMinor: 0n });
      const r = await one(c, `INSERT INTO advertisements(advertiser_id, title, description, banner_key, banner_mime, destination_url, placement_code, size_code, width, height, starts_at, ends_at,
          pricing_unit, partial_policy, unit_price_minor, billable_qty_milli, gross_minor, discount_minor, charges_minor, total_minor, notes, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,0,0,$18,$19,$20) RETURNING id`,
        [a.advertiser_id, a.title, a.description, a.banner_key, a.banner_mime, a.destination_url, a.placement_code, a.size_code, a.width, a.height, d.startsAt, d.endsAt,
          a.pricing_unit, a.partial_policy, unit.toString(), q.qtyMilli.toString(), q.grossMinor.toString(), q.totalMinor.toString(), `تجديد للإعلان ${a.title}`, u.id]);
      await audit(c, { actor: u.id, action: 'ad.renew', entityType: 'advertisement', entityId: r.id, data: { from: id, ...d }, ip: req.ip });
      return r.id;
    });
    return reply.code(201).send({ id: newId });
  });

  // ───── Invoices ─────
  app.post('/admin/ads/:id/invoices', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ invoiceDate: isoDate.optional(), dueDate: isoDate.optional(), notes: z.string().trim().max(1000).optional() }), req.body ?? {});
    const inv = await tx(async (c) => {
      const a = await one(c, `SELECT * FROM advertisements WHERE id = $1 FOR UPDATE`, [id]);
      if (!a) throw notFound();
      if (!a.contract_approved_at) throw conflict('NOT_APPROVED', 'يجب اعتماد العقد قبل إصدار الفاتورة');
      const contract = await one(c, `SELECT * FROM ad_contracts WHERE advertisement_id = $1 ORDER BY version DESC LIMIT 1`, [id]);
      const prev = await one(c, `SELECT COALESCE(SUM(total_minor),0)::text AS t FROM ad_invoices WHERE advertisement_id = $1 AND status <> 'void'`, [id]);
      const amount = BigInt(contract.total_minor) - BigInt(prev.t);
      if (amount <= 0n) throw conflict('NOTHING_TO_INVOICE', 'تمت فوترة كامل قيمة العقد');
      const full = amount === BigInt(contract.total_minor);
      const seq = await one(c, `SELECT nextval('ad_invoice_seq')::int AS n`);
      const invoiceDate = d.invoiceDate ?? todayTripoli();
      const invoiceNo = `INV-${invoiceDate.slice(0, 4)}-${String(seq.n).padStart(6, '0')}`;
      const dueDate = d.dueDate ?? addDaysDate(invoiceDate, INVOICE_DEFAULT_TERMS_DAYS);
      if (dueDate < invoiceDate) throw badRequest('INVALID_DUE', 'تاريخ الاستحقاق قبل تاريخ الفاتورة');
      // A supplementary invoice (after an amendment) bills only the uninvoiced difference.
      const r = await one(c, `INSERT INTO ad_invoices(invoice_no, advertiser_id, advertisement_id, contract_id, invoice_date, due_date, period_from, period_to, width, height, pricing_unit,
          billable_qty_milli, unit_price_minor, gross_minor, discount_minor, charges_minor, total_minor, status, notes, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
        [invoiceNo, a.advertiser_id, id, contract.id, invoiceDate, dueDate, contract.starts_at, contract.ends_at, a.width, a.height, contract.pricing_unit, contract.billable_qty_milli,
          contract.unit_price_minor, full ? contract.gross_minor : amount.toString(), full ? contract.discount_minor : '0', full ? contract.charges_minor : '0', amount.toString(),
          invoiceStatus(amount, 0n, dueDate), d.notes ?? (full ? null : `فاتورة إضافية بموجب تعديل العقد رقم ${contract.version}`), u.id]);
      await audit(c, { actor: u.id, action: 'ad.invoice_issue', entityType: 'ad_invoice', entityId: r.id, data: { invoiceNo, total: formatMoney(amount) }, ip: req.ip });
      return r;
    });
    return reply.code(201).send({ id: inv.id, invoiceNo: inv.invoice_no });
  });

  app.get('/admin/invoices', async (req) => {
    requireSuperAdmin(req);
    await syncAdSchedules();
    const q = parse(z.object({ status: z.string().optional(), advertiserId: uuid.optional() }), req.query);
    const rows = await many(pool, `${INVOICE_SELECT} WHERE ($1::text IS NULL OR i.status = $1) AND ($2::uuid IS NULL OR i.advertiser_id = $2) ORDER BY i.created_at DESC LIMIT 1000`, [q.status ?? null, q.advertiserId ?? null]);
    return { invoices: rows.map(invoiceDto) };
  });

  app.get('/admin/invoices/:id', async (req) => {
    requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const i = await one(pool, `${INVOICE_SELECT} WHERE i.id = $1`, [id]);
    if (!i) throw notFound();
    const cols = await many(pool, `SELECT * FROM ad_collections WHERE invoice_id = $1 ORDER BY collected_on, created_at`, [id]);
    return { invoice: invoiceDto(i), collections: cols.map((c) => ({ id: c.id, amount: formatMoney(c.amount_minor), collectedOn: c.collected_on, method: c.method, reference: c.reference, collectedBy: c.collected_by, notes: c.notes, createdAt: c.created_at })) };
  });

  // Authorised adjustment: an invoice can be voided (and re-issued) only when nothing was collected against it.
  app.post('/admin/invoices/:id/void', async (req) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ reason: z.string().trim().min(3).max(500) }), req.body);
    await tx(async (c) => {
      const i = await one(c, `SELECT * FROM ad_invoices WHERE id = $1 FOR UPDATE`, [id]);
      if (!i) throw notFound();
      if (i.status === 'void') throw conflict('ALREADY_VOID', 'الفاتورة ملغاة مسبقاً');
      if (BigInt(i.collected_minor) > 0n) throw conflict('HAS_COLLECTIONS', 'لا يمكن إلغاء فاتورة عليها تحصيلات');
      await c.query(`UPDATE ad_invoices SET status = 'void', notes = concat_ws(E'\n', notes, $2::text) WHERE id = $1`, [id, `ملغاة: ${d.reason}`]);
      await audit(c, { actor: u.id, action: 'ad.invoice_void', entityType: 'ad_invoice', entityId: id, data: d, ip: req.ip });
    });
    return { ok: true };
  });

  // ───── Collections (recording only — no payment processing) ─────
  app.post('/admin/invoices/:id/collections', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const d = parse(z.object({ amount: money, collectedOn: isoDate, method: z.enum(['cash', 'bank_deposit', 'bank_transfer', 'visa', 'other']), reference: z.string().trim().max(120).optional(),
      collectedBy: z.string().trim().min(2).max(120), notes: z.string().trim().max(1000).optional() }), req.body);
    const amount = parseMoney(d.amount);
    if (amount <= 0n) throw badRequest('INVALID_AMOUNT', 'المبلغ يجب أن يكون أكبر من صفر');
    if (d.collectedOn > todayTripoli()) throw badRequest('FUTURE_DATE', 'تاريخ التحصيل لا يمكن أن يكون في المستقبل');
    const idem = typeof req.headers['idempotency-key'] === 'string' ? `${u.id}:${req.headers['idempotency-key'].slice(0, 80)}` : null;
    if (idem) {
      const prev = await one(pool, `SELECT id FROM ad_collections WHERE idempotency_key = $1`, [idem]);
      if (prev) return reply.code(200).send({ id: prev.id, idempotent: true });
    }
    const res = await tx(async (c) => {
      const i = await one(c, `SELECT * FROM ad_invoices WHERE id = $1 FOR UPDATE`, [id]);
      if (!i) throw notFound();
      if (i.status === 'void') throw conflict('INVOICE_VOID', 'الفاتورة ملغاة');
      const outstanding = BigInt(i.total_minor) - BigInt(i.collected_minor);
      if (amount > outstanding) throw conflict('OVER_COLLECTION', `المبلغ يتجاوز الرصيد المستحق (${formatMoney(outstanding)})`);
      const r = await one(c, `INSERT INTO ad_collections(invoice_id, amount_minor, collected_on, method, reference, collected_by, notes, recorded_by, idempotency_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [id, amount.toString(), d.collectedOn, d.method, d.reference ?? null, d.collectedBy, d.notes ?? null, u.id, idem]);
      const collected = BigInt(i.collected_minor) + amount;
      await c.query(`UPDATE ad_invoices SET collected_minor = $2, status = $3 WHERE id = $1`, [id, collected.toString(), invoiceStatus(BigInt(i.total_minor), collected, i.due_date)]);
      await audit(c, { actor: u.id, action: 'ad.collection_record', entityType: 'ad_collection', entityId: r.id, data: { invoiceNo: i.invoice_no, ...d }, ip: req.ip });
      return { id: r.id, outstanding: formatMoney(outstanding - amount) };
    });
    return reply.code(201).send(res);
  });

  app.get('/admin/collections', async (req) => {
    requireSuperAdmin(req);
    const rows = await many(pool, `SELECT c.*, i.invoice_no, adv.name AS advertiser_name FROM ad_collections c JOIN ad_invoices i ON i.id = c.invoice_id JOIN advertisers adv ON adv.id = i.advertiser_id
      ORDER BY c.collected_on DESC, c.created_at DESC LIMIT 1000`);
    return { collections: rows.map((c) => ({ id: c.id, invoiceId: c.invoice_id, invoiceNo: c.invoice_no, advertiserName: c.advertiser_name, amount: formatMoney(c.amount_minor),
      collectedOn: c.collected_on, method: c.method, reference: c.reference, collectedBy: c.collected_by, notes: c.notes })) };
  });

  // ───── Analytics ─────
  app.get('/admin/ads/analytics', async (req) => {
    requireSuperAdmin(req);
    await syncAdSchedules();
    const counts = await one(pool, `SELECT
      count(*) FILTER (WHERE publication_status = 'active')::int AS active,
      count(*) FILTER (WHERE publication_status IN ('active','scheduled') AND ends_at BETWEEN now() AND now() + interval '7 days')::int AS expiring,
      count(*) FILTER (WHERE publication_status = 'expired')::int AS expired,
      COALESCE(SUM(total_minor) FILTER (WHERE contract_approved_at IS NOT NULL AND publication_status <> 'cancelled'),0)::text AS contracted
      FROM advertisements`);
    const money_ = await one(pool, `SELECT COALESCE(SUM(total_minor),0)::text AS invoiced, COALESCE(SUM(collected_minor),0)::text AS collected FROM ad_invoices WHERE status <> 'void'`);
    const byAdvertiser = await many(pool, `SELECT adv.name, COALESCE(SUM(i.total_minor),0)::text AS invoiced, COALESCE(SUM(i.collected_minor),0)::text AS collected
      FROM advertisers adv LEFT JOIN ad_invoices i ON i.advertiser_id = adv.id AND i.status <> 'void' GROUP BY adv.id ORDER BY SUM(i.collected_minor) DESC NULLS LAST LIMIT 20`);
    const byMethod = await many(pool, `SELECT method, SUM(amount_minor)::text AS total FROM ad_collections GROUP BY method ORDER BY 2 DESC`);
    const monthly = await many(pool, `SELECT to_char(collected_on, 'YYYY-MM') AS month, SUM(amount_minor)::text AS total FROM ad_collections
      WHERE collected_on >= (date_trunc('month', now()) - interval '11 months') GROUP BY 1 ORDER BY 1`);
    const annual = await many(pool, `SELECT to_char(collected_on, 'YYYY') AS year, SUM(amount_minor)::text AS total FROM ad_collections GROUP BY 1 ORDER BY 1`);
    const traffic = await one(pool, `SELECT COALESCE(SUM(impressions),0)::text AS impressions, COALESCE(SUM(clicks),0)::text AS clicks FROM ad_daily_stats`);
    const imp = Number(traffic.impressions), clk = Number(traffic.clicks);
    return {
      activeCampaigns: counts.active, expiringCampaigns: counts.expiring, expiredCampaigns: counts.expired,
      totalContracted: formatMoney(counts.contracted), totalInvoiced: formatMoney(money_.invoiced), totalCollected: formatMoney(money_.collected),
      outstandingReceivables: formatMoney(BigInt(money_.invoiced) - BigInt(money_.collected)),
      revenueByAdvertiser: byAdvertiser.map((r) => ({ name: r.name, invoiced: formatMoney(r.invoiced), collected: formatMoney(r.collected) })),
      revenueByMethod: byMethod.map((r) => ({ method: r.method, total: formatMoney(r.total) })),
      monthlyRevenue: monthly.map((r) => ({ month: r.month, total: formatMoney(r.total) })),
      annualRevenue: annual.map((r) => ({ year: r.year, total: formatMoney(r.total) })),
      impressions: imp, clicks: clk, ctrPct: imp > 0 ? Math.round((clk / imp) * 10000) / 100 : 0,
    };
  });

  // ───── Serving (any signed-in user). Never placed on financial-action screens by the client. ─────
  app.get('/ads/serve', async (req) => {
    requireUser(req);
    const q = parse(z.object({ placement: z.string().regex(/^[a-z_]{2,40}$/) }), req.query);
    // Time window checked here directly: an expired ad is never served even if the scheduler lags.
    const rows = await many(pool, `SELECT id, title, width, height, destination_url FROM advertisements
      WHERE placement_code = $1 AND contract_approved_at IS NOT NULL AND publication_status IN ('scheduled','active')
        AND starts_at <= now() AND ends_at > now() AND banner_key IS NOT NULL ORDER BY random() LIMIT 1`, [q.placement]);
    for (const r of rows) {
      await pool.query(`INSERT INTO ad_daily_stats(advertisement_id, day, impressions) VALUES ($1,$2,1)
        ON CONFLICT (advertisement_id, day) DO UPDATE SET impressions = ad_daily_stats.impressions + 1`, [r.id, todayTripoli()]);
    }
    return { ads: rows.map((r) => ({ id: r.id, title: r.title, width: r.width, height: r.height, hasLink: !!r.destination_url })) };
  });

  app.get('/ads/:id/banner', async (req, reply) => {
    const u = requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    // Ordinary users can only fetch banners of currently servable ads; drafts/cancelled/expired stay private.
    const r = await one(pool, `SELECT banner_key, banner_mime FROM advertisements WHERE id = $1 AND banner_key IS NOT NULL
      AND ($2 OR (contract_approved_at IS NOT NULL AND publication_status IN ('scheduled','active') AND starts_at <= now() AND ends_at > now()))`, [id, u.isSuperAdmin]);
    if (!r) throw notFound();
    reply.header('Cache-Control', 'private, max-age=300');
    reply.header('Content-Type', r.banner_mime);
    reply.header('X-Content-Type-Options', 'nosniff');
    return reply.send(await readFile(r.banner_key));
  });

  app.post('/ads/:id/click', async (req) => {
    requireUser(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const r = await one(pool, `SELECT destination_url FROM advertisements WHERE id = $1 AND publication_status = 'active' AND starts_at <= now() AND ends_at > now()`, [id]);
    if (!r?.destination_url) throw notFound();
    await pool.query(`INSERT INTO ad_daily_stats(advertisement_id, day, clicks) VALUES ($1,$2,1)
      ON CONFLICT (advertisement_id, day) DO UPDATE SET clicks = ad_daily_stats.clicks + 1`, [id, todayTripoli()]);
    return { url: r.destination_url };
  });
}
