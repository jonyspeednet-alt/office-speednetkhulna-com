const jwt = require("jsonwebtoken");
const pool = require("../utilities/db");
const { getAuthSecret } = require("../utilities/authSecret");
const {
  isMasterAdminUser,
  getDefaultRolePermissions,
  getEffectivePermissions,
} = require("../utilities/permissionRegistry");
const { requestLogEnabled } = require("../config/env");
const RETRYABLE_DB_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "57P01",
]);
const AUTH_CACHE_TTL_MS = Math.max(
  30000,
  Number(process.env.AUTH_CACHE_TTL_MS || 10 * 60 * 1000),
);
const AUTH_CACHE_MAX_SIZE = 1000; // max cached users to prevent memory leak
const authUserCache = new Map();
// Degraded-mode bound: JWT-claim fallback is only trusted briefly after the
// last successful DB auth. A revoked token must not work for a whole outage.
const DEGRADED_MAX_MS = 120 * 1000;
let lastDbAuthSuccessAt = Date.now();
// P1: hot-path freshness window for the cache-first shortcut below. Short on
// purpose — permission/role/status changes propagate within this window.
// Degraded-mode fallback still uses the longer AUTH_CACHE_TTL_MS.
const AUTH_HOT_CACHE_TTL_MS = Math.max(
  10000,
  Number(process.env.AUTH_HOT_CACHE_TTL_MS || 60 * 1000),
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Forced-change gate: temp/guessable passwords must be replaced before any
// write. Reads stay open (dashboard/profile navigation), and the password,
// logout, refresh, and identity endpoints stay reachable.
const PASSWORD_EXEMPT_RE = /\/auth\/(change-password|logout|refresh|me)$/;
const passwordChangeRequired = (req, res) => {
  if (!req.user || req.user.must_change_password !== true) return false;
  const m = String(req.method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  if (PASSWORD_EXEMPT_RE.test(String(req.originalUrl || req.url || ''))) return false;
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.status(403).json({ message: "Please change your temporary password first.", must_change_password: true });
  return true;
};

const queryWithRetry = async (sql, params, maxRetries = 1) => {
  let attempt = 0;
  while (true) {
    try {
      return await pool.query(sql, params);
    } catch (error) {
      const canRetry =
        attempt < maxRetries &&
        (RETRYABLE_DB_CODES.has(String(error.code || "")) ||
          String(error.message || "")
            .toLowerCase()
            .includes("timeout") ||
          String(error.message || "")
            .toLowerCase()
            .includes("connection terminated"));
      if (!canRetry) throw error;
      attempt += 1;
      await wait(120 * attempt);
    }
  }
};

const cacheAuthUser = (userId, user) => {
  if (!userId || !user) return;
  // Enforce max size: evict oldest expired entries first, then LRU
  if (authUserCache.size >= AUTH_CACHE_MAX_SIZE) {
    const now = Date.now();
    for (const [k, v] of authUserCache) {
      if (now > v.expiresAt) authUserCache.delete(k);
    }
    // If still over limit, delete oldest entry
    if (authUserCache.size >= AUTH_CACHE_MAX_SIZE) {
      const firstKey = authUserCache.keys().next().value;
      if (firstKey) authUserCache.delete(firstKey);
    }
  }
  authUserCache.set(String(userId), {
    user,
    cachedAt: Date.now(),
    expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
  });
};

const getCachedAuthUser = (userId) => {
  const key = String(userId || "");
  if (!key) return null;
  const cached = authUserCache.get(key);
  if (!cached) return null;
  if (Date.now() > Number(cached.expiresAt || 0)) {
    authUserCache.delete(key);
    return null;
  }
  return cached.user || null;
};

const buildUserFromDb = (userData, permissions, isSuperAdmin) => {
  const { password, role_permissions, ...user } = userData;
  const permissionFlags = {};
  Object.keys(permissions).forEach((key) => {
    permissionFlags[key] =
      permissions[key] === true ||
      permissions[key] === 1 ||
      permissions[key] === "1";
  });
  const effectiveRoleName = isSuperAdmin
    ? "Super Admin"
    : user.role_name || user.role || "";
  return {
    ...user,
    ...permissionFlags,
    role: effectiveRoleName,
    role_name: effectiveRoleName,
    is_super_admin: isSuperAdmin,
    permissions,
  };
};

const buildUserFromDecodedToken = (decoded) => {
  const isMasterAdmin = isMasterAdminUser(decoded);
  const effectiveRole = isMasterAdmin
    ? "Super Admin"
    : String(decoded?.role || "").trim();
  const permissions = getDefaultRolePermissions(
    effectiveRole,
    decoded?.emp_id || null,
  );
  const permissionFlags = {};
  Object.keys(permissions).forEach((key) => {
    permissionFlags[key] =
      permissions[key] === true ||
      permissions[key] === 1 ||
      permissions[key] === "1";
  });
  return {
    id: decoded?.id,
    employee_id: decoded?.emp_id || null,
    full_name: decoded?.full_name || "Unknown User",
    role: effectiveRole,
    role_name: effectiveRole,
    is_super_admin:
      isMasterAdmin ||
      ["super admin", "superadmin"].includes(effectiveRole.toLowerCase()),
    permissions,
    ...permissionFlags,
    _degraded_auth: true,
  };
};

/**
 * Authentication Middleware
 * Replaces: auth_check.php (Backend Logic)
 */
const authMiddleware = async (req, res, next) => {
  let decoded = null;
  try {
    // 1. Get token from Authorization header first, then fallback to cookie.
    // This prevents stale cookie token from overriding a fresh bearer token after account switch.
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : null;
    const cookieToken = req.cookies && req.cookies.token;
    const token = bearerToken || cookieToken;

    if (!token) {
      console.log("Auth Failed: No token found");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return res.status(401).json({ message: "Authentication required" });
    }

    // 2. Verify Token
    const authSecret = getAuthSecret();
    if (!authSecret) {
      console.error(
        "Auth Middleware Error: JWT_SECRET/SESSION_SECRET is missing in environment",
      );
      return res
        .status(500)
        .json({ message: "Server configuration error: JWT secret missing" });
    }

    decoded = jwt.verify(token, authSecret, { algorithms: ['HS256'] });

    // P1: cache-first hot path — skip both DB round-trips when we verified
    // this user moments ago AND the token_version still matches (password
    // changes bump it, which forces a DB refetch here).
    const hotEntry = authUserCache.get(String(decoded?.id || ""));
    if (
      hotEntry &&
      hotEntry.user &&
      Date.now() - Number(hotEntry.cachedAt || 0) < AUTH_HOT_CACHE_TTL_MS &&
      Date.now() < Number(hotEntry.expiresAt || 0) &&
      // Deactivate/demote must take effect even on the hot path (M1)
      String(hotEntry.user.status || "").trim().toLowerCase() === "active" &&
      hotEntry.user.token_version !== undefined &&
      decoded.token_version !== undefined &&
      hotEntry.user.token_version === decoded.token_version
    ) {
      req.user = hotEntry.user;
      if (passwordChangeRequired(req, res)) return;
      return next();
    }

    // 3. Fetch User + Role, then resolve effective permissions via the
    // single shared source of truth (RBAC v2 view + legacy fallback for
    // users without a role_id). See permissionRegistry.getEffectivePermissions.
    const userQuery = `
      SELECT u.*, r.name as role_name
      FROM users u
      LEFT JOIN roles r ON u.role_id = r.id
      WHERE u.id = $1
    `;
    const userResult = await queryWithRetry(userQuery, [decoded.id], 1);

    if (userResult.rows.length === 0) {
      console.log("Auth Failed: User not found in DB for ID:", decoded.id);
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return res.status(401).json({ message: "User no longer exists" });
    }

    const userData = userResult.rows[0];

    // Deactivated accounts are rejected on the non-degraded (DB) path,
    // even if they still hold a structurally valid JWT.
    if (String(userData.status || "").trim().toLowerCase() !== "active") {
      authUserCache.delete(String(userData.id));
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return res
        .status(403)
        .json({ message: "Account deactivated. Contact admin." });
    }

    const effectiveRole = userData.role_name || userData.role || "";

    // Token version check: invalidate tokens after password change.
    // Strict (G6): a missing version on EITHER side rejects. Pre-version
    // tokens die on this deploy — every session re-logs in once. This closes
    // the bypass where a stolen legacy token survived password-change/logout.
    if (
      decoded.token_version === undefined ||
      userData.token_version === undefined ||
      decoded.token_version !== userData.token_version
    ) {
      console.log(`Auth Failed: Token version mismatch for user ${decoded.id}`);
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return res.status(401).json({ message: "Session invalidated. Please login again." });
    }

    const { permissions, isSuperAdmin } = await getEffectivePermissions(
      userData,
    );

    // 4. Attach to request
    req.user = buildUserFromDb(userData, permissions, isSuperAdmin);
    cacheAuthUser(req.user.id, req.user);
    lastDbAuthSuccessAt = Date.now();
    // P1/S31: no per-request user+permission dump to stdout (PII + disk I/O
    // on every /api call). Debug log only when the request log flag is on
    // (non-production by default, opt-in via REQUEST_LOG_ENABLED in prod).
    if (requestLogEnabled) {
      console.log(
        `[Auth] User: ${req.user.full_name} (${req.user.id}), Role: ${effectiveRole}`,
      );
    }
    if (passwordChangeRequired(req, res)) return;
    next();
  } catch (error) {
    console.error("Auth Middleware Error:", error);
    // Expired token on logout: still allow server-side session kill so the
    // user can invalidate outstanding tokens even after expiry (Low-G10).
    // Every other route keeps the strict 401 below.
    if (
      error.name === "TokenExpiredError" &&
      req.method === "POST" &&
      /\/logout$/.test(String(req.originalUrl || ""))
    ) {
      try {
        // NOTE: `token`/`authSecret` from try{} are out of scope here — re-extract.
        const h = req.headers.authorization || "";
        const expiredToken = h.startsWith("Bearer ")
          ? h.split(" ")[1]
          : req.cookies && req.cookies.token;
        const late = jwt.verify(expiredToken, getAuthSecret(), {
          algorithms: ["HS256"],
          ignoreExpiration: true,
        });
        // Bound the loose path: tokens dead for >24h cannot kill sessions.
        // (Unbounded ignoreExpiration turns any ancient log/backup token into
        // a session-DoS oracle via the version bump in logout.)
        if (late?.exp && Date.now() / 1000 - Number(late.exp) > 24 * 60 * 60) {
          throw new Error("Token too old for loose logout");
        }
        if (late?.id) {
          req.user = { id: late.id, _expired_session: true };
          return next();
        }
      } catch (_) {
        // fall through to 401
      }
    }
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError"
    ) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return res
        .status(401)
        .json({ message: "Invalid or expired token. Please login again." });
    }
    const transientDbError =
      RETRYABLE_DB_CODES.has(String(error.code || "")) ||
      String(error.message || "")
        .toLowerCase()
        .includes("timeout") ||
      String(error.message || "")
        .toLowerCase()
        .includes("connection terminated");
    if (transientDbError) {
      // Bound the degraded window — beyond 120s without a successful DB
      // auth, fail closed instead of trusting JWT claims indefinitely.
      if (Date.now() - lastDbAuthSuccessAt > DEGRADED_MAX_MS) {
        return res
          .status(503)
          .json({ message: 'Authentication unavailable. Please retry.' });
      }
      const degradedWriteBlocked = (req) => {
        const m = String(req.method || 'GET').toUpperCase();
        if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
        return true;
      };
      const cachedUser = decoded?.id ? getCachedAuthUser(decoded.id) : null;
      // Mirror the hot-path guards: stale cache must not resurrect revoked
      // perms, deactivated accounts, or bumped versions — even in degraded mode.
      if (cachedUser) {
        const cacheOk =
          String(cachedUser.status || "").trim().toLowerCase() === "active" &&
          cachedUser.token_version !== undefined &&
          decoded.token_version !== undefined &&
          cachedUser.token_version === decoded.token_version;
        if (!cacheOk) {
          return res
            .status(503)
            .json({ message: 'Authentication unavailable. Please retry.' });
        }
        req.user = { ...cachedUser, _degraded_auth: true };
        console.warn(
          `[Auth] Using cached auth for user ${cachedUser.id} due to transient DB error`,
        );
        if (degradedWriteBlocked(req)) {
          return res
            .status(503)
            .json({ message: 'Service temporarily degraded, writes disabled' });
        }
        return next();
      }

      if (decoded?.id) {
        req.user = buildUserFromDecodedToken(decoded);
        console.warn(
          `[Auth] Using token-fallback auth for user ${decoded.id} due to transient DB error`,
        );
        if (degradedWriteBlocked(req)) {
          return res
            .status(503)
            .json({ message: 'Service temporarily degraded, writes disabled' });
        }
        return next();
      }

      return res
        .status(503)
        .json({ message: "Service temporarily unavailable, please retry" });
    }
    return res
      .status(500)
      .json({ message: "Internal Server Error during Authentication" });
  }
};

module.exports = authMiddleware;
