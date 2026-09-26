const cron = require('node-cron');
const pool = require('../utilities/db');
const { syncConfiguredDevices } = require('../services/mikrotikSupportService');

let running = false;

const startMikrotikSupportSyncCron = () => {
  cron.schedule('*/10 * * * *', async () => {
    if (running) {
      console.log('[SupportSync] skipped: previous run in progress');
      return;
    }
    running = true;
    let lockAcquired = false;
    try {
      try {
        const lockRes = await pool.query(`SELECT pg_try_advisory_lock(hashtext('mikrotik_support_sync')) AS locked`);
        lockAcquired = lockRes.rows[0] && lockRes.rows[0].locked;
      } catch (error) {
        console.warn('[SupportSync] advisory lock unavailable:', error.message);
      }
      if (!lockAcquired) {
        console.log('[SupportSync] skipped: previous run in progress');
        return;
      }
      const result = await syncConfiguredDevices();
      if (result.failed && result.failed.length) {
        console.log(`[SupportSync] completed with partial failures: synced ${result.synced.length}, failed ${result.failed.length}: ${result.failed.map((f) => `${f.routerId}: ${f.error}`).join('; ')}`);
      } else {
        console.log(`[SupportSync] completed: synced ${result.synced.length}`);
      }
    } catch (error) { console.warn('[SupportSync] skipped/failed:', error.message); }
    finally {
      if (lockAcquired) {
        try { await pool.query(`SELECT pg_advisory_unlock(hashtext('mikrotik_support_sync'))`); } catch { /* best-effort */ }
      }
      running = false;
    }
  }, { timezone: 'Asia/Dhaka' });
  console.log('[SupportSync] scheduled every 10 minutes');
};
module.exports = { startMikrotikSupportSyncCron };
