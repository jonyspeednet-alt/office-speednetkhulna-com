require('./config/env');
const pool = require('./utilities/db');
const { initialize } = require('./controllers/reseller/dbSetup');
const { finalizeResellerBill } = require('./controllers/reseller/billing');

const TARGET_MONTH = '2026-05';

(async () => {
  // Run initialize to ensure schema is up-to-date
  await initialize();

  console.log(`=== FINALIZING BILLS FOR CHANNEL PARTNERS FOR MONTH: ${TARGET_MONTH} ===`);

  // Get all active channel partners
  const resellers = await pool.query(`
    SELECT id, reseller_name FROM resellers 
    WHERE status = 'active' AND partner_type = 'channel_partner'
  `);

  console.log(`Found ${resellers.rows.length} active channel partners`);
  console.table(resellers.rows);

  // Check existing bills for the month
  const existing = await pool.query(
    `SELECT reseller_id, id, amount FROM monthly_bills WHERE bill_month = $1::date`,
    [`${TARGET_MONTH}-01`]
  );
  const existingSet = new Set(existing.rows.map(r => r.reseller_id));
  console.log(`\nAlready finalized for this month:`, existing.rows.length > 0 ? existing.rows : 'None');

  let successCount = 0;
  let skipCount = 0;
  let errorCount = 0;

  for (const reseller of resellers.rows) {
    if (existingSet.has(reseller.id)) {
      console.log(`\n[SKIP] Reseller ${reseller.id} (${reseller.reseller_name}): already finalized`);
      skipCount++;
      continue;
    }

    console.log(`\n[PROCESSING] Reseller ${reseller.id} (${reseller.reseller_name})...`);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await finalizeResellerBill(client, {
        resellerId: reseller.id,
        monthYm: TARGET_MONTH,
        adjustment: 0,
        adjustmentNote: null,
        actor: { actorId: null, actorName: 'SYSTEM_MANUAL_FIX', actorRole: 'system' },
        reqMeta: { ip: '127.0.0.1', ua: 'manual-fix-script' },
        source: 'manual_fix',
      });
      await client.query('COMMIT');
      console.log(`  -> SUCCESS: Bill ID=${result.bill_id}, Amount=${result.amount}`);
      successCount++;
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`  -> ERROR: ${err.message}`);
      errorCount++;
    } finally {
      client.release();
    }
  }

  console.log(`\n=== FINALIZATION COMPLETE ===`);
  console.log(`Success: ${successCount}, Skipped: ${skipCount}, Errors: ${errorCount}`);

  // Show final state
  console.log(`\n=== FINAL STATE OF monthly_bills FOR ${TARGET_MONTH} ===`);
  const finalBills = await pool.query(
    `SELECT mb.id, mb.reseller_id, r.reseller_name, mb.amount, mb.adjustment, mb.previous_due, mb.created_at
     FROM monthly_bills mb 
     JOIN resellers r ON r.id = mb.reseller_id
     WHERE mb.bill_month = $1::date
     ORDER BY mb.reseller_id`,
    [`${TARGET_MONTH}-01`]
  );
  console.table(finalBills.rows);

  await pool.end();
})().catch(async error => {
  console.error('FATAL:', error.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
