const pool = require('./db');

let exemptionSchemaPromise = null;

/**
 * Idempotent, zero-data-loss startup/on-demand migration adding:
 *  - users.exclude_from_attendance (BOOLEAN NOT NULL DEFAULT FALSE)
 *  - users.exclude_from_payroll    (BOOLEAN NOT NULL DEFAULT FALSE)
 * Existing employees default to FALSE so current attendance, reports, and payroll stay unchanged.
 */
const ensureEmployeeExemptionColumns = (db = pool) => {
  if (db !== pool) {
    return (async () => {
      await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS exclude_from_attendance BOOLEAN NOT NULL DEFAULT FALSE');
      await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS exclude_from_payroll BOOLEAN NOT NULL DEFAULT FALSE');
    })();
  }
  if (!exemptionSchemaPromise) {
    exemptionSchemaPromise = (async () => {
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS exclude_from_attendance BOOLEAN NOT NULL DEFAULT FALSE');
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS exclude_from_payroll BOOLEAN NOT NULL DEFAULT FALSE');
    })().catch((err) => {
      exemptionSchemaPromise = null;
      throw err;
    });
  }
  return exemptionSchemaPromise;
};

module.exports = { ensureEmployeeExemptionColumns };
