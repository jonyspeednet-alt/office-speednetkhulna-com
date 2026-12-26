const express = require("express");
const {
  login,
  logout,
  logoutAll,
  changePassword,
  refreshToken,
  getMe,
  heartbeat,
  presenceOffline,
} = require("../controllers/authController");
const authMiddleware = require("../middleware/auth");
const jwt = require("jsonwebtoken");
const { getAuthSecret } = require("../utilities/authSecret");
const { isSessionRevoked } = require("../utilities/presenceStore");

const { requireAnyPermission } = require("../middleware/checkPermission");

const router = express.Router();

// Standard fix for shared-office NAT self-DoS:
// Old rule was IP-only (5 fails / 15 min per IP) — one person's typo blocked
// the whole office because all PCs share one public IP.
// New rule is two-dimensional:
//   1) per-account (identifier/phone/email): 5 fails / 15 min → only that account locked
//   2) per-IP coarse guard: 60 fails / 15 min → only stops real brute-force / bot nets
// Successful logins never count (skipSuccessfulRequests).
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { LoginRateStore, resolveLoginAccount } = require('../utilities/loginRateStore');

const normalizeLoginIdentifier = (raw) => {
  const s = String(raw || "").trim();
  if (!s) return "";
  // Email → case-insensitive; phone → same normalization as authController
  if (s.includes("@")) return `email:${s.toLowerCase()}`;
  let p = s.replace(/[\s\-+()]/g, "");
  if (p.startsWith("8801")) p = "0" + p.slice(3);
  else if (p.startsWith("880")) p = "0" + p.slice(3);
  // Employee IDs are also accepted by login and matched case-insensitively.
  return `phone:${p.toLowerCase()}`;
};

const computeRetryAfter = (req, fallbackSeconds = 15 * 60) => {
  const resetTime = req?.rateLimit?.resetTime;
  if (resetTime instanceof Date || typeof resetTime === "number") {
    const ms = new Date(resetTime).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return Math.max(1, Math.ceil(ms / 1000));
    }
  }
  return fallbackSeconds;
};

const loginLockMessage = (scope, retryAfter = 15 * 60) => ({
  message: "Too many login attempts. Please try again after 15 minutes.",
  code: "RATE_LIMITED",
  scope, // 'account' | 'ip' — lets frontend explain who is locked
  retryAfter,
});

const safeIpKey = (req) => ipKeyGenerator(req.ip || req.socket?.remoteAddress || "127.0.0.1");

const perAccountLimiter = rateLimit({
  store: new LoginRateStore('account'),
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 5,
  validate: false,
  standardHeaders: true, // RateLimit-* headers
  legacyHeaders: false,
  // Only FAILED logins count — correct password never triggers a lock.
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    if (req.loginAccountId != null) return `login-account:${req.loginAccountId}`;
    const id = normalizeLoginIdentifier(req.body?.identifier);
    if (id) return `login-acct:${id}`;
    // No identifier (bad request) → fall back to IP so it still counts somewhere
    return `login-acct-ip:${safeIpKey(req)}`;
  },
  handler: (req, res) => {
    const retryAfter = computeRetryAfter(req);
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json(loginLockMessage("account", retryAfter));
  },
});

// Coarse per-IP guard: high threshold so a normal office (a few typos)
// never trips it, but password-spraying bot nets still get throttled.
const perIpLimiter = rateLimit({
  store: new LoginRateStore('ip'),
  windowMs: 15 * 60 * 1000,
  limit: 60,
  validate: false,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => safeIpKey(req),
  handler: (req, res) => {
    const retryAfter = computeRetryAfter(req);
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json(loginLockMessage("ip", retryAfter));
  },
});

router.post("/login", perIpLimiter, async (req, res, next) => {
  try {
    if (typeof req.body?.identifier !== 'string' || req.body.identifier.length > 254 ||
        typeof req.body?.password !== 'string' || req.body.password.length > 1024) {
      return res.status(400).json({ message: 'Invalid login input', code: 'VALIDATION_ERROR' });
    }
    req.loginAccountId = await resolveLoginAccount(req.body.identifier);
    req.clearLoginRateLimit = async (accountId, rawIdentifier) => {
      try {
        const keys = new Set();
        if (accountId != null) keys.add(`login-account:${accountId}`);
        const normalized = normalizeLoginIdentifier(rawIdentifier);
        if (normalized) keys.add(`login-acct:${normalized}`);
        for (const k of keys) {
          if (typeof perAccountLimiter.resetKey === "function") {
            await perAccountLimiter.resetKey(k);
          }
        }
      } catch (_) {}
    };
    next();
  } catch (_) {
    return res.status(503).json({ message: 'Login temporarily unavailable. Please retry.', code: 'SERVICE_UNAVAILABLE' });
  }
}, perAccountLimiter, login);
// Refresh-loop guard: stolen token must not renew forever at machine speed.
const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.user?.id ? `refresh:${req.user.id}` : `refresh-ip:${ipKeyGenerator(req.ip)}`,
  handler: (req, res) =>
    res.status(429).json({ message: "Too many requests. Please try again later.", code: "RATE_LIMITED" }),
});
// Change-password brute-force guard (hijacked session must not online-guess):
// 5 attempts / 15 min per authenticated user, failures only.
const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) =>
    req.user?.id ? `pwchange:${req.user.id}` : `pwchange-ip:${ipKeyGenerator(req.ip)}`,
  handler: (req, res) =>
    res.status(429).json({ message: "Too many attempts. Please try again after 15 minutes.", code: "RATE_LIMITED" }),
});
// Logout guard: loose-expired path must not become a session-DoS oracle.
// 10 logouts / 15 min per user is generous for humans, useless for looping.
const logoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.user?.id ? `logout:${req.user.id}` : `logout-ip:${ipKeyGenerator(req.ip)}`,
  handler: (req, res) =>
    res.status(429).json({ message: "Too many requests. Please try again later.", code: "RATE_LIMITED" }),
});
// Admin self-service: unlock a locked account/IP without waiting 15 min.
// Body: { identifier?, ip? } — resets matching limiter keys.
const unlockLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.user?.id ? `unlock:${req.user.id}` : `unlock-ip:${ipKeyGenerator(req.ip)}`,
  handler: (req, res) =>
    res.status(429).json({ message: "Too many requests. Please try again later.", code: "RATE_LIMITED" }),
});
router.post(
  "/unlock-login",
  authMiddleware,
  requireAnyPermission(["p_manage_users"]),
  unlockLimiter,
  async (req, res) => {
    try {
      res.locals.auditAction = "LOGIN_LOCK_CLEARED";
      res.locals.auditUserName = req.user?.full_name || null;
      const out = { reset: [] };
      const identifier = normalizeLoginIdentifier(req.body?.identifier);
      if (identifier) {
        const accountId = await resolveLoginAccount(req.body?.identifier);
        const key = accountId != null ? `login-account:${accountId}` : `login-acct:${identifier}`;
        await perAccountLimiter.resetKey(key);
        out.reset.push(key);
        await perAccountLimiter.resetKey(`login-acct-ip:${ipKeyGenerator(req.ip)}`);
      }
      const ip = String(req.body?.ip || "").trim();
      if (ip) {
        await perIpLimiter.resetKey(ipKeyGenerator(ip));
        out.reset.push(`login-ip:${ip}`);
      }
      return res.json({ message: "Login lock cleared (if any)", ...out });
    } catch (e) {
      return res.status(500).json({ message: "Unlock failed" });
    }
  }
);
router.post("/logout", authMiddleware, logoutLimiter, logout);
router.post("/logout-all", authMiddleware, logoutLimiter, typeof logoutAll === "function" ? logoutAll : logout);
router.get("/me", authMiddleware, getMe);
router.post("/change-password", authMiddleware, changePasswordLimiter, changePassword);
router.post("/refresh", authMiddleware, refreshLimiter, refreshToken);

// Ultra-lightweight auth for presence heartbeats: verifies JWT signature + RAM
// revoke cache + RAM user cache (0 DB queries when warm). Falls back to full
// authMiddleware only on a cold cache.
const presenceLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 90,
  validate: false,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.user?.id ? `presence:${req.user.id}` : `presence-ip:${ipKeyGenerator(req.ip || req.socket?.remoteAddress || "127.0.0.1")}`,
  handler: (req, res) =>
    res.status(429).json({ message: "Too many presence updates", code: "RATE_LIMITED" }),
});

const presenceAuth = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
    const token = bearerToken || (req.cookies && req.cookies.token);
    if (!token) return res.status(401).json({ message: "Authentication required" });
    const authSecret = getAuthSecret();
    if (!authSecret) return res.status(500).json({ message: "Server configuration error" });
    const decoded = jwt.verify(token, authSecret, { algorithms: ["HS256"] });
    if (decoded.sid && isSessionRevoked(decoded.sid)) {
      return res.status(401).json({ message: "Session has been revoked.", code: "SESSION_REVOKED" });
    }
    const cached = typeof authMiddleware.getCachedAuthUser === "function"
      ? authMiddleware.getCachedAuthUser(decoded.id, decoded.token_version)
      : null;
    if (cached) {
      req.user = cached;
      req.sessionId = decoded.sid || null;
      return next();
    }
    return authMiddleware(req, res, next);
  } catch (err) {
    if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    return authMiddleware(req, res, next);
  }
};

router.post("/heartbeat", presenceAuth, presenceLimiter, heartbeat);
router.post("/presence-offline", presenceAuth, presenceLimiter, presenceOffline);

module.exports = router;
