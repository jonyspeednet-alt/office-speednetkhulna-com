require('./config/env');
const pool = require('./utilities/db');

const MAY_DATE = '2026-05-01';
const MAY_YM   = '2026-05';

(async () => {
  console.log('=== UPDATE previous_month_due FOR DISTRIBUTION PARTNERS ===');
  const logTypeExpr = `COALESCE(to_jsonb(bl)->>\'log_type\', CASE WHEN LOWER(COALESCE(bl.change_desc,\'\')) LIKE \'discount:%\' THEN \'discount\' WHEN COALESCE(bl.transaction_amount,0) > 0 THEN \'payment\' ELSE \'adjustment\' END)`;

  const dpList = await pool.query(`
    SELECT id, reseller_name FROM resellers
    WHERE status = 'active' AND partner_type = 'distribution_partner'
    ORDER BY id
  `);

  for (const r of dpList.rows) {
    const billRes = await pool.query(
      `SELECT amount, adjustment, previous_due FROM monthly_bills WHERE reseller_id=$1 AND bill_month=$2::date`,
      [r.id, MAY_DATE]
    );
    if (!billRes.rows.length) {
      console.log(`[SKIP] ${r.id} (${r.reseller_name}): no May bill`);
      continue;
    }
    const bill = billRes.rows[0];

    const logsRes = await pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN ${logTypeExpr} IN ('payment','discount') THEN bl.transaction_amount ELSE 0 END),0)::numeric AS paid_discount,
        COALESCE(SUM(CASE WHEN ${logTypeExpr} IN ('product','product_charge','charge') THEN bl.transaction_amount ELSE 0 END),0)::numeric AS product_charges
      FROM billing_logs bl
      WHERE bl.reseller_id=$1 AND TO_CHAR(COALESCE(bl.effective_date, bl.created_at), 'YYYY-MM') = $2
    `, [r.id, MAY_YM]);

    const logs = logsRes.rows[0];
    const newDue = Number(bill.previous_due) + Number(bill.amount) + Number(bill.adjustment)
                 + Number(logs.product_charges) - Number(logs.paid_discount);

    await pool.query(
      `UPDATE resellers SET previous_month_due=$1, last_activity_date=NOW() WHERE id=$2`,
      [Math.round(newDue * 100) / 100, r.id]
    );
    console.log(`[OK] ${r.id} (${r.reseller_name}): previous_month_due = ${newDue.toFixed(2)} (prev_due=${bill.previous_due}, bill=${bill.amount}, paid=${logs.paid_discount})`);
  }

  console.log('\n=== FINAL STATE ===');
  const final = await pool.query(`
    SELECT id, reseller_name, previous_month_due, current_projected_bill
    FROM resellers WHERE partner_type = 'distribution_partner' AND status='active'
    ORDER BY id
  `);
  console.table(final.rows);

  await pool.end();
  console.log('\n=== ALL DONE ===');
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
