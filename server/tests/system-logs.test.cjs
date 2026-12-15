const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadWithMocks(relativePath, requireMock) {
  const fullPath = path.join(__dirname, '..', relativePath);
  const code = fs.readFileSync(fullPath, 'utf8');
  const mod = { exports: {} };
  vm.runInNewContext(
    code,
    {
      module: mod,
      exports: mod.exports,
      require: requireMock,
      process,
      console: { ...console, warn() {}, error() {} },
      __dirname: path.dirname(fullPath),
    },
    { filename: relativePath },
  );
  return mod.exports;
}

const registry = loadWithMocks('utilities/permissionRegistry.js', () => ({
  query() {
    throw new Error('No DB in registry unit load');
  },
}));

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

const buildController = () => {
  const queries = [];
  const loggedClientErrors = [];
  const pool = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (/FROM information_schema\.columns/i.test(sql) && params[0] === 'reseller_financial_audit_logs') {
        return {
          rows: [
            'id',
            'created_at',
            'reseller_id',
            'actor_user_id',
            'actor_user_name',
            'actor_role',
            'action_type',
            'field_name',
            'old_value',
            'new_value',
            'amount_delta',
            'note',
          ].map((column_name) => ({ column_name })),
        };
      }
      if (/FROM information_schema\.columns/i.test(sql) && params[0] === 'app_errors') {
        return {
          rows: ['id', 'created_at', 'source', 'message', 'stack', 'route_path', 'http_method', 'user_id', 'status', 'resolved_by_name', 'resolved_at', 'resolution_note'].map(
            (column_name) => ({ column_name }),
          ),
        };
      }
      if (/SELECT id, source, COALESCE\(route_path/i.test(sql)) {
        if (params[0] === 999) return { rows: [] };
        return { rows: [{ id: params[0], source: 'request', route_path: '/api/test', message: 'Boom' }] };
      }
      if (/UPDATE app_errors/i.test(sql)) {
        return { rowCount: 3 };
      }
      if (/COUNT\(\*\)::int AS total/i.test(sql)) {
        return {
          rows: [
            {
              total: 12,
              success_count: 10,
              failed_count: 2,
              avg_duration_ms: 42,
              failed_logins: 4,
              breakglass_count: 1,
              denied_401_403: 5,
              permission_changes: 2,
              increase_count: 8,
              decrease_count: 4,
              net_delta: '1500.00',
              open_count: 7,
              request_count: 9,
              uncaught_count: 1,
              rejection_count: 0,
              velocity_count: 1,
              frontend_count: 1,
            },
          ],
        };
      }
      if (/WHERE id = \$1/i.test(sql)) {
        if (params[0] === 999) return { rows: [] };
        return {
          rows: [
            {
              id: params[0],
              action_type: 'UPDATE_ROLE_PERMISSIONS',
              http_method: 'PUT',
              route_path: '/api/permissions/roles/3',
              request_body: { permissions: { p_system_logs: true } },
              query_params: {},
              response_body: { message: 'Updated' },
              response_status: 200,
              ip_address: '127.0.0.1',
              user_agent: 'node-test',
              duration_ms: 18,
              success: true,
            },
          ],
        };
      }
      return {
        rows: [{ id: 101, created_at: '2026-12-14T10:00:00Z', action_type: 'LOGIN_SUCCESS', success: true }],
      };
    },
  };

  const controller = loadWithMocks('controllers/systemLogController.js', (id) => {
    if (id === '../utilities/db') return pool;
    if (id === '../utilities/permissionRegistry') return registry;
    if (id === '../utilities/errorLogger') {
      return {
        logAppError(source, err, ctx) {
          loggedClientErrors.push({ source, message: err.message, ctx });
          return Promise.resolve();
        },
      };
    }
    throw new Error(`Unexpected require: ${id}`);
  });

  return { controller, queries, loggedClientErrors };
};

test('allows role_id user with audit.system_logs.view or p_system_logs and denies unprivileged user', async () => {
  const { controller } = buildController();

  for (const user of [
    { id: 2, role_id: 3, permissions: { 'audit.system_logs.view': true } },
    { id: 3, role_id: 4, permissions: { p_system_logs: true } },
    { id: 1, employee_id: 'SN-01', role_id: 1, permissions: {} },
  ]) {
    const res = makeRes();
    await controller.getSystemLogs({ user, query: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.audit.summary.total, 12);
    assert.equal(res.body.security.summary.failed_logins, 4);
  }

  const deniedRes = makeRes();
  await controller.getSystemLogs(
    { user: { id: 9, role_id: 5, permissions: { p_billing_logs: true } }, query: {} },
    deniedRes,
  );
  assert.equal(deniedRes.statusCode, 403);
});

test('supports independent per-source pagination, grouped errors, and invalid date rejection', async () => {
  const { controller, queries } = buildController();
  const res = makeRes();
  await controller.getSystemLogs(
    {
      user: { id: 2, role_id: 3, permissions: { p_system_logs: true } },
      query: {
        source: 'all',
        limit: '25',
        audit_page: '3',
        security_page: '2',
        financial_page: '2',
        errors_page: '1',
        error_grouped: 'true',
        user_id: 'john',
        http_method: 'post',
        success: 'false',
      },
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.pages.audit, 3);
  assert.equal(res.body.pages.security, 2);
  assert.equal(res.body.errors.grouped, true);

  const groupSelect = queries.find((q) => /FROM app_errors/i.test(q.sql) && /GROUP BY source/i.test(q.sql));
  assert.ok(groupSelect, 'expected GROUP BY query for grouped errors mode');

  const badDateRes = makeRes();
  await controller.getSystemLogs(
    {
      user: { id: 2, role_id: 3, permissions: { p_system_logs: true } },
      query: { from: '2026-12-15T10:00:00Z', to: '2026-12-10T10:00:00Z' },
    },
    badDateRes,
  );
  assert.equal(badDateRes.statusCode, 400);
});

test('updateErrorStatus resolves single or matching occurrences and reportClientError records frontend errors', async () => {
  const { controller, queries, loggedClientErrors } = buildController();
  const user = { id: 2, full_name: 'Admin User', role_id: 3, permissions: { 'audit.system_logs.view': true } };

  const updRes = makeRes();
  await controller.updateErrorStatus(
    { user, params: { id: '15' }, body: { status: 'resolved', resolution_note: 'Patched null check', resolve_similar: true } },
    updRes,
  );
  assert.equal(updRes.statusCode, 200);
  assert.equal(updRes.body.updated, 3);
  assert.equal(updRes.locals.auditAction, 'ERROR_RESOLVED');
  assert.ok(queries.some((q) => /UPDATE app_errors/i.test(q.sql) && /COALESCE\(message, ''\) = \$8/i.test(q.sql)));

  const clientRes = makeRes();
  await controller.reportClientError(
    { user: { id: 7 }, body: { message: 'TypeError: x is undefined', stack: 'at SystemLogs', route_path: '/view-pos' } },
    clientRes,
  );
  assert.equal(clientRes.statusCode, 201);
  assert.equal(loggedClientErrors[0].source, 'frontend');
  assert.equal(loggedClientErrors[0].ctx.userId, 7);
});

test('getSystemAnalytics and exportSystemLogsData return structured analytics and bounded rows', async () => {
  const { controller } = buildController();
  const user = { id: 2, role_id: 3, permissions: { p_system_logs: true } };

  const analyticsRes = makeRes();
  await controller.getSystemAnalytics({ user, query: { hours: '24' } }, analyticsRes);
  assert.equal(analyticsRes.statusCode, 200);
  assert.ok(Array.isArray(analyticsRes.body.top_failed_routes));
  assert.ok(Array.isArray(analyticsRes.body.top_suspicious_ips));

  const exportRes = makeRes();
  await controller.exportSystemLogsData({ user, query: { source: 'all', max_rows: '99999' } }, exportRes);
  assert.equal(exportRes.statusCode, 200);
  assert.equal(exportRes.body.max_rows, 5000);
  assert.ok(Array.isArray(exportRes.body.security));
});
