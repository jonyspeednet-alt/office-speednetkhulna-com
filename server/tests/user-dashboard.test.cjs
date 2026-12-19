const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => mocks[name],
    console: { error() {} },
    Intl,
    Date,
  });
  return module.exports;
};

const response = () => ({
  code: 200,
  status(code) {
    this.code = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('userDashboardController uses Asia/Dhaka dates, LEFT JOIN leave_types, and active-only onLeaveList', async () => {
  const queries = [];
  // 2026-12-18T20:00:00Z is 2026-12-19 02:00:00 in Asia/Dhaka
  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) {
        super('2026-12-18T20:00:00.000Z');
      } else {
        super(...args);
      }
    }
  };

  const pool = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT weekly_off')) {
        return { rows: [{ weekly_off: 'Friday' }] };
      }
      if (sql.includes('leave_entitlements')) {
        return { rows: [{ name: 'Holiday', total_days: '12' }] };
      }
      if (sql.includes('FROM leave_requests lr') && sql.includes('AS leave_type')) {
        return {
          rows: [{ user_id: 7, full_name: 'Bob', leave_type: 'Casual', profile_pic: 'bob.png' }],
        };
      }
      if (sql.includes('TO_CHAR(start_date')) {
        return { rows: [{ ym: '2026-12', total_days: '2' }] };
      }
      return { rows: [] };
    },
  };

  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'controllers/userDashboardController.js'), 'utf8'),
    {
      module,
      require: (name) => {
        if (name === '../utilities/db') return pool;
        if (name === '../utilities/leaveUtils') {
          return {
            getYearlyQuota: async () => ({ Holiday: 2 }),
            getApproverStatusAndCounts: async () => ({
              isLeaveApprover: true,
              pendingLeaveCount: 2,
              pendingLateCount: 1,
            }),
          };
        }
        throw new Error(`Unexpected require: ${name}`);
      },
      console: { error() {} },
      Intl,
      Date: FakeDate,
    },
  );

  const res = response();
  await module.exports.getUserDashboardData({ user: { id: 5 } }, res);

  assert.equal(res.code, 200);
  const onLeaveQuery = queries.find((q) => q.sql.includes('AS leave_type'));
  assert(onLeaveQuery, 'expected onLeaveList query');
  assert.equal(onLeaveQuery.params[0], '2026-12-19');
  assert(onLeaveQuery.sql.includes("LOWER(COALESCE(u.status, 'active')) = 'active'"));
  assert(onLeaveQuery.sql.includes('LEFT JOIN leave_types'));
  assert(onLeaveQuery.sql.includes('u.id AS user_id'));
  assert.equal(res.body.onLeaveList[0].user_id, 7);
  assert.equal(res.body.isLeaveApprover, true);
  assert.equal(res.body.pendingApprovalsCount, 3);
  assert.equal(res.body.plannerData.curr.spent, 2);
});
