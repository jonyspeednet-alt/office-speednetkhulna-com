const assert = require('node:assert/strict');
const test = require('node:test');

const loadController = (mockQuery) => {
  const dbPath = require.resolve('../utilities/db');
  const utilsPath = require.resolve('../utilities/leaveUtils');
  const calcPath = require.resolve('../utilities/attendanceCalculator');
  const ctrlPath = require.resolve('../controllers/myLeavesController');

  const prevDb = require.cache[dbPath];
  const prevUtils = require.cache[utilsPath];
  const prevCalc = require.cache[calcPath];
  const prevCtrl = require.cache[ctrlPath];

  const pool = {
    query: mockQuery,
    connect: async () => ({ query: mockQuery, release() {} }),
  };
  require.cache[dbPath] = { exports: pool };
  require.cache[utilsPath] = {
    exports: {
      ensureTwoTierLeaveColumns: async () => {},
      ensureWeekendLeaveType: async () => ({ id: 5, name: 'Weekend Leave' }),
      ensureMarriageLeaveType: async () => ({ id: 6, name: 'Marriage Leave', is_paid: true }),
      getMarriageLeaveBalance: async () => ({ available: true, remaining: 4 }),
      checkMarriageLeaveRequest: () => ({ ok: true }),
      lockMarriageLeaveForUser: async () => {},
      getWeekendLeaveBalance: async () => ({ earned: 0, used: 0, pending: 0, remaining: 0, available: 0 }),
      checkWeekendLeaveAvailability: () => ({ ok: true }),
      isWeekendLeaveName: (name) => String(name || '').trim().toLowerCase() === 'weekend leave',
      isMarriageLeaveName: (name) => String(name || '').trim().toLowerCase() === 'marriage leave',
    },
  };
  require.cache[calcPath] = { exports: { ensureWeekendDutyRosterTable: async () => {} } };
  delete require.cache[ctrlPath];

  const ctrl = require(ctrlPath);

  const restore = () => {
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
    if (prevUtils) require.cache[utilsPath] = prevUtils;
    else delete require.cache[utilsPath];
    if (prevCalc) require.cache[calcPath] = prevCalc;
    else delete require.cache[calcPath];
    if (prevCtrl) require.cache[ctrlPath] = prevCtrl;
    else delete require.cache[ctrlPath];
  };

  return { ctrl, restore };
};

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

test('getMyLeavesSummary rejects invalid year query param', async () => {
  const { ctrl, restore } = loadController(async () => ({ rows: [] }));
  try {
    const res = makeRes();
    await ctrl.getMyLeavesSummary({ user: { id: 7 }, query: { year: '1990' } }, res);
    assert.equal(res.statusCode, 400);
  } finally {
    restore();
  }
});

test('getMyLeavesSummary calculates per-type quota, used, pending, half-day, and weekly-off exclusion', async () => {
  const { ctrl, restore } = loadController(async (sql) => {
    if (sql.includes('SELECT weekly_off FROM users')) {
      return { rows: [{ weekly_off: 'Friday' }] };
    }
    if (sql.includes('FROM leave_types')) {
      return {
        rows: [
          { id: 1, name: 'Holiday' },
          { id: 2, name: 'Festival' },
          { id: 3, name: 'Half Day' },
          { id: 4, name: 'Unpaid' },
        ],
      };
    }
    if (sql.includes('FROM leave_entitlements') && !sql.includes('UNION')) {
      return {
        rows: [
          { leave_type_id: 1, total_days: '12' },
          { leave_type_id: 2, total_days: '10' },
          { leave_type_id: 3, total_days: '6' },
        ],
      };
    }
    if (sql.includes('FROM leave_requests lr')) {
      return {
        rows: [
          // 2026-01-01 (Thu) to 2026-01-03 (Sat) -> excludes Fri = 2 working days (Approved)
          { leave_type_id: 1, leave_name: 'Holiday', status: 'Approved', start_date: '2026-01-01', end_date: '2026-01-03' },
          // Pending holiday = 1 day
          { leave_type_id: 1, leave_name: 'Holiday', status: 'Pending', start_date: '2026-02-10', end_date: '2026-02-10' },
          // Primary Approved festival = 2 days
          { leave_type_id: 2, leave_name: 'Festival', status: 'Primary Approved', start_date: '2026-03-01', end_date: '2026-03-02' },
          // Half Day approved = 0.5 day
          { leave_type_id: 3, leave_name: 'Half Day', status: 'Approved', start_date: '2026-04-05', end_date: '2026-04-05' },
          // Unpaid (no quota) approved = 1 day
          { leave_type_id: 4, leave_name: 'Unpaid', status: 'Approved', start_date: '2026-05-05', end_date: '2026-05-05' },
        ],
      };
    }
    if (sql.includes('UNION')) {
      return { rows: [{ yr: 2026 }, { yr: 2025 }] };
    }
    return { rows: [] };
  });

  try {
    const res = makeRes();
    await ctrl.getMyLeavesSummary({ user: { id: 7 }, query: { year: '2026' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.year, 2026);
    const expectedYears = Array.from(new Set([new Date().getFullYear(), 2026, 2025])).sort((a, b) => b - a);
    assert.deepEqual(res.body.years, expectedYears);

    const byId = new Map(res.body.items.map((item) => [item.leave_type_id, item]));
    assert.deepEqual(byId.get(1), {
      leave_type_id: 1,
      leave_name: 'Holiday',
      quota: 12,
      used: 2,
      pending: 1,
      remaining: 10,
      approved_count: 1,
      pending_count: 1,
    });
    assert.deepEqual(byId.get(2), {
      leave_type_id: 2,
      leave_name: 'Festival',
      quota: 10,
      used: 0,
      pending: 2,
      remaining: 10,
      approved_count: 0,
      pending_count: 1,
    });
    assert.deepEqual(byId.get(3), {
      leave_type_id: 3,
      leave_name: 'Half Day',
      quota: 6,
      used: 0.5,
      pending: 0,
      remaining: 5.5,
      approved_count: 1,
      pending_count: 0,
    });
    assert.deepEqual(byId.get(4), {
      leave_type_id: 4,
      leave_name: 'Unpaid',
      quota: null,
      used: 1,
      pending: 0,
      remaining: null,
      approved_count: 1,
      pending_count: 0,
    });

    assert.deepEqual(res.body.totals, {
      configured_types: 3,
      total_quota: 28,
      total_used: 3.5,
      total_pending: 3,
      total_remaining: 25.5,
    });
  } finally {
    restore();
  }
});

const loadControllerWithPool = (mockQuery) => {
  const dbPath = require.resolve('../utilities/db');
  const utilsPath = require.resolve('../utilities/leaveUtils');
  const calcPath = require.resolve('../utilities/attendanceCalculator');
  const ctrlPath = require.resolve('../controllers/myLeavesController');

  const prevDb = require.cache[dbPath];
  const prevUtils = require.cache[utilsPath];
  const prevCalc = require.cache[calcPath];
  const prevCtrl = require.cache[ctrlPath];

  const poolMock = {
    query: mockQuery,
    connect: async () => ({
      query: mockQuery,
      release() {},
    }),
  };

  require.cache[dbPath] = { exports: poolMock };
  require.cache[utilsPath] = {
    exports: {
      ensureTwoTierLeaveColumns: async () => {},
      ensureWeekendLeaveType: async () => ({ id: 5, name: 'Weekend Leave' }),
      ensureMarriageLeaveType: async () => ({ id: 6, name: 'Marriage Leave', is_paid: true }),
      getMarriageLeaveBalance: async () => ({ available: true, remaining: 4 }),
      checkMarriageLeaveRequest: () => ({ ok: true }),
      lockMarriageLeaveForUser: async () => {},
      getWeekendLeaveBalance: async () => ({ earned: 0, used: 0, pending: 0, remaining: 0, available: 0 }),
      checkWeekendLeaveAvailability: () => ({ ok: true }),
      isWeekendLeaveName: (name) => String(name || '').trim().toLowerCase() === 'weekend leave',
      isMarriageLeaveName: (name) => String(name || '').trim().toLowerCase() === 'marriage leave',
    },
  };
  require.cache[calcPath] = { exports: { ensureWeekendDutyRosterTable: async () => {} } };
  delete require.cache[ctrlPath];

  const ctrl = require(ctrlPath);
  const restore = () => {
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
    if (prevUtils) require.cache[utilsPath] = prevUtils;
    else delete require.cache[utilsPath];
    if (prevCalc) require.cache[calcPath] = prevCalc;
    else delete require.cache[calcPath];
    if (prevCtrl) require.cache[ctrlPath] = prevCtrl;
    else delete require.cache[ctrlPath];
  };

  return { ctrl, restore };
};

test('cancelMyLeave deletes own Pending request and rejects non-Pending requests', async () => {
  let deleted = false;
  const { ctrl, restore } = loadControllerWithPool(async (sql, params) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.includes('DELETE FROM leave_requests')) {
      assert.equal(params[1], 7);
      if (params[0] === 12) {
        deleted = true;
        return { rowCount: 1, rows: [{ id: 12 }] };
      }
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT lr.status')) {
      if (params[0] === 12) return { rows: [{ status: 'Pending', leave_type_name: 'Holiday' }] };
      if (params[0] === 13) return { rows: [{ status: 'Approved', leave_type_name: 'Holiday' }] };
      return { rows: [] };
    }
    return { rows: [] };
  });

  try {
    const okRes = makeRes();
    await ctrl.cancelMyLeave({ user: { id: 7 }, params: { id: '12' } }, okRes);
    assert.equal(okRes.statusCode, 200);
    assert.equal(deleted, true);

    const conflictRes = makeRes();
    await ctrl.cancelMyLeave({ user: { id: 7 }, params: { id: '13' } }, conflictRes);
    assert.equal(conflictRes.statusCode, 409);

    const missingRes = makeRes();
    await ctrl.cancelMyLeave({ user: { id: 7 }, params: { id: '99' } }, missingRes);
    assert.equal(missingRes.statusCode, 404);
  } finally {
    restore();
  }
});

test('updateMyLeave validates input and updates own Pending request safely', async () => {
  const { ctrl, restore } = loadControllerWithPool(async (sql, params) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.includes('FOR UPDATE')) {
      if (params[0] === 50) {
        return { rows: [{ id: 50, user_id: 7, leave_type_id: 1, status: 'Approved' }] };
      }
      return { rows: [{ id: 42, user_id: 7, leave_type_id: 1, status: 'Pending' }] };
    }
    if (sql.includes('FROM leave_types WHERE id = $1')) {
      return { rows: [{ id: params[0], name: params[0] === 3 ? 'Half Day' : 'Holiday' }] };
    }
    if (sql.includes('SELECT weekly_off, joining_date FROM users')) {
      return { rows: [{ weekly_off: 'Friday', joining_date: '2025-01-01' }] };
    }
    if (sql.includes('SELECT COUNT(*) FROM leave_requests')) {
      return { rows: [{ count: '0' }] };
    }
    if (sql.includes('leave_type_id = 1 AND status != \'Rejected\'')) {
      return { rows: [] };
    }
    if (sql.includes('UPDATE leave_requests')) {
      return {
        rowCount: 1,
        rows: [{
          id: params[0],
          user_id: params[1],
          leave_type_id: params[2],
          start_date: params[3],
          end_date: params[4],
          half_day_period: params[5],
          reason: params[6],
          status: 'Pending',
        }],
      };
    }
    return { rows: [] };
  });

  try {
    const badDateRes = makeRes();
    await ctrl.updateMyLeave(
      { user: { id: 7 }, params: { id: '42' }, body: { start_date: '2026-06-10', end_date: '2026-06-08', reason: 'Test' } },
      badDateRes
    );
    assert.equal(badDateRes.statusCode, 400);

    const nonPendingRes = makeRes();
    await ctrl.updateMyLeave(
      { user: { id: 7 }, params: { id: '50' }, body: { leave_type_id: 1, start_date: '2026-06-10', end_date: '2026-06-10', reason: 'Test' } },
      nonPendingRes
    );
    assert.equal(nonPendingRes.statusCode, 409);

    const okRes = makeRes();
    await ctrl.updateMyLeave(
      { user: { id: 7 }, params: { id: '42' }, body: { leave_type_id: 1, start_date: '2026-06-10', end_date: '2026-06-11', reason: 'Family trip' } },
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.data.reason, 'Family trip');
  } finally {
    restore();
  }
});
