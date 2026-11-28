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

module.exports = { createAuthSchemaGate, bootAuthSchema };
