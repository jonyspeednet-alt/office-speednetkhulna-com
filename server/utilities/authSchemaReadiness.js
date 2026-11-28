// Startup readiness for authentication. Login, refresh and /auth/me read
// users.public_id, so they must not be served until the migration has succeeded.
// Until then they answer 503 (no query runs). If the migration keeps failing, they
// stay 503 instead of failing inside the login query.

const createAuthSchemaGate = () => {
  let ready = false;
  let attempts = 0;
  let lastErrorCode = null;
  return {
    isReady: () => ready,
    status: () => ({ ready, attempts, lastErrorCode }),
    markReady() { ready = true; },
    markFailed(error) { lastErrorCode = error?.code || error?.name || 'unknown'; },
    recordAttempt() { attempts += 1; },
    middleware(req, res, next) {
      if (ready) return next();
      res.set('Retry-After', '5');
      return res.status(503).json({ message: 'Service is starting. Please try again shortly.' });
    },
  };
};

// Runs the migration with bounded retries. Never throws: the caller decides what to log.
const bootAuthSchema = async ({ ensure, gate, maxAttempts = 10, baseDelayMs = 500, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    gate.recordAttempt();
    try {
      await ensure();
      gate.markReady();
      return { ready: true, attempts: attempt };
    } catch (error) {
      gate.markFailed(error);
      if (attempt < maxAttempts) await sleep(baseDelayMs * attempt);
    }
  }
  return { ready: false, attempts: maxAttempts };
};

// Readiness handler that checks both database connectivity and auth schema gate.
// Never triggers migration itself and never exposes credentials or raw errors.
const createReadinessHandler = ({
  probeDatabaseReady,
  authSchemaGate,
  readyGracePeriodMs = 0,
  getLastReadySuccessAt = () => 0,
  setLastReadySuccessAt = () => {},
}) => async (req, res) => {
  const probe = await probeDatabaseReady();
  const authReady = authSchemaGate.isReady();
  const timestamp = new Date().toISOString();

  if (!authReady) {
    return res.status(503).json({
      status: 'Error',
      check: 'ready',
      database: probe.ok ? 'ready' : 'unavailable',
      auth_schema: 'not_ready',
      message: 'Authentication schema is not ready',
      timestamp,
    });
  }

  if (probe.ok) {
    setLastReadySuccessAt(Date.now());
    return res.json({
      status: 'OK',
      check: 'ready',
      database: 'ready',
      auth_schema: 'ready',
      timestamp,
    });
  }

  const elapsed = Date.now() - getLastReadySuccessAt();
  if (elapsed <= readyGracePeriodMs) {
    return res.json({
      status: 'DEGRADED',
      check: 'ready',
      database: 'degraded',
      auth_schema: 'ready',
      message: 'Database probe failed, serving within readiness grace window',
      grace_remaining_ms: Math.max(0, readyGracePeriodMs - elapsed),
      timestamp,
    });
  }

  return res.status(503).json({
    status: 'Error',
    check: 'ready',
    database: 'unavailable',
    auth_schema: 'ready',
    message: 'Database is not reachable',
    timestamp,
  });
};

// Liveness handler: process availability only, independent of DB or auth schema readiness.
const createLivenessHandler = () => (req, res) => res.json({
  status: 'OK',
  message: 'Server is running',
  timestamp: new Date().toISOString(),
});

module.exports = { createAuthSchemaGate, bootAuthSchema, createReadinessHandler, createLivenessHandler };
