import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { pool, one, many } from '../lib/db.js';
import { parse, requireUser, requireSuperAdmin, requireMembership, uuid, type AuthUser } from '../lib/http.js';
import { formatMoney } from '../lib/money.js';
import { formatQty } from '../lib/adpricing.js';
import { audit } from '../lib/audit.js';
import { notFound, forbidden, badRequest } from '../lib/errors.js';
import { htmlDocument, escapeHtml, renderPdf } from '../lib/pdf.js';
import { INVOICE_SELECT, invoiceDto, syncAdSchedules } from './ads.js';

type Column = { key: string; label: string; money?: boolean };
export type Report = { title: string; subtitle?: string; columns: Column[]; rows: Record<string, unknown>[]; summary?: { label: string; value: string }[] };

const S_AR: Record<string, string> = {
  unpaid: 'غير مدفوع', payment_submitted: 'تم إرسال دفعة', under_review: 'قيد المراجعة', partially_paid: 'مدفوع جزئياً', fully_paid: 'مدفوع بالكامل', overdue: 'متأخر', disputed: 'متنازع عليه',
  submitted: 'مرسلة', approved: 'معتمدة', rejected: 'مرفوضة', clarification_requested: 'بانتظار توضيح', open: 'مفتوحة', partially_paid_out: 'صرف جزئي', settled: 'مسوّاة',
  pending_recipient: 'بانتظار المستحق', accepted: 'مقبول', disbursed: 'تم الصرف', cancelled: 'ملغى', full: 'كامل', partial: 'جزئي', settlement: 'تسوية',
  awaiting_confirmation: 'بانتظار التأكيد', confirmed: 'مؤكد', partially_confirmed: 'مؤكد جزئياً', draft: 'مسودة', scheduled: 'مجدول', active: 'نشط', paused: 'موقوف', expired: 'منتهي',
  void: 'ملغاة', cash: 'نقداً', bank_deposit: 'إيداع مصرفي', bank_transfer: 'تحويل مصرفي', visa: 'فيزا', other: 'أخرى', hour: 'ساعة', day: 'يوم', month: 'شهر', year: 'سنة',
  pending_consent: 'بانتظار موافقة الطرف الآخر', pending_admin: 'بانتظار المدير', voting: 'قيد التصويت', applied: 'مطبّق', closed: 'مغلق', no_quorum: 'لم يكتمل النصاب',
  completed: 'مكتملة', live: 'مباشرة', admin: 'مدير', member: 'عضو', monthly: 'شهرية',
};
const ar = (s: unknown) => (typeof s === 'string' && S_AR[s]) || (s as string) || '';
const dt = (d: unknown) => (d ? new Date(d as string).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli', dateStyle: 'medium', timeStyle: 'short' }) : '');

// ───────────── Association reports ─────────────
const ASSOC_REPORTS: Record<string, { admin: boolean; build: (aid: string, u: AuthUser, q: any, isAdmin: boolean) => Promise<Report> }> = {
  summary: { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT r.round_no, r.due_date, r.status, r.expected_payout_minor, u.full_name,
      COALESCE((SELECT SUM(amount_paid_minor) FROM contributions c WHERE c.round_id = r.id),0)::text AS collected,
      COALESCE((SELECT SUM(amount_minor) FROM disbursements d WHERE d.round_id = r.id),0)::text AS disbursed
      FROM rounds r LEFT JOIN participation_slots s ON s.id = r.recipient_slot_id LEFT JOIN users u ON u.id = s.user_id WHERE r.association_id = $1 ORDER BY r.round_no`, [aid]);
    const t = rows.reduce((a, r) => ({ e: a.e + BigInt(r.expected_payout_minor), c: a.c + BigInt(r.collected), d: a.d + BigInt(r.disbursed) }), { e: 0n, c: 0n, d: 0n });
    return { title: 'ملخص الجمعية', columns: [{ key: 'round', label: 'الدورة' }, { key: 'due', label: 'الاستحقاق' }, { key: 'recipient', label: 'المستلم' }, { key: 'expected', label: 'المتوقع', money: true },
      { key: 'collected', label: 'المحصّل', money: true }, { key: 'disbursed', label: 'المصروف', money: true }, { key: 'status', label: 'الحالة' }],
      rows: rows.map((r) => ({ round: r.round_no, due: r.due_date, recipient: r.full_name ?? '—', expected: formatMoney(r.expected_payout_minor), collected: formatMoney(r.collected), disbursed: formatMoney(r.disbursed), status: ar(r.status) })),
      summary: [{ label: 'إجمالي المتوقع', value: formatMoney(t.e) }, { label: 'إجمالي المحصّل', value: formatMoney(t.c) }, { label: 'إجمالي المصروف', value: formatMoney(t.d) }] };
  } },
  members: { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT u.full_name, u.phone, m.role, m.slots, m.joined_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.association_id = $1 AND m.status = 'active' ORDER BY m.joined_at`, [aid]);
    return { title: 'قائمة الأعضاء', columns: [{ key: 'name', label: 'الاسم' }, { key: 'phone', label: 'الهاتف' }, { key: 'role', label: 'الدور' }, { key: 'slots', label: 'الحصص' }, { key: 'joined', label: 'تاريخ الانضمام' }],
      rows: rows.map((r) => ({ name: r.full_name, phone: r.phone, role: ar(r.role), slots: r.slots, joined: dt(r.joined_at) })) };
  } },
  contributions: { admin: true, build: async (aid, _u, q) => {
    const rows = await many(pool, `SELECT r.round_no, u.full_name, s.slot_no, c.amount_due_minor, c.amount_paid_minor, c.due_date, c.status FROM contributions c JOIN rounds r ON r.id = c.round_id
      JOIN participation_slots s ON s.id = c.slot_id JOIN users u ON u.id = c.user_id WHERE c.association_id = $1 AND ($2::int IS NULL OR r.round_no = $2) ORDER BY r.round_no, s.slot_no`, [aid, q.roundNo ?? null]);
    return { title: 'كشف الأقساط الشهرية', subtitle: q.roundNo ? `الدورة ${q.roundNo}` : 'جميع الدورات', columns: [{ key: 'round', label: 'الدورة' }, { key: 'name', label: 'العضو' }, { key: 'slot', label: 'الحصة' },
      { key: 'due', label: 'المستحق', money: true }, { key: 'paid', label: 'المدفوع', money: true }, { key: 'rem', label: 'المتبقي', money: true }, { key: 'date', label: 'تاريخ الاستحقاق' }, { key: 'status', label: 'الحالة' }],
      rows: rows.map((r) => ({ round: r.round_no, name: r.full_name, slot: r.slot_no, due: formatMoney(r.amount_due_minor), paid: formatMoney(r.amount_paid_minor),
        rem: formatMoney(BigInt(r.amount_due_minor) - BigInt(r.amount_paid_minor)), date: r.due_date, status: ar(r.status) })) };
  } },
  'member-history': { admin: false, build: async (aid, u, q, isAdmin) => {
    const target = isAdmin && q.userId ? q.userId : u.id;
    const usr = await one(pool, `SELECT full_name FROM users WHERE id = $1`, [target]);
    const rows = await many(pool, `SELECT p.created_at, r.round_no, p.amount_minor, p.payment_date, p.method, p.transfer_ref, p.status FROM payment_submissions p
      JOIN contributions c ON c.id = p.contribution_id JOIN rounds r ON r.id = c.round_id WHERE p.association_id = $1 AND p.user_id = $2 ORDER BY p.created_at`, [aid, target]);
    return { title: 'سجل مدفوعات العضو', subtitle: usr?.full_name, columns: [{ key: 'date', label: 'تاريخ الدفع' }, { key: 'round', label: 'الدورة' }, { key: 'amount', label: 'المبلغ', money: true },
      { key: 'method', label: 'الطريقة' }, { key: 'ref', label: 'المرجع' }, { key: 'status', label: 'الحالة' }],
      rows: rows.map((r) => ({ date: r.payment_date, round: r.round_no, amount: formatMoney(r.amount_minor), method: ar(r.method), ref: r.transfer_ref ?? '', status: ar(r.status) })) };
  } },
  outstanding: { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT r.round_no, u.full_name, u.phone, c.amount_due_minor - c.amount_paid_minor AS rem, c.due_date, c.status FROM contributions c JOIN rounds r ON r.id = c.round_id
      JOIN users u ON u.id = c.user_id WHERE c.association_id = $1 AND c.amount_paid_minor < c.amount_due_minor AND c.due_date <= CURRENT_DATE + 31 ORDER BY r.round_no, u.full_name`, [aid]);
    const total = rows.reduce((s, r) => s + BigInt(r.rem), 0n);
    return { title: 'الأقساط المتأخرة والمستحقة', subtitle: 'تقرير خاص بمدير الجمعية — لا يُشارك مع الأعضاء', columns: [{ key: 'round', label: 'الدورة' }, { key: 'name', label: 'العضو' }, { key: 'phone', label: 'الهاتف' },
      { key: 'rem', label: 'المتبقي', money: true }, { key: 'due', label: 'الاستحقاق' }, { key: 'status', label: 'الحالة' }],
      rows: rows.map((r) => ({ round: r.round_no, name: r.full_name, phone: r.phone, rem: formatMoney(r.rem), due: r.due_date, status: ar(r.status) })), summary: [{ label: 'إجمالي المتأخرات', value: formatMoney(total) }] };
  } },
  draws: { admin: false, build: async (aid) => {
    const rows = await many(pool, `SELECT ds.draw_type, ds.executed_at, ds.verification_ref, dr.round_no, dr.reveal_order, u.full_name FROM draw_results dr JOIN draw_sessions ds ON ds.id = dr.session_id
      JOIN participation_slots s ON s.id = dr.slot_id JOIN users u ON u.id = s.user_id WHERE dr.association_id = $1 AND ds.status = 'completed' ORDER BY dr.round_no`, [aid]);
    return { title: 'نتائج القرعة الأصلية', columns: [{ key: 'round', label: 'الدورة' }, { key: 'name', label: 'العضو' }, { key: 'type', label: 'نوع القرعة' }, { key: 'at', label: 'التاريخ' }, { key: 'ref', label: 'مرجع التحقق' }],
      rows: rows.map((r) => ({ round: r.round_no, name: r.full_name, type: r.draw_type === 'full' ? 'كاملة' : 'شهرية', at: dt(r.executed_at), ref: String(r.verification_ref).slice(0, 16) })) };
  } },
  votes: { admin: false, build: async (aid) => {
    const rows = await many(pool, `SELECT title, created_at, closes_at, status, result, tally FROM voting_sessions WHERE association_id = $1 ORDER BY created_at`, [aid]);
    return { title: 'سجل التصويت', columns: [{ key: 'title', label: 'الاقتراح' }, { key: 'opened', label: 'الفتح' }, { key: 'closes', label: 'الإغلاق' }, { key: 'status', label: 'الحالة' }, { key: 'result', label: 'النتيجة' },
      { key: 'tally', label: 'موافق/رافض/ممتنع' }],
      rows: rows.map((r) => ({ title: r.title, opened: dt(r.created_at), closes: dt(r.closes_at), status: ar(r.status), result: ar(r.result ?? ''), tally: r.tally ? `${r.tally.approve}/${r.tally.reject}/${r.tally.abstain}` : '' })) };
  } },
  swaps: { admin: false, build: async (aid, u, _q, isAdmin) => {
    const rows = await many(pool, `SELECT sw.*, ru.full_name AS rn, tu.full_name AS tn FROM swap_requests sw JOIN users ru ON ru.id = sw.requester_user_id JOIN users tu ON tu.id = sw.target_user_id
      WHERE sw.association_id = $1 AND ($2 OR sw.status = 'applied' OR $3 IN (sw.requester_user_id, sw.target_user_id)) ORDER BY sw.created_at`, [aid, isAdmin, u.id]);
    return { title: 'سجل تبديل الأدوار', columns: [{ key: 'date', label: 'التاريخ' }, { key: 'req', label: 'مقدم الطلب' }, { key: 'tgt', label: 'الطرف الآخر' }, { key: 'rounds', label: 'الدورات' }, { key: 'status', label: 'الحالة' }],
      rows: rows.map((r) => ({ date: dt(r.created_at), req: r.rn, tgt: r.tn, rounds: `${r.requester_round_no} ↔ ${r.target_round_no}`, status: ar(r.status) })) };
  } },
  'partial-payouts': { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT p.*, r.round_no, u.full_name FROM payout_proposals p JOIN rounds r ON r.id = p.round_id JOIN users u ON u.id = p.recipient_user_id WHERE p.association_id = $1 ORDER BY p.created_at`, [aid]);
    return { title: 'تقرير الصرف الجزئي والتسويات', columns: [{ key: 'round', label: 'الدورة' }, { key: 'name', label: 'المستحق' }, { key: 'kind', label: 'النوع' }, { key: 'expected', label: 'المتوقع', money: true },
      { key: 'proposed', label: 'المقترح', money: true }, { key: 'status', label: 'الحالة' }, { key: 'date', label: 'التاريخ' }],
      rows: rows.map((r) => ({ round: r.round_no, name: r.full_name, kind: ar(r.kind), expected: formatMoney(r.expected_minor), proposed: formatMoney(r.proposed_minor), status: ar(r.status), date: dt(r.created_at) })) };
  } },
  confirmations: { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT d.*, r.round_no, u.full_name, rc.amount_received_minor, rc.is_dispute, rc.confirmed_at FROM disbursements d JOIN rounds r ON r.id = d.round_id
      JOIN users u ON u.id = d.recipient_user_id LEFT JOIN receipt_confirmations rc ON rc.disbursement_id = d.id WHERE d.association_id = $1 ORDER BY d.disbursed_at`, [aid]);
    return { title: 'تقرير تأكيدات الاستلام', columns: [{ key: 'round', label: 'الدورة' }, { key: 'name', label: 'المستحق' }, { key: 'amount', label: 'المحوّل', money: true }, { key: 'received', label: 'المستلم', money: true },
      { key: 'status', label: 'الحالة' }, { key: 'date', label: 'تاريخ التأكيد' }],
      rows: rows.map((r) => ({ round: r.round_no, name: r.full_name, amount: formatMoney(r.amount_minor), received: r.amount_received_minor != null ? formatMoney(r.amount_received_minor) : '—', status: ar(r.status), date: dt(r.confirmed_at) })) };
  } },
  settlement: { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT r.round_no, r.expected_payout_minor, r.status, u.full_name,
      COALESCE((SELECT SUM(amount_paid_minor) FROM contributions c WHERE c.round_id = r.id),0)::text AS collected,
      COALESCE((SELECT SUM(amount_minor) FROM disbursements d WHERE d.round_id = r.id),0)::text AS disbursed,
      COALESCE((SELECT SUM(rc.amount_received_minor) FROM receipt_confirmations rc JOIN disbursements d ON d.id = rc.disbursement_id WHERE d.round_id = r.id),0)::text AS confirmed
      FROM rounds r LEFT JOIN participation_slots s ON s.id = r.recipient_slot_id LEFT JOIN users u ON u.id = s.user_id WHERE r.association_id = $1 ORDER BY r.round_no`, [aid]);
    return { title: 'تقرير التسوية المالية', columns: [{ key: 'round', label: 'الدورة' }, { key: 'name', label: 'المستحق' }, { key: 'expected', label: 'المستحق الكامل', money: true }, { key: 'collected', label: 'المحصّل', money: true },
      { key: 'disbursed', label: 'المصروف', money: true }, { key: 'confirmed', label: 'المؤكد استلامه', money: true }, { key: 'remaining', label: 'المتبقي للمستحق', money: true }, { key: 'status', label: 'الحالة' }],
      rows: rows.map((r) => ({ round: r.round_no, name: r.full_name ?? '—', expected: formatMoney(r.expected_payout_minor), collected: formatMoney(r.collected), disbursed: formatMoney(r.disbursed), confirmed: formatMoney(r.confirmed),
        remaining: formatMoney(BigInt(r.expected_payout_minor) - BigInt(r.disbursed)), status: ar(r.status) })) };
  } },
  audit: { admin: true, build: async (aid) => {
    const rows = await many(pool, `SELECT l.created_at, l.action, l.entity_type, u.full_name FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_user_id
      WHERE l.association_id = $1 AND l.action NOT LIKE 'auth.%' ORDER BY l.created_at DESC LIMIT 2000`, [aid]);
    return { title: 'سجل التدقيق', columns: [{ key: 'at', label: 'الوقت' }, { key: 'actor', label: 'المستخدم' }, { key: 'action', label: 'الإجراء' }, { key: 'entity', label: 'الكيان' }],
      rows: rows.map((r) => ({ at: dt(r.created_at), actor: r.full_name ?? 'النظام', action: r.action, entity: r.entity_type })) };
  } },
};

// ───────────── Advertising reports (super admin) ─────────────
const AD_REPORTS: Record<string, () => Promise<Report>> = {
  advertisers: async () => {
    const rows = await many(pool, `SELECT adv.*, COALESCE((SELECT SUM(total_minor) FROM ad_invoices i WHERE i.advertiser_id = adv.id AND status <> 'void'),0)::text AS inv,
      COALESCE((SELECT SUM(collected_minor) FROM ad_invoices i WHERE i.advertiser_id = adv.id AND status <> 'void'),0)::text AS col FROM advertisers adv ORDER BY name`);
    return { title: 'دليل المعلنين', columns: [{ key: 'name', label: 'المعلن' }, { key: 'contact', label: 'المسؤول' }, { key: 'phone', label: 'الهاتف' }, { key: 'email', label: 'البريد' }, { key: 'status', label: 'الحالة' },
      { key: 'inv', label: 'المفوتر', money: true }, { key: 'col', label: 'المحصّل', money: true }],
      rows: rows.map((r) => ({ name: r.name, contact: r.contact_person ?? '', phone: r.phone ?? '', email: r.email ?? '', status: r.status === 'active' ? 'نشط' : 'غير نشط', inv: formatMoney(r.inv), col: formatMoney(r.col) })) };
  },
  campaigns: async () => adsReport('جدول الحملات الإعلانية', `TRUE`),
  active: async () => adsReport('الحملات النشطة', `ad.publication_status = 'active'`),
  expired: async () => adsReport('الحملات المنتهية', `ad.publication_status = 'expired'`),
  invoices: async () => invoicesReport('فواتير الإعلانات', `i.status <> 'void'`),
  outstanding: async () => invoicesReport('الأرصدة المستحقة', `i.status IN ('unpaid','partially_paid','overdue')`),
  collections: async () => {
    const rows = await many(pool, `SELECT c.*, i.invoice_no, adv.name FROM ad_collections c JOIN ad_invoices i ON i.id = c.invoice_id JOIN advertisers adv ON adv.id = i.advertiser_id ORDER BY c.collected_on`);
    const total = rows.reduce((s, r) => s + BigInt(r.amount_minor), 0n);
    return { title: 'التحصيلات', columns: [{ key: 'date', label: 'التاريخ' }, { key: 'inv', label: 'الفاتورة' }, { key: 'adv', label: 'المعلن' }, { key: 'amount', label: 'المبلغ', money: true },
      { key: 'method', label: 'الطريقة' }, { key: 'ref', label: 'المرجع' }, { key: 'by', label: 'المحصّل' }],
      rows: rows.map((r) => ({ date: r.collected_on, inv: r.invoice_no, adv: r.name, amount: formatMoney(r.amount_minor), method: ar(r.method), ref: r.reference ?? '', by: r.collected_by })),
      summary: [{ label: 'إجمالي التحصيلات', value: formatMoney(total) }] };
  },
  'by-method': async () => {
    const rows = await many(pool, `SELECT method, count(*)::int AS n, SUM(amount_minor)::text AS total FROM ad_collections GROUP BY method ORDER BY SUM(amount_minor) DESC`);
    return { title: 'الإيرادات حسب طريقة الدفع', columns: [{ key: 'method', label: 'الطريقة' }, { key: 'n', label: 'عدد العمليات' }, { key: 'total', label: 'الإجمالي', money: true }],
      rows: rows.map((r) => ({ method: ar(r.method), n: r.n, total: formatMoney(r.total) })) };
  },
  monthly: async () => {
    const rows = await many(pool, `SELECT to_char(collected_on,'YYYY-MM') AS m, SUM(amount_minor)::text AS total FROM ad_collections GROUP BY 1 ORDER BY 1`);
    return { title: 'الإيرادات الشهرية', columns: [{ key: 'm', label: 'الشهر' }, { key: 'total', label: 'الإجمالي', money: true }], rows: rows.map((r) => ({ m: r.m, total: formatMoney(r.total) })) };
  },
  annual: async () => {
    const rows = await many(pool, `SELECT to_char(collected_on,'YYYY') AS y, SUM(amount_minor)::text AS total FROM ad_collections GROUP BY 1 ORDER BY 1`);
    return { title: 'الإيرادات السنوية', columns: [{ key: 'y', label: 'السنة' }, { key: 'total', label: 'الإجمالي', money: true }], rows: rows.map((r) => ({ y: r.y, total: formatMoney(r.total) })) };
  },
};

async function adsReport(title: string, where: string): Promise<Report> {
  await syncAdSchedules();
  const rows = await many(pool, `SELECT ad.*, adv.name FROM advertisements ad JOIN advertisers adv ON adv.id = ad.advertiser_id WHERE ${where} ORDER BY ad.starts_at`);
  return { title, columns: [{ key: 'title', label: 'الحملة' }, { key: 'adv', label: 'المعلن' }, { key: 'placement', label: 'الموضع' }, { key: 'size', label: 'المقاس' }, { key: 'from', label: 'من' }, { key: 'to', label: 'إلى' },
    { key: 'qty', label: 'الكمية' }, { key: 'total', label: 'القيمة', money: true }, { key: 'status', label: 'الحالة' }],
    rows: rows.map((r) => ({ title: r.title, adv: r.name, placement: r.placement_code, size: `${r.width}×${r.height}`, from: dt(r.starts_at), to: dt(r.ends_at),
      qty: `${formatQty(BigInt(r.billable_qty_milli))} ${ar(r.pricing_unit)}`, total: formatMoney(r.total_minor), status: ar(r.publication_status) })) };
}
async function invoicesReport(title: string, where: string): Promise<Report> {
  await syncAdSchedules();
  const rows = await many(pool, `${INVOICE_SELECT} WHERE ${where} ORDER BY i.invoice_date`);
  const t = rows.reduce((a, r) => ({ t: a.t + BigInt(r.total_minor), c: a.c + BigInt(r.collected_minor) }), { t: 0n, c: 0n });
  return { title, columns: [{ key: 'no', label: 'رقم الفاتورة' }, { key: 'adv', label: 'المعلن' }, { key: 'date', label: 'التاريخ' }, { key: 'total', label: 'القيمة', money: true },
    { key: 'col', label: 'المحصّل', money: true }, { key: 'out', label: 'المستحق', money: true }, { key: 'status', label: 'الحالة' }],
    rows: rows.map((r) => ({ no: r.invoice_no, adv: r.advertiser_name, date: r.invoice_date, total: formatMoney(r.total_minor), col: formatMoney(r.collected_minor),
      out: formatMoney(BigInt(r.total_minor) - BigInt(r.collected_minor)), status: ar(r.status) })),
    summary: [{ label: 'إجمالي الفواتير', value: formatMoney(t.t) }, { label: 'إجمالي المحصّل', value: formatMoney(t.c) }, { label: 'إجمالي المستحق', value: formatMoney(t.t - t.c) }] };
}

// ───────────── Exporters ─────────────
function csvCell(v: unknown) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // CSV/formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(r: Report) {
  const lines = [r.columns.map((c) => csvCell(c.label)).join(','), ...r.rows.map((row) => r.columns.map((c) => csvCell(row[c.key])).join(','))];
  return '﻿' + lines.join('\r\n');
}
export async function toXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Jam3iyati';
  const ws = wb.addWorksheet(r.title.slice(0, 31), { views: [{ rightToLeft: true }] });
  ws.addRow([r.title]).font = { bold: true, size: 14 };
  if (r.subtitle) ws.addRow([r.subtitle]);
  ws.addRow([]);
  const header = ws.addRow(r.columns.map((c) => c.label));
  header.font = { bold: true };
  header.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; });
  for (const row of r.rows) {
    ws.addRow(r.columns.map((c) => {
      const v = row[c.key];
      if (c.money && typeof v === 'string' && /^-?\d+\.\d{3}$/.test(v)) return Number(v); // display only; source values are exact strings
      if (typeof v === 'string' && /^[=+\-@]/.test(v)) return `'${v}`;
      return v ?? '';
    }));
  }
  r.columns.forEach((c, i) => { const col = ws.getColumn(i + 1); col.width = Math.max(12, c.label.length + 4); if (c.money) col.numFmt = '#,##0.000'; });
  if (r.summary) { ws.addRow([]); for (const s of r.summary) ws.addRow([s.label, s.value]); }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export function reportHtml(r: Report, context: string) {
  const body = `<header><div><h1>${escapeHtml(r.title)}</h1><div class="muted">${escapeHtml(context)}${r.subtitle ? ' — ' + escapeHtml(r.subtitle) : ''}</div></div>
    <div style="text-align:left"><div class="brand">جمعيتي | Jam3iyati</div><div class="muted">${escapeHtml(dt(new Date().toISOString()))}</div></div></header>
    ${r.summary ? `<div class="summary">${r.summary.map((s) => `<div class="card"><span class="muted">${escapeHtml(s.label)}</span><b class="num">${escapeHtml(s.value)} د.ل</b></div>`).join('')}</div>` : ''}
    <table><thead><tr>${r.columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>
    ${r.rows.length ? r.rows.map((row) => `<tr>${r.columns.map((c) => `<td class="${c.money ? 'num' : ''}">${escapeHtml(row[c.key])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${r.columns.length}" class="muted">لا توجد بيانات</td></tr>`}
    </tbody></table><footer>تم إنشاء هذا التقرير آلياً من منصة جمعيتي. المبالغ بالدينار الليبي.</footer>`;
  return htmlDocument(r.title, body);
}

async function send(reply: FastifyReply, r: Report, format: string, context: string, filename: string) {
  if (format === 'json') return r;
  if (format === 'csv') { reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${filename}.csv"`); return reply.send(toCsv(r)); }
  if (format === 'xlsx') { reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('Content-Disposition', `attachment; filename="${filename}.xlsx"`); return reply.send(await toXlsx(r)); }
  if (format === 'pdf') { reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `attachment; filename="${filename}.pdf"`); return reply.send(await renderPdf(reportHtml(r, context))); }
  throw badRequest('BAD_FORMAT', 'صيغة غير مدعومة');
}

export function invoiceHtml(inv: ReturnType<typeof invoiceDto>, collections: any[]) {
  const row = (l: string, v: string, num = false) => `<tr><th style="width:40%">${escapeHtml(l)}</th><td class="${num ? 'num' : ''}">${escapeHtml(v)}</td></tr>`;
  const body = `<header><div><div class="brand" style="font-size:22px">جمعيتي</div><div class="muted">إدارة الإعلانات التجارية</div></div>
    <div style="text-align:left"><h1>فاتورة إعلان</h1><div class="num">${escapeHtml(inv.invoiceNo)}</div><div class="muted">الحالة: ${escapeHtml(ar(inv.status))}</div></div></header>
    <div class="summary"><div class="card"><span class="muted">المعلن</span><b>${escapeHtml(inv.advertiser.name)}</b><div class="muted">${escapeHtml(inv.advertiser.contactPerson ?? '')} ${escapeHtml(inv.advertiser.phone ?? '')}</div></div>
    <div class="card"><span class="muted">تاريخ الفاتورة</span><b>${escapeHtml(inv.invoiceDate)}</b><span class="muted">الاستحقاق: ${escapeHtml(inv.dueDate)}</span></div>
    <div class="card"><span class="muted">الرصيد المستحق</span><b class="num">${escapeHtml(inv.outstanding)} د.ل</b></div></div>
    <table>${row('الحملة', inv.campaign.title)}${row('فترة الإعلان من', dt(inv.periodFrom))}${row('فترة الإعلان إلى', dt(inv.periodTo))}
    ${row('أبعاد البانر', `${inv.width} × ${inv.height} بكسل`)}${row('وحدة التسعير', ar(inv.pricingUnit))}${row('المدة القابلة للفوترة', `${inv.billableQuantity} ${ar(inv.pricingUnit)}`)}
    ${row('سعر الوحدة', `${inv.unitPrice} د.ل`, true)}${row('القيمة الإجمالية', `${inv.gross} د.ل`, true)}${row('الخصم', `${inv.discount} د.ل`, true)}${row('رسوم إضافية', `${inv.charges} د.ل`, true)}
    ${row('صافي الفاتورة', `${inv.total} د.ل`, true)}${row('المبلغ المحصّل', `${inv.collected} د.ل`, true)}${row('الرصيد المستحق', `${inv.outstanding} د.ل`, true)}</table>
    ${collections.length ? `<h3>التحصيلات</h3><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>الطريقة</th><th>المرجع</th></tr></thead><tbody>
      ${collections.map((c) => `<tr><td>${escapeHtml(c.collected_on)}</td><td class="num">${escapeHtml(formatMoney(c.amount_minor))}</td><td>${escapeHtml(ar(c.method))}</td><td>${escapeHtml(c.reference ?? '')}</td></tr>`).join('')}</tbody></table>` : ''}
    ${inv.notes ? `<p class="muted">ملاحظات: ${escapeHtml(inv.notes)}</p>` : ''}
    <footer>هذه الفاتورة خاصة بإيرادات الإعلانات وهي منفصلة تماماً عن أموال الجمعيات.</footer>`;
  return htmlDocument(`فاتورة ${inv.invoiceNo}`, body);
}

export default async function reportRoutes(app: FastifyInstance) {
  app.get('/associations/:id/reports', async (req) => {
    const u = requireUser(req);
    const { id } = req.params as { id: string };
    const m = await requireMembership(pool, u, id);
    return { reports: Object.entries(ASSOC_REPORTS).filter(([, v]) => m.role === 'admin' || !v.admin).map(([k]) => k) };
  });

  app.get('/associations/:id/reports/:key', async (req, reply) => {
    const u = requireUser(req);
    const { id, key } = parse(z.object({ id: uuid, key: z.string() }), req.params);
    const q = parse(z.object({ format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'), roundNo: z.coerce.number().int().optional(), userId: uuid.optional() }), req.query);
    const m = await requireMembership(pool, u, id);
    const def = ASSOC_REPORTS[key];
    if (!def) throw notFound('التقرير غير موجود');
    if (def.admin && m.role !== 'admin') throw forbidden('هذا التقرير متاح لمدير الجمعية فقط');
    const a = await one(pool, `SELECT name FROM associations WHERE id = $1`, [id]);
    const r = await def.build(id, u, q, m.role === 'admin');
    if (q.format !== 'json') await audit(pool, { actor: u.id, associationId: id, action: 'report.export', entityType: 'report', entityId: key, data: { format: q.format }, ip: req.ip });
    return send(reply, r, q.format, a.name, `${key}-${new Date().toISOString().slice(0, 10)}`);
  });

  app.get('/admin/reports/ads/:key', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const { key } = parse(z.object({ key: z.string() }), req.params);
    const q = parse(z.object({ format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json') }), req.query);
    const def = AD_REPORTS[key];
    if (!def) throw notFound('التقرير غير موجود');
    const r = await def();
    if (q.format !== 'json') await audit(pool, { actor: u.id, action: 'report.export', entityType: 'report', entityId: `ads/${key}`, data: { format: q.format }, ip: req.ip });
    return send(reply, r, q.format, 'إدارة الإعلانات', `ads-${key}-${new Date().toISOString().slice(0, 10)}`);
  });

  app.get('/admin/invoices/:id/pdf', async (req, reply) => {
    const u = requireSuperAdmin(req);
    const { id } = parse(z.object({ id: uuid }), req.params);
    const i = await one(pool, `${INVOICE_SELECT} WHERE i.id = $1`, [id]);
    if (!i) throw notFound();
    const cols = await many(pool, `SELECT * FROM ad_collections WHERE invoice_id = $1 ORDER BY collected_on`, [id]);
    await audit(pool, { actor: u.id, action: 'ad.invoice_pdf', entityType: 'ad_invoice', entityId: id, ip: req.ip });
    const pdf = await renderPdf(invoiceHtml(invoiceDto(i), cols));
    reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `attachment; filename="${i.invoice_no}.pdf"`);
    return reply.send(pdf);
  });
}
