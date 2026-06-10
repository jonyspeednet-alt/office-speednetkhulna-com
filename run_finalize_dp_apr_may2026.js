require('./config/env');
const pool = require('./utilities/db');
const { initialize } = require('./controllers/reseller/dbSetup');
const { finalizeResellerBill } = require('./controllers/reseller/billing');

const MONTHS = ['2026-04', '2026-05']; // Must do April first, then May

(async () => {
  await initialize();

  // Get all active distribution partners
  const dpList = await pool.query(`
    SELECT id, reseller_name FROM resellers
    WHERE status = 'active' AND partner_type = 'distribution_partner'
    ORDER BY id
  `);
  console.log(`Found ${dpList.rows.length} active distribution partners`);
  console.table(dpList.rows);

  for (const monthYm of MONTHS) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`FINALIZING BILLS FOR MONTH: ${monthYm}`);
    console.log('='.repeat(60));

    // Check which already have bills
    const existing = await pool.query(
      `SELECT reseller_id FROM monthly_bills WHERE bill_month = ($1 || '-01')::date`,
      [monthYm]
    );
    const existingSet = new Set(existing.rows.map(r => r.reseller_id));
    console.log(`Already have ${monthYm} bill: [${[...existingSet].join(', ') || 'none'}]`);

    let ok = 0, skip = 0, err = 0;

    for (const r of dpList.rows) {
      if (existingSet.has(r.id)) {
        console.log(`[SKIP] ${r.id} (${r.reseller_name}): already finalized`);
        skip++;
        continue;
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await finalizeResellerBill(client, {
          resellerId: r.id,
          monthYm,
          adjustment: 0,
          adjustmentNote: null,
          actor: { actorId: null, actorName: 'SYSTEM_MANUAL_FIX', actorRole: 'system' },
          reqMeta: { ip: '127.0.0.1', ua: 'manual-fix-script' },
          source: 'manual_fix',
        });
        await client.query('COMMIT');
        console.log(`[OK] ${r.id} (${r.reseller_name}): Bill ID=${result.bill_id}, Amount=${result.amount}`);
        ok++;
      } catch (e) {
        await client.query('ROLLBACK');
        console.error(`[ERR] ${r.id} (${r.reseller_name}): ${e.message}`);
        err++;
      } finally {
        client.release();
      }
    }

    console.log(`\n[${monthYm}] Done => OK:${ok} | SKIP:${skip} | ERR:${err}`);
  }

  // Final state
  console.log('\n=== FINAL STATE: April & May 2026 bills for distribution partners ===');
  const finalBills = await pool.query(`
    SELECT mb.reseller_id, r.reseller_name,
           TO_CHAR(mb.bill_month, 'YYYY-MM') AS month,
           mb.amount, mb.previous_due, mb.created_at
    FROM monthly_bills mb
    JOIN resellers r ON r.id = mb.reseller_id
    WHERE mb.bill_month IN ('2026-04-01'::date, '2026-05-01'::date)
      AND r.partner_type = 'distribution_partner'
    ORDER BY r.id, mb.bill_month
  `);
  console.table(finalBills.rows);

  await pool.end();
  console.log('\n=== ALL DONE ===');
})().catch(async err => {
  console.error('FATAL:', err.message);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
