const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// Strict vm harness: only whitelisted requires are resolved.
const load = (file, mocks) => {
  const module = { exports: {} };
  const logs = [];
  const sink = (...args) => logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => {
      if (!Object.hasOwn(mocks, name)) throw new Error(`Unexpected dependency ${name}`);
      return mocks[name];
    },
    __dirname: path.dirname(path.join(__dirname, '..', file)),
    process: { env: {} },
    console: { log: sink, error: sink, warn: sink, info: sink },
    setInterval: () => ({ unref() {} }),
    Buffer,
  });
  return { exports: module.exports, logs };
};

const MARK = {
  pin: 'MARKPIN-7731',
  name: 'MARKNAME-Zephyr',
  card: 'MARKCARD-55AA',
};
const payload = `DATA UPDATE USERINFO PIN=${MARK.pin}\tName=${MARK.name}\tPri=0\tCard=${MARK.card}\tGrp=1`;

const makePool = (commandRows) => ({
  query: async (sql) => {
    if (/SELECT id, command_type, command_payload/.test(sql)) return { rows: commandRows };
    return { rows: [], rowCount: 1 };
  },
});

const response = () => ({
  code: 200, body: undefined,
  status(c) { this.code = c; return this; },
  send(b) { this.body = b; return this; },
  setHeader() {},
});

test('handleGetRequest sends the full command payload to the device unchanged', async () => {
  const { exports: ctl } = load('controllers/biometricPushController.js', {
    '../utilities/db': makePool([{ id: 101, command_type: 'SYNC_USER', command_payload: payload }]),
    '../utilities/attendanceCalculator': { recalculateDailyAttendance() {} },
  });
  const res = response();
  await ctl.handleGetRequest({ query: { SN: 'DEV-A' } }, res);
  assert.equal(res.body, `C:101:${payload}`, 'protocol response must be unchanged for a valid device');
});

test('handleGetRequest logs must not contain PIN, name or card markers', async () => {
  const { exports: ctl, logs } = load('controllers/biometricPushController.js', {
    '../utilities/db': makePool([{ id: 101, command_type: 'SYNC_USER', command_payload: payload }]),
    '../utilities/attendanceCalculator': { recalculateDailyAttendance() {} },
  });
  await ctl.handleGetRequest({ query: { SN: 'DEV-A' } }, response());
  const joined = logs.join('\n');
  for (const marker of Object.values(MARK)) {
    assert.equal(joined.includes(marker), false, `log leaked marker ${marker}`);
  }
  assert.ok(logs.some((l) => l.includes('101')), 'a log line for the command id must still exist');
});

test('handleGetRequest error path logs no payload markers', async () => {
  const failingPool = {
    query: async (sql) => {
      if (/SELECT id, command_type, command_payload/.test(sql)) {
        return { rows: [{ id: 102, command_type: 'SYNC_USER', command_payload: payload }] };
      }
      if (/UPDATE biometric_device_commands SET status = 'sent'/.test(sql)) throw new Error('db down');
      return { rows: [], rowCount: 1 };
    },
  };
  const { exports: ctl, logs } = load('controllers/biometricPushController.js', {
    '../utilities/db': failingPool,
    '../utilities/attendanceCalculator': { recalculateDailyAttendance() {} },
  });
  const res = response();
  await ctl.handleGetRequest({ query: { SN: 'DEV-A' } }, res);
  assert.equal(res.body, 'OK');
  const joined = logs.join('\n');
  for (const marker of Object.values(MARK)) assert.equal(joined.includes(marker), false);
});
