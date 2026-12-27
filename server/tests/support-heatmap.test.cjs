const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { success, fail, serverError } = require('../utilities/apiResponse');

function loadController(pool) {
  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'controllers', 'supportAnalyticsController.js'), 'utf8'),
    {
      module,
      exports: module.exports,
      require(name) {
        if (name.endsWith('/db')) return pool;
        if (name.endsWith('/apiResponse')) return { success, fail, serverError };
        if (name.endsWith('/technicianScope')) return { isFieldTechnician: () => false };
        if (name.endsWith('/supportOfficeScope')) {
          return {
            resolveSupportOffice: () => ({ isHeadOffice: true, office: 'Corporate Office' }),
            appendSupportOfficeScope: () => {},
          };
        }
        if (name.endsWith('/branches')) return { normalizeOfficeName: (name) => name, BRANCHES: [] };
        if (name.endsWith('/supportAssigneeSql')) {
          return { assignedToUserSql: () => '', parseTechnicianIds: () => [] };
        }
        if (name.endsWith('/supportAnalyticsUtils')) {
          return {
            getDhakaMonth: () => '2026-04',
            getDhakaToday: () => '2026-04-12',
            validMonth: (month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month),
            buildHeatmapMatrix: ({ month }) => ({ month, rows: [], categories: [], summary: {} }),
            buildRepeatSupportReport: () => ({}),
          };
        }
        if (name.endsWith('/supportExcelBuilder')) {
          return {
            buildTicketsWorkbook: async () => {},
            buildRegisterWorkbook: async () => {},
            buildHeatmapWorkbook: async () => ({ xlsx: { write: async () => {} } }),
            buildRepeatSupportWorkbook: async () => {},
            buildVerificationAnalyticsWorkbook: async () => {},
          };
        }
        if (name.endsWith('/supportReportController')) return { buildReportQuery: () => ({}) };
        throw new Error(`Unexpected dependency ${name}`);
      },
    },
  );
  return module.exports;
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end() {},
  };
}

test('technician heatmap filters a selected Dhaka-local day and returns its period metadata', async () => {
  const calls = [];
  const controller = loadController({
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });
  const res = response();

  await controller.getTechnicianHeatmap({ query: { day: '2026-04-12' }, user: {} }, res);

  const ticketQuery = calls.find(({ sql }) => sql.includes('FROM support_tickets t'));
  assert.match(ticketQuery.sql, /t\.created_at >= \(\$2::date::timestamp AT TIME ZONE 'Asia\/Dhaka'\)/);
  assert.match(ticketQuery.sql, /t\.created_at < \(\(\$2::date \+ INTERVAL '1 day'\)::timestamp AT TIME ZONE 'Asia\/Dhaka'\)/);
  assert.deepEqual(Array.from(ticketQuery.params), ['2026-04', '2026-04-12']);
  assert.equal(res.body.data.periodType, 'day');
  assert.equal(res.body.data.periodLabel, '2026-04-12');
});

test('technician heatmap rejects invalid days without querying', async () => {
  let queryCount = 0;
  const controller = loadController({
    async query() { queryCount += 1; return { rows: [] }; },
  });
  const res = response();

  await controller.getTechnicianHeatmap({ query: { day: '2026-04-31' }, user: {} }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /valid day/);
  assert.equal(queryCount, 0);
});

test('technician heatmap uses inclusive Asia/Dhaka date range bounds', async () => {
  const calls = [];
  const controller = loadController({
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });
  const res = response();

  await controller.getTechnicianHeatmap({
    query: { fromDate: '2026-04-05', toDate: '2026-04-12' },
    user: {},
  }, res);

  const ticketQuery = calls.find(({ sql }) => sql.includes('FROM support_tickets t'));
  assert.match(ticketQuery.sql, /t\.created_at >= \(\$1::date::timestamp AT TIME ZONE 'Asia\/Dhaka'\)/);
  assert.match(ticketQuery.sql, /t\.created_at < \(\(\$2::date \+ INTERVAL '1 day'\)::timestamp AT TIME ZONE 'Asia\/Dhaka'\)/);
  assert.deepEqual(Array.from(ticketQuery.params), ['2026-04-05', '2026-04-12']);
  assert.equal(res.body.data.periodType, 'range');
  assert.equal(res.body.data.fromDate, '2026-04-05');
  assert.equal(res.body.data.toDate, '2026-04-12');
});

test('technician heatmap rejects missing, invalid, and reversed ranges', async () => {
  let queryCount = 0;
  const controller = loadController({
    async query() { queryCount += 1; return { rows: [] }; },
  });

  for (const query of [
    { fromDate: '2026-04-01' },
    { fromDate: '2026-02-30', toDate: '2026-03-01' },
    { fromDate: '2026-04-12', toDate: '2026-04-11' },
  ]) {
    const res = response();
    await controller.getTechnicianHeatmap({ query, user: {} }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(queryCount, 0);
});

test('heatmap Excel export filename includes the selected date range', async () => {
  const controller = loadController({
    async query() { return { rows: [] }; },
  });
  const res = response();

  await controller.exportTechnicianHeatmap({
    query: { fromDate: '2026-04-05', toDate: '2026-04-12' },
    user: {},
  }, res);

  assert.match(res.headers['Content-Disposition'], /technician-heatmap-2026-04-05-to-2026-04-12-2026-04-12\.xlsx/);
});
