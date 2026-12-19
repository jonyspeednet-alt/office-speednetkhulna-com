const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { normalizeNoticeInput } = require('../utilities/noticeValidation');

const loadNoticeController = (queryImpl) => {
  const controllerPath = path.join(__dirname, '..', 'controllers', 'noticeController.js');
  const source = fs.readFileSync(controllerPath, 'utf8');
  const capturedQueries = [];

  const mockPool = {
    query: async (sql, params) => {
      capturedQueries.push({ sql, params });
      return queryImpl(sql, params, capturedQueries.length - 1);
    },
  };

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console: { error: () => {}, log: () => {}, warn: () => {} },
    require: (id) => {
      if (id === '../utilities/db') return mockPool;
      if (id === '../utilities/noticeValidation') return { normalizeNoticeInput };
      if (id === '../utilities/noticeInit') return { initOfficeNoticeSchema: async () => {} };
      throw new Error(`Unexpected require: ${id}`);
    },
  };

  vm.runInNewContext(source, sandbox, { filename: controllerPath });
  return { controller: sandbox.module.exports, capturedQueries };
};

const makeRes = () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    locals: {},
    setHeader(key, val) {
      this.headers[key] = val;
    },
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

test('normalizeNoticeInput normalizes show_popup boolean variants', () => {
  const base = { title: 'System Update', content: 'Maintenance tonight at 10 PM.' };
  assert.equal(normalizeNoticeInput(base).show_popup, false);
  assert.equal(normalizeNoticeInput({ ...base, show_popup: true }).show_popup, true);
  assert.equal(normalizeNoticeInput({ ...base, show_popup: 'true' }).show_popup, true);
  assert.equal(normalizeNoticeInput({ ...base, show_popup: 1 }).show_popup, true);
  assert.equal(normalizeNoticeInput({ ...base, show_popup: 'false' }).show_popup, false);
  assert.equal(normalizeNoticeInput({ ...base, show_popup: 0 }).show_popup, false);
});

test('getActiveNotices uses Asia/Dhaka date, joins office_notice_reads, and returns show_popup/is_acknowledged', async () => {
  const { controller, capturedQueries } = loadNoticeController(() => ({
    rows: [
      {
        id: 12,
        title: 'Pinned Office Notice',
        content: 'Please check attendance rules.',
        is_pinned: true,
        show_popup: true,
        is_acknowledged: false,
        acknowledged_at: null,
      },
    ],
  }));

  const req = { user: { id: 42, role_id: 2, department: 'HR', role: 'staff' } };
  const res = makeRes();
  await controller.getActiveNotices(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.notices.length, 1);
  assert.equal(res.body.notices[0].show_popup, true);
  assert.equal(res.body.notices[0].is_acknowledged, false);
  assert.equal(capturedQueries.length, 1);
  assert.match(capturedQueries[0].sql, /Asia\/Dhaka/);
  assert.match(capturedQueries[0].sql, /office_notice_reads/);
  assert.equal(capturedQueries[0].params[4], 42);
});

test('acknowledgeNotice rejects invalid id and unauthorized user', async () => {
  const { controller, capturedQueries } = loadNoticeController(() => ({ rows: [] }));

  const resBadId = makeRes();
  await controller.acknowledgeNotice({ params: { id: 'abc' }, user: { id: 7 } }, resBadId);
  assert.equal(resBadId.statusCode, 400);
  assert.equal(capturedQueries.length, 0);

  const resNoUser = makeRes();
  await controller.acknowledgeNotice({ params: { id: '5' }, user: {} }, resNoUser);
  assert.equal(resNoUser.statusCode, 401);
  assert.equal(capturedQueries.length, 0);
});

test('acknowledgeNotice returns 404 when notice is not visible to user', async () => {
  const { controller, capturedQueries } = loadNoticeController(() => ({ rows: [] }));
  const res = makeRes();
  await controller.acknowledgeNotice(
    { params: { id: '99' }, user: { id: 7, role_id: 3, department: 'Sales', role: 'staff' } },
    res,
  );
  assert.equal(res.statusCode, 404);
  assert.equal(capturedQueries.length, 1);
  assert.match(capturedQueries[0].sql, /Asia\/Dhaka/);
});

test('acknowledgeNotice upserts read record for visible notice', async () => {
  const { controller, capturedQueries } = loadNoticeController((sql) => {
    if (/SELECT n\.id/i.test(sql)) return { rows: [{ id: 15 }] };
    return { rows: [] };
  });
  const res = makeRes();
  await controller.acknowledgeNotice(
    { params: { id: '15' }, user: { id: 42, role_id: 2, department: 'NOC', role: 'staff' } },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.acknowledged, true);
  assert.equal(res.body.noticeId, 15);
  assert.equal(capturedQueries.length, 2);
  assert.match(capturedQueries[1].sql, /INSERT INTO public\.office_notice_reads/);
  assert.deepEqual([...capturedQueries[1].params], [15, 42]);
});

test('getManagedNotices returns show_popup and read_count', async () => {
  const { controller, capturedQueries } = loadNoticeController(() => ({
    rows: [{ id: 1, title: 'Policy', show_popup: true, read_count: 18 }],
  }));
  const res = makeRes();
  await controller.getManagedNotices({ user: { id: 1 } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.notices[0].show_popup, true);
  assert.equal(res.body.notices[0].read_count, 18);
  assert.match(capturedQueries[0].sql, /read_count/);
  assert.match(capturedQueries[0].sql, /n\.show_popup/);
});
