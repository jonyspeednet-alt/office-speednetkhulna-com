const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const loadController = (poolQuery) => {
  const module = { exports: {} };
  const filePath = path.join(__dirname, '..', 'controllers', 'systemLogController.js');
  vm.runInNewContext(fs.readFileSync(filePath, 'utf8'), {
    module,
    exports: module.exports,
    require: (name) => {
      if (name === '../utilities/db') return { query: poolQuery };
      if (name === '../utilities/permissionRegistry') {
        return { resolvePermission: (user) => Boolean(user?.allow) };
      }
      if (name === '../utilities/errorLogger') {
        return { logAppError: async () => {} };
      }
      if (name === '../utilities/presenceStore') {
        return {
          getActiveSessionsSnapshot: async () => ({ sessions: [], summary: {} }),
          revokeSession: async () => ({ found: false }),
          revokeAllUserSessions: async () => ({ revokedCount: 0 }),
        };
      }
      if (name === '../middleware/auth') {
        return { evictAuthCache: () => {} };
      }
      throw new Error(`Unexpected require: ${name}`);
    },
    console: { warn() {}, error() {}, log() {} },
    process,
  });
  return module.exports;
};

const makeRes = () => ({
  statusCode: 200,
  body: null,
  locals: {},
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const REAL_FIN_COLS = [
  'id',
  'created_at',
  'reseller_id',
  'actor_user_id',
  'actor_user_name',
  'actor_role',
  'action_type',
  'reference_table',
  'reference_id',
  'amount_before',
  'amount_after',
  'amount_delta',
  'due_before',
  'due_after',
  'due_delta',
  'field_changes',
  'note',
];

const APP_ERR_COLS = [
  'id',
  'created_at',
  'source',
  'message',
  'stack',
  'route_path',
  'http_method',
  'user_id',
  'status',
  'resolved_by',
  'resolved_by_name',
  'resolved_at',
  'resolution_note',
];

test('getSystemLogs searches financial logs without referencing missing field_name column and preserves summaries across tabs', async () => {
  const queries = [];
  const controller = loadController(async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes('information_schema.columns') && params[0] === 'reseller_financial_audit_logs') {
      return { rows: REAL_FIN_COLS.map((column_name) => ({ column_name })) };
    }
    if (sql.includes('information_schema.columns') && params[0] === 'app_errors') {
      return { rows: APP_ERR_COLS.map((column_name) => ({ column_name })) };
    }
    if (sql.includes('FROM audit_logs') && sql.includes('COUNT(*)')) {
      return { rows: [{ total: 12, success_count: 10, failed_count: 2, avg_duration_ms: 45, failed_logins: 1, breakglass_count: 0, denied_401_403: 1, permission_changes: 1 }] };
    }
    if (sql.includes('FROM reseller_financial_audit_logs') && sql.includes('COUNT(*)')) {
      assert.equal(/l\.field_name/i.test(sql), false, 'financial query must not reference missing l.field_name');
      return { rows: [{ total: 3, increase_count: 2, decrease_count: 1, net_delta: '500.00' }] };
    }
    if (sql.includes('FROM app_errors') && sql.includes('COUNT(*)')) {
      return { rows: [{ total: 4, open_count: 2, request_count: 3, uncaught_count: 0, rejection_count: 0, velocity_count: 0, frontend_count: 1 }] };
    }
    if (sql.includes('FROM audit_logs')) {
      return { rows: [{ id: 101, action_type: 'LOGIN_SUCCESS' }] };
    }
    return { rows: [] };
  });

  const res = makeRes();
  await controller.getSystemLogs(
    { user: { allow: true }, query: { source: 'audit', search: 'payment' } },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.audit.rows.length, 1);
  assert.equal(res.body.financial.summary.total, 3);
  assert.equal(res.body.errors.summary.total, 4);
  assert.equal(res.body.security.summary.total, 12);
});

test('exportSystemLogsData returns financial rows using real columns when field_name does not exist', async () => {
  const controller = loadController(async (sql, params) => {
    if (sql.includes('information_schema.columns') && params[0] === 'reseller_financial_audit_logs') {
      return { rows: REAL_FIN_COLS.map((column_name) => ({ column_name })) };
    }
    if (sql.includes('FROM reseller_financial_audit_logs')) {
      assert.equal(/COALESCE\(l\.field_name/i.test(sql), false);
      assert.equal(/l\.amount_before/i.test(sql), true);
      assert.equal(/l\.field_changes/i.test(sql), true);
      return {
        rows: [
          {
            id: 7,
            reseller_id: 22,
            reseller_name: 'Fast Net',
            amount_before: '1000.00',
            amount_after: '1500.00',
            amount_delta: '500.00',
          },
        ],
      };
    }
    return { rows: [] };
  });

  const res = makeRes();
  await controller.exportSystemLogsData(
    { user: { allow: true }, query: { source: 'financial', search: 'Fast Net' } },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.financial.length, 1);
  assert.equal(res.body.financial[0].amount_after, '1500.00');
});

test('getSystemLogs rejects access without audit.system_logs.view permission', async () => {
  const controller = loadController(async () => ({ rows: [] }));
  const res = makeRes();
  await controller.getSystemLogs({ user: { allow: false }, query: {} }, res);
  assert.equal(res.statusCode, 403);
});
