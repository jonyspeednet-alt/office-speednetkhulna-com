const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const validation = require('../utilities/noticeValidation');
const {
  NOTICE_CATEGORIES,
  NOTICE_PRIORITIES,
  NOTICE_STATUSES,
  AUDIENCE_TYPES,
  normalizeNoticeInput,
} = validation;

const validNotice = (overrides = {}) => ({
  title: 'Office maintenance notice',
  content: 'The system will be updated after office hours.',
  effective_date: '2026-11-15',
  ...overrides,
});

const loadModule = (relativePath, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8'), {
    module,
    exports: module.exports,
    require: (name) => {
      if (!(name in mocks)) throw new Error('Unexpected module dependency: ' + name);
      return mocks[name];
    },
    console: { log() {}, error() {} },
  });
  return module.exports;
};

test('notice vocabularies are explicit and bounded', () => {
  assert.ok(NOTICE_CATEGORIES.has('operations'));
  assert.ok(NOTICE_PRIORITIES.has('urgent'));
  assert.ok(NOTICE_STATUSES.has('draft'));
  assert.ok(AUDIENCE_TYPES.has('departments'));
});

test('normalizes a public notice and preserves existing category/priority values', () => {
  const value = normalizeNoticeInput(validNotice({
    category: 'operations',
    priority: 'urgent',
    is_pinned: true,
  }));
  assert.equal(value.category, 'operations');
  assert.equal(value.priority, 'urgent');
  assert.equal(value.status, 'draft');
  assert.equal(value.audience_type, 'everyone');
  assert.deepEqual(value.audience_ids, []);
  assert.equal(value.is_pinned, true);
});

test('requires a title and content', () => {
  assert.throws(() => normalizeNoticeInput(validNotice({ title: '  ' })), /title is required/);
  assert.throws(() => normalizeNoticeInput(validNotice({ content: '' })), /content is required/);
});

test('rejects oversized title and content', () => {
  assert.throws(() => normalizeNoticeInput(validNotice({ title: 'x'.repeat(201) })), /200 characters/);
  assert.throws(() => normalizeNoticeInput(validNotice({ content: 'x'.repeat(20001) })), /20,000 characters/);
});

test('rejects unsupported category, priority, status and audience', () => {
  assert.throws(() => normalizeNoticeInput(validNotice({ category: 'unknown' })), /category/);
  assert.throws(() => normalizeNoticeInput(validNotice({ priority: 'critical' })), /priority/);
  assert.throws(() => normalizeNoticeInput(validNotice({ status: 'live' })), /status/);
  assert.throws(() => normalizeNoticeInput(validNotice({ audience_type: 'teams' })), /audience/);
});

test('validates calendar dates and expiry ordering', () => {
  assert.throws(() => normalizeNoticeInput(validNotice({ effective_date: '2026-02-30' })), /valid date/);
  assert.throws(() => normalizeNoticeInput(validNotice({
    effective_date: '2026-11-20',
    expires_at: '2026-11-19',
  })), /earlier than the effective date/);
});

test('requires target identifiers for roles, departments and users', () => {
  for (const audience_type of ['roles', 'departments', 'users']) {
    assert.throws(() => normalizeNoticeInput(validNotice({ audience_type, audience_ids: [] })), /at least one audience target/);
  }
});

test('role and user target identifiers must be positive integers', () => {
  assert.throws(() => normalizeNoticeInput(validNotice({
    audience_type: 'roles',
    audience_ids: ['not-a-role-id'],
  })), /positive numeric IDs/);
  assert.throws(() => normalizeNoticeInput(validNotice({
    audience_type: 'users',
    audience_ids: ['0'],
  })), /positive numeric IDs/);
});

test('deduplicates audience identifiers and accepts department names', () => {
  const value = normalizeNoticeInput(validNotice({
    audience_type: 'departments',
    audience_ids: ['Operations', 'Operations', 'Accounts'],
  }));
  assert.deepEqual(value.audience_ids, ['Operations', 'Accounts']);
});

test('accepts valid scheduled publishing and clears audience IDs for everyone', () => {
  const value = normalizeNoticeInput(validNotice({
    status: 'published',
    audience_type: 'everyone',
    audience_ids: ['should-be-ignored'],
    publish_at: '2026-11-18T08:00:00.000Z',
  }));
  assert.equal(value.status, 'published');
  assert.deepEqual(value.audience_ids, []);
  assert.equal(value.publish_at, '2026-11-18T08:00:00.000Z');
});

test('rejects invalid schedule timestamps and oversized audiences', () => {
  assert.throws(() => normalizeNoticeInput(validNotice({ publish_at: 'not-a-date' })), /date\/time/);
  assert.throws(() => normalizeNoticeInput(validNotice({
    audience_type: 'departments',
    audience_ids: Array.from({ length: 201 }, (_, index) => 'Department ' + index),
  })), /at most 200/);
});

test('notice schema initializer is additive and preserves existing records', async () => {
  const statements = [];
  let releases = 0;
  const client = {
    query: async (sql) => { statements.push(String(sql).trim()); return { rows: [] }; },
    release: () => { releases += 1; },
  };
  const initializer = loadModule('utilities/noticeInit.js', {
    './db': { connect: async () => client },
  });

  await initializer.initOfficeNoticeSchema();

  assert.equal(releases, 1);
  assert.ok(statements[0] === 'BEGIN');
  assert.ok(statements.some((sql) => sql.includes("pg_advisory_xact_lock(hashtext('office_notices_schema_v1'))")));
  assert.ok(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS public.office_notices')));
  assert.ok(statements.some((sql) => sql.includes("ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'published'")));
  assert.ok(statements.some((sql) => sql.includes("ADD COLUMN IF NOT EXISTS audience_type VARCHAR(20) NOT NULL DEFAULT 'everyone'")));
  assert.ok(statements.some((sql) => sql.includes('CREATE INDEX IF NOT EXISTS idx_office_notices_audience')));
  assert.ok(statements.some((sql) => sql.includes("'Notice Management', '/notice-management'")));
  assert.equal(statements.at(-1), 'COMMIT');
  assert.equal(statements.some((sql) => /^\s*(DROP|TRUNCATE|DELETE)\b/i.test(sql)), false);
});

test('parallel server startup shares one notice schema initialization', async () => {
  let connects = 0;
  let releases = 0;
  const client = {
    query: async () => ({ rows: [] }),
    release: () => { releases += 1; },
  };
  const initializer = loadModule('utilities/noticeInit.js', {
    './db': {
      connect: async () => {
        connects += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return client;
      },
    },
  });

  await Promise.all([
    initializer.initOfficeNoticeSchema(),
    initializer.initOfficeNoticeSchema(),
    initializer.initOfficeNoticeSchema(),
  ]);

  assert.equal(connects, 1);
  assert.equal(releases, 1);
});

test('notice schema connection failure is safely rejected and can be retried', async () => {
  let connects = 0;
  const client = {
    query: async () => ({ rows: [] }),
    release() {},
  };
  const initializer = loadModule('utilities/noticeInit.js', {
    './db': {
      connect: async () => {
        connects += 1;
        if (connects === 1) throw new Error('temporary pool outage');
        return client;
      },
    },
  });

  await assert.rejects(initializer.initOfficeNoticeSchema(), /temporary pool outage/);
  await assert.doesNotReject(initializer.initOfficeNoticeSchema());
  assert.equal(connects, 2);
});

test('management routes apply notices.manage permission to every mutation and management read', () => {
  const routes = [];
  const router = {
    get: (pathName, ...handlers) => routes.push({ method: 'GET', path: pathName, handlers }),
    post: (pathName, ...handlers) => routes.push({ method: 'POST', path: pathName, handlers }),
    put: (pathName, ...handlers) => routes.push({ method: 'PUT', path: pathName, handlers }),
    patch: (pathName, ...handlers) => routes.push({ method: 'PATCH', path: pathName, handlers }),
  };
  const auth = () => {};
  const permission = (name) => ({ permission: name });
  const controller = {
    getActiveNotices() {},
    getManagedNotices() {},
    getManagementOptions() {},
    createNotice() {},
    updateNotice() {},
    updateNoticeStatus() {},
  };
  loadModule('routes/noticeRoutes.js', {
    express: { Router: () => router },
    '../controllers/noticeController': controller,
    '../middleware/auth': auth,
    '../middleware/checkPermission': { requirePermission: permission },
  });

  assert.equal(routes.length, 6);
  const managementRoutes = routes.filter((route) => !(route.method === 'GET' && route.path === '/'));
  assert.equal(managementRoutes.length, 5);
  for (const route of managementRoutes) {
    assert.equal(route.handlers[0], auth);
    assert.equal(route.handlers[1].permission, 'notices.manage');
  }
  assert.equal(routes.find((route) => route.path === '/').handlers.length, 2);
});

test('dashboard notice audience filtering fails closed when role or department identifiers are missing', async () => {
  let captured = null;
  const controller = loadModule('controllers/noticeController.js', {
    '../utilities/db': {
      query: async (sql, params) => {
        captured = { sql, params };
        return { rows: [] };
      },
    },
    '../utilities/noticeValidation': { normalizeNoticeInput },
    '../utilities/noticeInit': { initOfficeNoticeSchema: async () => true },
  });
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    json(value) { this.body = value; return this; },
    status(code) { this.statusCode = code; return this; },
  };

  await controller.getActiveNotices({ user: { id: 17 } }, response);

  assert.deepEqual(Array.from(captured.params), ['', '', '17', '']);
  assert.match(captured.sql, /NULLIF\(\$1::text, ''\) IS NOT NULL/);
  assert.match(captured.sql, /NULLIF\(\$2::text, ''\) IS NOT NULL/);
  assert.match(captured.sql, /NULLIF\(\$3::text, ''\) IS NOT NULL/);
  assert.match(captured.sql, /NULLIF\(\$4::text, ''\) IS NOT NULL/);
  assert.equal(response.body.notices.length, 0);
});
