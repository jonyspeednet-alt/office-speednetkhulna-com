const crypto = require('crypto');
const pool = require('./db');

// Low-DB-load presence & session registry.
// - Heartbeats update ONLY in-memory state (0 DB queries on the hot path).
// - Dirty sessions flush to PostgreSQL in a single batched upsert every FLUSH_INTERVAL_MS.
// - Revoked session IDs are cached in memory and synced incrementally via a partial index.
// - Admin reads merge DB rows (cached briefly) with this worker's live RAM entries.

const MAX_LIVE_SESSIONS = Math.max(200, Number(process.env.PRESENCE_MAX_LIVE_SESSIONS || 2000));
const FLUSH_INTERVAL_MS = Math.max(30 * 1000, Number(process.env.PRESENCE_FLUSH_INTERVAL_MS || 120 * 1000));
const REVOKE_SYNC_INTERVAL_MS = Math.max(10 * 1000, Number(process.env.PRESENCE_REVOKE_SYNC_MS || 30 * 1000));
const SNAPSHOT_CACHE_TTL_MS = Math.max(2000, Number(process.env.PRESENCE_SNAPSHOT_CACHE_MS || 5000));
const ONLINE_ACTIVE_WINDOW_MS = 2.5 * 60 * 1000;
const ONLINE_SEEN_WINDOW_MS = 3 * 60 * 1000;
const IDLE_WINDOW_MS = 5 * 60 * 1000;
const SESSION_RETENTION_DAYS = 30;
const LEGACY_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const liveSessions = new Map(); // sessionId -> entry
const revokedSessions = new Map(); // sessionId -> revokedAtMs
let initDone = false;
let lastRevokeSyncIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
let flushTimer = null;
let revokeSyncTimer = null;
let flushing = false;
let syncingRevokes = false;
let snapshotCache = { key: null, expiresAt: 0, data: null };

const isOwnershipError = (error) =>
  Boolean(error && (error.code === '42501' || String(error.message || '').toLowerCase().includes('must be owner')));

const sanitizeText = (value, maxLen = 200) => {
  if (value === undefined || value === null) return null;
  const s = String(value).replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!s) return null;
  return s.slice(0, maxLen);
};

const sanitizePagePath = (value) => {
  const raw = sanitizeText(value, 300);
  if (!raw) return null;
  // Keep pathname only (avoid persisting query strings that might carry tokens/PII).
  const withoutHash = raw.split('#')[0];
  const pathOnly = withoutHash.split('?')[0].trim();
  if (!pathOnly.startsWith('/')) return `/${pathOnly}`.slice(0, 200);
  return pathOnly.slice(0, 200);
};

const sanitizeIp = (value) => {
  const s = sanitizeText(value, 64);
  if (!s) return null;
  return s.replace(/^::ffff:/, '');
};

const parseDeviceLabel = (userAgent, isNative = false) => {
  const ua = String(userAgent || '');
  if (isNative) {
    if (/ios|iphone|ipad/i.test(ua)) return 'Mobile App · iOS';
    return 'Mobile App · Android';
  }
  if (!ua) return 'Unknown Device';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${browser} · ${os}`.slice(0, 120);
};

const generateSessionId = () => crypto.randomUUID();

const deriveLegacySessionId = (userId, deviceId, userAgent) => {
  const source = `${userId || 'anon'}|${deviceId || ''}|${String(userAgent || '').slice(0, 80)}`;
  const hash = crypto.createHash('sha256').update(source).digest('hex').slice(0, 24);
  return `leg-${hash}`;
};

const hashDeviceCookie = (raw) => {
  const clean = sanitizeText(raw, 128);
  if (!clean) return null;
  if (/^[a-f0-9]{16,64}$/i.test(clean)) return clean.toLowerCase();
  return crypto.createHash('sha256').update(clean).digest('hex').slice(0, 32);
};

const evictOldestIfNeeded = () => {
  if (liveSessions.size < MAX_LIVE_SESSIONS) return;
  let removed = 0;
  for (const [sid, entry] of liveSessions) {
    if (!entry.dirty && (entry.loggedOutAt || entry.revokedAt || entry.tabClosedAt)) {
      liveSessions.delete(sid);
      removed += 1;
      if (liveSessions.size < MAX_LIVE_SESSIONS) return;
    }
  }
  // Fallback LRU by lastSeenAtMs
  const sorted = Array.from(liveSessions.entries()).sort(
    (a, b) => Number(a[1].lastSeenAtMs || 0) - Number(b[1].lastSeenAtMs || 0),
  );
  const toDrop = Math.max(1, sorted.length - Math.floor(MAX_LIVE_SESSIONS * 0.9));
  for (let i = 0; i < toDrop; i += 1) {
    const [sid, entry] = sorted[i];
    if (!entry.dirty || removed > 50) {
      liveSessions.delete(sid);
      removed += 1;
    }
  }
};

const invalidateSnapshotCache = () => {
  snapshotCache = { key: null, expiresAt: 0, data: null };
};

const initUserSessionsTable = async () => {
  if (initDone) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        session_id VARCHAR(64) PRIMARY KEY,
        user_id INTEGER NOT NULL,
        portal VARCHAR(20) NOT NULL DEFAULT 'admin',
        ip_address VARCHAR(64) NULL,
        user_agent TEXT NULL,
        device_label VARCHAR(120) NULL,
        device_id VARCHAR(64) NULL,
        current_page VARCHAR(200) NULL,
        is_tab_visible BOOLEAN NOT NULL DEFAULT TRUE,
        logged_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        tab_closed_at TIMESTAMPTZ NULL,
        logged_out_at TIMESTAMPTZ NULL,
        revoked_at TIMESTAMPTZ NULL,
        revoked_by INTEGER NULL,
        revoke_reason VARCHAR(120) NULL
      )
    `);

    // Additive guard in case table already existed without tab_closed_at.
    await pool.query(`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS tab_closed_at TIMESTAMPTZ NULL`);

    const ownerCheck = await pool.query(`
      SELECT
        current_user AS current_user,
        (SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'user_sessions') AS table_owner
    `);
    const currentUser = ownerCheck.rows[0]?.current_user || '';
    const tableOwner = ownerCheck.rows[0]?.table_owner || '';

    if (tableOwner && currentUser && tableOwner !== currentUser) {
      console.warn('[Presence] index create skipped (table owner privilege required)');
    } else {
      const indexes = [
        'CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions (user_id)',
        'CREATE INDEX IF NOT EXISTS idx_user_sessions_last_seen_at ON user_sessions (last_seen_at DESC)',
        'CREATE INDEX IF NOT EXISTS idx_user_sessions_revoked_at ON user_sessions (revoked_at) WHERE revoked_at IS NOT NULL',
      ];
      for (const sql of indexes) {
        await pool.query(sql);
      }
    }

    initDone = true;
    await syncRevokedSessions().catch(() => {});
    startPresenceTimers();
    console.log('[Presence] user_sessions table ready (batched flush enabled)');
  } catch (error) {
    if (isOwnershipError(error)) {
      console.warn('[Presence] init skipped (insufficient privileges):', error.message);
      return;
    }
    console.error('[Presence] initUserSessionsTable failed:', error.message);
  }
};

const syncRevokedSessions = async () => {
  if (syncingRevokes || !pool || typeof pool.query !== 'function') return;
  syncingRevokes = true;
  try {
    const syncMarker = new Date(Date.now() - 5000).toISOString();
    const res = await pool.query(
      `SELECT session_id, revoked_at
       FROM user_sessions
       WHERE revoked_at IS NOT NULL AND revoked_at >= $1::timestamptz
       LIMIT 500`,
      [lastRevokeSyncIso],
    );
    for (const row of res.rows || []) {
      const sid = String(row.session_id || '');
      if (!sid) continue;
      const ts = row.revoked_at ? new Date(row.revoked_at).getTime() : Date.now();
      revokedSessions.set(sid, Number.isFinite(ts) ? ts : Date.now());
      const live = liveSessions.get(sid);
      if (live) {
        live.revokedAtMs = Number.isFinite(ts) ? ts : Date.now();
        live.dirty = false;
      }
    }
    lastRevokeSyncIso = syncMarker;

    // Prune expired revocation entries (> 30 days) so RAM stays bounded.
    if (revokedSessions.size > 5000) {
      const cutoff = Date.now() - LEGACY_TOKEN_TTL_MS;
      for (const [sid, ts] of revokedSessions) {
        if (ts < cutoff) revokedSessions.delete(sid);
      }
    }
  } catch (_) {
    // Non-blocking best-effort sync.
  } finally {
    syncingRevokes = false;
  }
};

const isSessionRevoked = (sessionId) => {
  if (!sessionId) return false;
  const ts = revokedSessions.get(String(sessionId));
  if (!ts) return false;
  if (Date.now() - ts > LEGACY_TOKEN_TTL_MS) {
    revokedSessions.delete(String(sessionId));
    return false;
  }
  return true;
};

const flushDirtySessions = async () => {
  if (flushing || !pool || typeof pool.query !== 'function') return 0;
  const dirtyEntries = [];
  for (const entry of liveSessions.values()) {
    if (entry.dirty && !entry.revokedAtMs && !entry.loggedOutAtMs) {
      dirtyEntries.push(entry);
    }
  }
  if (dirtyEntries.length === 0) return 0;

  flushing = true;
  // Snapshot versions so concurrent heartbeats during await remain dirty.
  const flushedVersions = new Map();
  const values = [];
  const params = [];
  let idx = 1;

  for (const e of dirtyEntries) {
    flushedVersions.set(e.sessionId, e.version);
    values.push(
      `($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}::timestamptz, $${idx++}::timestamptz, $${idx++}::timestamptz, $${idx++}::timestamptz)`,
    );
    params.push(
      e.sessionId,
      e.userId,
      e.portal || 'admin',
      e.ipAddress,
      e.userAgent,
      e.deviceLabel,
      e.deviceId,
      e.currentPage,
      Boolean(e.isTabVisible),
      new Date(e.loggedInAtMs).toISOString(),
      new Date(e.lastSeenAtMs).toISOString(),
      new Date(e.lastActiveAtMs).toISOString(),
      e.tabClosedAtMs ? new Date(e.tabClosedAtMs).toISOString() : null,
    );
  }

  try {
    await pool.query(
      `INSERT INTO user_sessions (
         session_id, user_id, portal, ip_address, user_agent, device_label,
         device_id, current_page, is_tab_visible, logged_in_at, last_seen_at,
         last_active_at, tab_closed_at
       )
       VALUES ${values.join(', ')}
       ON CONFLICT (session_id) DO UPDATE SET
         ip_address = COALESCE(EXCLUDED.ip_address, user_sessions.ip_address),
         user_agent = COALESCE(EXCLUDED.user_agent, user_sessions.user_agent),
         device_label = COALESCE(EXCLUDED.device_label, user_sessions.device_label),
         device_id = COALESCE(EXCLUDED.device_id, user_sessions.device_id),
         current_page = COALESCE(EXCLUDED.current_page, user_sessions.current_page),
         is_tab_visible = CASE
           WHEN EXCLUDED.last_seen_at >= user_sessions.last_seen_at THEN EXCLUDED.is_tab_visible
           ELSE user_sessions.is_tab_visible
         END,
         last_seen_at = GREATEST(user_sessions.last_seen_at, EXCLUDED.last_seen_at),
         last_active_at = GREATEST(user_sessions.last_active_at, EXCLUDED.last_active_at),
         tab_closed_at = CASE
           WHEN EXCLUDED.last_seen_at >= user_sessions.last_seen_at THEN EXCLUDED.tab_closed_at
           ELSE user_sessions.tab_closed_at
         END
       WHERE user_sessions.revoked_at IS NULL AND user_sessions.logged_out_at IS NULL`,
      params,
    );

    for (const e of dirtyEntries) {
      if (e.version === flushedVersions.get(e.sessionId)) {
        e.dirty = false;
      }
    }
    invalidateSnapshotCache();
    return dirtyEntries.length;
  } catch (err) {
    // Keep dirty flags so the next batch retries automatically.
    console.warn('[Presence] batched flush skipped:', err.message);
    return 0;
  } finally {
    flushing = false;
  }
};

const startPresenceTimers = () => {
  if (!flushTimer) {
    flushTimer = setInterval(() => {
      flushDirtySessions().catch(() => {});
    }, FLUSH_INTERVAL_MS);
    if (typeof flushTimer.unref === 'function') flushTimer.unref();
  }
  if (!revokeSyncTimer) {
    revokeSyncTimer = setInterval(() => {
      syncRevokedSessions().catch(() => {});
    }, REVOKE_SYNC_INTERVAL_MS);
    if (typeof revokeSyncTimer.unref === 'function') revokeSyncTimer.unref();
  }
};

const stopPresenceTimers = () => {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
  if (revokeSyncTimer) {
    clearInterval(revokeSyncTimer);
    revokeSyncTimer = null;
  }
};

const createSession = async ({
  sessionId,
  user,
  ipAddress,
  userAgent,
  deviceId,
  portal = 'admin',
  isNative = false,
  currentPage = null,
}) => {
  if (!sessionId || !user?.id) return;
  const now = Date.now();
  const cleanIp = sanitizeIp(ipAddress);
  const cleanUa = sanitizeText(userAgent, 500);
  const cleanDeviceId = hashDeviceCookie(deviceId);
  const deviceLabel = parseDeviceLabel(cleanUa, isNative);
  const cleanPage = sanitizePagePath(currentPage) || '/';

  evictOldestIfNeeded();
  const entry = {
    sessionId: String(sessionId),
    userId: Number(user.id),
    userName: user.full_name || null,
    employeeId: user.employee_id || null,
    roleName: user.role_name || user.role || null,
    portal,
    ipAddress: cleanIp,
    userAgent: cleanUa,
    deviceLabel,
    deviceId: cleanDeviceId,
    currentPage: cleanPage,
    isTabVisible: true,
    loggedInAtMs: now,
    lastSeenAtMs: now,
    lastActiveAtMs: now,
    tabClosedAtMs: null,
    loggedOutAtMs: null,
    revokedAtMs: null,
    dirty: false,
    version: 1,
  };
  liveSessions.set(entry.sessionId, entry);
  invalidateSnapshotCache();

  // Single lightweight insert on login (best-effort; never blocks login).
  try {
    await pool.query(
      `INSERT INTO user_sessions (
         session_id, user_id, portal, ip_address, user_agent, device_label,
         device_id, current_page, is_tab_visible, logged_in_at, last_seen_at, last_active_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, NOW(), NOW(), NOW())
       ON CONFLICT (session_id) DO NOTHING`,
      [entry.sessionId, entry.userId, portal, cleanIp, cleanUa, deviceLabel, cleanDeviceId, cleanPage],
    );
  } catch (err) {
    entry.dirty = true;
    console.warn('[Presence] login session insert deferred:', err.message);
  }
};

// Zero DB queries! Pure in-memory update flushed periodically in a batch.
const recordHeartbeat = ({
  sessionId,
  user,
  ipAddress,
  userAgent,
  deviceId,
  currentPage,
  isTabVisible = true,
  isActive = true,
  activeAgoMs = 0,
  isNative = false,
}) => {
  if (!sessionId || !user?.id) return null;
  const sid = String(sessionId);
  if (isSessionRevoked(sid)) return { revoked: true };

  const now = Date.now();
  const cleanIp = sanitizeIp(ipAddress);
  const cleanUa = sanitizeText(userAgent, 500);
  const cleanDeviceId = hashDeviceCookie(deviceId);
  const cleanPage = sanitizePagePath(currentPage);
  const safeAgo = Math.max(0, Math.min(Number(activeAgoMs || 0) || 0, 24 * 60 * 60 * 1000));
  const computedActiveAt = isActive ? now - safeAgo : null;

  let entry = liveSessions.get(sid);
  if (!entry) {
    evictOldestIfNeeded();
    entry = {
      sessionId: sid,
      userId: Number(user.id),
      userName: user.full_name || null,
      employeeId: user.employee_id || null,
      roleName: user.role_name || user.role || null,
      portal: 'admin',
      ipAddress: cleanIp,
      userAgent: cleanUa,
      deviceLabel: parseDeviceLabel(cleanUa, isNative),
      deviceId: cleanDeviceId,
      currentPage: cleanPage || '/',
      isTabVisible: Boolean(isTabVisible),
      loggedInAtMs: now,
      lastSeenAtMs: now,
      lastActiveAtMs: computedActiveAt || now,
      tabClosedAtMs: null,
      loggedOutAtMs: null,
      revokedAtMs: null,
      dirty: true,
      version: 1,
    };
    liveSessions.set(sid, entry);
  } else {
    if (entry.revokedAtMs || entry.loggedOutAtMs) return { revoked: Boolean(entry.revokedAtMs) };
    entry.userName = user.full_name || entry.userName;
    entry.employeeId = user.employee_id || entry.employeeId;
    entry.roleName = user.role_name || user.role || entry.roleName;
    if (cleanIp) entry.ipAddress = cleanIp;
    if (cleanUa) {
      entry.userAgent = cleanUa;
      entry.deviceLabel = parseDeviceLabel(cleanUa, isNative);
    }
    if (cleanDeviceId) entry.deviceId = cleanDeviceId;
    if (cleanPage) entry.currentPage = cleanPage;
    entry.isTabVisible = Boolean(isTabVisible);
    entry.lastSeenAtMs = now;
    if (computedActiveAt && computedActiveAt > entry.lastActiveAtMs) {
      entry.lastActiveAtMs = computedActiveAt;
    }
    entry.tabClosedAtMs = null; // Any heartbeat re-opens a previously closed tab marker.
    entry.dirty = true;
    entry.version += 1;
  }

  invalidateSnapshotCache();
  return { ok: true, sessionId: sid };
};

// Zero DB queries on tab close beacon — flushed in the next batch.
const markTabClosed = (sessionId, userId = null) => {
  if (!sessionId) return;
  const sid = String(sessionId);
  const entry = liveSessions.get(sid);
  const now = Date.now();
  if (entry) {
    if (userId && Number(entry.userId) !== Number(userId)) return;
    entry.isTabVisible = false;
    entry.tabClosedAtMs = now;
    entry.lastSeenAtMs = now;
    entry.dirty = true;
    entry.version += 1;
    invalidateSnapshotCache();
  }
};

const markSessionLoggedOut = async (sessionId, userId = null) => {
  const now = Date.now();
  if (sessionId) {
    const sid = String(sessionId);
    const entry = liveSessions.get(sid);
    if (entry && (!userId || Number(entry.userId) === Number(userId))) {
      entry.loggedOutAtMs = now;
      entry.isTabVisible = false;
      entry.dirty = false;
    }
    invalidateSnapshotCache();
    try {
      await pool.query(
        `UPDATE user_sessions
         SET logged_out_at = NOW(), is_tab_visible = FALSE, tab_closed_at = NOW()
         WHERE session_id = $1 AND ($2::int IS NULL OR user_id = $2::int)`,
        [sid, userId ? Number(userId) : null],
      );
    } catch (_) {}
  } else if (userId) {
    for (const entry of liveSessions.values()) {
      if (Number(entry.userId) === Number(userId) && !entry.loggedOutAtMs) {
        entry.loggedOutAtMs = now;
        entry.isTabVisible = false;
        entry.dirty = false;
      }
    }
    invalidateSnapshotCache();
    try {
      await pool.query(
        `UPDATE user_sessions
         SET logged_out_at = NOW(), is_tab_visible = FALSE, tab_closed_at = NOW()
         WHERE user_id = $1 AND logged_out_at IS NULL AND revoked_at IS NULL`,
        [Number(userId)],
      );
    } catch (_) {}
  }
};

const revokeSession = async (sessionId, { revokedBy = null, reason = 'Revoked by admin' } = {}) => {
  const sid = sanitizeText(sessionId, 64);
  if (!sid) return { found: false };
  const cleanReason = sanitizeText(reason, 120) || 'Revoked by admin';
  const now = Date.now();

  revokedSessions.set(sid, now);
  const live = liveSessions.get(sid);
  let userId = live?.userId || null;
  if (live) {
    live.revokedAtMs = now;
    live.isTabVisible = false;
    live.dirty = false;
  }
  invalidateSnapshotCache();

  try {
    const result = await pool.query(
      `UPDATE user_sessions
       SET revoked_at = COALESCE(revoked_at, NOW()),
           revoked_by = COALESCE(revoked_by, $2),
           revoke_reason = COALESCE(revoke_reason, $3),
           is_tab_visible = FALSE
       WHERE session_id = $1
       RETURNING session_id, user_id, revoked_at, revoke_reason`,
      [sid, revokedBy ? Number(revokedBy) : null, cleanReason],
    );
    if (result.rows.length > 0) {
      userId = result.rows[0].user_id;
      return { found: true, userId, row: result.rows[0] };
    }
    // Session might only exist in RAM (not yet flushed). Persist a tombstone so other workers also revoke it.
    if (userId) {
      await pool.query(
        `INSERT INTO user_sessions (
           session_id, user_id, portal, ip_address, user_agent, device_label, device_id,
           current_page, is_tab_visible, logged_in_at, last_seen_at, last_active_at,
           revoked_at, revoked_by, revoke_reason
         )
         VALUES ($1, $2, 'admin', $3, $4, $5, $6, $7, FALSE, $8::timestamptz, $9::timestamptz, $10::timestamptz, NOW(), $11, $12)
         ON CONFLICT (session_id) DO UPDATE SET
           revoked_at = COALESCE(user_sessions.revoked_at, NOW()),
           revoked_by = COALESCE(user_sessions.revoked_by, EXCLUDED.revoked_by),
           revoke_reason = COALESCE(user_sessions.revoke_reason, EXCLUDED.revoke_reason),
           is_tab_visible = FALSE`,
        [
          sid,
          Number(userId),
          live?.ipAddress || null,
          live?.userAgent || null,
          live?.deviceLabel || null,
          live?.deviceId || null,
          live?.currentPage || null,
          new Date(live?.loggedInAtMs || now).toISOString(),
          new Date(live?.lastSeenAtMs || now).toISOString(),
          new Date(live?.lastActiveAtMs || now).toISOString(),
          revokedBy ? Number(revokedBy) : null,
          cleanReason,
        ],
      );
      return { found: true, userId, row: { session_id: sid, user_id: userId, revoked_at: new Date(now).toISOString(), revoke_reason: cleanReason } };
    }
    return { found: false };
  } catch (err) {
    console.error('[Presence] revokeSession failed:', err.message);
    throw err;
  }
};

const revokeAllUserSessions = async (userId, { revokedBy = null, reason = 'All sessions revoked by admin' } = {}) => {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) return { revokedCount: 0 };
  const cleanReason = sanitizeText(reason, 120) || 'All sessions revoked by admin';
  const now = Date.now();

  let memoryCount = 0;
  for (const [sid, entry] of liveSessions) {
    if (Number(entry.userId) === uid && !entry.revokedAtMs && !entry.loggedOutAtMs) {
      entry.revokedAtMs = now;
      entry.isTabVisible = false;
      entry.dirty = false;
      revokedSessions.set(sid, now);
      memoryCount += 1;
    }
  }
  invalidateSnapshotCache();

  try {
    const result = await pool.query(
      `UPDATE user_sessions
       SET revoked_at = NOW(),
           revoked_by = $2,
           revoke_reason = $3,
           is_tab_visible = FALSE
       WHERE user_id = $1 AND revoked_at IS NULL AND logged_out_at IS NULL
       RETURNING session_id`,
      [uid, revokedBy ? Number(revokedBy) : null, cleanReason],
    );
    for (const row of result.rows || []) {
      revokedSessions.set(String(row.session_id), now);
    }
    return { revokedCount: Math.max(memoryCount, result.rowCount || 0) };
  } catch (err) {
    console.warn('[Presence] revokeAllUserSessions DB update failed:', err.message);
    return { revokedCount: memoryCount };
  }
};

const computePresenceStatus = (s, nowMs) => {
  if (s.revoked_at) return 'revoked';
  if (s.logged_out_at) return 'logged_out';
  if (s.tab_closed_at) return 'offline';
  const seenMs = s.last_seen_at ? new Date(s.last_seen_at).getTime() : 0;
  const activeMs = s.last_active_at ? new Date(s.last_active_at).getTime() : seenMs;
  const seenAge = nowMs - seenMs;
  const activeAge = nowMs - activeMs;
  if (s.is_tab_visible && seenAge <= ONLINE_SEEN_WINDOW_MS && activeAge <= ONLINE_ACTIVE_WINDOW_MS) {
    return 'online';
  }
  if (seenAge <= IDLE_WINDOW_MS) {
    return 'idle';
  }
  return 'offline';
};

const annotateAnomalies = (sessions) => {
  const activeByUser = new Map();
  const usersByDevice = new Map();
  const usersByIp = new Map();
  const viewersByPage = new Map();

  for (const s of sessions) {
    s.flags = [];
    if (s.presence_status !== 'online' && s.presence_status !== 'idle') continue;

    const uid = String(s.user_id);
    if (!activeByUser.has(uid)) activeByUser.set(uid, []);
    activeByUser.get(uid).push(s);

    if (s.device_id) {
      if (!usersByDevice.has(s.device_id)) usersByDevice.set(s.device_id, new Set());
      usersByDevice.get(s.device_id).add(uid);
    }
    if (s.ip_address) {
      if (!usersByIp.has(s.ip_address)) usersByIp.set(s.ip_address, new Set());
      usersByIp.get(s.ip_address).add(uid);
    }
    if (s.current_page && s.current_page !== '/') {
      if (!viewersByPage.has(s.current_page)) viewersByPage.set(s.current_page, new Set());
      viewersByPage.get(s.current_page).add(uid);
    }
  }

  let multiDeviceUsers = 0;
  let multiIpUsers = 0;
  let sharedDeviceCount = 0;
  let sharedIpCount = 0;

  for (const [, list] of activeByUser) {
    const distinctIps = new Set(list.map((s) => s.ip_address).filter(Boolean));
    const distinctDevices = new Set(list.map((s) => s.device_id || s.device_label || s.session_id));
    if (distinctIps.size > 1) {
      multiIpUsers += 1;
      list.forEach((s) => {
        s.flags.push('multi_ip');
        s.concurrent_sessions = list.length;
        s.distinct_ips = distinctIps.size;
      });
    } else if (distinctDevices.size > 1) {
      multiDeviceUsers += 1;
      list.forEach((s) => {
        s.flags.push('multi_device');
        s.concurrent_sessions = list.length;
        s.distinct_devices = distinctDevices.size;
      });
    } else if (list.length > 1) {
      list.forEach((s) => {
        s.flags.push('multi_tab');
        s.concurrent_sessions = list.length;
      });
    } else {
      list[0].concurrent_sessions = 1;
    }
  }

  for (const [deviceId, users] of usersByDevice) {
    if (users.size > 1) {
      sharedDeviceCount += 1;
      for (const s of sessions) {
        if ((s.presence_status === 'online' || s.presence_status === 'idle') && s.device_id === deviceId) {
          s.flags.push('shared_device');
          s.shared_device_users = users.size;
        }
      }
    }
  }

  for (const [ip, users] of usersByIp) {
    if (users.size > 1) {
      sharedIpCount += 1;
      for (const s of sessions) {
        if ((s.presence_status === 'online' || s.presence_status === 'idle') && s.ip_address === ip) {
          s.flags.push('shared_ip');
          s.shared_ip_users = users.size;
        }
      }
    }
  }

  for (const s of sessions) {
    if ((s.presence_status === 'online' || s.presence_status === 'idle') && s.current_page) {
      const viewers = viewersByPage.get(s.current_page);
      s.page_viewer_count = viewers ? viewers.size : 1;
    } else {
      s.page_viewer_count = 0;
    }
    s.has_alert = s.flags.some((f) => f === 'multi_ip' || f === 'multi_device' || f === 'shared_device');
  }

  return {
    multi_device_users: multiDeviceUsers,
    multi_ip_users: multiIpUsers,
    shared_devices: sharedDeviceCount,
    shared_ips: sharedIpCount,
  };
};

const getActiveSessionsSnapshot = async ({ includeRecentHours = 24, limit = 250 } = {}) => {
  const safeHours = Math.max(1, Math.min(Number(includeRecentHours || 24) || 24, 168));
  const safeLimit = Math.max(10, Math.min(Number(limit || 250) || 250, 500));
  const cacheKey = `${safeHours}:${safeLimit}`;
  const nowMs = Date.now();

  if (snapshotCache.key === cacheKey && snapshotCache.expiresAt > nowMs && snapshotCache.data) {
    return snapshotCache.data;
  }

  const merged = new Map();
  let dbUnavailable = false;

  try {
    const res = await pool.query(
      `SELECT
         s.session_id,
         s.user_id,
         s.portal,
         s.ip_address,
         s.user_agent,
         s.device_label,
         s.device_id,
         s.current_page,
         s.is_tab_visible,
         s.logged_in_at,
         s.last_seen_at,
         s.last_active_at,
         s.tab_closed_at,
         s.logged_out_at,
         s.revoked_at,
         s.revoked_by,
         s.revoke_reason,
         u.full_name,
         u.employee_id,
         u.email,
         u.status AS user_status,
         COALESCE(r.name, u.role) AS role_name
       FROM user_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE s.last_seen_at >= NOW() - ($1::int || ' hours')::interval
          OR (s.revoked_at IS NULL AND s.logged_out_at IS NULL AND s.tab_closed_at IS NULL AND s.last_seen_at >= NOW() - INTERVAL '15 minutes')
       ORDER BY s.last_seen_at DESC
       LIMIT $2`,
      [safeHours, safeLimit],
    );

    for (const row of res.rows || []) {
      merged.set(String(row.session_id), {
        session_id: String(row.session_id),
        user_id: row.user_id,
        full_name: row.full_name || `User #${row.user_id}`,
        employee_id: row.employee_id || null,
        email: row.email || null,
        role_name: row.role_name || null,
        user_status: row.user_status || null,
        portal: row.portal || 'admin',
        ip_address: row.ip_address || null,
        device_label: row.device_label || parseDeviceLabel(row.user_agent),
        device_id: row.device_id || null,
        device_short: row.device_id ? String(row.device_id).slice(0, 8) : null,
        current_page: row.current_page || '/',
        is_tab_visible: Boolean(row.is_tab_visible),
        logged_in_at: row.logged_in_at ? new Date(row.logged_in_at).toISOString() : null,
        last_seen_at: row.last_seen_at ? new Date(row.last_seen_at).toISOString() : null,
        last_active_at: row.last_active_at ? new Date(row.last_active_at).toISOString() : null,
        tab_closed_at: row.tab_closed_at ? new Date(row.tab_closed_at).toISOString() : null,
        logged_out_at: row.logged_out_at ? new Date(row.logged_out_at).toISOString() : null,
        revoked_at: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
        revoke_reason: row.revoke_reason || null,
      });
    }
  } catch (err) {
    dbUnavailable = true;
    console.warn('[Presence] DB snapshot read failed, serving in-memory state:', err.message);
  }

  // Merge live RAM entries (always fresher than the batched DB copy on this worker).
  const cutoffMs = nowMs - safeHours * 60 * 60 * 1000;
  for (const entry of liveSessions.values()) {
    if (entry.lastSeenAtMs < cutoffMs) continue;
    const existing = merged.get(entry.sessionId);
    if (!existing) {
      merged.set(entry.sessionId, {
        session_id: entry.sessionId,
        user_id: entry.userId,
        full_name: entry.userName || `User #${entry.userId}`,
        employee_id: entry.employeeId || null,
        email: null,
        role_name: entry.roleName || null,
        user_status: 'Active',
        portal: entry.portal || 'admin',
        ip_address: entry.ipAddress || null,
        device_label: entry.deviceLabel || parseDeviceLabel(entry.userAgent),
        device_id: entry.deviceId || null,
        device_short: entry.deviceId ? String(entry.deviceId).slice(0, 8) : null,
        current_page: entry.currentPage || '/',
        is_tab_visible: Boolean(entry.isTabVisible),
        logged_in_at: new Date(entry.loggedInAtMs).toISOString(),
        last_seen_at: new Date(entry.lastSeenAtMs).toISOString(),
        last_active_at: new Date(entry.lastActiveAtMs).toISOString(),
        tab_closed_at: entry.tabClosedAtMs ? new Date(entry.tabClosedAtMs).toISOString() : null,
        logged_out_at: entry.loggedOutAtMs ? new Date(entry.loggedOutAtMs).toISOString() : null,
        revoked_at: entry.revokedAtMs ? new Date(entry.revokedAtMs).toISOString() : null,
        revoke_reason: null,
      });
    } else {
      const dbSeenMs = existing.last_seen_at ? new Date(existing.last_seen_at).getTime() : 0;
      const dbActiveMs = existing.last_active_at ? new Date(existing.last_active_at).getTime() : 0;
      if (entry.revokedAtMs && !existing.revoked_at) existing.revoked_at = new Date(entry.revokedAtMs).toISOString();
      if (entry.loggedOutAtMs && !existing.logged_out_at) existing.logged_out_at = new Date(entry.loggedOutAtMs).toISOString();
      if (entry.lastSeenAtMs >= dbSeenMs) {
        existing.last_seen_at = new Date(entry.lastSeenAtMs).toISOString();
        existing.is_tab_visible = Boolean(entry.isTabVisible);
        existing.tab_closed_at = entry.tabClosedAtMs ? new Date(entry.tabClosedAtMs).toISOString() : null;
        if (entry.currentPage) existing.current_page = entry.currentPage;
        if (entry.ipAddress) existing.ip_address = entry.ipAddress;
        if (entry.deviceLabel) existing.device_label = entry.deviceLabel;
      }
      if (entry.lastActiveAtMs > dbActiveMs) {
        existing.last_active_at = new Date(entry.lastActiveAtMs).toISOString();
      }
    }
  }

  const sessions = Array.from(merged.values());
  const statusRank = { online: 0, idle: 1, offline: 2, logged_out: 3, revoked: 4 };
  let onlineSessions = 0;
  let idleSessions = 0;
  let offlineSessions = 0;
  const onlineUsers = new Set();
  const idleUsers = new Set();

  for (const s of sessions) {
    s.presence_status = computePresenceStatus(s, nowMs);
    if (s.presence_status === 'online') {
      onlineSessions += 1;
      onlineUsers.add(String(s.user_id));
    } else if (s.presence_status === 'idle') {
      idleSessions += 1;
      idleUsers.add(String(s.user_id));
    } else {
      offlineSessions += 1;
    }
  }

  // Ensure users counted as online are not double-counted as idle.
  for (const uid of onlineUsers) idleUsers.delete(uid);

  const anomalyCounts = annotateAnomalies(sessions);

  sessions.sort((a, b) => {
    const rankDiff = (statusRank[a.presence_status] ?? 9) - (statusRank[b.presence_status] ?? 9);
    if (rankDiff !== 0) return rankDiff;
    const alertDiff = Number(b.has_alert) - Number(a.has_alert);
    if (alertDiff !== 0) return alertDiff;
    return new Date(b.last_seen_at || 0).getTime() - new Date(a.last_seen_at || 0).getTime();
  });

  const data = {
    generated_at: new Date(nowMs).toISOString(),
    db_unavailable: dbUnavailable,
    flush_interval_ms: FLUSH_INTERVAL_MS,
    summary: {
      online_users: onlineUsers.size,
      idle_users: idleUsers.size,
      online_sessions: onlineSessions,
      idle_sessions: idleSessions,
      active_sessions: onlineSessions + idleSessions,
      offline_sessions: offlineSessions,
      total_sessions: sessions.length,
      ...anomalyCounts,
    },
    sessions,
  };

  snapshotCache = { key: cacheKey, expiresAt: nowMs + SNAPSHOT_CACHE_TTL_MS, data };
  return data;
};

const getPresenceMap = async ({ includeSecurityCounts = false, includeRecentHours = 24 } = {}) => {
  const snapshot = await getActiveSessionsSnapshot({ includeRecentHours, limit: 400 });
  const byUser = {};
  const onlineUsers = new Set();
  const idleUsers = new Set();
  const rank = { online: 3, idle: 2, offline: 1, logged_out: 0, revoked: 0 };

  for (const s of snapshot.sessions || []) {
    const uid = String(s.user_id);
    const st = s.presence_status || 'offline';
    const isActivelyOpen = st === 'online' || st === 'idle';
    if (!byUser[uid]) {
      byUser[uid] = {
        status: st === 'online' ? 'online' : st === 'idle' ? 'idle' : 'offline',
        last_seen_at: s.last_seen_at || null,
        last_active_at: s.last_active_at || s.last_seen_at || null,
        ...(includeSecurityCounts
          ? {
              active_sessions: 0,
              has_alert: false,
              flags: [],
              current_page: null,
            }
          : {}),
      };
    } else {
      const cur = byUser[uid];
      const nextNorm = st === 'online' ? 'online' : st === 'idle' ? 'idle' : 'offline';
      if ((rank[nextNorm] || 0) > (rank[cur.status] || 0)) {
        cur.status = nextNorm;
      }
      if (s.last_seen_at && (!cur.last_seen_at || new Date(s.last_seen_at) > new Date(cur.last_seen_at))) {
        cur.last_seen_at = s.last_seen_at;
      }
      if (s.last_active_at && (!cur.last_active_at || new Date(s.last_active_at) > new Date(cur.last_active_at))) {
        cur.last_active_at = s.last_active_at;
      }
    }

    if (includeSecurityCounts) {
      const cur = byUser[uid];
      if (isActivelyOpen) {
        cur.active_sessions += 1;
        if (!cur.current_page || st === 'online') cur.current_page = s.current_page || '/';
      }
      if (s.has_alert) cur.has_alert = true;
      if (Array.isArray(s.flags)) {
        for (const f of s.flags) {
          if (!cur.flags.includes(f)) cur.flags.push(f);
        }
      }
    }

    if (st === 'online') onlineUsers.add(uid);
    else if (st === 'idle') idleUsers.add(uid);
  }

  for (const uid of onlineUsers) idleUsers.delete(uid);

  return {
    generated_at: snapshot.generated_at,
    flush_interval_ms: snapshot.flush_interval_ms,
    summary: {
      online_users: onlineUsers.size,
      idle_users: idleUsers.size,
      ...(includeSecurityCounts
        ? {
            multi_ip_users: snapshot.summary?.multi_ip_users || 0,
            multi_device_users: snapshot.summary?.multi_device_users || 0,
            shared_devices: snapshot.summary?.shared_devices || 0,
          }
        : {}),
    },
    users: byUser,
  };
};

const getUserPresenceDetail = async (targetUserId, { includeSensitive = false, includeRecentHours = 72 } = {}) => {
  const uid = Number(targetUserId);
  if (!Number.isFinite(uid) || uid <= 0) {
    return { status: 'offline', last_seen_at: null, last_active_at: null, active_sessions: 0, has_alert: false, flags: [], sessions: [] };
  }
  const snapshot = await getActiveSessionsSnapshot({ includeRecentHours, limit: 400 });
  const userSessions = (snapshot.sessions || []).filter((s) => Number(s.user_id) === uid);

  let status = 'offline';
  let lastSeenAt = null;
  let lastActiveAt = null;
  let activeSessions = 0;
  let hasAlert = false;
  const flagSet = new Set();

  for (const s of userSessions) {
    const st = s.presence_status || 'offline';
    if (st === 'online') {
      status = 'online';
      activeSessions += 1;
    } else if (st === 'idle') {
      if (status !== 'online') status = 'idle';
      activeSessions += 1;
    }
    if (s.last_seen_at && (!lastSeenAt || new Date(s.last_seen_at) > new Date(lastSeenAt))) {
      lastSeenAt = s.last_seen_at;
    }
    if (s.last_active_at && (!lastActiveAt || new Date(s.last_active_at) > new Date(lastActiveAt))) {
      lastActiveAt = s.last_active_at;
    }
    if (s.has_alert) hasAlert = true;
    if (Array.isArray(s.flags)) s.flags.forEach((f) => flagSet.add(f));
  }

  if (!includeSensitive) {
    return {
      generated_at: snapshot.generated_at,
      status,
      last_seen_at: lastSeenAt,
      last_active_at: lastActiveAt,
      detailed: false,
      sessions: [],
    };
  }

  return {
    generated_at: snapshot.generated_at,
    flush_interval_ms: snapshot.flush_interval_ms,
    status,
    last_seen_at: lastSeenAt,
    last_active_at: lastActiveAt,
    active_sessions: activeSessions,
    has_alert: hasAlert,
    flags: Array.from(flagSet),
    detailed: true,
    sessions: userSessions.slice(0, 15).map((s) => ({
      session_id: s.session_id,
      presence_status: s.presence_status,
      is_tab_visible: s.is_tab_visible,
      device_label: s.device_label,
      device_short: s.device_short,
      ip_address: s.ip_address,
      current_page: s.current_page,
      logged_in_at: s.logged_in_at,
      last_seen_at: s.last_seen_at,
      last_active_at: s.last_active_at,
      tab_closed_at: s.tab_closed_at,
      logged_out_at: s.logged_out_at,
      revoked_at: s.revoked_at,
      revoke_reason: s.revoke_reason,
      flags: s.flags || [],
      has_alert: Boolean(s.has_alert),
      distinct_ips: s.distinct_ips || 1,
      distinct_devices: s.distinct_devices || 1,
      shared_device_users: s.shared_device_users || 1,
      shared_ip_users: s.shared_ip_users || 1,
      concurrent_sessions: s.concurrent_sessions || 1,
    })),
  };
};

const isSessionOwnedByUser = async (sessionId, userId) => {
  const sid = sanitizeText(sessionId, 64);
  const uid = Number(userId);
  if (!sid || !Number.isFinite(uid) || uid <= 0) return false;
  const live = liveSessions.get(sid);
  if (live) return Number(live.userId) === uid;
  try {
    const res = await pool.query(
      'SELECT user_id FROM user_sessions WHERE session_id = $1 LIMIT 1',
      [sid],
    );
    return res.rows.length > 0 && Number(res.rows[0].user_id) === uid;
  } catch (_) {
    return false;
  }
};

const cleanupOldSessions = async (retentionDays = SESSION_RETENTION_DAYS) => {
  const days = Math.max(7, Math.min(Number(retentionDays || 30) || 30, 365));
  try {
    // Bounded delete via ctid avoids long table locks on production.
    const result = await pool.query(
      `DELETE FROM user_sessions
       WHERE ctid IN (
         SELECT ctid FROM user_sessions
         WHERE last_seen_at < NOW() - ($1::int || ' days')::interval
         LIMIT 5000
       )`,
      [days],
    );
    return result.rowCount || 0;
  } catch (err) {
    console.warn('[Presence] cleanupOldSessions skipped:', err.message);
    return 0;
  }
};

module.exports = {
  initUserSessionsTable,
  createSession,
  recordHeartbeat,
  markTabClosed,
  markSessionLoggedOut,
  revokeSession,
  revokeAllUserSessions,
  isSessionRevoked,
  syncRevokedSessions,
  flushDirtySessions,
  getActiveSessionsSnapshot,
  getPresenceMap,
  getUserPresenceDetail,
  isSessionOwnedByUser,
  cleanupOldSessions,
  generateSessionId,
  deriveLegacySessionId,
  hashDeviceCookie,
  parseDeviceLabel,
  startPresenceTimers,
  stopPresenceTimers,
  sanitizePagePath,
  // Exposed for unit testing
  _internals: { liveSessions, revokedSessions, invalidateSnapshotCache },
};
