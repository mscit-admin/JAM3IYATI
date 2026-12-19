import { pool, many, tx } from './lib/db.js';
import { Notifier } from './lib/notify.js';
import { formatMoney } from './lib/money.js';
import { todayTripoli } from './lib/time.js';
import { syncAdSchedules } from './modules/ads.js';
import { closeExpiredVotes } from './modules/governance.js';
import { sessionView } from './modules/draws.js';
import { syncSubscriptions } from './modules/plans.js';

async function once(key: string) {
  const r = await pool.query(`INSERT INTO job_runs(key) VALUES ($1) ON CONFLICT DO NOTHING`, [key]);
  return (r.rowCount ?? 0) > 0;
}

export async function runJobs(log: (m: string) => void = () => {}) {
  const client = await pool.connect();
  try {
    // Only one instance runs the jobs at a time.
    const lock = await client.query(`SELECT pg_try_advisory_lock(424242) AS ok`);
    if (!lock.rows[0].ok) return;
    try {
      const today = todayTripoli();
      const ads = await syncAdSchedules();
      await syncSubscriptions(pool, once);
      await closeExpiredVotes();
      const od = await pool.query(`UPDATE contributions SET status = 'overdue', updated_at = now() WHERE due_date < $1::date AND amount_paid_minor < amount_due_minor
        AND status IN ('unpaid','partially_paid')`, [today]);
      for (const s of await many(pool, `SELECT id FROM draw_sessions WHERE status = 'live'`)) await sessionView(pool, s.id);

      // Private due-date reminders (3 days before and on the due date).
      const due = await many(pool, `SELECT ct.id, ct.user_id, ct.association_id, ct.due_date, ct.amount_due_minor - ct.amount_paid_minor AS rem, r.round_no, a.name
        FROM contributions ct JOIN rounds r ON r.id = ct.round_id JOIN associations a ON a.id = ct.association_id
        WHERE a.status = 'active' AND ct.amount_paid_minor < ct.amount_due_minor AND ct.due_date IN ($1::date, $1::date + 3)`, [today]);
      const n = new Notifier(pool);
      for (const c of due) {
        if (!(await once(`due:${c.id}:${today}`))) continue;
        await n.add({ userId: c.user_id, associationId: c.association_id, type: 'contribution_due', title: c.due_date === today ? 'القسط مستحق اليوم' : 'اقترب موعد القسط',
          body: `${formatMoney(c.rem)} د.ل عن الدورة ${c.round_no} في "${c.name}" — الاستحقاق ${c.due_date}`, link: `/associations/${c.association_id}/my/contributions` });
      }
      // Advertising: expiring campaigns & overdue invoices → super administrators.
      const supers = (await many(pool, `SELECT id FROM users WHERE is_super_admin AND status = 'active'`)).map((r) => r.id);
      for (const ad of await many(pool, `SELECT id, title, ends_at FROM advertisements WHERE publication_status = 'active' AND ends_at BETWEEN now() AND now() + interval '3 days'`)) {
        if (await once(`ad-expiring:${ad.id}`)) await n.addMany(supers, { type: 'ad_expiring', title: 'إعلان على وشك الانتهاء', body: `${ad.title} ينتهي قريباً`, link: `/admin/ads/${ad.id}` });
      }
      for (const inv of await many(pool, `SELECT id, invoice_no, total_minor - collected_minor AS out FROM ad_invoices WHERE status = 'overdue'`)) {
        if (await once(`inv-overdue:${inv.id}:${today}`)) await n.addMany(supers, { type: 'ad_invoice_overdue', title: 'فاتورة إعلان متأخرة', body: `${inv.invoice_no}: مستحق ${formatMoney(inv.out)} د.ل`, link: `/admin/invoices/${inv.id}` });
      }
      n.flush();
      if (ads.activated || ads.expired || od.rowCount) log(`jobs: ads +${ads.activated}/-${ads.expired}, overdue contributions ${od.rowCount}`);
    } finally {
      await client.query(`SELECT pg_advisory_unlock(424242)`);
    }
  } finally {
    client.release();
  }
}

export function startJobs(log: (m: string) => void) {
  const t = setInterval(() => runJobs(log).catch((e) => log(`jobs error: ${e.message}`)), 60_000);
  t.unref();
  runJobs(log).catch((e) => log(`jobs error: ${e.message}`));
  return () => clearInterval(t);
}
