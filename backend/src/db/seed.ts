/**
 * Seeding.
 *   npm run seed -- --super-admin   creates the first super administrator from
 *                                   SUPERADMIN_NAME / SUPERADMIN_PHONE / SUPERADMIN_PASSWORD (no defaults)
 *   npm run seed -- --demo          (non-production only) creates realistic demo data;
 *                                   password taken from DEMO_PASSWORD.
 */
import { pool, one, tx } from '../lib/db.js';
import { hashPassword, inviteCode } from '../lib/crypto.js';
import { migrate } from './migrate.js';
import { activateAssociation, DEFAULT_PARTIAL_PAYOUT_POLICY, DEFAULT_VOTING_POLICY } from '../modules/associations.js';
import { executeDraw } from '../modules/draws.js';
import { config } from '../config.js';
import { todayTripoli, addMonthsDate } from '../lib/time.js';

function need(name: string) {
  const v = process.env[name];
  if (!v) { console.error(`Missing ${name}`); process.exit(1); }
  return v;
}

async function upsertUser(name: string, phone: string, pw: string, superAdmin = false) {
  const existing = await one(pool, `SELECT id FROM users WHERE phone = $1`, [phone]);
  if (existing) return existing.id as string;
  const r = await one(pool, `INSERT INTO users(full_name, phone, password_hash, is_super_admin, phone_verified_at) VALUES ($1,$2,$3,$4, now()) RETURNING id`,
    [name, phone, await hashPassword(pw), superAdmin]);
  return r.id as string;
}

async function seedSuperAdmin() {
  const pw = need('SUPERADMIN_PASSWORD');
  if (pw.length < 12) { console.error('SUPERADMIN_PASSWORD must be at least 12 characters'); process.exit(1); }
  const id = await upsertUser(need('SUPERADMIN_NAME'), need('SUPERADMIN_PHONE'), pw, true);
  await pool.query(`UPDATE users SET is_super_admin = TRUE WHERE id = $1`, [id]);
  console.log(`super admin ready: ${id}`);
}

async function seedDemo() {
  if (config.isProd) { console.error('Refusing to seed demo data in production'); process.exit(1); }
  const pw = need('DEMO_PASSWORD');
  const superId = await upsertUser('مدير المنصة التجريبي', '0910000000', pw, true);
  const adminId = await upsertUser('سالم الورفلي', '0910000001', pw);
  const names = ['أحمد بن علي', 'فاطمة الزوي', 'محمد الترهوني', 'عائشة المصراتي', 'يوسف القماطي', 'خديجة الفيتوري', 'عمر الشريف', 'مريم بن سعود', 'علي المجبري'];
  const memberIds: string[] = [];
  for (let i = 0; i < names.length; i++) memberIds.push(await upsertUser(names[i], `09200000${String(i + 1).padStart(2, '0')}`, pw));

  const exists = await one(pool, `SELECT id FROM associations WHERE name = 'جمعية الأصدقاء الشهرية'`);
  if (exists) { console.log('demo already seeded'); return; }
  const start = addMonthsDate(todayTripoli(), -1, 5);
  const assoc = await tx(async (c) => {
    const a = await one(c, `INSERT INTO associations(name, description, contribution_minor, currency, slots_count, start_date, due_day, duration_months, draw_method, capacity,
        voting_policy, partial_payout_policy, status, invite_code, created_by)
      VALUES ($1,$2,$3,'LYD',10,$4,5,10,'full',10,$5,$6,'registration_closed',$7,$8) RETURNING *`,
      ['جمعية الأصدقاء الشهرية', 'جمعية شهرية بين الأصدقاء والزملاء بقسط ألف دينار', '1000000', start,
        JSON.stringify(DEFAULT_VOTING_POLICY), JSON.stringify(DEFAULT_PARTIAL_PAYOUT_POLICY), inviteCode(), superId]);
    await c.query(`INSERT INTO memberships(association_id, user_id, role, slots) VALUES ($1,$2,'admin',1)`, [a.id, adminId]);
    for (const m of memberIds) await c.query(`INSERT INTO memberships(association_id, user_id, role, slots) VALUES ($1,$2,'member',1)`, [a.id, m]);
    const admin = { id: adminId, fullName: 'سالم الورفلي', phone: '0910000001', email: null, isSuperAdmin: false, phoneVerified: true };
    await activateAssociation(c, a.id, admin, '127.0.0.1');
    const s = await one(c, `INSERT INTO draw_sessions(association_id, draw_type, countdown_seconds, reveal_interval_ms, created_by) VALUES ($1,'full',3,500,$2) RETURNING id`, [a.id, adminId]);
    await executeDraw(c, a.id, s.id, adminId, '127.0.0.1');
    await c.query(`UPDATE draw_sessions SET status = 'completed', completed_at = now(), reveal_starts_at = now() - interval '1 hour' WHERE id = $1`, [s.id]);
    // Round 1: seven members paid in full (posted to the ledger like an approved payment).
    const r1 = await one(c, `SELECT id FROM rounds WHERE association_id = $1 AND round_no = 1`, [a.id]);
    const contribs = (await c.query(`SELECT id, user_id FROM contributions WHERE round_id = $1 ORDER BY id LIMIT 7`, [r1.id])).rows;
    for (const ct of contribs) {
      const p = await one(c, `INSERT INTO payment_submissions(association_id, contribution_id, user_id, amount_minor, payment_date, method, status, reviewed_by, reviewed_at, transfer_ref)
        VALUES ($1,$2,$3,1000000,$4,'bank_transfer','approved',$5,now(),'TRX-DEMO') RETURNING id`, [a.id, ct.id, ct.user_id, start, adminId]);
      await c.query(`INSERT INTO financial_ledger(association_id, round_id, entry_type, amount_minor, source_table, source_id, created_by) VALUES ($1,$2,'contribution_received',1000000,'payment_submissions',$3,$4)`,
        [a.id, r1.id, p.id, adminId]);
      await c.query(`UPDATE contributions SET amount_paid_minor = 1000000, status = 'fully_paid' WHERE id = $1`, [ct.id]);
    }
    return a;
  });

  // A second association open for registration (to demo invitations).
  await pool.query(`INSERT INTO associations(name, description, contribution_minor, currency, slots_count, start_date, due_day, duration_months, draw_method, capacity,
      voting_policy, partial_payout_policy, status, invite_code, created_by) VALUES ('جمعية موظفي المستشفى','جمعية شهرية بقسط 500 دينار',500000,'LYD',12,$1,10,12,'monthly',12,$2,$3,'registration_open',$4,$5)`,
    [addMonthsDate(todayTripoli(), 1, 10), JSON.stringify(DEFAULT_VOTING_POLICY), JSON.stringify(DEFAULT_PARTIAL_PAYOUT_POLICY), 'HOSP2026', superId]);
  const a2 = await one(pool, `SELECT id FROM associations WHERE invite_code = 'HOSP2026'`);
  await pool.query(`INSERT INTO memberships(association_id, user_id, role, slots) VALUES ($1,$2,'admin',0)`, [a2.id, adminId]);

  const adv = await one(pool, `INSERT INTO advertisers(name, contact_person, phone, email, address) VALUES ('شركة المدار للاتصالات','نوري بن عامر','0912223344','ads@example.ly','طرابلس - شارع الجمهورية') RETURNING id`);
  await pool.query(`INSERT INTO ad_rate_cards(placement_code, size_code, pricing_unit, unit_price_minor) VALUES
    ('home_top','horizontal','day',50000),('home_top','horizontal','month',1200000),('association_footer','small','day',30000),('notifications','square','month',800000)
    ON CONFLICT DO NOTHING`);
  console.log(`demo seeded. association ${assoc.id}, advertiser ${adv.id}. Login phones: 0910000000 (super), 0910000001 (association admin), 0920000001.. (members)`);
}

async function main() {
  await migrate();
  if (process.argv.includes('--super-admin')) await seedSuperAdmin();
  if (process.argv.includes('--demo')) await seedDemo();
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
