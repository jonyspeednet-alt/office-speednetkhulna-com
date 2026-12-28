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

const delegatedUser = {
  id: 3,
  role: 'HR',
  role_id: 3,
  permissions: { 'leave.entitlements.manage': true },
};
const unauthorizedUser = {
  id: 4,
  role: 'Staff',
  role_id: 4,
  permissions: {},
};

test('entitlementController aligns permission check with route guard and returns enriched user data and usage', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM users')) {
        return {
          rows: [
            {
              id: 10,
              full_name: 'Alice',
              employee_id: 'SN-10',
              department: 'Ops',
              designation: 'Engineer',
              joining_date: '2024-01-15',
              weekly_off: 'Friday',
              status: 'Active',
              profile_pic: 'a.jpg',
            },
          ],
        };
      }
      if (sql.includes('FROM leave_types')) {
        return { rows: [{ id: 1, name: 'Holiday' }, { id: 3, name: 'Half Day' }] };
      }
      if (sql.includes('FROM leave_entitlements')) {
        return {
          rows: [{ id: 99, user_id: 10, leave_type_id: 1, year: 2026, total_days: '12.5', leave_type_name: 'Holiday' }],
        };
      }
      if (sql.includes('FROM leave_requests')) {
        return {
          rows: [
            // Thu 2026-01-01 to Sat 2026-01-03, excluding Friday -> 2 working days
            { user_id: 10, leave_type_id: 1, status: 'Approved', start_date: '2026-01-01', end_date: '2026-01-03', year: 2026 },
            { user_id: 10, leave_type_id: 1, status: 'Pending', start_date: '2026-02-02', end_date: '2026-02-02', year: 2026 },
            { user_id: 10, leave_type_id: 3, status: 'Approved', start_date: '2026-03-04', end_date: '2026-03-04', year: 2026 },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const registry = load('utilities/permissionRegistry.js', { './db': pool });
  const leaveUtils = load('utilities/leaveUtils.js', {});
  const ctrl = load('controllers/entitlementController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
    '../utilities/leaveUtils': leaveUtils,
  });

  const denied = response();
  await ctrl.getEntitlementsData({ user: unauthorizedUser }, denied);
  assert.equal(denied.code, 403);

  const ok = response();
  await ctrl.getEntitlementsData({ user: delegatedUser }, ok);
  assert.equal(ok.code, 200);
  assert.equal(ok.body.users[0].status, 'Active');
  assert.equal(ok.body.users[0].profile_pic, 'a.jpg');
  assert.equal(ok.body.users[0].joining_date, '2024-01-15');
  assert.equal(ok.body.users[0].weekly_off, 'Friday');
  assert.equal(ok.body.entitlements[10][2026][0].total_days, 12.5);
  assert.equal(ok.body.usage[10][2026][1].used, 2);
  assert.equal(ok.body.usage[10][2026][1].pending, 1);
  assert.equal(ok.body.usage[10][2026][3].used, 0.5);
  assert(ok.body.years.includes(2026));
});

test('entitlementController validates inputs and handles 409 duplicates and 404 missing IDs', async () => {
  let duplicate = false;
  let updateRows = [];
  let deleteRows = [];

  const pool = {
    query: async (sql, params) => {
      if (sql.includes('SELECT id FROM users')) return { rows: [{ id: 10 }] };
      if (sql.includes('SELECT id, name FROM leave_types')) return { rows: [{ id: 1, name: 'Holiday' }] };
      if (sql.includes('SELECT id FROM leave_entitlements')) {
        return { rows: duplicate ? [{ id: 55 }] : [] };
      }
      if (sql.includes('SELECT lt.name') && sql.includes('FROM leave_entitlements')) {
        return params[0] === 77 ? { rows: [{ name: 'Holiday' }] } : { rows: [] };
      }
      if (sql.includes('INSERT INTO leave_entitlements')) {
        return { rows: [{ id: 77, user_id: 10, leave_type_id: 1, year: 2026, total_days: '0.5' }] };
      }
      if (sql.includes('UPDATE leave_entitlements')) return { rows: updateRows };
      if (sql.includes('DELETE FROM leave_entitlements')) return { rows: deleteRows };
      return { rows: [] };
    },
  };

  const registry = load('utilities/permissionRegistry.js', { './db': pool });
  const leaveUtils = load('utilities/leaveUtils.js', {});
  const ctrl = load('controllers/entitlementController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
    '../utilities/leaveUtils': leaveUtils,
  });

  // Invalid days (negative / non-0.5 step)
  const rBadNeg = response();
  await ctrl.addEntitlement({ user: delegatedUser, body: { user_id: 10, leave_type_id: 1, year: 2026, total_days: -1 } }, rBadNeg);
  assert.equal(rBadNeg.code, 400);

  const rBadStep = response();
  await ctrl.addEntitlement({ user: delegatedUser, body: { user_id: 10, leave_type_id: 1, year: 2026, total_days: 1.3 } }, rBadStep);
  assert.equal(rBadStep.code, 400);

  // Duplicate -> 409
  duplicate = true;
  const rDup = response();
  await ctrl.addEntitlement({ user: delegatedUser, body: { user_id: 10, leave_type_id: 1, year: 2026, total_days: 10 } }, rDup);
  assert.equal(rDup.code, 409);

  // Valid 0.5 days -> 201
  duplicate = false;
  const rCreated = response();
  await ctrl.addEntitlement({ user: delegatedUser, body: { user_id: 10, leave_type_id: 1, year: 2026, total_days: 0.5 } }, rCreated);
  assert.equal(rCreated.code, 201);
  assert.equal(rCreated.body.entitlement.total_days, 0.5);

  // Update missing -> 404, valid 0 days -> 200
  const rUpdMissing = response();
  await ctrl.updateEntitlement({ user: delegatedUser, params: { id: '999' }, body: { total_days: 0 } }, rUpdMissing);
  assert.equal(rUpdMissing.code, 404);

  updateRows = [{ id: 77, user_id: 10, leave_type_id: 1, year: 2026, total_days: '0' }];
  const rUpdZero = response();
  await ctrl.updateEntitlement({ user: delegatedUser, params: { id: '77' }, body: { total_days: 0 } }, rUpdZero);
  assert.equal(rUpdZero.code, 200);
  assert.equal(rUpdZero.body.entitlement.total_days, 0);

  // Delete invalid / missing -> 400 / 404
  const rDelBad = response();
  await ctrl.deleteEntitlement({ user: delegatedUser, params: { id: 'abc' } }, rDelBad);
  assert.equal(rDelBad.code, 400);

  const rDelMissing = response();
  await ctrl.deleteEntitlement({ user: delegatedUser, params: { id: '999' } }, rDelMissing);
  assert.equal(rDelMissing.code, 404);

  deleteRows = [{ id: 77 }];
  const rDelOk = response();
  await ctrl.deleteEntitlement({ user: delegatedUser, params: { id: '77' } }, rDelOk);
  assert.equal(rDelOk.code, 200);
});

test('entitlementController supports transactional bulk assign and copy-year skipping existing rows', async () => {
  const txCalls = [];
  const client = {
    query: async (sql) => {
      txCalls.push(sql.trim());
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes("SELECT id FROM users WHERE LOWER(COALESCE(status, 'active')) = 'active'")) {
        return { rows: [{ id: 1 }, { id: 2 }] };
      }
      if (sql.includes('SELECT id, user_id FROM leave_entitlements')) {
        return { rows: [{ id: 50, user_id: 1 }] };
      }
      if (sql.includes('SELECT le.user_id, le.leave_type_id, le.total_days')) {
        return {
          rows: [
            { user_id: 1, leave_type_id: 1, total_days: 12 },
            { user_id: 2, leave_type_id: 1, total_days: 10 },
          ],
        };
      }
      if (sql.includes('SELECT user_id, leave_type_id FROM leave_entitlements')) {
        return { rows: [{ user_id: 1, leave_type_id: 1 }] };
      }
      return { rows: [] };
    },
    release() {},
  };

  const pool = {
    connect: async () => client,
    query: async (sql) => {
      if (sql.includes('SELECT id, name FROM leave_types')) return { rows: [{ id: 1, name: 'Holiday' }] };
      return { rows: [] };
    },
  };

  const registry = load('utilities/permissionRegistry.js', { './db': pool });
  const leaveUtils = load('utilities/leaveUtils.js', {});
  const ctrl = load('controllers/entitlementController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
    '../utilities/leaveUtils': leaveUtils,
  });

  // Bulk assign without overwrite: 1 created, 1 skipped
  const rBulk = response();
  await ctrl.bulkAddEntitlements(
    { user: delegatedUser, body: { leave_type_id: 1, year: 2026, total_days: 12, overwrite: false } },
    rBulk,
  );
  assert.equal(rBulk.code, 200);
  assert.equal(rBulk.body.created, 1);
  assert.equal(rBulk.body.updated, 0);
  assert.equal(rBulk.body.skipped, 1);

  // Copy same year -> 400
  const rSame = response();
  await ctrl.copyYearEntitlements({ user: delegatedUser, body: { from_year: 2026, to_year: 2026 } }, rSame);
  assert.equal(rSame.code, 400);

  // Copy 2025 -> 2026: 1 copied, 1 skipped
  const rCopy = response();
  await ctrl.copyYearEntitlements({ user: delegatedUser, body: { from_year: 2025, to_year: 2026 } }, rCopy);
  assert.equal(rCopy.code, 200);
  assert.equal(rCopy.body.copied, 1);
  assert.equal(rCopy.body.skipped, 1);
  assert(txCalls.some((sql) => sql.includes("LOWER(BTRIM(lt.name)) <> LOWER(BTRIM('Marriage Leave'))")));
  assert(txCalls.includes('BEGIN'));
  assert(txCalls.includes('COMMIT'));
});

test('entitlementController keeps Marriage Leave out of annual quota changes', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('SELECT id FROM users')) return { rows: [{ id: 10 }] };
      if (sql.includes('FROM leave_types')) return { rows: [{ id: 9, name: 'Marriage Leave' }] };
      if (sql.includes('FROM leave_entitlements')) return { rows: [{ name: 'Marriage Leave' }] };
      return { rows: [] };
    },
  };
  const registry = load('utilities/permissionRegistry.js', { './db': pool });
  const leaveUtils = load('utilities/leaveUtils.js', {});
  const ctrl = load('controllers/entitlementController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
    '../utilities/leaveUtils': leaveUtils,
  });

  const add = response();
  await ctrl.addEntitlement({
    user: delegatedUser,
    body: { user_id: 10, leave_type_id: 9, year: 2026, total_days: 4 },
  }, add);
  assert.equal(add.code, 400);

  const update = response();
  await ctrl.updateEntitlement({ user: delegatedUser, params: { id: '90' }, body: { total_days: 4 } }, update);
  assert.equal(update.code, 400);

  const remove = response();
  await ctrl.deleteEntitlement({ user: delegatedUser, params: { id: '90' } }, remove);
  assert.equal(remove.code, 400);

  const bulk = response();
  await ctrl.bulkAddEntitlements({
    user: delegatedUser,
    body: { leave_type_id: 9, year: 2026, total_days: 4 },
  }, bulk);
  assert.equal(bulk.code, 400);
});
