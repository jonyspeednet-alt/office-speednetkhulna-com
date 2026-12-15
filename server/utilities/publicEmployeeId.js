let defaultPool = null;
const getDefaultPool = () => {
  if (!defaultPool) {
    // Lazy-load application DB pool only when no pool is injected.
    defaultPool = require('./db');
  }
  return defaultPool;
};

// Idempotent migration for users.public_id. Every statement is safe to re-run:
// existing public_id values are never rewritten (UPDATE only touches NULLs).
// The advisory lock serialises concurrent instances (PM2 runs two processes).
const MIGRATION_LOCK_KEY = 728441001;

const MIGRATION_STATEMENTS = [
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id UUID',
  'ALTER TABLE users ALTER COLUMN public_id SET DEFAULT gen_random_uuid()',
  'UPDATE users SET public_id = gen_random_uuid() WHERE public_id IS NULL',
  'ALTER TABLE users ALTER COLUMN public_id SET NOT NULL',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_public_id ON users (public_id)',
];

const runPublicIdMigration = async (db = getDefaultPool()) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
    for (const sql of MIGRATION_STATEMENTS) {
      await client.query(sql);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};

// Process-wide cache: a successful migration runs once per process. A failure
// clears the cache so the next caller retries.
let ensurePromise = null;

const isPublicIdAlreadyReady = async (db) => {
  if (typeof db?.query !== 'function') return false;
  try {
    const colRes = await db.query(`
      SELECT a.attnotnull
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
        AND c.relname = 'users'
        AND a.attname = 'public_id'
        AND NOT a.attisdropped
      LIMIT 1
    `);
    if (colRes.rows?.[0]?.attnotnull !== true) return false;
    const idxRes = await db.query(`
      SELECT 1
      FROM pg_indexes
      WHERE schemaname = current_schema()
        AND tablename = 'users'
        AND indexname = 'idx_users_public_id'
      LIMIT 1
    `);
    return idxRes.rows?.length > 0;
  } catch {
    return false;
  }
};

const ensurePublicEmployeeIds = (db = getDefaultPool()) => {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      if (await isPublicIdAlreadyReady(db)) return;
      await runPublicIdMigration(db);
    })().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }
  return ensurePromise;
};

// Test helper: forget the cached result (each test uses its own database/schema).
const resetPublicEmployeeIdCacheForTests = () => { ensurePromise = null; };

module.exports = {
  ensurePublicEmployeeIds,
  runPublicIdMigration,
  resetPublicEmployeeIdCacheForTests,
  MIGRATION_STATEMENTS,
  MIGRATION_LOCK_KEY,
};
