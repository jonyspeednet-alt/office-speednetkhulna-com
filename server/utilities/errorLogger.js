const pool = require('./db');
let sanitizeValue = null;
try {
  sanitizeValue = require('./auditLogger').sanitizeValue || null;
} catch (_) { sanitizeValue = null; }
let notifyCriticalAlert = null;
try {
  notifyCriticalAlert = require('./alertNotifier').notifyCriticalAlert || null;
} catch (_) { notifyCriticalAlert = null; }

let initDone = false;

const isOwnershipError = (error) =>
  error && (error.code === '42501' || String(error.message || '').toLowerCase().includes('must be owner'));

const initAppErrorsTable = async () => {
  if (initDone) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_errors (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        source VARCHAR(40) NOT NULL,
        message TEXT NULL,
        stack TEXT NULL,
        route_path TEXT NULL,
        http_method VARCHAR(10) NULL,
        user_id INTEGER NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        resolved_by INTEGER NULL,
        resolved_by_name TEXT NULL,
        resolved_at TIMESTAMPTZ NULL,
        resolution_note TEXT NULL
      )
    `);
    await pool.query("ALTER TABLE app_errors ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'open'");
    await pool.query('ALTER TABLE app_errors ADD COLUMN IF NOT EXISTS resolved_by INTEGER NULL');
    await pool.query('ALTER TABLE app_errors ADD COLUMN IF NOT EXISTS resolved_by_name TEXT NULL');
    await pool.query('ALTER TABLE app_errors ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL');
    await pool.query('ALTER TABLE app_errors ADD COLUMN IF NOT EXISTS resolution_note TEXT NULL');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_app_errors_created_at ON app_errors (created_at DESC)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_app_errors_status ON app_errors (status)');
    initDone = true;
    console.log('[AppErrors] app_errors table ready');
  } catch (error) {
    if (isOwnershipError(error)) {
      initDone = true;
      console.warn('[AppErrors] init uses existing table (owner-only DDL skipped)');
      return;
    }
    console.error('[AppErrors] init failed:', error.message);
  }
};

// source: 'request' | 'uncaughtException' | 'unhandledRejection' | 'velocity-alert' | 'frontend'
const logAppError = (source, err, context = {}) => {
  const error = err instanceof Error ? err : new Error(String(err));
  // Scrub before persist: message/stack can carry secrets, tokens, or
  // connection strings, and app_errors is readable via the audit viewer.
  let message = String(error.message || '').slice(0, 2000);
  let stack = String(error.stack || '').slice(0, 5000);
  if (typeof sanitizeValue === 'function') {
    try {
      const sm = sanitizeValue(message);
      if (typeof sm === 'string') message = sm;
      const ss = sanitizeValue(stack);
      if (typeof ss === 'string') stack = ss;
    } catch (_) {}
  }

  if (typeof notifyCriticalAlert === 'function' && ['uncaughtException', 'unhandledRejection', 'velocity-alert'].includes(source)) {
    notifyCriticalAlert({
      key: `${source}:${context.routePath || ''}:${message.slice(0, 80)}`,
      severity: source === 'velocity-alert' ? 'warning' : 'critical',
      title: `Speed Net Alert (${source})`,
      message,
      route_path: context.routePath || null,
      http_method: context.httpMethod || null,
      user_id: context.userId || null,
    });
  }

  return pool.query(
    `INSERT INTO app_errors (source, message, stack, route_path, http_method, user_id, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'open')`,
    [
      String(source || 'request').slice(0, 40),
      message,
      stack,
      context.routePath ? String(context.routePath).slice(0, 500) : null,
      context.httpMethod ? String(context.httpMethod).slice(0, 10) : null,
      context.userId || null,
    ],
  ).catch((insertErr) => {
    console.error('[AppErrors] insert failed:', insertErr.message);
  });
};

module.exports = { initAppErrorsTable, logAppError };
