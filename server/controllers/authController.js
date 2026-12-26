const pool = require("../utilities/db");
const jwt = require("jsonwebtoken");
let bcrypt;
try { bcrypt = require("bcrypt"); } catch (_) { bcrypt = require("bcryptjs"); }
const { getAuthSecret } = require("../utilities/authSecret");
const {
  stripSensitiveUserFields,
  USER_PUBLIC_COLUMNS,
  LOGIN_INTERNAL_COLUMNS,
} = require("../utilities/sensitiveUserFields");
const {
  isMasterAdminUser,
  getEffectivePermissions,
} = require("../utilities/permissionRegistry");
let presenceStore = null;
try { presenceStore = require("../utilities/presenceStore"); } catch (_) { presenceStore = null; }
let cryptoMod = null;
try { cryptoMod = require("crypto"); } catch (_) { cryptoMod = null; }

const DEVICE_COOKIE_NAME = "did";
const DEVICE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60 * 1000;
const getOrIssueDeviceId = (req, res) => {
  if (!presenceStore) return null;
  const existing = req?.cookies?.[DEVICE_COOKIE_NAME];
  if (existing && /^[a-f0-9]{16,64}$/i.test(String(existing))) {
    return String(existing).toLowerCase();
  }
  const fresh = cryptoMod?.randomBytes
    ? cryptoMod.randomBytes(16).toString("hex")
    : null;
  if (fresh && typeof res?.cookie === "function") {
    try {
      res.cookie(DEVICE_COOKIE_NAME, fresh, buildCookieOptions(req, DEVICE_COOKIE_MAX_AGE));
    } catch (_) {}
  }
  return fresh;
};

// Native mobile clients (technician-app) send X-App-Version on every request
// (see technician-app/src/api.js) — browsers never do. Used to decide whether
// the raw JWT may be included in the JSON body (H3).
// Browser Origin/Fetch Metadata cannot be forged by page JavaScript.
const isNativeClient = (req) => !!req.headers?.["x-app-version"] &&
  !req.headers?.origin &&
  !Object.keys(req.headers || {}).some((key) => key.toLowerCase().startsWith('sec-fetch-'));
const isPreviewIframe = (req) =>
  typeof process !== "undefined" &&
  process.env?.NODE_ENV === "development" &&
  req.headers?.["x-preview-iframe"] === "1";
const canReturnRefreshToken = (req) => (isNativeClient(req) || isPreviewIframe(req)) &&
  /^Bearer \S+$/.test(req.headers?.authorization || '');
const buildCookieOptions = (req, maxAge) => {
  const isProd = String(process.env.COOKIE_SECURE ?? (process.env.NODE_ENV === "production")).toLowerCase() === "true";
  const inPreview = isPreviewIframe(req);
  return {
    httpOnly: true,
    secure: isProd || inPreview,
    sameSite: inPreview ? "none" : "strict",
    ...(inPreview ? { partitioned: true } : {}),
    path: "/",
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
};

/**
 * Login User
 * Replaces logic in login_action.php
 */
const login = async (req, res) => {
  try {
    // 0. Input Validation & Debugging
    // Never log the request body or raw identifier: they contain credentials and personal identifiers.

    const { identifier, password } = req.body;

    if (!identifier || !password) {
      res.locals.auditAction = "LOGIN_FAILED_VALIDATION";
      res.locals.auditError = "Missing identifier or password";
      return res
        .status(400)
        .json({ message: "Phone Number/Email and Password are required", code: "VALIDATION_ERROR" });
    }
    const inputPassword =
      typeof password === "string" ? password : String(password);

    const rawIdentifier = identifier.trim();
    let normalizedPhone = rawIdentifier.replace(/[\s\-\+\(\)]/g, '');
    if (normalizedPhone.startsWith('8801')) {
      normalizedPhone = '0' + normalizedPhone.slice(3);
    } else if (normalizedPhone.startsWith('880')) {
      normalizedPhone = '0' + normalizedPhone.slice(3);
    }


    // 1. Comprehensive lookup (employee_id, phone, normalized phone, email)
    const query = `
      SELECT ${[...USER_PUBLIC_COLUMNS, ...LOGIN_INTERNAL_COLUMNS].join(', ')} FROM users
      WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER($1)
      OR LOWER(TRIM(COALESCE(employee_id, ''))) = LOWER($1)
      OR TRIM(phone) = $1
      OR TRIM(phone) = $2
      OR REPLACE(REPLACE(REPLACE(phone, '+88', ''), '88', ''), ' ', '') = $2
      ORDER BY id ASC
      LIMIT 1
    `;
    let result = await pool.query(query, [rawIdentifier, normalizedPhone]);
    let user = result.rows[0];

    if (!user) {
      res.locals.auditAction = "LOGIN_FAILED_USER_NOT_FOUND";
      res.locals.auditError = "User not found";
      // Generic message — must not reveal whether the identifier exists (S7-class oracle)
      return res.status(401).json({ message: "Invalid login credentials", code: "INVALID_CREDENTIALS" });
    }

    // Deactivated accounts cannot log in, even with a correct password.
    // Generic message — a distinct 403 would confirm the identifier + its
    // status to anyone guessing (limited oracle, M6).
    if (String(user.status || "").trim().toLowerCase() !== "active") {
      res.locals.auditAction = "LOGIN_FAILED_DEACTIVATED";
      res.locals.auditError = "Account deactivated";
      return res
        .status(401)
        .json({ message: "Invalid login credentials", code: "INVALID_CREDENTIALS" });
    }

    // 2. Verify Password
    let isMatch = false;
    // ডাটাবেস পাসওয়ার্ড ক্লিন করা (স্পেস রিমুভ)
    const dbPassword = user.password ? user.password.trim() : "";

    // ডিবাগিং লগ: সার্ভার কনসোলে পাসওয়ার্ড চেক করার জন্য

    // First try bcrypt if it looks like a hash
    if (dbPassword.startsWith("$2")) {
      try {
        isMatch = await bcrypt.compare(inputPassword, dbPassword);
      } catch (err) {
        console.error("Login Error: bcrypt comparison failed", err?.code || "unknown");
        isMatch = false;
      }
    }

    // Plaintext passwords do not authenticate; migrate existing rows before deploy.

    if (!isMatch) {
      res.locals.auditAction = "LOGIN_FAILED_INVALID_PASSWORD";
      res.locals.auditError = "Invalid password";
      return res.status(401).json({ message: "Invalid login credentials", code: "INVALID_CREDENTIALS" });
    }

    // 3. Generate Token
    const authSecret = getAuthSecret();
    if (!authSecret) {
      console.error(
        "Login Error: JWT_SECRET/SESSION_SECRET is missing in environment",
      );
      return res.status(500).json({
        message: "Server configuration error",
        code: "SERVER_CONFIG_ERROR",
      });
    }

    const isMasterAdmin = isMasterAdminUser(user);
    const effectiveRole = isMasterAdmin ? "Super Admin" : user.role;
    // Web sessions are browser-session cookies by default. Persistent login is
    // opt-in and lasts up to 7 days. Native clients retain their existing
    // persistent-token behavior because they manage their own secure storage.
    const keepSignedIn = req.body?.keepSignedIn === true || isNativeClient(req);
    const TOKEN_TTL_SECONDS = keepSignedIn ? 7 * 24 * 60 * 60 : 12 * 60 * 60;
    const COOKIE_MAX_AGE = keepSignedIn ? TOKEN_TTL_SECONDS * 1000 : undefined;
    const sessionStart = Date.now();
    const sessionId = presenceStore?.generateSessionId ? presenceStore.generateSessionId() : null;
    const deviceId = getOrIssueDeviceId(req, res);

    const token = jwt.sign(
      {
        id: user.id,
        role: effectiveRole,
        emp_id: user.employee_id,
        full_name: user.full_name,
        token_version: user.token_version || 0,
        session_start: sessionStart,
        keep_signed_in: keepSignedIn,
        ...(sessionId ? { sid: sessionId } : {}),
      },
      authSecret,
      { expiresIn: TOKEN_TTL_SECONDS },
    );

    // HttpOnly cookie: session-only by default, persistent only after opt-in.
    res.cookie("token", token, buildCookieOptions(req, COOKIE_MAX_AGE));
    // ExpiresAt lets the client show session warning without reading the cookie.
    const expiresAt = sessionStart + TOKEN_TTL_SECONDS * 1000;

    // 5. Build Enriched User Info (Including Permissions)
    // Resolved via the same shared source of truth middleware/auth.js uses
    // (permissionRegistry.getEffectivePermissions) — previously this login
    // handler had its own independent copy of this logic, which had already
    // drifted from the middleware's version (see RBAC v2 migration notes).
    const { permissions, isSuperAdmin } = await getEffectivePermissions({
      ...user,
      role_name: effectiveRole,
    });

    // Never expose password hash, session-security internals or biometric PIN
    const userInfo = stripSensitiveUserFields(user);
    const enrichedUser = {
      ...userInfo,
      ...permissions, // Merge flags to top-level for direct access
      role: effectiveRole,
      role_name: effectiveRole,
      is_super_admin: isSuperAdmin,
      permissions, // Also keep the permissions object
    };

    // Clear prior failed-attempt count once the right credentials succeed.
    if (typeof req.clearLoginRateLimit === "function") {
      await req.clearLoginRateLimit(user.id, rawIdentifier);
    }

    // Record last-login telemetry (best-effort; skips safely if column absent in test DBs).
    const forwardedIp = typeof req.headers?.["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0].trim()
      : null;
    const clientIp = (req.ip || forwardedIp || "").slice(0, 64) || null;
    const clientUa = String(req.headers?.["user-agent"] || "").slice(0, 250) || null;
    try {
      await pool.query(
        "UPDATE users SET last_login_at = NOW(), last_login_ip = $1, last_login_ua = $2 WHERE id = $3",
        [clientIp, clientUa, user.id],
      );
    } catch (_) {}

    if (sessionId && presenceStore?.createSession) {
      presenceStore.createSession({
        sessionId,
        user: { ...user, role_name: effectiveRole },
        ipAddress: clientIp,
        userAgent: clientUa,
        deviceId,
        isNative: isNativeClient(req),
        currentPage: "/",
      }).catch(() => {});
    }

    res.locals.auditAction = isMasterAdminUser(user) ? "BREAKGLASS_LOGIN" : "LOGIN_SUCCESS";
    res.locals.auditUserId = user.id;
    res.locals.auditUserName = user.full_name || null;
    res.locals.auditRoleName = effectiveRole || null;
    res.locals.auditDetails = JSON.stringify({
      keepSignedIn,
      mustChangePassword: Boolean(user.must_change_password),
      clientIp,
    });

    res.json({
      message: "Login successful",
      code: "LOGIN_SUCCESS",
      user: enrichedUser,
      expiresAt,
      // H3: raw JWT in body ONLY for native clients (technician-app sends
      // X-App-Version on every request, browsers never do). Web stays
      // cookie-only so XSS/log theft can't harvest a 7-day Bearer token.
      ...((isNativeClient(req) || isPreviewIframe(req)) ? { token } : {}),
    });
  } catch (error) {
    res.locals.auditAction = "LOGIN_FAILED_SERVER_ERROR";
    res.locals.auditError = error.message;
    console.error("Login Error:", error?.name || "Error", error?.code || "");
    // Generic message — never leak DB/schema details to the client (M2)
    res.status(500).json({ message: "Server Error. Please try again later.", code: "SERVER_ERROR" });
  }
};

/**
 * Change Password (own account only)
 */
const changePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { current_password, new_password } = req.body;

    if (!current_password || !new_password) {
      return res
        .status(400)
        .json({ message: "বর্তমান ও নতুন পাসওয়ার্ড প্রয়োজন", code: "VALIDATION_ERROR" });
    }
    if (String(new_password).length < 8) {
      return res
        .status(400)
        .json({ message: "নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে", code: "PASSWORD_TOO_SHORT" });
    }
    if (String(new_password) === String(current_password)) {
      return res
        .status(400)
        .json({ message: "নতুন পাসওয়ার্ড বর্তমান পাসওয়ার্ড থেকে আলাদা হতে হবে", code: "PASSWORD_SAME" });
    }

    // Fetch current password from DB
    const result = await pool.query(
      "SELECT password FROM users WHERE id = $1",
      [userId],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "ব্যবহারকারী পাওয়া যায়নি", code: "USER_NOT_FOUND" });
    }

    const userRow = result.rows[0];
    const dbPassword = userRow.password
      ? userRow.password.trim()
      : "";
    const inputCurrent =
      typeof current_password === "string"
        ? current_password
        : String(current_password);
    const inputNew =
      typeof new_password === "string" ? new_password : String(new_password);

    // Verify the current password before allowing any password change.
    // Only bcrypt hashes are accepted; plaintext passwords must be migrated separately.
    let isMatch = false;
    if (dbPassword.startsWith("$2")) {
      try {
        isMatch = await bcrypt.compare(inputCurrent, dbPassword);
      } catch (_) {
        isMatch = false;
      }
    }

    if (!isMatch) {
      return res.status(400).json({ message: "বর্তমান পাসওয়ার্ড সঠিক নয়", code: "CURRENT_PASSWORD_INCORRECT" });
    }

    // Hash new password and increment token_version to invalidate all other sessions.
    const hashedNew = await bcrypt.hash(inputNew, 10);
    const updated = await pool.query(
      "UPDATE users SET password = $1, must_change_password = FALSE, token_version = COALESCE(token_version, 0) + 1 WHERE id = $2 RETURNING token_version",
      [hashedNew, userId],
    );
    const newVersion = updated?.rows?.[0]?.token_version ?? ((req.user.token_version || 0) + 1);
    try {
      require("../middleware/auth").evictAuthCache(userId);
    } catch (_) {}
    if (presenceStore?.revokeAllUserSessions) {
      presenceStore.revokeAllUserSessions(userId, {
        revokedBy: userId,
        reason: "Password changed",
      }).catch(() => {});
    }

    // Re-issue a fresh session cookie for the caller so changing a forced/current
    // password keeps this verified session alive while revoking all older tokens.
    let refreshedExpiresAt = null;
    let refreshedToken = null;
    const authSecret = getAuthSecret();
    if (authSecret && typeof jwt?.sign === "function" && typeof res?.cookie === "function") {
      let keepSignedIn = false;
      try {
        const authHeader = req.headers?.authorization || "";
        const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
        const raw = bearerToken || req.cookies?.token;
        const decoded = raw && typeof jwt?.decode === "function" ? jwt.decode(raw) : null;
        keepSignedIn = decoded?.keep_signed_in === true || isNativeClient(req);
      } catch (_) {}
      const ttlSeconds = keepSignedIn ? 7 * 24 * 60 * 60 : 12 * 60 * 60;
      const cookieMaxAge = keepSignedIn ? ttlSeconds * 1000 : undefined;
      const sessionStart = Date.now();
      const newSessionId = presenceStore?.generateSessionId ? presenceStore.generateSessionId() : null;
      const deviceId = getOrIssueDeviceId(req, res);
      refreshedToken = jwt.sign(
        {
          id: userId,
          role: req.user.role || "Staff",
          emp_id: req.user.employee_id,
          full_name: req.user.full_name,
          token_version: newVersion,
          session_start: sessionStart,
          keep_signed_in: keepSignedIn,
          ...(newSessionId ? { sid: newSessionId } : {}),
        },
        authSecret,
        { expiresIn: ttlSeconds },
      );
      res.cookie("token", refreshedToken, buildCookieOptions(req, cookieMaxAge));
      refreshedExpiresAt = sessionStart + ttlSeconds * 1000;
      if (newSessionId && presenceStore?.createSession) {
        presenceStore.createSession({
          sessionId: newSessionId,
          user: req.user,
          ipAddress: req.ip || null,
          userAgent: req.headers?.["user-agent"] || null,
          deviceId,
          isNative: isNativeClient(req),
        }).catch(() => {});
      }
    }

    res.locals.auditAction = "PASSWORD_CHANGED";
    res.locals.auditUserId = userId;
    res.json({
      message: "পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে",
      code: "PASSWORD_CHANGED",
      must_change_password: false,
      ...(refreshedExpiresAt ? { expiresAt: refreshedExpiresAt } : {}),
      ...(refreshedToken && (isNativeClient(req) || isPreviewIframe(req)) ? { token: refreshedToken } : {}),
    });
  } catch (error) {
    console.error("changePassword Error:", error);
    res.status(500).json({ message: "সার্ভার ত্রুটি। পরে আবার চেষ্টা করুন।", code: "SERVER_ERROR" });
  }
};

/**
 * Refresh Token — issue a fresh 7-day token for a still-valid session
 */
const refreshToken = async (req, res) => {
  try {
    const userId = req.user.id;
    const authSecret = getAuthSecret();
    if (!authSecret) {
      return res.status(500).json({ message: "Server configuration error" });
    }

    // Re-read token_version from DB — never mint from a stale cached claim.
    // Closes the ~60s hot-cache window after password-change/logout.
    let freshVersion = req.user.token_version || 0;
    try {
      const vr = await pool.query('SELECT token_version, status FROM users WHERE id=$1 LIMIT 1', [userId]);
      if (!vr.rows.length) return res.status(401).json({ message: "Invalid session" });
      if (String(vr.rows[0].status || '').trim().toLowerCase() !== 'active') {
        return res.status(401).json({ message: "Invalid login credentials" });
      }
      freshVersion = vr.rows[0].token_version || 0;
      if (Number(req.user.token_version || 0) !== Number(freshVersion)) {
        return res.status(401).json({ message: "Session expired. Please login again." });
      }
    } catch (_) {
      return res.status(503).json({ message: "Service unavailable. Please retry." });
    }

    const effectiveRole = req.user.role || req.user.role_name || "Staff";
    // Absolute session cap: refresh carries the ORIGINAL login time forward.
    // Stolen tokens die at 30d no matter how often they are refreshed.
    const MAX_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
    let sessionStart = 0;
    try {
      const authHeader = req.headers.authorization || "";
      const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
      const raw = bearerToken || req.cookies?.token;
      const decodedRaw = raw ? jwt.decode(raw) : null;
      sessionStart = Number(decodedRaw?.session_start || 0);
    } catch (_) {}
    if (!sessionStart) {
      // Legacy pre-cap token: anchor at its own iat (already verified above),
      // NOT now — otherwise a near-dead token mints a fresh 30-day window.
      try {
        const authHeader2 = req.headers.authorization || "";
        const bearerToken2 = authHeader2.startsWith("Bearer ") ? authHeader2.split(" ")[1] : null;
        const raw2 = bearerToken2 || req.cookies?.token;
        const dec2 = raw2 ? jwt.decode(raw2) : null;
        sessionStart = Number(dec2?.iat || 0) * 1000 || Date.now();
      } catch (_) {
        sessionStart = Date.now();
      }
    }
    const remainingSeconds = Math.floor((sessionStart + MAX_SESSION_MS - Date.now()) / 1000);
    if (remainingSeconds <= 0 || sessionStart > Date.now()) {
      return res.status(401).json({ message: "Session expired. Please login again." });
    }
    // Preserve the login choice across refreshes. Older tokens predate this
    // claim and were always persistent, so treat missing as true for compatibility.
    let keepSignedIn = true;
    let existingSid = req.sessionId || null;
    try {
      const authHeader = req.headers.authorization || "";
      const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
      const raw = bearerToken || req.cookies?.token;
      const decoded = raw ? jwt.decode(raw) : null;
      keepSignedIn = decoded?.keep_signed_in !== false;
      if (!existingSid && decoded?.sid) existingSid = String(decoded.sid);
    } catch (_) {}
    const requestedTtlSeconds = keepSignedIn ? 7 * 24 * 60 * 60 : 12 * 60 * 60;
    const tokenTtlSeconds = Math.min(requestedTtlSeconds, remainingSeconds);
    const token = jwt.sign(
      {
        id: userId,
        role: effectiveRole,
        emp_id: req.user.employee_id,
        full_name: req.user.full_name,
        token_version: freshVersion,
        session_start: sessionStart,
        keep_signed_in: keepSignedIn,
        ...(existingSid ? { sid: existingSid } : {}),
      },
      authSecret,
      { expiresIn: tokenTtlSeconds },
    );

    // Session-only logins must remain session cookies after every refresh.
    const cookieOptions = keepSignedIn
      ? buildCookieOptions(req, tokenTtlSeconds * 1000)
      : buildCookieOptions(req);
    res.cookie("token", token, cookieOptions);

    res.locals.auditAction = "TOKEN_REFRESHED";
    res.locals.auditUserId = userId;
    const expiresAt = Date.now() + tokenTtlSeconds * 1000;
    // H3: same native-only gating as login — web refresh stays cookie-only.
    res.json({ message: "Token refreshed", expiresAt, ...(canReturnRefreshToken(req) ? { token } : {}) });
  } catch (error) {
    console.error("refreshToken Error:", error);
    res.status(500).json({ message: "Server Error" });
  }
};

/**
 * Get current user (for cookie-only auth check)
 */
const getMe = async (req, res) => {
  try {
    // req.user already populated by authMiddleware
    const userId = req.user.id;
    const result = await pool.query(
      `SELECT ${USER_PUBLIC_COLUMNS.join(', ')} FROM users WHERE id = $1`,
      [userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }
    const userData = result.rows[0];
    const { permissions, isSuperAdmin } = await getEffectivePermissions({
      ...userData,
      role_name: userData.role_name || userData.role || req.user.role,
    });
    const userInfo = stripSensitiveUserFields(userData);
    const effectiveRole = isSuperAdmin ? "Super Admin" : userInfo.role_name || userInfo.role || req.user.role;
    const enrichedUser = {
      ...userInfo,
      ...permissions,
      role: effectiveRole,
      role_name: effectiveRole,
      is_super_admin: isSuperAdmin,
      permissions,
    };
    res.json({ user: enrichedUser });
  } catch (error) {
    console.error("getMe Error:", error);
    res.status(500).json({ message: "Server Error" });
  }
};

/**
 * Logout User
 * Replaces logic in logout.php
 * Invalidation: increment token_version so all outstanding JWTs for this
 * user are rejected by auth middleware (even if the cookie wasn't cleared,
 * e.g. stolen cookie / network interception).
 */
const logout = async (req, res) => {
  // 1. Invalidate all outstanding tokens for this user
  if (req.user?.id) {
    try {
      await pool.query(
        "UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1 AND token_version = $2",
        [req.user.id, req.user.token_version],
      );
    } catch (err) {
      console.error("Logout token_version bump failed:", err.message);
      // Continue with cookie clear even if DB update fails
    }
    try {
      require("../middleware/auth").evictAuthCache(req.user.id);
    } catch (_) {}
    if (presenceStore?.markSessionLoggedOut) {
      presenceStore.markSessionLoggedOut(req.sessionId || null, req.user.id).catch(() => {});
    }
  }

  // 2. Clear the authentication cookie
  res.clearCookie("token", buildCookieOptions(req));

  res.locals.auditAction = "LOGOUT";
  if (req.user?.id) {
    res.locals.auditUserId = req.user.id;
    res.locals.auditUserName = req.user.full_name || null;
    res.locals.auditRoleName = req.user.role || null;
  }
  res.status(200).json({ message: "Logged out successfully", code: "LOGOUT_SUCCESS" });
};

/**
 * Logout from ALL active devices/sessions unconditionally for the signed-in user.
 */
const logoutAll = async (req, res) => {
  if (req.user?.id) {
    try {
      await pool.query(
        "UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1",
        [req.user.id],
      );
    } catch (err) {
      console.error("Logout-all token_version bump failed:", err.message);
      return res.status(500).json({ message: "Failed to invalidate sessions", code: "SERVER_ERROR" });
    }
    try {
      require("../middleware/auth").evictAuthCache(req.user.id);
    } catch (_) {}
    if (presenceStore?.revokeAllUserSessions) {
      presenceStore.revokeAllUserSessions(req.user.id, {
        revokedBy: req.user.id,
        reason: "Logged out from all devices",
      }).catch(() => {});
    }
  }

  res.clearCookie("token", buildCookieOptions(req));

  res.locals.auditAction = "LOGOUT_ALL_SESSIONS";
  if (req.user?.id) {
    res.locals.auditUserId = req.user.id;
    res.locals.auditUserName = req.user.full_name || null;
    res.locals.auditRoleName = req.user.role || null;
  }
  res.status(200).json({ message: "All sessions logged out successfully", code: "LOGOUT_ALL_SUCCESS" });
};

/**
 * Low-DB-load presence heartbeat.
 * Updates only in-memory presence registry; DB receives one batched upsert periodically.
 */
const heartbeat = (req, res) => {
  if (!req.user?.id || !presenceStore?.recordHeartbeat) {
    return res.status(200).json({ ok: true });
  }
  const deviceId = getOrIssueDeviceId(req, res);
  const userAgent = String(req.headers?.["user-agent"] || "").slice(0, 500) || null;
  const sessionId =
    req.sessionId ||
    (presenceStore.deriveLegacySessionId
      ? presenceStore.deriveLegacySessionId(req.user.id, deviceId, userAgent)
      : `leg-${req.user.id}`);

  const result = presenceStore.recordHeartbeat({
    sessionId,
    user: req.user,
    ipAddress: req.ip || null,
    userAgent,
    deviceId,
    currentPage: req.body?.current_page,
    isTabVisible: req.body?.is_tab_visible !== false,
    isActive: req.body?.is_active !== false,
    activeAgoMs: req.body?.active_ago_ms,
    isNative: isNativeClient(req),
  });

  if (result?.revoked) {
    return res.status(401).json({
      message: "Session has been revoked. Please login again.",
      code: "SESSION_REVOKED",
    });
  }
  return res.status(200).json({ ok: true });
};

/**
 * Beacon endpoint called on pagehide/tab close to mark the session offline immediately.
 * Updates only in-memory state (flushed in the next batch).
 */
const presenceOffline = (req, res) => {
  if (req.user?.id && presenceStore?.markTabClosed) {
    const deviceId = req?.cookies?.[DEVICE_COOKIE_NAME] || null;
    const userAgent = String(req.headers?.["user-agent"] || "").slice(0, 500) || null;
    const sessionId =
      req.sessionId ||
      (presenceStore.deriveLegacySessionId
        ? presenceStore.deriveLegacySessionId(req.user.id, deviceId, userAgent)
        : `leg-${req.user.id}`);
    presenceStore.markTabClosed(sessionId, req.user.id);
  }
  return res.status(204).end();
};

module.exports = { login, logout, logoutAll, changePassword, refreshToken, getMe, heartbeat, presenceOffline };
