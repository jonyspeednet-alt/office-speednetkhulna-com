const cron = require('node-cron');
const { syncConfiguredDevices } = require('../services/mikrotikSupportService');

const startMikrotikSupportSyncCron = () => {
  cron.schedule('*/10 * * * *', async () => {
    try { await syncConfiguredDevices(); console.log('[SupportSync] completed'); }
    catch (error) { console.warn('[SupportSync] skipped/failed:', error.message); }
  }, { timezone: 'Asia/Dhaka' });
  console.log('[SupportSync] scheduled every 10 minutes');
};
module.exports = { startMikrotikSupportSyncCron };
