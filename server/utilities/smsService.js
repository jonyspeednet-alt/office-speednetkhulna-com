const pool = require('./db');

const SMS_API_URL = 'https://smsplus.sslwireless.com/api/v3/send-sms';
const SID = process.env.SMS_SID || 'SPEEDNET';
// Secret must come from env only — never hard-code a fallback (S3).
// Set SMS_API_TOKEN in secrets/.env / production env. Fail closed if missing.
const API_TOKEN = (process.env.SMS_API_TOKEN || '').trim();

function normalizeMsisdn(phone) {
  if (!phone) return null;
  let p = String(phone).replace(/[^0-9]/g, '');
  if (p.startsWith('880')) return p;
  if (p.startsWith('0')) return '88' + p;
  if (p.length === 10 || p.length === 11) return '880' + p.replace(/^0/, '');
  return '880' + p;
}

function genCsmsId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function sendSms({ msisdn, sms }) {
  if (!API_TOKEN) {
    console.error('[SMS] SMS_API_TOKEN is not configured — refusing to send');
    return { success: false, error: 'SMS gateway not configured', msisdn: msisdn || null };
  }
  const normalized = normalizeMsisdn(msisdn);
  if (!normalized) throw new Error('Invalid phone number');
  const csms_id = genCsmsId();
  const payload = JSON.stringify({
    api_token: API_TOKEN,
    sid: SID,
    msisdn: normalized,
    sms: String(sms).substring(0, 1000),
    csms_id,
  });
  return new Promise((resolve) => {
    const url = new URL(SMS_API_URL);
    const https = require('https');
    const req = https.request(
      { hostname: url.hostname, path: url.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Content-Length': Buffer.byteLength(payload) } },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            const data = JSON.parse(body);
            const success = data.status === 'SUCCESS' && data.smsinfo?.[0]?.sms_status === 'SUCCESS';
            resolve({ success, data, csms_id, msisdn: normalized });
          } catch (e) {
            resolve({ success: false, error: `Parse error: ${e.message}`, data: body, csms_id, msisdn: normalized });
          }
        });
      }
    );
    req.on('error', (err) => {
      console.error('[SMS] https error:', err.message);
      resolve({ success: false, error: err.message, csms_id, msisdn: normalized });
    });
    req.setTimeout(15000, () => {
      req.destroy(new Error('SMS request timeout'));
    });
    req.write(payload);
    req.end();
  });
}

async function logSms({ recipient_phone, message_body, status, sent_by, reference_id }) {
  try {
    await pool.query(
      `INSERT INTO sms_logs (recipient_phone, message_body, status, sent_by) VALUES ($1,$2,$3,$4)`,
      [recipient_phone, message_body, status, sent_by || null]
    );
  } catch (e) {
    console.error('[SMS] logSms failed:', e.message);
  }
}

module.exports = { sendSms, logSms, normalizeMsisdn, SID, API_TOKEN };
