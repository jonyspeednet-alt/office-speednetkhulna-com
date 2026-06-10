process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '5435';
process.env.DB_USER = '${DB_USER}';
process.env.DB_PASSWORD = '${DB_PASS}';
process.env.DB_NAME = '${DB_NAME}';
process.env.USE_MAIN_DB_IN_LOCAL = 'false';

const pool = require('./utilities/db');

(async () => {
  try {
    // 1. Reseller info
    const r = await pool.query(`SELECT id, COALESCE(reseller_name, company_name) AS name, user_id,
      status, partner_type, created_at,
      COALESCE(previous_month_due,0)::numeric AS previous_month_due,
      COALESCE(current_projected_bill,0)::numeric AS projected_bill,
      COALESCE(iig_bw,0)::numeric AS iig_bw, COALESCE(rate_iig,0)::numeric AS rate_iig,
      COALESCE(bdix_bw,0)::numeric AS bdix_bw, COALESCE(rate_bdix,0)::numeric AS rate_bdix,
      COALESCE(ggc_bw,0)::numeric AS ggc_bw, COALESCE(rate_ggc,0)::numeric AS rate_ggc,
      COALESCE(nttn_capacity,0)::numeric AS nttn_capacity, COALESCE(rate_nttn,0)::numeric AS rate_nttn,
      COALESCE(otc_charge,0)::numeric AS otc_charge, otc_charge_applied_month
      FROM resellers WHERE id = 4`);
    console.log('RESELLER:', JSON.stringify(r.rows[0], null, 2));

    // 2. Monthly bills last 6 months
    const b = await pool.query(`SELECT id, bill_month, amount, adjustment, adjustment_note, previous_due, created_at
      FROM monthly_bills WHERE reseller_id = 4 ORDER BY bill_month DESC LIMIT 6`);
    console.log('BILLS:', JSON.stringify(b.rows, null, 2));

    // 3. Billing logs (all types) since Jan 2026
    const l = await pool.query(`SELECT id, log_type, change_desc, transaction_amount, effective_date, created_at
      FROM billing_logs WHERE reseller_id = 4
      AND COALESCE(effective_date, created_at) >= '2026-01-01'
      ORDER BY COALESCE(effective_date, created_at) ASC`);
    console.log('BILLING_LOGS:', JSON.stringify(l.rows, null, 2));

    // 4. Bandwidth requests (for mid-month changes)
    const bw = await pool.query(`SELECT id, bw_type, change_type, amount, implementation_date, admin_status, engineer_status
      FROM bandwidth_requests WHERE reseller_id = 4
      ORDER BY implementation_date DESC LIMIT 10`);
    console.log('BW_REQUESTS:', JSON.stringify(bw.rows, null, 2));

    // 5. Rate change logs
    const rc = await pool.query(`SELECT id, effective_date, rate_iig, rate_bdix, rate_nttn, prev_rate_nttn, note
      FROM reseller_rate_change_logs WHERE reseller_id = 4
      ORDER BY effective_date DESC LIMIT 5`);
    console.log('RATE_CHANGES:', JSON.stringify(rc.rows, null, 2));

    // 6. Dynamic previous_due check for June (unfinalized)
    const dynQ = await pool.query(`SELECT 
      (SELECT COALESCE(SUM(amount + COALESCE(adjustment,0)), 0) FROM monthly_bills WHERE reseller_id = 4 AND bill_month < '2026-06-01') AS total_billed,
      (SELECT COALESCE(SUM(transaction_amount), 0) FROM billing_logs WHERE reseller_id = 4 AND COALESCE(effective_date, created_at) < '2026-06-01' AND log_type IN ('payment','discount')) AS total_paid,
      (SELECT COALESCE(SUM(transaction_amount), 0) FROM billing_logs WHERE reseller_id = 4 AND COALESCE(effective_date, created_at) < '2026-06-01' AND log_type IN ('product','product_charge','charge')) AS total_product`);
    console.log('DYN_PREVDUE_JUNE:', JSON.stringify(dynQ.rows[0], null, 2));

  } catch(e) { console.error('ERROR:', e.message); } finally { process.exit(0); }
})();
