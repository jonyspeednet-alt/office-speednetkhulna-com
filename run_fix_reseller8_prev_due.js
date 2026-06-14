/**
 * Fix Reseller 8's April bill previous_due
 *
 * Root cause: finalizeResellerBill recalculated previous_due from scratch
 * using SUM(amount + adj) - SUM(payments), which MISSED the initial
 * opening balance (314,742 from the first bill's previous_due).
 *
 * Expected previous_due for April (bill_month='2026-05-01'):
 *   = March's closing balance
 *   = March bill.previous_due (360,567.49) + March bill.amount (496,040) + March adj (0)
 *     - payments made between March bill and April bill (451,000 in March)
 *   = 360,567.49 + 496,040 + 0 - 451,000
 *   = 405,607.49
 *
 * Stored value: 45,865.49 (WRONG)
 *
 * This script:
 * 1. Updates monthly_bills.previous_due to 405,607.49
 * 2. Recalculates resellers.previous_month_due
 */

require('./config/env');
const pool = require('./utilities/db');

(async () => {
  console.log('=== FIX RESELLER 8 PREVIOUS DUE ===\n');

  const resellerId = 8;

  // 1. Get the March bill (the one BEFORE April)
  const marBill = await pool.query(
    `SELECT id, previous_due, amount, adjustment, bill_month
     FROM monthly_bills
     WHERE reseller_id = $1 AND bill_month = '2026-04-01'`,
    [resellerId]
  );

  if (!marBill.rows.length) {
    console.error('ERROR: March bill not found');
    process.exit(1);
  }

  const mb = marBill.rows[0];
  // March closing = previous_due + amount + adjustment
  // March had 451,000 in payments accounted for in April's previous_due calculation
  // The payments happened IN March, so they need to be subtracted from the closing
  // to get the correct carry-forward into April

  // Get payments made in March (effective_date in March)
  const marPayments = await pool.query(
    `SELECT COALESCE(SUM(transaction_amount), 0) AS total_paid
     FROM billing_logs
     WHERE reseller_id = $1
       AND TO_CHAR(COALESCE(effective_date, created_at), 'YYYY-MM') = '2026-03'
       AND COALESCE(log_type,
         CASE WHEN LOWER(COALESCE(change_desc,'')) LIKE 'discount:%' THEN 'discount'
              WHEN COALESCE(transaction_amount,0) > 0 THEN 'payment'
              ELSE 'adjustment' END) IN ('payment', 'discount')`,
    [resellerId]
  );
  const marPaid = Number(marPayments.rows[0]?.total_paid || 0);

  const expectedPrevDue = Number(mb.previous_due) + Number(mb.amount) + Number(mb.adjustment) - marPaid;
  console.log(`March bill: previous_due=${mb.previous_due}, amount=${mb.amount}, adj=${mb.adjustment}`);
  console.log(`March payments: ${marPaid}`);
  console.log(`Expected April previous_due = ${mb.previous_due} + ${mb.amount} + ${mb.adjustment} - ${marPaid} = ${expectedPrevDue.toFixed(2)}`);

  // Check current April bill
  const aprBill = await pool.query(
    `SELECT id, previous_due, amount, adjustment
     FROM monthly_bills
     WHERE reseller_id = $1 AND bill_month = '2026-05-01'`,
    [resellerId]
  );

  if (!aprBill.rows.length) {
    console.error('ERROR: April bill not found');
    process.exit(1);
  }

  const ab = aprBill.rows[0];
  console.log(`\nCurrent April bill: previous_due=${ab.previous_due}, amount=${ab.amount}`);
  console.log(`Difference: expected=${expectedPrevDue.toFixed(2)}, current=${ab.previous_due}, gap=${(expectedPrevDue - Number(ab.previous_due)).toFixed(2)}`);

  // 2. UPDATE the April bill's previous_due
  console.log('\nUpdating monthly_bills.previous_due...');
  await pool.query(
    `UPDATE monthly_bills SET previous_due = $1 WHERE id = $2`,
    [Math.round(expectedPrevDue * 100) / 100, ab.id]
  );
  console.log(`✓ monthly_bills.id=${ab.id} previous_due: ${ab.previous_due} → ${expectedPrevDue.toFixed(2)}`);

  // 3. Recalculate resellers.previous_month_due
  // Get May (current billing month) payments to compute net due
  const mayPayments = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN COALESCE(log_type,
         CASE WHEN LOWER(COALESCE(change_desc,'')) LIKE 'discount:%' THEN 'discount'
              WHEN COALESCE(transaction_amount,0) > 0 THEN 'payment'
              ELSE 'adjustment' END) IN ('payment','discount') THEN transaction_amount ELSE 0 END), 0) AS paid_discount,
       COALESCE(SUM(CASE WHEN COALESCE(log_type,
         CASE WHEN LOWER(COALESCE(change_desc,'')) LIKE 'discount:%' THEN 'discount'
              WHEN COALESCE(transaction_amount,0) > 0 THEN 'payment'
              ELSE 'adjustment' END) IN ('product','product_charge','charge') THEN transaction_amount ELSE 0 END), 0) AS product_charges
     FROM billing_logs
     WHERE reseller_id = $1
       AND TO_CHAR(COALESCE(effective_date, created_at), 'YYYY-MM') = '2026-05'`,
    [resellerId]
  );

  const mp = mayPayments.rows[0];
  const mayPaid = Number(mp?.paid_discount || 0);
  const mayProduct = Number(mp?.product_charges || 0);

  // resellers.previous_month_due = April closing + May product - May payments
  const newPrevMonthDue = expectedPrevDue + Number(ab.amount) + Number(ab.adjustment) + mayProduct - mayPaid;
  console.log(`\nMay payments: ${mayPaid}, May product charges: ${mayProduct}`);
  console.log(`New resellers.previous_month_due = ${expectedPrevDue.toFixed(2)} + ${ab.amount} + ${ab.adjustment} + ${mayProduct} - ${mayPaid} = ${newPrevMonthDue.toFixed(2)}`);

  await pool.query(
    `UPDATE resellers SET previous_month_due = $1, last_activity_date = NOW() WHERE id = $2`,
    [Math.round(newPrevMonthDue * 100) / 100, resellerId]
  );
  console.log(`✓ resellers.id=${resellerId} previous_month_due set to ${newPrevMonthDue.toFixed(2)}`);

  // 4. Also fix the chain of all subsequent bills to ensure correctness
  console.log('\n--- Fixing subsequent bill chain ---');
  const allBills = await pool.query(
    `SELECT id, bill_month, previous_due, amount, adjustment
     FROM monthly_bills
     WHERE reseller_id = $1
     ORDER BY bill_month ASC`,
    [resellerId]
  );

  let runningPrevDue = 0;
  for (const bill of allBills.rows) {
    // Get payments between this bill's month and the next
    console.log(`\nBill ${bill.id} (${String(bill.bill_month).slice(0, 10)}): stored previous_due=${bill.previous_due}`);

    if (bill.id === ab.id) {
      // Already fixed above
      runningPrevDue = expectedPrevDue;
      console.log(`  Using corrected value: ${runningPrevDue.toFixed(2)}`);
      continue;
    }

    // For the first bill, use stored previous_due as the starting point
    if (runningPrevDue === 0 && String(bill.bill_month).slice(0, 7) === '2026-01') {
      runningPrevDue = Number(bill.previous_due);
      console.log(`  First bill: opening balance = ${runningPrevDue.toFixed(2)}`);
      continue;
    }

    // For other bills, check if stored value matches expected carry-forward
    const expected = runningPrevDue;
    const diff = expected - Number(bill.previous_due);
    if (Math.abs(diff) > 0.01) {
      console.log(`  MISMATCH: expected ${expected.toFixed(2)}, stored ${bill.previous_due}, diff ${diff.toFixed(2)}`);
      await pool.query(
        `UPDATE monthly_bills SET previous_due = $1 WHERE id = $2`,
        [Math.round(expected * 100) / 100, bill.id]
      );
      console.log(`  → Fixed to ${expected.toFixed(2)}`);
    } else {
      console.log(`  OK: ${bill.previous_due}`);
    }

    runningPrevDue = Number(bill.previous_due) + Number(bill.amount) + Number(bill.adjustment);
  }

  // 5. Verify
  console.log('\n=== VERIFICATION ===');
  const verifyBills = await pool.query(
    `SELECT id, bill_month, previous_due, amount, adjustment
     FROM monthly_bills WHERE reseller_id = $1
     ORDER BY bill_month ASC`,
    [resellerId]
  );
  console.table(verifyBills.rows);

  const verifyReseller = await pool.query(
    `SELECT id, reseller_name, previous_month_due, current_projected_bill
     FROM resellers WHERE id = $1`,
    [resellerId]
  );
  console.table(verifyReseller.rows);

  console.log('\n=== DONE ===');
  await pool.end();
  process.exit(0);
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
