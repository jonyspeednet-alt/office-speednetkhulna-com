// Disposable PostgreSQL harness for DB tests.
//
// Safety model (all must hold, checked before any DDL):
//  1. ATTENDANCE_TEST_DATABASE_URL must be set, otherwise the caller skips.
//  2. Host must be loopback (127.0.0.1, ::1, localhost). Remote hosts are refused.
//  3. Database name must match ^attendance_test(_[a-z0-9]+)?$ and must not contain
//     production-like words. A "test" substring alone is not enough.
//  4. The server must confirm the same database name (peer address is not checked; see below).
//  5. Each test works in its own schema (attn_test_<random>). Nothing is created in
//     or dropped from public or any other schema. Cleanup drops only that schema.
// Errors never include the URL, user or password.
const crypto = require('node:crypto');
const { Pool } = require('pg');

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const DB_NAME_RE = /^attendance_test(_[a-z0-9]+)?$/;
const PRODLIKE_RE = /prod|production|live|speednet|office_db/i;

const parseTestUrl = (raw) => {
  let url;
  try { url = new URL(raw); } catch { throw new Error('ATTENDANCE_TEST_DATABASE_URL is not a valid URL'); }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!LOOPBACK_HOSTS.has(host)) throw new Error('test database host must be loopback');
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (PRODLIKE_RE.test(dbName)) throw new Error('test database name looks production-like');
  if (!DB_NAME_RE.test(dbName)) throw new Error('test database name must match attendance_test[_suffix]');
  return { url, dbName };
};

// The server-side peer address is NOT checked: in CI the service container is
// reached through Docker port mapping, so the server sees a bridge-network address.
// The loopback URL check above plus this database-name confirmation are the guard.
const ensureSafeDatabase = async (adminPool, dbName) => {
  const { rows } = await adminPool.query('SELECT current_database() AS db');
  if (rows[0].db !== dbName) throw new Error('connected database does not match the guarded name');
};

const skipReason = () => (process.env.ATTENDANCE_TEST_DATABASE_URL
  ? false
  : 'ATTENDANCE_TEST_DATABASE_URL not set (disposable loopback test DB required)');

// Creates an isolated schema and a pool whose search_path is that schema.
const createIsolatedSchema = async () => {
  const raw = process.env.ATTENDANCE_TEST_DATABASE_URL;
  const { url, dbName } = parseTestUrl(raw);
  const adminPool = new Pool({ connectionString: url.toString(), max: 1 });
  try {
    await ensureSafeDatabase(adminPool, dbName);
  } catch (error) {
    await adminPool.end();
    throw error;
  }
  const schema = `attn_test_${crypto.randomBytes(6).toString('hex')}`;
  if (!/^attn_test_[0-9a-f]{12}$/.test(schema) || schema === 'public') throw new Error('unsafe schema name');
  await adminPool.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({
    connectionString: url.toString(),
    max: 4,
    options: `-c search_path=${schema}`,
  });
  const cleanup = async () => {
    try { await pool.end(); } catch { /* best-effort */ }
    try { await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } catch { /* best-effort */ }
    try { await adminPool.end(); } catch { /* best-effort */ }
  };
  return { pool, schema, adminPool, cleanup };
};

module.exports = { skipReason, createIsolatedSchema, parseTestUrl, LOOPBACK_HOSTS };
