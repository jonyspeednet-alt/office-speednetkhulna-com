// config/cors.js — CORS configuration
const cors = require('cors');

// Env-provided origins are validated: scheme + host only, no credentials in
// URL, no wildcard. A poisoned FRONTEND_URL (attacker domain) would otherwise
// grant credentials:true API access AND feed invoice-link phishing.
const isSaneOrigin = (v) => {
    const s = String(v || '').trim();
    if (!s || s === '*' || s.includes('*')) return false;
    try {
        const u = new URL(s);
        if (!['http:', 'https:'].includes(u.protocol)) return false;
        if (u.username || u.password) return false;
        const h = u.hostname;
        const isLocal = h === 'localhost' || h === '127.0.0.1' || h === '::1';
        const isFirstParty = h.endsWith('.speednetkhulna.com');
        // IP literals (v4/v6): the portal is served over bare-IP HTTP until
        // the TLS cutover, so IPs must stay allowed. DNS names outside our
        // domain stay rejected (phishing-origin protection).
        const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(h) || h.includes(':');
        if (!isLocal && !isFirstParty && !isIp) {
            console.error(`[CORS] rejecting non-first-party origin from env: ${s}`);
            return false;
        }
        if (process.env.NODE_ENV === 'production' && u.protocol !== 'https:' && !isLocal && !isIp) {
            console.error(`[CORS] rejecting non-https origin in production: ${s}`);
            return false;
        }
        return true;
    } catch (_) {
        return false;
    }
};

const exactAllowedOrigins = new Set([
    'http://localhost:3000',
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
    'http://localhost:5176',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    // First-party production SPAs served by this backend (office + partner portal)
    'https://office.speednetkhulna.com',
    'https://partner.speednetkhulna.com',
    process.env.FRONTEND_URL,
].filter(Boolean).filter(isSaneOrigin));

if (process.env.CORS_ALLOWED_ORIGINS) {
    process.env.CORS_ALLOWED_ORIGINS
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
        .filter(isSaneOrigin)
        .forEach((v) => exactAllowedOrigins.add(v));
}

// Server IP from env only (no hardcoded fallback for security)
if (process.env.CORS_SERVER_IP && isSaneOrigin(process.env.CORS_SERVER_IP)) {
    exactAllowedOrigins.add(process.env.CORS_SERVER_IP);
}

const normalizeOrigin = (origin) =>
    !origin ? '' : String(origin).trim().replace(/\/+$/, '').toLowerCase();

// S11: NO wildcard subdomain matching. A wildcard with credentials:true lets
// any XSS on the public marketing site (speednetkhulna.com, jQuery 1.12.4) or
// any other subdomain drive the office API with the victim's session cookie
// (SameSite=Strict does not isolate subdomains). New origins go in
// CORS_ALLOWED_ORIGINS / FRONTEND_URL env — never a regex.
const isAllowedOrigin = (origin) => {
    if (!origin) return true;
    if (origin === "null") return false; // sandboxed iframe — never trust with credentials
    const normalized = normalizeOrigin(origin);
    if (exactAllowedOrigins.has(origin) || exactAllowedOrigins.has(normalized)) return true;
    return false;
};

const corsMiddleware = cors({
    origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) return callback(null, true);
        console.error(`CORS blocked for origin: ${origin}`);
        const error = new Error('CORS blocked for this origin');
        error.status = 403;
        return callback(error);
    },
    credentials: true,
});

module.exports = corsMiddleware;
