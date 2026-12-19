const pool = require('./db');

const MAX_PENDING_DEVICES = 100;
const SN_RE = /^[A-Za-z0-9_-]{3,64}$/;

let tableReadyPromise = null;
const mockPending = new Map();
let mockNextId = 1;

const sanitizeText = (val, maxLen = 120) => {
  if (val === null || val === undefined) return null;
  const cleaned = String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, maxLen);
  return cleaned || null;
};

const ensurePendingDevicesTable = () => {
  if (pool.isMock) return Promise.resolve();
  if (!tableReadyPromise) {
    tableReadyPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS biometric_pending_devices (
          id SERIAL PRIMARY KEY,
          serial_number VARCHAR(64) NOT NULL UNIQUE,
          ip_address VARCHAR(64),
          model VARCHAR(120),
          last_endpoint VARCHAR(64),
          attempt_count INTEGER NOT NULL DEFAULT 1,
          first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `)
      .then(() =>
        pool.query(
          'CREATE INDEX IF NOT EXISTS biometric_pending_devices_last_seen_idx ON biometric_pending_devices (last_seen_at DESC)'
        )
      )
      .catch((err) => {
        tableReadyPromise = null;
        throw err;
      });
  }
  return tableReadyPromise;
};

const recordPendingDevice = async ({ sn, ip = null, model = null, endpoint = null }) => {
  const cleanSn = String(sn || '').trim();
  if (!SN_RE.test(cleanSn)) return false;

  const cleanIp = sanitizeText(ip, 64);
  const cleanModel = sanitizeText(model, 120);
  const cleanEndpoint = sanitizeText(endpoint, 64);

  if (pool.isMock) {
    const now = new Date().toISOString();
    const existing = mockPending.get(cleanSn);
    if (existing) {
      existing.ip_address = cleanIp || existing.ip_address;
      existing.model = cleanModel || existing.model;
      existing.last_endpoint = cleanEndpoint || existing.last_endpoint;
      existing.attempt_count += 1;
      existing.last_seen_at = now;
      return true;
    }
    if (mockPending.size >= MAX_PENDING_DEVICES) return false;
    mockPending.set(cleanSn, {
      id: mockNextId++,
      serial_number: cleanSn,
      ip_address: cleanIp,
      model: cleanModel,
      last_endpoint: cleanEndpoint,
      attempt_count: 1,
      first_seen_at: now,
      last_seen_at: now,
    });
    return true;
  }

  await ensurePendingDevicesTable();

  // First try updating an existing pending record so repeated polls never count against the cap.
  const updated = await pool.query(
    `UPDATE biometric_pending_devices
     SET ip_address = COALESCE($2, ip_address),
         model = COALESCE($3, model),
         last_endpoint = COALESCE($4, last_endpoint),
         attempt_count = attempt_count + 1,
         last_seen_at = NOW()
     WHERE serial_number = $1
     RETURNING id`,
    [cleanSn, cleanIp, cleanModel, cleanEndpoint]
  );

  if (updated.rowCount > 0) return true;

  // Bounded insert to prevent unbounded growth from noisy allowed-network hosts.
  const countRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM biometric_pending_devices');
  const currentCount = Number(countRes.rows[0]?.cnt || 0);
  if (currentCount >= MAX_PENDING_DEVICES) return false;

  await pool.query(
    `INSERT INTO biometric_pending_devices (
      serial_number, ip_address, model, last_endpoint, attempt_count, first_seen_at, last_seen_at
    ) VALUES ($1, $2, $3, $4, 1, NOW(), NOW())
    ON CONFLICT (serial_number) DO UPDATE SET
      ip_address = COALESCE(EXCLUDED.ip_address, biometric_pending_devices.ip_address),
      model = COALESCE(EXCLUDED.model, biometric_pending_devices.model),
      last_endpoint = COALESCE(EXCLUDED.last_endpoint, biometric_pending_devices.last_endpoint),
      attempt_count = biometric_pending_devices.attempt_count + 1,
      last_seen_at = NOW()`,
    [cleanSn, cleanIp, cleanModel, cleanEndpoint]
  );

  return true;
};

const listPendingDevices = async () => {
  if (pool.isMock) {
    return Array.from(mockPending.values()).sort(
      (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()
    );
  }
  await ensurePendingDevicesTable();
  const result = await pool.query(
    `SELECT id, serial_number, ip_address, model, last_endpoint, attempt_count, first_seen_at, last_seen_at
     FROM biometric_pending_devices
     ORDER BY last_seen_at DESC`
  );
  return result.rows;
};

const getPendingDeviceById = async (id) => {
  if (pool.isMock) {
    for (const row of mockPending.values()) {
      if (row.id === id) return row;
    }
    return null;
  }
  await ensurePendingDevicesTable();
  const result = await pool.query(
    `SELECT id, serial_number, ip_address, model, last_endpoint, attempt_count, first_seen_at, last_seen_at
     FROM biometric_pending_devices
     WHERE id = $1
     LIMIT 1`,
    [id]
  );
  return result.rows[0] || null;
};

const deletePendingDeviceById = async (id) => {
  if (pool.isMock) {
    for (const [sn, row] of mockPending.entries()) {
      if (row.id === id) {
        mockPending.delete(sn);
        return row;
      }
    }
    return null;
  }
  await ensurePendingDevicesTable();
  const result = await pool.query(
    `DELETE FROM biometric_pending_devices
     WHERE id = $1
     RETURNING id, serial_number`,
    [id]
  );
  return result.rows[0] || null;
};

module.exports = {
  ensurePendingDevicesTable,
  recordPendingDevice,
  listPendingDevices,
  getPendingDeviceById,
  deletePendingDeviceById,
  sanitizeText,
  SN_RE,
  MAX_PENDING_DEVICES,
};
