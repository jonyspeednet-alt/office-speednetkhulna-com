require('./config/env');
const pool = require('./utilities/db');

const MAY_YM = '2026-05';
const MAY_DATE = '2026-05-01';
const JUN_YM = '2026-06';

(async () => {
  // ─── STEP 1: Update previous_month_due for all channel partners ───────────
  console.log('=== STEP 1: Update previous_month_due based on May finalized bills ===');

  // For each channel partner:
  //   new_previous_due = may_bill.previous_due + may_bill.amount + may_bill.adjustment
  //                    + product charges in May - payments in May - discounts in May
  const logTypeExpr = `COALESCE(to_jsonb(bl)->>\'log_type\', CASE WHEN LOWER(COALESCE(bl.change_desc,\'\')) LIKE \'discount:%\' THEN \'discount\' WHEN COALESCE(bl.transaction_amount,0) > 0 THEN \'payment\' ELSE \'adjustment\' END)`;

  const cpResellers = await pool.query(`
    SELECT id, reseller_name FROM resellers 
    WHERE status = 'active' AND partner_type = 'channel_partner'
  `);

  for (const r of cpResellers.rows) {
    // Get May finalized bill
    const billRes = await pool.query(
      `SELECT amount, adjustment, previous_due FROM monthly_bills WHERE reseller_id=$1 AND bill_month=$2::date`,
      [r.id, MAY_DATE]
    );
    if (billRes.rows.length === 0) {
      console.log(`[SKIP] Reseller ${r.id} (${r.reseller_name}): no May bill found`);
      continue;
    }
    const bill = billRes.rows[0];

    // Get payments, discounts, product charges made IN May
    const logsRes = await pool.query(`
      SELECT 
        COALESCE(SUM(CASE WHEN ${logTypeExpr} IN ('payment') THEN bl.transaction_amount ELSE 0 END),0)::numeric AS paid,
        COALESCE(SUM(CASE WHEN ${logTypeExpr} = 'discount' THEN bl.transaction_amount ELSE 0 END),0)::numeric AS discount,
        COALESCE(SUM(CASE WHEN ${logTypeExpr} IN ('product','product_charge','charge') THEN bl.transaction_amount ELSE 0 END),0)::numeric AS product_charges
      FROM billing_logs bl
      WHERE bl.reseller_id=$1 AND TO_CHAR(COALESCE(bl.effective_date, bl.created_at), 'YYYY-MM') = $2
    `, [r.id, MAY_YM]);

    const logs = logsRes.rows[0];
    const newDue = Number(bill.previous_due) + Number(bill.amount) + Number(bill.adjustment)
                 + Number(logs.product_charges) - Number(logs.paid) - Number(logs.discount);

    await pool.query(
      `UPDATE resellers SET previous_month_due=$1, last_activity_date=NOW() WHERE id=$2`,
      [Math.round(newDue * 100) / 100, r.id]
    );
    console.log(`[OK] Reseller ${r.id} (${r.reseller_name}): previous_month_due = ${newDue.toFixed(2)} (bill=${bill.amount}, paid=${logs.paid}, discount=${logs.discount})`);
  }

  // ─── STEP 2: Check June 2026 commission logs ───────────────────────────────
  console.log('\n=== STEP 2: Check June 2026 commission logs ===');
  const juneLogs = await pool.query(`
    SELECT ccl.id, ccl.reseller_id, r.reseller_name, ccl.month, ccl.total_collection, ccl.net_commission, ccl.status
    FROM channel_commission_logs ccl
    JOIN resellers r ON r.id = ccl.reseller_id
    WHERE ccl.month = $1
    ORDER BY ccl.reseller_id
  `, [JUN_YM]);

  if (juneLogs.rows.length === 0) {
    console.log('No June 2026 commission logs found. They will be generated on Day 5 of July (or manually).');
  } else {
    console.table(juneLogs.rows);
  }

  // ─── STEP 3: Show updated resellers ───────────────────────────────────────
  console.log('\n=== STEP 3: Updated channel partners (previous_month_due) ===');
  const updated = await pool.query(`
    SELECT id, reseller_name, previous_month_due, current_projected_bill
    FROM resellers 
    WHERE partner_type = 'channel_partner'
    ORDER BY id
  `);
  console.table(updated.rows);

  await pool.end();
  console.log('\n=== ALL DONE ===');
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
