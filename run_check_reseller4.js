require('./config/env');
const pool = require('./utilities/db');

(async () => {
  // Check reseller 4 details
  const r = await pool.query(`
    SELECT id, reseller_name, partner_type, status, auto_finalize_bill, previous_month_due, current_projected_bill
    FROM resellers WHERE id = 4
  `);
  console.log('=== RESELLER 4 ===');
  console.table(r.rows);

  // Check if a monthly_bill exists for May 2026
  const bill = await pool.query(`
    SELECT * FROM monthly_bills WHERE reseller_id = 4 AND bill_month = '2026-05-01'::date
  `);
  console.log('\n=== MAY 2026 MONTHLY BILL ===');
  console.table(bill.rows.length ? bill.rows : [{ result: 'NO BILL FOUND' }]);

  // Check ALL monthly_bills for reseller 4
  const allBills = await pool.query(`
    SELECT id, bill_month, amount, adjustment, previous_due, created_at
    FROM monthly_bills WHERE reseller_id = 4 ORDER BY bill_month DESC LIMIT 6
  `);
  console.log('\n=== ALL RECENT BILLS FOR RESELLER 4 ===');
  console.table(allBills.rows);

  // Check ALL active resellers and their partner_type
  const allTypes = await pool.query(`
    SELECT id, reseller_name, partner_type, status,
           (SELECT COUNT(*) FROM monthly_bills mb WHERE mb.reseller_id = r.id AND mb.bill_month = '2026-05-01'::date) AS has_may_bill
    FROM resellers r WHERE status = 'active' ORDER BY id
  `);
  console.log('\n=== ALL ACTIVE RESELLERS WITH MAY BILL STATUS ===');
  console.table(allTypes.rows);

  await pool.end();
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
