/**
 * Migration runner — billing schema standardization.
 *
 * NOTE: The migration was already applied manually via the SSH tunnel
 * because the app user (${DB_USER}) lacks ALTER TABLE on owner-
 * owned tables. Two SQL files were used:
 *
 *   1. server/migrations/20260613_partA_appuser.sql  (as ${DB_USER})
 *   2. server/migrations/20260613_partB_owner.sql    (as speeuvmq)
 *
 * Phase 1.4 function:
 *   3. server/migrations/20260613_phase14_function.sql (as speeuvmq)
 *
 * This script is kept for reference / CI only.
 */
const { loadEnv } = require('../utilities/envLoader');
loadEnv();

const pool = require('../utilities/db');

(async () => {
  // Verify what was applied
  console.log(`Connected to ${(await pool.query('SELECT current_database() AS db')).rows[0].db}`);

  const checks = await pool.query(`
    SELECT
      (SELECT is_nullable FROM information_schema.columns
       WHERE table_name='billing_logs' AND column_name='log_type') = 'NO' AS log_type_not_null,
      (SELECT EXISTS (SELECT 1 FROM information_schema.table_constraints
       WHERE table_schema='public' AND constraint_type='UNIQUE'
         AND table_name='monthly_bills')) AS monthly_bills_unique,
      (SELECT EXISTS (SELECT 1 FROM information_schema.table_constraints
       WHERE table_schema='public' AND constraint_name='billing_logs_reseller_id_fkey')) AS billing_logs_fk,
      (SELECT EXISTS (SELECT 1 FROM information_schema.table_constraints
       WHERE table_schema='public' AND constraint_name='monthly_bills_reseller_id_fkey')) AS monthly_bills_fk,
      (SELECT EXISTS (SELECT 1 FROM information_schema.table_constraints
       WHERE table_schema='public' AND constraint_name='channel_commission_logs_reseller_id_fkey')) AS channel_commission_fk,
      (SELECT EXISTS (SELECT 1 FROM pg_indexes
       WHERE schemaname='public' AND indexname='idx_billing_logs_log_type')) AS log_type_idx,
      (SELECT EXISTS (SELECT 1 FROM pg_indexes
       WHERE schemaname='public' AND indexname='idx_monthly_bills_reseller_bill_month_desc')) AS monthly_bills_idx,
      (SELECT EXISTS (SELECT 1 FROM pg_proc
       WHERE proname='fn_reseller_previous_due')) AS fn_exists
  `);

  console.table(checks.rows[0]);
  await pool.end();
  process.exit(0);
})().catch(async err => {
  console.error('Check failed:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
