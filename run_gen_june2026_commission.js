require('./config/env');
const pool = require('./utilities/db');
const { initialize } = require('./controllers/reseller/dbSetup');

const JUN_YM = '2026-06';

// Inline generateCommissionInternal using the same logic as channelPartnerController.js
async function generateCommissionInternal(resellerId, month) {
  const monthToDateSql = (p) => `(${p} || '-01')::date`;

  const resellerResult = await pool.query(
    `SELECT r.id,
            COALESCE(
              (SELECT cpps.profit_share_percentage FROM channel_partner_profile_settings cpps WHERE cpps.reseller_id = r.id),
              (SELECT ccl.profit_share_pct FROM channel_commission_logs ccl WHERE ccl.reseller_id = r.id ORDER BY ccl.created_at DESC LIMIT 1),
              0
            )::numeric AS profit_share_pct
     FROM resellers r WHERE r.id = $1`,
    [resellerId],
  );
  if (!resellerResult.rows.length) return null;

  const profitPct = Number(resellerResult.rows[0].profit_share_pct || 0);

  const collectionResult = await pool.query(
    `SELECT
      COUNT(*) AS total_users,
      COUNT(*) FILTER (WHERE amount_paid > 0) AS paying_users,
      COALESCE(SUM(amount_paid), 0)::numeric AS total_collected,
      COALESCE(SUM(realized_amount), 0)::numeric AS total_realized,
      COALESCE(SUM(deferred_amount), 0)::numeric AS total_deferred
     FROM channel_user_payments
     WHERE reseller_id = $1 AND service_period = ${monthToDateSql('$2')}`,
    [resellerId, month],
  );
  const stats = collectionResult.rows[0] || {};
  const totalCollected  = Number(stats.total_collected  || 0);
  const totalRealized   = Number(stats.total_realized   || 0);
  const totalDeferred   = Number(stats.total_deferred   || 0);
  const grossCommission = Math.round((totalRealized * (profitPct / 100)) * 100) / 100;

  const advancesResult = await pool.query(
    `SELECT COALESCE(SUM(advance_amount), 0)::numeric AS total_advances
     FROM channel_partner_advances
     WHERE reseller_id = $1
     AND advance_month = TO_DATE($2 || '-01', 'YYYY-MM-DD')
     AND settlement_status IN ('pending_adjustment', 'adjusted')`,
    [resellerId, month],
  );
  const partnerAdvances   = Number(advancesResult.rows[0]?.total_advances || 0);
  const productDeduction  = 0; // simplified - no product deductions for fresh logs

  // previous_balance = closing_balance of most recent PREVIOUS commission log
  const prevBalanceResult = await pool.query(
    `SELECT COALESCE(closing_balance, 0)::numeric AS balance
     FROM channel_commission_logs
     WHERE reseller_id = $1 AND month < $2
     ORDER BY month DESC LIMIT 1`,
    [resellerId, month],
  );
  const previousBalance = Number(prevBalanceResult.rows[0]?.balance || 0);

  const existingPaidResult = await pool.query(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM channel_commission_payments
     WHERE reseller_id = $1 AND commission_log_id IN (
       SELECT id FROM channel_commission_logs WHERE reseller_id = $1 AND month = $2
     )`,
    [resellerId, month],
  );
  const alreadyPaid = Number(existingPaidResult.rows[0]?.total || 0);

  const netCommission = Math.round((grossCommission - partnerAdvances - productDeduction - totalDeferred) * 100) / 100;
  const totalPayable  = Math.round((netCommission + previousBalance) * 100) / 100;
  const closingBalance = Math.round((totalPayable - alreadyPaid) * 100) / 100;

  const paymentStatus =
    alreadyPaid >= totalPayable && totalPayable > 0 ? 'paid'
    : alreadyPaid > 0 ? 'partial'
    : 'pending';

  const result = await pool.query(
    `INSERT INTO channel_commission_logs
      (reseller_id, month, total_users, paying_users, total_collection,
       profit_share_pct, gross_commission, partner_advances, product_deduction,
       deferred_amount, adjustments, deductions, net_commission, previous_balance, total_payable,
       paid_amount, closing_balance, payment_status, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, 0, $11, $12, $13, $14, $15, $16, 'draft')
     ON CONFLICT (reseller_id, month) DO UPDATE SET
       total_users = EXCLUDED.total_users,
       paying_users = EXCLUDED.paying_users,
       total_collection = EXCLUDED.total_collection,
       profit_share_pct = EXCLUDED.profit_share_pct,
       gross_commission = EXCLUDED.gross_commission,
       partner_advances = EXCLUDED.partner_advances,
       product_deduction = EXCLUDED.product_deduction,
       deferred_amount = EXCLUDED.deferred_amount,
       net_commission = EXCLUDED.gross_commission - EXCLUDED.partner_advances - EXCLUDED.product_deduction
         - EXCLUDED.deferred_amount
         + COALESCE(channel_commission_logs.adjustments, 0) - COALESCE(channel_commission_logs.deductions, 0),
       previous_balance = EXCLUDED.previous_balance,
       total_payable = EXCLUDED.gross_commission - EXCLUDED.partner_advances - EXCLUDED.product_deduction
         - EXCLUDED.deferred_amount
         + COALESCE(channel_commission_logs.adjustments, 0) - COALESCE(channel_commission_logs.deductions, 0) + EXCLUDED.previous_balance,
       paid_amount = $14,
       closing_balance = EXCLUDED.gross_commission - EXCLUDED.partner_advances - EXCLUDED.product_deduction
         - EXCLUDED.deferred_amount
         + COALESCE(channel_commission_logs.adjustments, 0) - COALESCE(channel_commission_logs.deductions, 0) + EXCLUDED.previous_balance - $14,
       payment_status = $16,
       updated_at = NOW()
     RETURNING *`,
    [
      resellerId, month,
      Number(stats.total_users || 0), Number(stats.paying_users || 0),
      totalCollected, profitPct, grossCommission, partnerAdvances, productDeduction,
      totalDeferred, netCommission, previousBalance, totalPayable,
      alreadyPaid, closingBalance, paymentStatus,
    ],
  );
  return result.rows[0];
}

(async () => {
  await initialize();

  console.log(`=== GENERATING/REFRESHING JUNE 2026 COMMISSION LOGS ===`);
  const cpList = await pool.query(
    `SELECT id, reseller_name FROM resellers WHERE status='active' AND partner_type='channel_partner' ORDER BY id`
  );
  console.log(`Found ${cpList.rows.length} active channel partners\n`);

  for (const r of cpList.rows) {
    try {
      const result = await generateCommissionInternal(r.id, JUN_YM);
      if (result) {
        console.log(`[OK] ${r.id} (${r.reseller_name}): total_collection=${result.total_collection}, gross_commission=${result.gross_commission}, net_commission=${result.net_commission}, previous_balance=${result.previous_balance}, total_payable=${result.total_payable}, status=${result.status}`);
      } else {
        console.log(`[SKIP] ${r.id} (${r.reseller_name}): reseller not found`);
      }
    } catch (e) {
      console.error(`[ERROR] ${r.id} (${r.reseller_name}): ${e.message}`);
    }
  }

  console.log('\n=== FINAL JUNE 2026 COMMISSION LOG STATE ===');
  const final = await pool.query(`
    SELECT ccl.reseller_id, r.reseller_name, ccl.total_collection, ccl.gross_commission,
           ccl.net_commission, ccl.previous_balance, ccl.total_payable, ccl.closing_balance, ccl.status
    FROM channel_commission_logs ccl
    JOIN resellers r ON r.id = ccl.reseller_id
    WHERE ccl.month = $1
    ORDER BY ccl.reseller_id
  `, [JUN_YM]);
  console.table(final.rows);

  await pool.end();
  console.log('\n=== ALL DONE ===');
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
