const assert = require('node:assert/strict');
const test = require('node:test');

const loadController = (mockQuery) => {
  const dbPath = require.resolve('../utilities/db');
  const utilsPath = require.resolve('../utilities/leaveUtils');
  const ctrlPath = require.resolve('../controllers/myLeavesController');

  const prevDb = require.cache[dbPath];
  const prevUtils = require.cache[utilsPath];
  const prevCtrl = require.cache[ctrlPath];

  require.cache[dbPath] = { exports: { query: mockQuery } };
  require.cache[utilsPath] = { exports: { ensureTwoTierLeaveColumns: async () => {} } };
  delete require.cache[ctrlPath];

  const ctrl = require(ctrlPath);

  const restore = () => {
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
    if (prevUtils) require.cache[utilsPath] = prevUtils;
    else delete require.cache[utilsPath];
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
    assert.deepEqual(res.body.years, [2026, 2025]);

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
