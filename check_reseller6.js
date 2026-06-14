require('./config/env');
const pool = require('./utilities/db');

(async () => {
  try {
    // Check reseller 6 details
    const r = await pool.query(`
      SELECT id, reseller_name, company_name, partner_type, status, auto_finalize_bill, joining_date, created_at
      FROM resellers WHERE id = 6
    `);
    console.log('=== RESELLER 6 ===');
    console.table(r.rows);

    // Check ALL monthly_bills for reseller 6
    const allBills = await pool.query(`
      SELECT id, bill_month, amount, adjustment, previous_due, bill_details, created_at
      FROM monthly_bills WHERE reseller_id = 6 ORDER BY bill_month DESC
    `);
    console.log('\n=== ALL BILLS FOR RESELLER 6 ===');
    console.table(allBills.rows);

    // Check billing_logs for reseller 6
    const logs = await pool.query(`
      SELECT id, transaction_amount, change_desc, effective_date, created_at, log_type
      FROM billing_logs WHERE reseller_id = 6 ORDER BY effective_date DESC
    `);
    console.log('\n=== ALL BILLING LOGS FOR RESELLER 6 ===');
    console.table(logs.rows);

    // Check fn_reseller_previous_due for each month
    const months = ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01'];
    for (const m of months) {
      const pd = await pool.query('SELECT fn_reseller_previous_due(6, $1::date) AS prev_due', [m]);
      console.log('Previous due for ' + m + ': ' + pd.rows[0].prev_due);
    }

    await pool.end();
  } catch (err) {
    console.error('Error:', err.message);
    await pool.end();
  }
})();