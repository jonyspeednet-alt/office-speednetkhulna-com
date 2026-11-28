// Executes the real employeeController.updateEmployee against a real PostgreSQL
// database. Requires ATTENDANCE_TEST_DATABASE_URL pointing at a DISPOSABLE database
// (the test drops and recreates its tables). Without it the suite is skipped
// explicitly; it never falls back to a model of the database.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const DB_URL = process.env.ATTENDANCE_TEST_DATABASE_URL || '';
const skip = DB_URL ? false : 'ATTENDANCE_TEST_DATABASE_URL not set (disposable test DB required)';

const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith('.')) return require(path.join(path.dirname(path.join(__dirname, '..', file)), name));
      return require(name);
    },
    __dirname: path.dirname(path.join(__dirname, '..', file)),
    process: { env: { NODE_ENV: 'test' } },
    console: { log() {}, error() {}, warn() {}, info() {} },
    setInterval: () => ({ unref() {} }),
    setTimeout, clearTimeout, Buffer, Date, JSON, Math, Promise, Number, String, Object, Array, Error, RegExp,
  });
  return module.exports;
};

const SCHEMA = `
  DROP TABLE IF EXISTS users; DROP TABLE IF EXISTS roles;
  CREATE TABLE roles (id SERIAL PRIMARY KEY, name TEXT);
  CREATE TABLE users (
    id SERIAL PRIMARY KEY, public_id TEXT, employee_id TEXT, full_name TEXT, father_name TEXT,
    designation TEXT, email TEXT, phone TEXT, emergency_phone TEXT, present_address TEXT,
    permanent_address TEXT, blood_group TEXT, nid_number TEXT, nid_pic TEXT, joining_date DATE,
    password TEXT, role TEXT, role_id INT, department TEXT, can_take_action BOOLEAN DEFAULT FALSE,
    profile_pic TEXT, status TEXT DEFAULT 'active', reporting_manager TEXT, leave_approver_id INT,
    final_leave_approver_id INT, work_location TEXT, employment_type TEXT, biometric_pin TEXT,
    office_start_time TEXT, office_end_time TEXT, grace_period_minutes INT, is_night_shift BOOLEAN DEFAULT FALSE,
    token_version INT DEFAULT 0, must_change_password BOOLEAN DEFAULT FALSE, updated_at TIMESTAMPTZ,
    updated_by INT, created_at TIMESTAMPTZ DEFAULT NOW()
  );`;

const OLD_PIN = '101';
const NEW_PIN = '202';
const INJECTED_PIN = '303'; // written by "another admin" between read and update

let adminPool, appPool;

const setup = async () => {
  const dbName = new URL(DB_URL).pathname.slice(1);
  if (!/test|tmp|scratch/i.test(dbName)) throw new Error(`refusing to run against database "${dbName}"`);
  await adminPool.query(SCHEMA);
  await adminPool.query(`INSERT INTO roles (id, name) VALUES (1, 'Admin'), (2, 'Staff')`);
};

const seedEmployee = async ({ pin = OLD_PIN, tokenVersion = 0 } = {}) => {
  const { rows } = await adminPool.query(
    `INSERT INTO users (employee_id, full_name, father_name, designation, email, phone, password, role, role_id,
       department, status, joining_date, work_location, employment_type, biometric_pin, token_version, office_start_time, office_end_time, grace_period_minutes, is_night_shift)
     VALUES ('SNKHL-PIN-' || floor(random()*1e9)::text, 'Pin Target', 'Father', 'Officer', 'target' || floor(random()*1e9)::text || '@example.test',
       '017' || floor(random()*1e8)::text, '$2b$04$abcdefghijklmnopqrstuuqrs9UY5S5LZ2i6kZ8mdNZ7vO2Uw3YtS', 'staff', 2,
       'IT', 'active', '2024-01-01', 'Khulna', 'Full-time', $1, $2, '09:30:00', '19:30:00', 15, FALSE)
     RETURNING id, employee_id, phone, email`,
    [pin, tokenVersion],
  );
  return rows[0];
};

const pinOf = async (id) => (await adminPool.query('SELECT biometric_pin FROM users WHERE id = $1', [id])).rows[0].biometric_pin;

// Build a controller bound to the real DB. `beforeUpdate` lets a test inject
// a concurrent write after the controller has read the current row.
const controllerFor = ({ beforeUpdate, failUpdate = false } = {}) => {
  const wrapped = {
    query: async (sql, params) => {
      if (/^\s*UPDATE users SET/i.test(sql)) {
        if (failUpdate) throw new Error('simulated database failure');
        if (beforeUpdate) { const hook = beforeUpdate; beforeUpdate = null; await hook(); }
      }
      return appPool.query(sql, params);
    },
  };
  return load('controllers/employeeController.js', {
    '../utilities/db': wrapped,
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory: async () => {}, ensureProfileHistoryTable: async () => {} },
    '../utilities/permissionRegistry': {
      resolvePermission: (user, perm) => Array.isArray(user?.perms) && user.perms.includes(perm),
      isTruthyPermission: () => false,
      getEffectivePermissions: async () => ({ permissions: {}, isSuperAdmin: false }),
    },
    '../utilities/publicEmployeeId': { ensurePublicEmployeeIds: async () => {} },
    '../utilities/attendanceCalculator': { recalculateDailyAttendance: async () => {} },
    '../middleware/auth': { evictAuthCache() {} },
  });
};

const run = async (controller, { targetId, actor, body }) => {
  const res = { code: 200, body: undefined, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await controller.updateEmployee({
    params: { id: String(targetId) },
    body,
    user: actor,
    headers: {},
    ip: '198.51.100.7',
    get: () => '',
  }, res);
  return res;
};

// Full profile body so validation passes; PIN fields are added per test.
const profileBody = (emp, extra = {}) => ({
  full_name: 'Pin Target', father_name: 'Father', designation: 'Officer', email: emp.email, phone: emp.phone,
  department: 'IT', role: 'staff', status: 'active', employee_id: emp.employee_id, work_location: 'Corporate Office',
  employment_type: 'Full-time', joining_date: '2024-01-01', ...extra,
});

const MANAGER = { id: 1, role: 'Admin', perms: ['users.manage', 'users.edit.any'] };
const SELF_STAFF = { id: 999, role: 'staff', perms: [] };

const withDb = (name, fn) => test(name, { skip }, async () => {
  if (!adminPool) {
    adminPool = new Pool({ connectionString: DB_URL, max: 4 });
    appPool = adminPool;
    await setup();
  }
  await fn();
});

withDb('case 1: existing PIN, PIN omitted -> PIN unchanged', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const res = await run(controllerFor(), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { full_name: 'Changed Name' }) });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(await pinOf(emp.id), OLD_PIN);
});

withDb('case 2: existing PIN, blank PIN -> PIN unchanged', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const res = await run(controllerFor(), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: '' }) });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(await pinOf(emp.id), OLD_PIN);
});

withDb('case 3: existing PIN, whitespace PIN -> PIN unchanged', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const res = await run(controllerFor(), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: '   \t' }) });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(await pinOf(emp.id), OLD_PIN);
});

withDb('case 4: authorised manager, new PIN -> new PIN saved', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const res = await run(controllerFor(), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: ` ${NEW_PIN} ` }) });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(await pinOf(emp.id), NEW_PIN);
});

withDb('case 5: PIN null, omitted or blank -> stays null', async () => {
  const emp = await seedEmployee({ pin: null });
  const r1 = await run(controllerFor(), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: '' }) });
  assert.equal(r1.code, 200, JSON.stringify(r1.body));
  assert.equal(await pinOf(emp.id), null);
  const r2 = await run(controllerFor(), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { full_name: 'Again' }) });
  assert.equal(r2.code, 200, JSON.stringify(r2.body));
  assert.equal(await pinOf(emp.id), null);
});

withDb('case 6: unauthorised caller cannot change another employee PIN', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const res = await run(controllerFor(), { targetId: emp.id, actor: SELF_STAFF, body: profileBody(emp, { biometric_pin: NEW_PIN }) });
  assert.ok(res.code === 403 || res.code === 401, `expected denial, got ${res.code}`);
  assert.equal(await pinOf(emp.id), OLD_PIN);
});

withDb('case 7: database update failure leaves the previous PIN intact', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const res = await run(controllerFor({ failUpdate: true }), { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: NEW_PIN }) });
  assert.equal(res.code, 500);
  assert.equal(await pinOf(emp.id), OLD_PIN);
  assert.equal(JSON.stringify(res.body).includes(NEW_PIN), false, 'PIN must not appear in error response');
});

withDb('case 8: stale PIN replacement is rejected with 409 when the PIN changed concurrently', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const controller = controllerFor({
    beforeUpdate: () => adminPool.query('UPDATE users SET biometric_pin = $2 WHERE id = $1', [emp.id, INJECTED_PIN]),
  });
  const res = await run(controller, { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: NEW_PIN }) });
  assert.equal(res.code, 409, JSON.stringify(res.body));
  assert.equal(await pinOf(emp.id), INJECTED_PIN, 'the other admin PIN must survive');
  assert.equal(JSON.stringify(res.body).includes(NEW_PIN), false);
});

withDb('case 9: blank-PIN profile update cannot overwrite a PIN set by another request', async () => {
  const emp = await seedEmployee({ pin: OLD_PIN });
  const controller = controllerFor({
    beforeUpdate: () => adminPool.query('UPDATE users SET biometric_pin = $2 WHERE id = $1', [emp.id, INJECTED_PIN]),
  });
  const res = await run(controller, { targetId: emp.id, actor: MANAGER, body: profileBody(emp, { biometric_pin: '', full_name: 'Concurrent Edit' }) });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(await pinOf(emp.id), INJECTED_PIN, 'stale blank update must not restore OLD_PIN');
});

test.after(async () => { if (adminPool) await adminPool.end(); });
