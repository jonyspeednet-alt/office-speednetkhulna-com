const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const loadController = (poolMock, recalcCalls) => {
  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'controllers', 'biometricPushController.js'), 'utf8'),
    {
      module,
      require: (name) => {
        if (name === '../utilities/db') return poolMock;
        if (name === '../utilities/attendanceCalculator') {
          return {
            recalculateDailyAttendance: async (userId, punchDate) => {
              recalcCalls.push({ userId, punchDate });
            },
          };
        }
        throw new Error(`Unexpected dependency ${name}`);
      },
      __dirname: path.dirname(path.join(__dirname, '..', 'controllers', 'biometricPushController.js')),
      process: { env: {} },
      console: { log() {}, error() {}, warn() {}, info() {} },
      Buffer,
    }
  );
  return module.exports;
};

const makeRes = () => ({
  code: 200,
  body: undefined,
  status(c) { this.code = c; return this; },
  send(b) { this.body = b; return this; },
});

test('Card punch is logged to attendance_logs but does not trigger attendance recalculation', async () => {
  const insertedModes = [];
  const recalcCalls = [];
  const poolMock = {
    query: async (sql, params) => {
      if (/SELECT track_attendance FROM biometric_devices/.test(sql)) {
        return { rows: [{ track_attendance: true }] };
      }
      if (/SELECT id, is_night_shift/.test(sql)) {
        return { rows: [{ id: 57, is_night_shift: false, office_start_time: '09:30:00', office_end_time: '19:30:00' }] };
      }
      if (/INSERT INTO attendance_logs/.test(sql)) {
        insertedModes.push(params[4]);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  };

  const ctl = loadController(poolMock, recalcCalls);
  const res = makeRes();
  await ctl.handleCData(
    {
      query: { SN: 'VGU6250700042', table: 'ATTLOG' },
      ip: '192.168.1.50',
      body: '159\t2026-11-30 19:50:00\t0\t4\t0\n',
    },
    res
  );

  assert.equal(res.code, 200);
  assert.deepEqual(insertedModes, ['Card']);
  assert.equal(recalcCalls.length, 0);
});

test('Face and Fingerprint punches trigger attendance recalculation', async () => {
  const insertedModes = [];
  const recalcCalls = [];
  const poolMock = {
    query: async (sql, params) => {
      if (/SELECT track_attendance FROM biometric_devices/.test(sql)) {
        return { rows: [{ track_attendance: true }] };
      }
      if (/SELECT id, is_night_shift/.test(sql)) {
        return { rows: [{ id: 57, is_night_shift: false, office_start_time: '09:30:00', office_end_time: '19:30:00' }] };
      }
      if (/INSERT INTO attendance_logs/.test(sql)) {
        insertedModes.push(params[4]);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  };

  const ctl = loadController(poolMock, recalcCalls);
  const res = makeRes();
  await ctl.handleCData(
    {
      query: { SN: 'VGU6250700042', table: 'ATTLOG' },
      ip: '192.168.1.50',
      body: '159\t2026-11-30 19:51:00\t0\t15\t0\n159\t2026-11-30 19:52:00\t0\t1\t0\n',
    },
    res
  );

  assert.equal(res.code, 200);
  assert.deepEqual(insertedModes, ['Face', 'Fingerprint']);
  assert.equal(recalcCalls.length, 1);
  assert.deepEqual(recalcCalls[0], { userId: 57, punchDate: '2026-11-30' });
});

test('attendanceCalculator filters both regular and night-shift queries to Face and Fingerprint', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'utilities', 'attendanceCalculator.js'), 'utf8');
  const matches = src.match(/l\.verify_mode IN \('Face', 'Fingerprint'\)/g) || [];
  assert.equal(matches.length, 2);
});
