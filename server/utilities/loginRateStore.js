const pool = require('./db');
const { createHash } = require('crypto');

let ready;
let nextCleanupAt = 0;
const ensureTable = () => {
  if (!ready) ready = pool.query(`CREATE TABLE IF NOT EXISTS login_rate_limits (
    key TEXT PRIMARY KEY, hits INTEGER NOT NULL, reset_at TIMESTAMPTZ NOT NULL
  )`).then(() => pool.query('CREATE INDEX IF NOT EXISTS login_rate_limits_expiry ON login_rate_limits (reset_at)'))
    .catch((error) => { ready = null; throw error; });
  return ready;
};

// PostgreSQL is already shared by both API workers. Atomic upserts keep the
// counters consistent without adding another service or storing identifiers.
class LoginRateStore {
  constructor(namespace) { this.namespace = namespace; this.localKeys = false; this.memory = new Map(); }
  init(options) { this.windowMs = options.windowMs; }
  key(raw) { return createHash('sha256').update(`${this.namespace}:${raw}`).digest('hex'); }
  async increment(raw) {
    const k = this.key(raw);
    if (pool.isMock) {
      const now = Date.now();
      const win = Number(this.windowMs || 15 * 60 * 1000);
      const cur = this.memory.get(k);
      const next = (!cur || cur.resetAt <= now)
        ? { hits: 1, resetAt: now + win }
        : { hits: cur.hits + 1, resetAt: cur.resetAt };
      this.memory.set(k, next);
      return { totalHits: next.hits, resetTime: new Date(next.resetAt) };
    }
    await ensureTable();
    if (Date.now() >= nextCleanupAt) {
      nextCleanupAt = Date.now() + 60000;
      // Bound each retention pass; only expired security counters are removed.
      await pool.query(`DELETE FROM login_rate_limits WHERE key IN
        (SELECT key FROM login_rate_limits WHERE reset_at < clock_timestamp() - interval '1 day'
         ORDER BY reset_at LIMIT 500)`);
    }
    const result = await pool.query(`
      INSERT INTO login_rate_limits (key, hits, reset_at)
      VALUES ($1, 1, clock_timestamp() + $2 * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN login_rate_limits.reset_at <= clock_timestamp()
          THEN 1 ELSE login_rate_limits.hits + 1 END,
        reset_at = CASE WHEN login_rate_limits.reset_at <= clock_timestamp()
          THEN clock_timestamp() + $2 * interval '1 millisecond' ELSE login_rate_limits.reset_at END
      RETURNING hits, reset_at`, [k, this.windowMs]);
    if (!result?.rows?.[0]) {
      return { totalHits: 1, resetTime: new Date(Date.now() + Number(this.windowMs || 15 * 60 * 1000)) };
    }
    return { totalHits: result.rows[0].hits, resetTime: new Date(result.rows[0].reset_at) };
  }
  async decrement(raw) {
    const k = this.key(raw);
    if (pool.isMock) {
      const cur = this.memory.get(k);
      if (cur && cur.resetAt > Date.now()) cur.hits = Math.max(0, cur.hits - 1);
      return;
    }
    await ensureTable();
    await pool.query('UPDATE login_rate_limits SET hits = GREATEST(0, hits - 1) WHERE key = $1 AND reset_at > clock_timestamp()', [k]);
  }
  async resetKey(raw) {
    const k = this.key(raw);
    if (pool.isMock) {
      this.memory.delete(k);
      return;
    }
    await ensureTable();
    await pool.query('UPDATE login_rate_limits SET hits = 0, reset_at = clock_timestamp() WHERE key = $1', [k]);
  }
}

const resolveLoginAccount = async (identifier) => {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  let phone = raw.replace(/[\s\-+()]/g, '');
  if (phone.startsWith('880')) phone = '0' + phone.slice(3);
  const result = await pool.query(`SELECT id FROM users
    WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER($1)
      OR LOWER(TRIM(COALESCE(employee_id, ''))) = LOWER($1)
      OR TRIM(phone) = $1 OR TRIM(phone) = $2
      OR REPLACE(REPLACE(REPLACE(phone, '+88', ''), '88', ''), ' ', '') = $2
    ORDER BY id ASC LIMIT 1`, [raw, phone]);
  return result.rows[0]?.id ?? null;
};

module.exports = { LoginRateStore, resolveLoginAccount };
