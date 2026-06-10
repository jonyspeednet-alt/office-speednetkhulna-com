require('./config/env');
const pool = require('./utilities/db');

const JUN_YM = '2026-06';

(async () => {
  console.log('=== JUNE 2026 COMMISSION LOGS DETAILS ===');
  const juneLogs = await pool.query(`
    SELECT ccl.*, r.reseller_name
    FROM channel_commission_logs ccl
    JOIN resellers r ON r.id = ccl.reseller_id
    WHERE ccl.month = $1
    ORDER BY ccl.reseller_id
  `, [JUN_YM]);
  console.table(juneLogs.rows);

  console.log('\n=== JUNE 2026 USER PAYMENTS PER CHANNEL PARTNER ===');
  const payments = await pool.query(`
    SELECT 
      cup.reseller_id,
      r.reseller_name,
      COUNT(*)::int AS user_count,
      SUM(cup.amount_due)::numeric AS total_due,
      SUM(cup.amount_paid)::numeric AS total_paid,
      SUM(cup.realized_amount)::numeric AS total_realized,
      SUM(cup.deferred_amount)::numeric AS total_deferred
    FROM channel_user_payments cup
    JOIN resellers r ON r.id = cup.reseller_id
    WHERE cup.service_period = ($1 || '-01')::date
    GROUP BY cup.reseller_id, r.reseller_name
    ORDER BY cup.reseller_id
  `, [JUN_YM]);
  console.table(payments.rows);

  console.log('\n=== ALL CHANNEL PARTNERS WITH JUNE STATUS ===');
  const summary = await pool.query(`
    SELECT 
      r.id,
      r.reseller_name,
      r.previous_month_due,
      COALESCE(ccl.total_collection, 0)::numeric AS june_collection,
      COALESCE(ccl.net_commission, 0)::numeric AS june_net_commission,
      COALESCE(ccl.status, 'NO LOG') AS june_log_status,
      mb.id AS may_bill_id,
      mb.amount AS may_bill_amount
    FROM resellers r
    LEFT JOIN channel_commission_logs ccl ON ccl.reseller_id = r.id AND ccl.month = $1
    LEFT JOIN monthly_bills mb ON mb.reseller_id = r.id AND mb.bill_month = '2026-05-01'::date
    WHERE r.partner_type = 'channel_partner' AND r.status = 'active'
    ORDER BY r.id
  `, [JUN_YM]);
  console.table(summary.rows);

  await pool.end();
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
