// Push notifications (FCM) for the technician mobile app.
//
// Credentials (either one):
//   FIREBASE_SERVICE_ACCOUNT_JSON=/inline JSON of the service-account key/
//   GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/service-account.json/
// If neither is set, all sends are skipped silently (SMS flow is unaffected).
const pool = require('./db');

let messaging = null;
let initAttempted = false;

const getMessaging = () => {
  if (initAttempted) return messaging;
  initAttempted = true;
  try {
    // firebase-admin v12+ modular API (admin.apps no longer exists)
    const { initializeApp, getApps, cert } = require('firebase-admin/app');
    const { getMessaging: getFcm } = require('firebase-admin/messaging');
    if (getApps().length) {
      messaging = getFcm();
      return messaging;
    }
    const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (inline) {
      initializeApp({ credential: cert(JSON.parse(inline)) });
    } else if (credPath) {
      initializeApp({ credential: cert(require(credPath)) });
    } else {
      console.log('[Push] no Firebase credentials configured — push disabled');
      return null;
    }
    messaging = getFcm();
    console.log('[Push] FCM initialized');
  } catch (error) {
    console.error('[Push] init failed:', error.message);
    messaging = null;
  }
  return messaging;
};

const isPushConfigured = () => !!getMessaging();

const registerDeviceToken = async (userId, fcmToken, platform = null) => {
  const token = String(fcmToken || '').trim();
  if (!userId || !token) throw new Error('userId and fcmToken are required');
  const plat = platform ? String(platform).toLowerCase().substring(0, 20) : null;
  await pool.query(
    `INSERT INTO device_tokens (user_id, fcm_token, platform, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (fcm_token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, updated_at = NOW()`,
    [Number(userId), token, plat]
  );
};

const removeDeviceToken = async (fcmToken) => {
  await pool.query('DELETE FROM device_tokens WHERE fcm_token = $1', [String(fcmToken || '').trim()]);
};

const sendPushToTokens = async (tokens, { title, body, data = {} } = {}) => {
  const list = [...new Set((tokens || []).map((t) => String(t || '').trim()).filter(Boolean))];
  if (!list.length) return { sent: 0, failed: 0 };
  const svc = getMessaging();
  if (!svc) return { sent: 0, failed: 0, skipped: true };
  const stringData = {};
  for (const [k, v] of Object.entries(data || {})) stringData[String(k)] = String(v ?? '');
  try {
    const res = await svc.sendEachForMulticast({
      tokens: list,
      notification: { title: String(title || 'SpeedNet'), body: String(body || '') },
      data: stringData,
    });
    // Drop dead tokens so future sends stay clean.
    const dead = [];
    (res.responses || []).forEach((r, i) => {
      if (!r.success && ['messaging/invalid-registration-token', 'messaging/registration-token-not-registered'].includes(r.error?.code)) {
        dead.push(list[i]);
      }
    });
    if (dead.length) {
      await pool.query('DELETE FROM device_tokens WHERE fcm_token = ANY($1::text[])', [dead]);
    }
    return { sent: res.successCount || 0, failed: res.failureCount || 0 };
  } catch (error) {
    console.error('[Push] send failed:', error.message);
    return { sent: 0, failed: list.length, error: error.message };
  }
};

const sendPushToUser = async (userId, payload) => {
  if (!userId) return { sent: 0, failed: 0 };
  try {
    const r = await pool.query('SELECT fcm_token FROM device_tokens WHERE user_id = $1', [Number(userId)]);
    return sendPushToTokens(r.rows.map((x) => x.fcm_token), payload);
  } catch (error) {
    console.error('[Push] token lookup failed:', error.message);
    return { sent: 0, failed: 0, error: error.message };
  }
};

module.exports = { isPushConfigured, registerDeviceToken, removeDeviceToken, sendPushToTokens, sendPushToUser };
