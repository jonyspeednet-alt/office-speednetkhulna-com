// utilities/missingOutInit.js
// Idempotent initializer for missing out-punch correction requests table & indexes.

const pool = require('./db');

let missingOutSchemaPromise = null;

async function ensureMissingOutRequestsTable() {
  if (missingOutSchemaPromise) return missingOutSchemaPromise;

  missingOutSchemaPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS missing_out_requests (
        id BIGSERIAL PRIMARY KEY,
        summary_id BIGINT NOT NULL REFERENCES attendance_daily_summary(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        attendance_date DATE NOT NULL,
        requested_out_time TIMESTAMPTZ NOT NULL,
        reason TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'Pending',
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        review_remark TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT missing_out_requests_summary_uq UNIQUE (summary_id)
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_missing_out_requests_status_date
        ON missing_out_requests (status, attendance_date DESC)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_missing_out_requests_user_date
        ON missing_out_requests (user_id, attendance_date DESC)
    `);
  })().catch((err) => {
    missingOutSchemaPromise = null;
    throw err;
  });

  return missingOutSchemaPromise;
}

module.exports = {
  ensureMissingOutRequestsTable
};
