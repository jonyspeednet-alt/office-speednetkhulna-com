const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const utils = require('../controllers/reseller/utils');

const loadModule = (relativePath, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8'), {
    module,
    exports: module.exports,
    require: (name) => {
      if (!(name in mocks)) throw new Error('Unexpected module dependency: ' + name);
      return mocks[name];
    },
    console: { log() {}, warn() {}, error() {} },
  });
  return module.exports;
};

const mkRes = () => ({
  code: 200,
  locals: {},
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
});

test('listBandwidthRequests supports engineer_status, partner_type, and current BW columns', async () => {
  const calls = [];
  const controller = loadModule('controllers/reseller/bandwidth.js', {
    '../../utilities/db': {
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: [{ id: 1, partner_type: 'channel_partner', current_iig_bw: 100 }] };
      },
    },
    '../../utilities/resellerFinancialAudit': {
      getActor: () => ({}),
      getReqMeta: () => ({}),
      logResellerFinancialChange: async () => {},
    },
    './utils': utils,
    './dbSetup': { initialize: async () => {} },
    './service': {
      refreshProjectedBillForCurrentMonth: async () => 0,
      calculateResellerMonthProjectedTotal: () => 0,
    },
  });

  const resPending = mkRes();
  await controller.listBandwidthRequests(
    { query: { status: 'approved', engineer_status: 'pending', partner_type: 'channel_partner', limit: '500' } },
    resPending,
  );
  assert.equal(resPending.code, 200);
  assert.match(calls[0].sql, /COALESCE\(LOWER\(br\.engineer_status\), 'pending'\) NOT IN \('implemented', 'approved'\)/);
  assert.match(calls[0].sql, /COALESCE\(r\.iig_bw,0\)::numeric AS current_iig_bw/);
  assert.match(calls[0].sql, /br\.admin_note/);
  assert.match(calls[0].sql, /br\.tech_note/);
  assert.equal(calls[0].params[0], 'channel_partner');
  assert.equal(calls[0].params[1], 500);

  const resHistory = mkRes();
  await controller.listBandwidthRequests(
    { query: { status: 'approved', engineer_status: 'implemented' } },
    resHistory,
  );
  assert.equal(resHistory.code, 200);
  assert.match(calls[1].sql, /COALESCE\(LOWER\(br\.engineer_status\), 'pending'\) IN \('implemented', 'approved'\)/);
});

test('applyApprovedRequest records BANDWIDTH_TASK_APPLIED auditAction after commit', async () => {
  const events = [];
  const client = {
    query: async (sql) => {
      events.push(sql);
      if (sql.includes('FROM bandwidth_requests WHERE id = $1 FOR UPDATE')) {
        return {
          rows: [{
            id: 42,
            reseller_id: 9,
            bw_type: 'iig_bw',
            change_type: 'increase',
            amount: 50,
            admin_status: 'approved',
            engineer_status: 'pending',
            requested_effective_date: '2026-12-15',
          }],
        };
      }
      if (sql.includes('FROM resellers WHERE id = $1 FOR UPDATE')) {
        return { rows: [{ id: 9, iig_bw: 100 }] };
      }
      if (sql.includes('fn_reseller_previous_due')) {
        return { rows: [{ due_before: 0 }] };
      }
      if (sql.startsWith('UPDATE resellers SET')) {
        return { rows: [{ id: 9, iig_bw: 150 }] };
      }
      return { rows: [] };
    },
    release() {},
  };

  const controller = loadModule('controllers/reseller/bandwidth.js', {
    '../../utilities/db': { connect: async () => client },
    '../../utilities/resellerFinancialAudit': {
      getActor: () => ({ actor_user_id: 1 }),
      getReqMeta: () => ({}),
      logResellerFinancialChange: async () => {},
    },
    './utils': utils,
    './dbSetup': { initialize: async () => {} },
    './service': {
      refreshProjectedBillForCurrentMonth: async () => 5000,
      calculateResellerMonthProjectedTotal: () => 4000,
    },
  });

  const res = mkRes();
  await controller.applyApprovedRequest({ params: { id: '42' }, body: { note: 'VLAN configured' }, user: { id: 1 } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.locals.auditAction, 'BANDWIDTH_TASK_APPLIED');
  assert(events.includes('COMMIT'));
});

test('listResellers selects ncdn_bw, pni_bw, and channel_user_count and routeConfig protects /tasks-engineer', () => {
  const profileSrc = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'reseller', 'profile.js'), 'utf8');
  assert.match(profileSrc, /ncdn_bw/);
  assert.match(profileSrc, /pni_bw/);
  assert.match(profileSrc, /channel_user_count/);

  const routeSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'routes', 'routeConfig.js'), 'utf8');
  assert.match(routeSrc, /path:\s*'\/tasks-engineer'.*permission:\s*'reseller\.tasks\.manage'.*legacy:\s*'p_tech_task'/);
});
