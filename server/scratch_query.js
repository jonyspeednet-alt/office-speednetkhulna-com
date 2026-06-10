const pool = require('./utilities/db');
(async () => {
  try {
    const r = await pool.query(`SELECT id, COALESCE(reseller_name, company_name) AS name, user_id,
      status, partner_type, created_at,
      COALESCE(previous_month_due,0)::numeric AS previous_month_due,
      COALESCE(current_projected_bill,0)::numeric AS projected_bill,
      COALESCE(iig_bw,0)::numeric AS iig_bw, COALESCE(rate_iig,0)::numeric AS rate_iig,
      COALESCE(bdix_bw,0)::numeric AS bdix_bw, COALESCE(rate_bdix,0)::numeric AS rate_bdix,
      COALESCE(nttn_capacity,0)::numeric AS nttn, COALESCE(rate_nttn,0)::numeric AS rate_nttn,
      COALESCE(otc_charge,0)::numeric AS otc_charge, otc_charge_applied_month
      FROM resellers WHERE id = 4`);
    console.log('RESELLER:', JSON.stringify(r.rows[0], null, 2));

    const b = await pool.query(`SELECT id, bill_month, amount, adjustment, adjustment_note, previous_due, created_at
      FROM monthly_bills WHERE reseller_id = 4 ORDER BY bill_month DESC LIMIT 6`);
    console.log('BILLS:', JSON.stringify(b.rows, null, 2));

    const l = await pool.query(`SELECT id, log_type, change_desc, transaction_amount, effective_date, created_at
      FROM billing_logs WHERE reseller_id = 4
      AND COALESCE(effective_date, created_at) >= '2026-03-01'
      ORDER BY COALESCE(effective_date, created_at) DESC LIMIT 30`);
    console.log('LOGS:', JSON.stringify(l.rows, null, 2));

  } catch(e) { console.error(e.message); } finally { process.exit(); }
})();
