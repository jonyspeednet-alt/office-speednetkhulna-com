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
