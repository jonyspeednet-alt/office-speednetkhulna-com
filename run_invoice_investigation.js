require('./config/env');
const pool = require('./utilities/db');

(async () => {
  console.log("=== COLUMN TYPES FOR resellers ===");
  const resellerCols = await pool.query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'resellers'
    ORDER BY column_name
  `);
  console.table(resellerCols.rows);

  console.log("=== CHANNEL COMMISSION LOGS FOR MAY 2026 ===");
  const commLogs = await pool.query(`
    SELECT id, reseller_id, month, total_collection, net_commission, status 
    FROM channel_commission_logs 
    WHERE month = '2026-05'
  `);
  console.table(commLogs.rows);

  await pool.end();
})().catch(async error => {
  console.error(error.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
