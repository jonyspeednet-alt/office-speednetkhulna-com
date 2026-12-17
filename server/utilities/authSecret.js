const crypto = require('crypto');

let devFallbackSecret = null;

function getAuthSecret() {
  const configured = process.env.JWT_SECRET || process.env.SESSION_SECRET || null;
  if (configured) return configured;
  if (process.env.NODE_ENV !== 'production') {
    if (!devFallbackSecret) {
      devFallbackSecret = crypto.randomBytes(32).toString('hex');
    }
    return devFallbackSecret;
  }
  return null;
}

module.exports = { getAuthSecret };
