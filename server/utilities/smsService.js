const pool = require('./db');

const SMS_API_URL = 'https://smsplus.sslwireless.com/api/v3/send-sms';
const SID = process.env.SMS_SID || 'SPEEDNET';
const API_TOKEN = process.env.SMS_API_TOKEN || 'in9zgn15-8adg9k48-wja2sa3p-lcpm6lwz-tydii5fq';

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
  const normalized = normalizeMsisdn(msisdn);
  if (!normalized) throw new Error('Invalid phone number');
  const csms_id = genCsmsId();
  const payload = {
    api_token: API_TOKEN,
    sid: SID,
    msisdn: normalized,
    sms: String(sms).substring(0, 1000),
    csms_id,
  };
  try {
    const res = await fetch(SMS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    const success = data.status === 'SUCCESS' && data.smsinfo?.[0]?.sms_status === 'SUCCESS';
    return { success, data, csms_id, msisdn: normalized };
  } catch (err) {
    return { success: false, error: err.message, csms_id, msisdn: normalized };
  }
}

async function logSms({ recipient_phone, message_body, status, sent_by, reference_id }) {
  try {
    await pool.query(
      `INSERT INTO sms_logs (recipient_phone, message_body, status, sent_by) VALUES ($1,$2,$3,$4)`,
      [recipient_phone, message_body, status, sent_by || null]
    );
  } catch {}
}

module.exports = { sendSms, logSms, normalizeMsisdn, SID, API_TOKEN };
