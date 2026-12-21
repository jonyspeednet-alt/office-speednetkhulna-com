const crypto = require('crypto');
const pool = require('../utilities/db');
const { recordPendingDevice } = require('../utilities/biometricPendingStore');

const SN_RE = /^[A-Za-z0-9_-]{3,64}$/;
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const normalizeIp = (raw) => {
  const ip = String(raw || '').trim();
  if (!ip) return '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
};

const parseAllowedIps = (raw) => {
  return new Set(
    String(raw || '')
      .split(',')
      .map((s) => normalizeIp(s))
      .filter(Boolean)
  );
};

const timingSafeEqualSecret = (provided, expected) => {
  if (!provided || !expected) return false;
  try {
    const a = crypto.createHash('sha256').update(String(provided), 'utf8').digest();
    const b = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
};

/**
 * Authenticates ZKTeco ADMS / PUSH terminal requests (/iclock/*).
 * Enforces:
 *   1. Valid device serial number (SN)
 *   2. Configured network IP allowlist (BIOMETRIC_PUSH_ALLOWED_IPS) and/or
 *      shared secret (BIOMETRIC_PUSH_SECRET) — fails closed in production
 *   3. Pre-registered device in biometric_devices (unless BIOMETRIC_AUTO_REGISTER=true).
 *      Unregistered devices that pass checks (1) and (2) are recorded in
 *      biometric_pending_devices so admins can approve them without typing the SN.
 */
const requireBiometricDevice = async (req, res, next) => {
  try {
    const sn = String(req.query?.SN || req.query?.sn || '').trim();
    if (!SN_RE.test(sn)) {
      return res.status(400).send('Invalid device serial number');
    }

    const allowedIps = parseAllowedIps(process.env.BIOMETRIC_PUSH_ALLOWED_IPS);
    const expectedSecret = String(process.env.BIOMETRIC_PUSH_SECRET || '').trim();
    const isProd = process.env.NODE_ENV === 'production';

    // When BIOMETRIC_AUTO_REGISTER=true without IP/secret, fail closed in production.
    if (
      allowedIps.size === 0 &&
      !expectedSecret &&
      String(process.env.BIOMETRIC_AUTO_REGISTER || 'false').toLowerCase() === 'true' &&
      isProd
    ) {
      return res.status(503).send('Biometric push authentication is not configured');
    }

    if (allowedIps.size > 0) {
      const reqIp = normalizeIp(req.ip);
      if (!allowedIps.has(reqIp)) {
        return res.status(403).send('Forbidden');
      }
    }

    if (expectedSecret) {
      const providedSecret = String(
        req.headers['x-biometric-secret'] || req.query?.token || ''
      ).trim();
      if (!timingSafeEqualSecret(providedSecret, expectedSecret)) {
        return res.status(401).send('Unauthorized');
      }
    }

    const autoRegister = String(process.env.BIOMETRIC_AUTO_REGISTER || 'false').toLowerCase() === 'true';
    if (!autoRegister) {
      const devRes = await pool.query(
        'SELECT id FROM biometric_devices WHERE serial_number = $1 LIMIT 1',
        [sn]
      );
      if (!devRes.rows.length) {
        // Record the attempt for admin approval without ever exposing data or failing the 403 block.
        try {
          await recordPendingDevice({
            sn,
            ip: normalizeIp(req.ip),
            model: req.query?.model || req.query?.DeviceModel || null,
            endpoint: req.path || req.originalUrl || null,
          });
        } catch (pendingErr) {
          console.error('[BIOMETRIC] Pending device record failed:', pendingErr.message);
        }
        return res.status(403).send('Unregistered biometric device');
      }
    }

    req.biometricDeviceSn = sn;
    return next();
  } catch (err) {
    console.error('[BIOMETRIC] Auth check failed:', err.message);
    return res.status(503).send('Service unavailable');
  }
};

module.exports = {
  requireBiometricDevice,
  normalizeIp,
  parseAllowedIps,
  timingSafeEqualSecret,
  SN_RE,
};
