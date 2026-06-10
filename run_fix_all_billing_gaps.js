require('./config/env');
const pool = require('./utilities/db');
const { initialize } = require('./controllers/reseller/dbSetup');
const { finalizeResellerBill } = require('./controllers/reseller/billing');

// Generate list of YYYY-MM strings between two dates (inclusive)
function monthRange(startYm, endYm) {
  const months = [];
  let [sy, sm] = startYm.split('-').map(Number);
  const [ey, em] = endYm.split('-').map(Number);
  while (sy < ey || (sy === ey && sm <= em)) {
    months.push(`${sy}-${String(sm).padStart(2, '0')}`);
    sm++;
    if (sm > 12) { sm = 1; sy++; }
  }
  return months;
}

// The last month we should have finalized (May 2026 = current month - 1)
const LAST_FINALIZED_MONTH = '2026-05';
const EARLIEST_BILLING_MONTH = '2025-07'; // Don't go further back than this

(async () => {
  await initialize();

  // Get all active resellers
  const resellers = await pool.query(`
    SELECT r.id, r.reseller_name, r.partner_type, r.status,
           r.joining_date,
           (SELECT TO_CHAR(MIN(mb.bill_month), 'YYYY-MM') FROM monthly_bills mb WHERE mb.reseller_id = r.id) AS first_bill_month,
           (SELECT TO_CHAR(MAX(mb.bill_month), 'YYYY-MM') FROM monthly_bills mb WHERE mb.reseller_id = r.id) AS last_bill_month,
           (SELECT COUNT(*) FROM monthly_bills mb WHERE mb.reseller_id = r.id) AS bill_count
    FROM resellers r
    WHERE r.status = 'active'
    ORDER BY r.id
  `);

  console.log(`\n=== BILLING GAP ANALYSIS FOR ${resellers.rows.length} ACTIVE RESELLERS ===\n`);

  const gaps = []; // { resellerId, name, type, monthYm }

  for (const r of resellers.rows) {
    // Determine billing start month
    let startYm = r.first_bill_month;
    if (!startYm && r.joining_date) {
      // Use joining_date month
      const jd = new Date(r.joining_date);
      startYm = `${jd.getFullYear()}-${String(jd.getMonth() + 1).padStart(2, '0')}`;
    }
    if (!startYm || startYm < EARLIEST_BILLING_MONTH) {
      startYm = EARLIEST_BILLING_MONTH;
    }

    if (startYm > LAST_FINALIZED_MONTH) {
      console.log(`[SKIP] ${r.id} (${r.reseller_name}): joined after last finalized month`);
      continue;
    }

    // Get all existing bill months for this reseller
    const existingBills = await pool.query(
      `SELECT TO_CHAR(bill_month, 'YYYY-MM') AS ym FROM monthly_bills WHERE reseller_id = $1 ORDER BY bill_month`,
      [r.id]
    );
    const existingSet = new Set(existingBills.rows.map(b => b.ym));

    // Find gaps
    const required = monthRange(startYm, LAST_FINALIZED_MONTH);
    const missing = required.filter(m => !existingSet.has(m));

    if (missing.length === 0) {
      console.log(`[OK]  ${r.id} (${r.reseller_name}): all ${required.length} months present`);
    } else {
      console.log(`[GAP] ${r.id} (${r.reseller_name}) [${r.partner_type}]: MISSING ${missing.length} month(s) => ${missing.join(', ')}`);
      for (const monthYm of missing) {
        gaps.push({ resellerId: r.id, name: r.reseller_name, type: r.partner_type, monthYm });
      }
    }
  }

  if (gaps.length === 0) {
    console.log('\n✅ No billing gaps found! All resellers are up to date.');
    await pool.end();
    return;
  }

  console.log(`\n=== FOUND ${gaps.length} MISSING BILLS — FIXING NOW ===\n`);

  // Sort gaps by reseller ID then month (IMPORTANT: must finalize in chronological order per reseller)
  gaps.sort((a, b) => a.resellerId - b.resellerId || a.monthYm.localeCompare(b.monthYm));

  let ok = 0, err = 0;

  for (const gap of gaps) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await finalizeResellerBill(client, {
        resellerId: gap.resellerId,
        monthYm: gap.monthYm,
        adjustment: 0,
        adjustmentNote: null,
        actor: { actorId: null, actorName: 'SYSTEM_GAP_FIX', actorRole: 'system' },
        reqMeta: { ip: '127.0.0.1', ua: 'gap-fix-script' },
        source: 'gap_fix',
      });
      await client.query('COMMIT');
      console.log(`[OK]  ${gap.resellerId} (${gap.name}) ${gap.monthYm}: Bill ID=${result.bill_id}, Amount=${result.amount}`);
      ok++;
    } catch (e) {
      await client.query('ROLLBACK');
      console.error(`[ERR] ${gap.resellerId} (${gap.name}) ${gap.monthYm}: ${e.message}`);
      err++;
    } finally {
      client.release();
    }
  }

  console.log(`\n=== FIX COMPLETE: OK=${ok} | ERR=${err} ===`);

  // Update previous_month_due for ALL active resellers based on May 2026 bills
  console.log('\n=== UPDATING previous_month_due FOR ALL RESELLERS ===');
  const MAY_DATE = '2026-05-01';
  const MAY_YM   = '2026-05';
  const logTypeExpr = `COALESCE(to_jsonb(bl)->>'log_type', CASE WHEN LOWER(COALESCE(bl.change_desc,'')) LIKE 'discount:%' THEN 'discount' WHEN COALESCE(bl.transaction_amount,0) > 0 THEN 'payment' ELSE 'adjustment' END)`;

  const allActive = await pool.query(`SELECT id, reseller_name FROM resellers WHERE status='active' ORDER BY id`);
  for (const r of allActive.rows) {
    const billRes = await pool.query(
      `SELECT amount, adjustment, previous_due FROM monthly_bills WHERE reseller_id=$1 AND bill_month=$2::date`,
      [r.id, MAY_DATE]
    );
    if (!billRes.rows.length) continue;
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
    console.log(`[OK] ${r.id} (${r.reseller_name}): previous_month_due => ${newDue.toFixed(2)}`);
  }

  console.log('\n=== ALL DONE ===');
  await pool.end();
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
