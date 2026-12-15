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

const isTransactionPooler = () => {
  if (String(process.env.DB_TRANSACTION_POOLER || '').toLowerCase() === 'true') return true;
  const rawUrl = process.env.DATABASE_URL || '';
  if (!rawUrl) return false;
  try {
    return new URL(rawUrl).hostname.includes('-pooler.');
  } catch {
    return false;
  }
};

const isPublicIdAlreadyMigrated = async (client) => {
  const colRes = await client.query(`
    SELECT data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'users'
      AND column_name = 'public_id'
  `);
  const col = colRes?.rows?.[0];
  if (
    !col ||
    col.data_type !== 'uuid' ||
    col.is_nullable !== 'NO' ||
    !String(col.column_default || '').includes('gen_random_uuid')
  ) {
    return false;
  }

  const idxRes = await client.query(`
    SELECT indexdef
    FROM pg_indexes
    WHERE schemaname = current_schema()
      AND tablename = 'users'
      AND indexname = 'idx_users_public_id'
  `);
  const idx = idxRes?.rows?.[0];
  if (!idx || !/UNIQUE/i.test(String(idx.indexdef || ''))) {
    return false;
  }

  const nullRes = await client.query('SELECT 1 FROM users WHERE public_id IS NULL LIMIT 1');
  return (nullRes?.rows?.length || 0) === 0;
};

const runPublicIdMigration = async (db = getDefaultPool()) => {
  const client = await db.connect();
  try {
    // Fast lock-free path: if users.public_id is already fully migrated with
    // NOT NULL, UUID default, unique index, and no NULL rows, skip ALTER TABLE
    // DDL so concurrent startup queries never block on ACCESS EXCLUSIVE locks.
    try {
      if (await isPublicIdAlreadyMigrated(client)) {
        return;
      }
    } catch (_) {
      // Fall through to full migration if inspection fails on minimal/mock pools.
    }

    if (isTransactionPooler()) {
      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
        for (const sql of MIGRATION_STATEMENTS) {
          await client.query(sql);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
      return;
    }

    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      for (const sql of MIGRATION_STATEMENTS) {
        await client.query(sql);
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    }
  } finally {
    client.release();
  }
};

// Process-wide cache: a successful migration runs once per process. A failure
// clears the cache so the next caller retries.
let ensurePromise = null;

const ensurePublicEmployeeIds = (db = getDefaultPool()) => {
  if (!ensurePromise) {
    ensurePromise = runPublicIdMigration(db).catch((error) => {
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
