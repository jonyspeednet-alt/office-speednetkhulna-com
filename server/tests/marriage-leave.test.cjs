const assert = require('node:assert/strict');
const test = require('node:test');

const {
  MARRIAGE_LEAVE_NAME,
  MARRIAGE_LEAVE_DAYS,
  isMarriageLeaveName,
  ensureMarriageLeaveType,
  getMarriageLeaveBalance,
  checkMarriageLeaveRequest,
} = require('../utilities/leaveUtils');

test('Marriage Leave name matching is case-insensitive and trims whitespace', () => {
  assert.equal(isMarriageLeaveName('Marriage Leave'), true);
  assert.equal(isMarriageLeaveName(' marriage leave '), true);
  assert.equal(isMarriageLeaveName('MARRIAGE LEAVE'), true);
  assert.equal(isMarriageLeaveName('Holiday'), false);
  assert.equal(isMarriageLeaveName(null), false);
});

test('Marriage Leave seeding is idempotent and uses the existing paid leave type schema', async () => {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('SELECT id, name, is_paid') && params?.[0] === 'Weekend Leave') {
        return { rows: [{ id: 8, name: 'Weekend Leave', is_paid: true }] };
      }
      if (sql.includes('SELECT id, name, is_paid') && params?.[0] === MARRIAGE_LEAVE_NAME) {
        return { rows: [{ id: 9, name: MARRIAGE_LEAVE_NAME, is_paid: true }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const fakePool = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('SELECT id, name, is_paid')) {
        return { rows: [{ id: 8, name: 'Weekend Leave', is_paid: true }] };
      }
      return { rows: [] };
    },
    async connect() {
      return client;
    },
  };

  const first = await ensureMarriageLeaveType(fakePool);
  const second = await ensureMarriageLeaveType(fakePool);

  assert.deepEqual(first, { id: 9, name: MARRIAGE_LEAVE_NAME, is_paid: true });
  assert.deepEqual(second, first);
  const seedQuery = queries.find(
    ({ sql, params }) => sql.includes('INSERT INTO leave_types') && params?.[0] === MARRIAGE_LEAVE_NAME,
  );
  assert.ok(seedQuery);
  assert.ok(seedQuery.sql.includes('WHERE NOT EXISTS'));
  assert.ok(seedQuery.sql.includes('SELECT $1::text, TRUE'));
  assert.deepEqual(seedQuery.params, [MARRIAGE_LEAVE_NAME]);
  assert.equal(queries.filter(({ sql }) => sql === 'BEGIN').length, 1);
});

test('Marriage Leave is one active lifetime request and exactly four working days', () => {
  assert.deepEqual(
    checkMarriageLeaveRequest({
      available: true,
      lineCount: 1,
      requestedDays: MARRIAGE_LEAVE_DAYS,
      startDate: '2026-03-01',
      joiningDate: '2026-02-01',
    }),
    { ok: true, code: null, message: null },
  );
  assert.equal(checkMarriageLeaveRequest({ available: false, lineCount: 1, requestedDays: 4 }).code,
    'MARRIAGE_LEAVE_ALREADY_USED');
  assert.equal(checkMarriageLeaveRequest({ lineCount: 2, requestedDays: 4 }).code,
    'MARRIAGE_LEAVE_SINGLE_LINE');
  assert.equal(checkMarriageLeaveRequest({ lineCount: 1, requestedDays: 3 }).code,
    'MARRIAGE_LEAVE_DAYS_INVALID');
  assert.equal(checkMarriageLeaveRequest({
    lineCount: 1,
    requestedDays: 4,
    startDate: '2026-01-31',
    joiningDate: '2026-02-01',
  }).code, 'MARRIAGE_LEAVE_BEFORE_JOINING');
});

test('rejected Marriage Leave requests do not reserve the lifetime benefit', async () => {
  const fakeDb = {
    async query(sql, params) {
      assert.match(sql, /LOWER\(COALESCE\(status, ''\)\) <> 'rejected'/);
      assert.deepEqual(params, [42, 9, null]);
      return { rows: [] };
    },
  };

  const balance = await getMarriageLeaveBalance(fakeDb, 42, 9);
  assert.equal(balance.available, true);
  assert.equal(balance.remaining, MARRIAGE_LEAVE_DAYS);
});

test('pending Marriage Leave reserves the lifetime benefit and supports excluding an edited request', async () => {
  const fakeDb = {
    async query(sql, params) {
      assert.match(sql, /ORDER BY applied_at DESC NULLS LAST, id DESC/);
      assert.deepEqual(params, [42, 9, 88]);
      return { rows: [{ status: 'Primary Approved' }] };
    },
  };

  const balance = await getMarriageLeaveBalance(fakeDb, 42, 9, { excludeLeaveId: 88 });
  assert.equal(balance.available, false);
  assert.equal(balance.pending, MARRIAGE_LEAVE_DAYS);
  assert.equal(balance.used, 0);
});
