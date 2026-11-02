const pool = require('./db');

let ensurePromise = null;

const ensurePublicEmployeeIds = () => {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id UUID');
      await pool.query('ALTER TABLE users ALTER COLUMN public_id SET DEFAULT gen_random_uuid()');
      await pool.query('UPDATE users SET public_id = gen_random_uuid() WHERE public_id IS NULL');
      await pool.query('ALTER TABLE users ALTER COLUMN public_id SET NOT NULL');
      await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_public_id ON users (public_id)');
    })().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }
  return ensurePromise;
};

module.exports = { ensurePublicEmployeeIds };
