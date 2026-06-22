require('dotenv').config({ path: require('path').join(__dirname, 'secrets', '.env') });
require('dotenv').config({ path: require('path').join(__dirname, 'server', '.env') });
const { Pool } = require('pg');

const config = {
  user: process.env.SSH_USER || 'speeuvmq',
  host: 'localhost',
  database: process.env.DB_NAME || '${DB_NAME}',
  password: process.env.SSH_PASSWORD || process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT || 5432)
};

(async () => {
  const pool = new Pool(config);
  
  console.log("=== RUNNING SCHEMA MIGRATIONS AS speeuvmq ===");

  const queries = [
    // 1. Alter resellers table columns
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS joining_date DATE`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS partner_type VARCHAR(40) NOT NULL DEFAULT 'distribution_partner'`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS otc_charge NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS real_ip_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS real_ip_price NUMERIC(12,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS otc_charge_applied_month DATE`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS channel_user_count INTEGER DEFAULT 0`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS profit_share_percentage NUMERIC(5,2) DEFAULT 0`,
    `ALTER TABLE resellers ADD COLUMN IF NOT EXISTS auto_finalize_bill BOOLEAN NOT NULL DEFAULT FALSE`,

    // 2. Normalize partner_type and otc_charge_applied_month
    `UPDATE resellers
     SET partner_type = CASE WHEN partner_type = 'channel_partner' THEN 'channel_partner' ELSE 'distribution_partner' END
     WHERE partner_type IS NULL OR partner_type = '' OR partner_type <> CASE WHEN partner_type = 'channel_partner' THEN 'channel_partner' ELSE 'distribution_partner' END`,
    `UPDATE resellers
     SET otc_charge_applied_month = DATE_TRUNC('month', COALESCE(joining_date, created_at))::date
     WHERE otc_charge_applied_month IS NULL AND COALESCE(otc_charge,0) > 0`,

    // 3. Alter billing_logs table
    `ALTER TABLE billing_logs ADD COLUMN IF NOT EXISTS log_type VARCHAR(30)`,
    `UPDATE billing_logs
     SET log_type = CASE
       WHEN COALESCE(transaction_amount,0) > 0 THEN 'payment'
       ELSE 'adjustment'
     END
     WHERE log_type IS NULL`,
    `CREATE INDEX IF NOT EXISTS idx_billing_logs_reseller_date ON billing_logs (reseller_id, effective_date)`,
    `CREATE INDEX IF NOT EXISTS idx_billing_logs_type_date ON billing_logs (log_type, effective_date)`,

    // 4. Alter reseller_rate_history table
    `ALTER TABLE reseller_rate_history ADD COLUMN IF NOT EXISTS source VARCHAR(40) DEFAULT 'rate_change'`,
    `ALTER TABLE reseller_rate_history ADD COLUMN IF NOT EXISTS note TEXT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_reseller_rate_history_reseller ON reseller_rate_history (reseller_id, effective_date ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_reseller_rate_history_type ON reseller_rate_history (reseller_id, bw_type, effective_date ASC)`
  ];

  for (const q of queries) {
    try {
      console.log(`Running: ${q.substring(0, 80)}...`);
      await pool.query(q);
      console.log(`-> Success!`);
    } catch (err) {
      console.error(`-> Failed!`, err.message);
    }
  }

  await pool.end();
  console.log("=== MIGRATION COMPLETE ===");
})().catch(err => {
  console.error("Fatal migration error:", err.message);
  process.exit(1);
});
