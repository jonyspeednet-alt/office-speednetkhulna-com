const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const quiet = { log() {}, warn() {}, error() {} };

const loadPresenceStore = (queryFn) => {
  const filePath = path.join(__dirname, '..', 'utilities', 'presenceStore.js');
  const mod = { exports: {} };
  const context = {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (id === 'crypto') return crypto;
      if (id === './db') return { query: queryFn };
      throw new Error(`Unexpected dependency: ${id}`);
    },
    console: quiet,
    process: { env: {} },
    setInterval: () => ({ unref() {} }),
    clearInterval: () => {},
    Date,
    Map,
    Set,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    Error,
  };
  vm.runInNewContext(fs.readFileSync(filePath, 'utf8'), context, { filename: 'presenceStore.js' });
  return mod.exports;
};

test('heartbeats execute zero DB queries and flush together in one batched upsert', async () => {
  const calls = [];
  const store = loadPresenceStore(async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [], rowCount: 2 };
  });

  store.recordHeartbeat({
    sessionId: 'sid-a',
    user: { id: 1, full_name: 'Rahim', role_name: 'Admin' },
    ipAddress: '103.10.20.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
    deviceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    currentPage: '/employees/42?tab=salary#top',
    isTabVisible: true,
    isActive: true,
  });
  store.recordHeartbeat({
    sessionId: 'sid-b',
    user: { id: 2, full_name: 'Karim', role_name: 'Staff' },
    ipAddress: '103.10.20.2',
    userAgent: 'Mozilla/5.0 (iPhone) Safari/604.1',
    deviceId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    currentPage: '/support-tickets',
    isTabVisible: true,
    isActive: true,
  });

  // Zero DB calls during heartbeats!
  assert.equal(calls.length, 0);

  // One single batched upsert for both sessions.
  const flushedCount = await store.flushDirtySessions();
  assert.equal(flushedCount, 2);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO user_sessions/i);
  assert.match(calls[0].sql, /ON CONFLICT \(session_id\) DO UPDATE/i);
  // Query strings and fragments must be stripped from current_page.
  assert.ok(calls[0].params.includes('/employees/42'));
  assert.ok(!calls[0].params.some((p) => String(p).includes('tab=salary')));

  // Second flush with no new changes skips DB completely.
  const second = await store.flushDirtySessions();
  assert.equal(second, 0);
  assert.equal(calls.length, 1);
});

test('snapshot detects multi_ip, multi_device, shared_device, and shared_ip alerts', async () => {
  const store = loadPresenceStore(async () => ({ rows: [] }));

  // User 1 active on two different IPs simultaneously -> multi_ip alert
  store.recordHeartbeat({
    sessionId: 'u1-office',
    user: { id: 1, full_name: 'User One', role_name: 'Staff' },
    ipAddress: '103.1.1.10',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
    deviceId: '11111111111111111111111111111111',
    currentPage: '/dashboard',
    isTabVisible: true,
    isActive: true,
  });
  store.recordHeartbeat({
    sessionId: 'u1-mobile',
    user: { id: 1, full_name: 'User One', role_name: 'Staff' },
    ipAddress: '45.120.5.99',
    userAgent: 'Mozilla/5.0 (Android) Chrome/130.0',
    deviceId: '22222222222222222222222222222222',
    currentPage: '/employees/9',
    isTabVisible: true,
    isActive: true,
  });

  // User 2 uses the SAME device cookie as User 1 -> shared_device + shared_ip alert!
  store.recordHeartbeat({
    sessionId: 'u2-same-pc',
    user: { id: 2, full_name: 'User Two', role_name: 'Staff' },
    ipAddress: '103.1.1.10',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
    deviceId: '11111111111111111111111111111111',
    currentPage: '/employees/9',
    isTabVisible: true,
    isActive: true,
  });

  const snap = await store.getActiveSessionsSnapshot({ includeRecentHours: 24, limit: 100 });
  assert.equal(snap.summary.online_users, 2);
  assert.equal(snap.summary.multi_ip_users, 1);
  assert.equal(snap.summary.shared_devices, 1);
  assert.equal(snap.summary.shared_ips, 1);

  const u1Office = snap.sessions.find((s) => s.session_id === 'u1-office');
  assert.ok(u1Office.flags.includes('multi_ip'));
  assert.ok(u1Office.flags.includes('shared_device'));
  assert.ok(u1Office.flags.includes('shared_ip'));
  assert.equal(u1Office.has_alert, true);

  const u2 = snap.sessions.find((s) => s.session_id === 'u2-same-pc');
  assert.equal(u2.page_viewer_count, 2);
});

test('markTabClosed marks session offline until next heartbeat and revokeSession blocks immediately', async () => {
  const calls = [];
  const store = loadPresenceStore(async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [] };
  });

  store.recordHeartbeat({
    sessionId: 'sid-close',
    user: { id: 5, full_name: 'Ayesha', role_name: 'HR' },
    ipAddress: '10.0.0.5',
    userAgent: 'Mozilla/5.0 (Macintosh) Safari/605.1',
    deviceId: '55555555555555555555555555555555',
    currentPage: '/employees',
    isTabVisible: true,
    isActive: true,
  });

  store.markTabClosed('sid-close', 5);
  assert.equal(calls.length, 0); // Still 0 DB queries!
  let snap = await store.getActiveSessionsSnapshot({ includeRecentHours: 24, limit: 50 });
  assert.equal(snap.sessions[0].presence_status, 'offline');

  // Re-opening tab restores online status.
  store.recordHeartbeat({
    sessionId: 'sid-close',
    user: { id: 5, full_name: 'Ayesha', role_name: 'HR' },
    currentPage: '/employees',
    isTabVisible: true,
    isActive: true,
  });
  snap = await store.getActiveSessionsSnapshot({ includeRecentHours: 24, limit: 50 });
  assert.equal(snap.sessions[0].presence_status, 'online');

  // Revoke persists tombstone even when session was never flushed yet.
  const revoked = await store.revokeSession('sid-close', { revokedBy: 1, reason: 'Suspicious device' });
  assert.equal(revoked.found, true);
  assert.equal(store.isSessionRevoked('sid-close'), true);
  assert.equal(calls.some((c) => /INSERT INTO user_sessions/i.test(c.sql)), true);
});

test('initUserSessionsTable is idempotent and owner-safe', async () => {
  const executed = [];
  const store = loadPresenceStore(async (sql) => {
    executed.push(sql);
    if (/pg_tables/i.test(sql)) {
      return { rows: [{ current_user: 'app_user', table_owner: 'app_user' }] };
    }
    return { rows: [] };
  });

  await store.initUserSessionsTable();
  assert.ok(executed.some((s) => /CREATE TABLE IF NOT EXISTS user_sessions/i.test(s)));
  assert.ok(executed.some((s) => /CREATE INDEX IF NOT EXISTS idx_user_sessions_revoked_at/i.test(s)));
});

test('sanitizePagePath strips query strings and normalizes leading slash', () => {
  const store = loadPresenceStore(async () => ({ rows: [] }));
  assert.equal(store.sanitizePagePath('/profile?token=secret#hash'), '/profile');
  assert.equal(store.sanitizePagePath('employees/12?foo=bar'), '/employees/12');
  assert.equal(store.sanitizePagePath(''), null);
});

test('getPresenceMap and getUserPresenceDetail enforce privacy masking and ownership', async () => {
  const store = loadPresenceStore(async () => ({ rows: [] }));
  store.recordHeartbeat({
    sessionId: 'sid-owner-1',
    user: { id: 10, full_name: 'Nadia', role_name: 'Staff' },
    ipAddress: '103.50.10.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
    deviceId: '10101010101010101010101010101010',
    currentPage: '/profile',
    isTabVisible: true,
    isActive: true,
  });

  // Non-admin map hides IP, device, route, and alert metadata.
  const publicMap = await store.getPresenceMap({ includeSecurityCounts: false });
  assert.equal(publicMap.summary.online_users, 1);
  assert.equal(publicMap.users['10'].status, 'online');
  assert.equal(publicMap.users['10'].has_alert, undefined);
  assert.equal(publicMap.users['10'].current_page, undefined);

  // Admin map includes active session count and route.
  const adminMap = await store.getPresenceMap({ includeSecurityCounts: true });
  assert.equal(adminMap.users['10'].active_sessions, 1);
  assert.equal(adminMap.users['10'].current_page, '/profile');

  // Non-sensitive profile detail strips sessions array.
  const brief = await store.getUserPresenceDetail(10, { includeSensitive: false });
  assert.equal(brief.detailed, false);
  assert.equal(brief.sessions.length, 0);

  // Owner / admin profile detail returns full session info.
  const full = await store.getUserPresenceDetail(10, { includeSensitive: true });
  assert.equal(full.detailed, true);
  assert.equal(full.sessions.length, 1);
  assert.equal(full.sessions[0].ip_address, '103.50.10.1');

  // Ownership check allows owner and denies others.
  assert.equal(await store.isSessionOwnedByUser('sid-owner-1', 10), true);
  assert.equal(await store.isSessionOwnedByUser('sid-owner-1', 99), false);
});
