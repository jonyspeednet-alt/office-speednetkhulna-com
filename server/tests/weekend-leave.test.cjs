const assert = require('node:assert/strict');
const test = require('node:test');

const {
  WEEKEND_LEAVE_NAME,
  isWeekendLeaveName,
  ensureWeekendLeaveType,
  checkWeekendLeaveAvailability,
  getWeekendLeaveBalance,
} = require('../utilities/leaveUtils');

test('isWeekendLeaveName matches case-insensitively and trims whitespace', () => {
  assert.equal(isWeekendLeaveName('Weekend Leave'), true);
  assert.equal(isWeekendLeaveName('  weekend leave  '), true);
  assert.equal(isWeekendLeaveName('WEEKEND LEAVE'), true);
  assert.equal(isWeekendLeaveName('Holiday'), false);
  assert.equal(isWeekendLeaveName('Weekend'), false);
  assert.equal(isWeekendLeaveName(null), false);
});

test('checkWeekendLeaveAvailability computes remaining, available, ok, and shortfall accurately', () => {
  assert.deepEqual(
    checkWeekendLeaveAvailability({ earned: 3, used: 1, pending: 1, requested: 1 }),
    {
      ok: true,
      earned: 3,
      used: 1,
      pending: 1,
      remaining: 2,
      available: 1,
      shortfall: 0,
    }
  );

  assert.deepEqual(
    checkWeekendLeaveAvailability({ earned: 2, used: 1, pending: 1, requested: 1 }),
    {
      ok: false,
      earned: 2,
      used: 1,
      pending: 1,
      remaining: 1,
      available: 0,
      shortfall: 1,
    }
  );

  assert.deepEqual(
    checkWeekendLeaveAvailability({ earned: 0, used: 0, pending: 0, requested: 1 }),
    {
      ok: false,
      earned: 0,
      used: 0,
      pending: 0,
      remaining: 0,
      available: 0,
      shortfall: 1,
    }
  );

  // Clamps over-used negative balances to 0
  const clamped = checkWeekendLeaveAvailability({ earned: 1, used: 3, pending: 2, requested: 0 });
  assert.equal(clamped.remaining, 0);
  assert.equal(clamped.available, 0);
  assert.equal(clamped.ok, true);
});

test('ensureWeekendLeaveType seeds idempotently with is_paid=TRUE and caches per pool', async () => {
  const queries = [];
  const fakePool = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('SELECT id, name, is_paid')) {
        return { rows: [{ id: 5, name: WEEKEND_LEAVE_NAME, is_paid: true }] };
      }
      return { rows: [] };
    },
  };

  const first = await ensureWeekendLeaveType(fakePool);
  const second = await ensureWeekendLeaveType(fakePool);

  assert.deepEqual(first, { id: 5, name: 'Weekend Leave', is_paid: true });
  assert.deepEqual(second, first);
  // Cached per pool: only the first invocation hits the DB
  assert.equal(queries.length, 4);
  assert.ok(queries[0].sql.includes('ALTER TABLE leave_types ADD COLUMN IF NOT EXISTS is_paid BOOLEAN'));
  assert.ok(queries[1].sql.includes('WHERE is_paid IS NULL'));
  assert.ok(queries[2].sql.includes('WHERE NOT EXISTS'));
  assert.ok(queries[2].sql.includes('SELECT $1::text, TRUE'));
  assert.ok(queries[2].sql.includes('BTRIM($1::text)'));
  assert.deepEqual(queries[2].params, [WEEKEND_LEAVE_NAME]);
});

test('getWeekendLeaveBalance counts earned Fridays, subtracts approved & pending excluding Friday, and supports excludeLeaveId', async () => {
  const calls = [];
  const fakeDb = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM leave_types')) {
        return { rows: [{ id: 5, name: 'Weekend Leave' }] };
      }
      if (sql.includes('COUNT(DISTINCT earned.friday_date)')) {
        return { rows: [{ earned_days: 4 }] };
      }
      if (sql.includes('FROM leave_requests')) {
        return {
          rows: [
            // Thu 2026-01-01 to Sat 2026-01-03 -> skips Friday = 2 days Approved
            { start_date: '2026-01-01', end_date: '2026-01-03', status: 'Approved' },
            // Mon 2026-01-12 -> 1 day Pending
            { start_date: '2026-01-12', end_date: '2026-01-12', status: 'Pending' },
            // Tue 2026-01-13 -> 0.5? Full-day Primary Approved = 1 day (total pending = 2? let's test)
            { start_date: '2026-01-13', end_date: '2026-01-13', status: 'Primary Approved' },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const bal = await getWeekendLeaveBalance(fakeDb, 42, 2026, {
    excludeLeaveId: 99,
    weeklyOff: 'Friday',
  });

  assert.deepEqual(bal, {
    leaveTypeId: 5,
    leaveName: 'Weekend Leave',
    earned: 4,
    used: 2,
    pending: 2,
    remaining: 2,
    available: 0,
  });

  const reqCall = calls.find((c) => c.sql.includes("SELECT TO_CHAR(start_date"));
  assert.deepEqual(reqCall.params, [42, 5, 2026, 99]);

  const earnedCall = calls.find((c) => c.sql.includes('COUNT(DISTINCT earned.friday_date)'));
  assert.ok(earnedCall.sql.includes('weekend_duty_roster'));
  assert.ok(earnedCall.sql.includes('attendance_daily_summary'));
  assert.ok(earnedCall.sql.includes('UNION'));
});

test('getWeekendLeaveBalance returns earned balance cleanly when leave_types row is absent', async () => {
  const fakeDb = {
    async query(sql) {
      if (sql.includes('FROM leave_types')) return { rows: [] };
      if (sql.includes('COUNT(DISTINCT earned.friday_date)')) return { rows: [{ earned_days: 2 }] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const bal = await getWeekendLeaveBalance(fakeDb, 9, 2026);
  assert.deepEqual(bal, {
    leaveTypeId: null,
    leaveName: 'Weekend Leave',
    earned: 2,
    used: 0,
    pending: 0,
    remaining: 2,
    available: 2,
  });
});

test('getMyLeavesSummary populates Weekend Leave dynamic quota from earned Friday duties', async () => {
  const dbPath = require.resolve('../utilities/db');
  const utilsPath = require.resolve('../utilities/leaveUtils');
  const calcPath = require.resolve('../utilities/attendanceCalculator');
  const ctrlPath = require.resolve('../controllers/myLeavesController');

  const prevDb = require.cache[dbPath];
  const prevUtils = require.cache[utilsPath];
  const prevCalc = require.cache[calcPath];
  const prevCtrl = require.cache[ctrlPath];

  require.cache[dbPath] = {
    exports: {
      async query(sql) {
        if (sql.includes('SELECT weekly_off FROM users')) return { rows: [{ weekly_off: 'Friday' }] };
        if (sql.includes('FROM leave_types')) {
          return { rows: [{ id: 1, name: 'Holiday' }, { id: 5, name: 'Weekend Leave' }] };
        }
        if (sql.includes('FROM leave_entitlements') && !sql.includes('UNION')) {
          return { rows: [{ leave_type_id: 1, total_days: '10' }] };
        }
        if (sql.includes('FROM leave_requests lr')) {
          return {
            rows: [
              { leave_type_id: 5, leave_name: 'Weekend Leave', status: 'Approved', start_date: '2026-02-02', end_date: '2026-02-02' },
              { leave_type_id: 5, leave_name: 'Weekend Leave', status: 'Pending', start_date: '2026-02-09', end_date: '2026-02-09' },
            ],
          };
        }
        if (sql.includes('UNION')) return { rows: [{ yr: 2026 }] };
        return { rows: [] };
      },
    },
  };
  require.cache[utilsPath] = {
    exports: {
      ensureTwoTierLeaveColumns: async () => {},
      ensureWeekendLeaveType: async () => ({ id: 5, name: 'Weekend Leave', is_paid: true }),
      ensureMarriageLeaveType: async () => ({ id: 6, name: 'Marriage Leave', is_paid: true }),
      getMarriageLeaveBalance: async () => ({ available: true, remaining: 4 }),
      checkMarriageLeaveRequest: () => ({ ok: true }),
      lockMarriageLeaveForUser: async () => {},
      isMarriageLeaveName: (name) => String(name || '').trim().toLowerCase() === 'marriage leave',
      checkWeekendLeaveAvailability,
      isWeekendLeaveName,
      getWeekendLeaveBalance: async () => ({
        leaveTypeId: 5,
        leaveName: 'Weekend Leave',
        earned: 3,
        used: 1,
        pending: 1,
        remaining: 2,
        available: 1,
      }),
    },
  };
  require.cache[calcPath] = {
    exports: { ensureWeekendDutyRosterTable: async () => {} },
  };
  delete require.cache[ctrlPath];

  try {
    const ctrl = require(ctrlPath);
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    };
    await ctrl.getMyLeavesSummary({ user: { id: 7 }, query: { year: '2026' } }, res);
    assert.equal(res.statusCode, 200);
    const wl = res.body.items.find((i) => i.leave_type_id === 5);
    assert.deepEqual(wl, {
      leave_type_id: 5,
      leave_name: 'Weekend Leave',
      quota: 3,
      used: 1,
      pending: 1,
      remaining: 2,
      approved_count: 1,
      pending_count: 1,
    });
  } finally {
    if (prevDb) require.cache[dbPath] = prevDb; else delete require.cache[dbPath];
    if (prevUtils) require.cache[utilsPath] = prevUtils; else delete require.cache[utilsPath];
    if (prevCalc) require.cache[calcPath] = prevCalc; else delete require.cache[calcPath];
    if (prevCtrl) require.cache[ctrlPath] = prevCtrl; else delete require.cache[ctrlPath];
  }
});
