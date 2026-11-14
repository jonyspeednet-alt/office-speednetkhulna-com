const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const loadController = ({ query, compare, hash, evictAuthCache }) => {
  const module = { exports: {} };
  const file = path.join(__dirname, '..', 'controllers', 'authController.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    module,
    require: (name) => {
      const mocks = {
        '../utilities/db': { query },
        jsonwebtoken: {},
        bcrypt: { compare, hash },
        '../utilities/authSecret': { getAuthSecret: () => 'test-only-secret' },
        '../utilities/permissionRegistry': {
          isMasterAdminUser: () => false,
          getEffectivePermissions: async () => ({ permissions: {}, isSuperAdmin: false }),
        },
        '../middleware/auth': { evictAuthCache },
      };
      if (!Object.hasOwn(mocks, name)) throw new Error('Unexpected dependency ' + name);
      return mocks[name];
    },
    console: { log() {}, error() {}, warn() {} },
    process: { env: {} },
    __dirname: path.dirname(file),
  });
  return module.exports;
};

const response = () => ({
  code: 200,
  locals: {},
  status(status) { this.code = status; return this; },
  json(body) { this.body = body; return this; },
});

const request = () => ({
  user: { id: 42 },
  body: { current_password: 'wrong-current', new_password: 'new-password-123' },
});

test('changePassword rejects an incorrect current password without updating the database', async () => {
  const calls = [];
  const controller = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [{ password: '$2b$10$existing-hash' }] };
    },
    compare: async () => false,
    hash: async () => assert.fail('new password must not be hashed'),
    evictAuthCache: () => assert.fail('auth cache must not be evicted'),
  });

  const res = response();
  await controller.changePassword(request(), res);

  assert.equal(res.code, 401);
  assert.equal(res.body.message, 'বর্তমান পাসওয়ার্ড সঠিক নয়');
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /^SELECT password FROM users/);
});

test('changePassword hashes and saves the new password only after current password verification', async () => {
  const calls = [];
  let evictedUserId = null;
  const controller = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT')) return { rows: [{ password: '$2b$10$existing-hash' }] };
      return { rowCount: 1, rows: [] };
    },
    compare: async (input, storedHash) => input === 'correct-current' && storedHash === '$2b$10$existing-hash',
    hash: async (input, rounds) => {
      assert.equal(input, 'new-password-123');
      assert.equal(rounds, 10);
      return '$2b$10$new-hash';
    },
    evictAuthCache: (id) => { evictedUserId = id; },
  });

  const res = response();
  const req = request();
  req.body.current_password = 'correct-current';
  await controller.changePassword(req, res);

  assert.equal(res.code, 200);
  assert.equal(res.body.message, 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে');
  assert.equal(calls.length, 2);
  assert.match(calls[1].sql, /UPDATE users SET password = \$1/);
  assert.equal(calls[1].params[0], '$2b$10$new-hash');
  assert.equal(calls[1].params[1], 42);
  assert.equal(evictedUserId, 42);
});


test('changePassword opts out of the global 401 logout redirect for a wrong current password', async () => {
  const file = path.resolve(__dirname, '..', '..', 'client', 'src', 'services', 'authService.js');
  const source = fs.readFileSync(file, 'utf8')
    .replace(/^import apiClient from ["']..\/config\/axiosConfig["'];\s*/m, '')
    .replace(/\bexport\s+const\s+/g, 'const ')
    .concat('\nmodule.exports = { changePassword };');

  const calls = [];
  const apiClient = {
    post: async (...args) => {
      calls.push(args);
      return { data: { message: 'ok' } };
    },
  };
  const authModule = { exports: {} };
  vm.runInNewContext(source, { module: authModule, apiClient, console, window: undefined });

  await authModule.exports.changePassword('wrong-current', 'new-password-123');

  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/auth/change-password');
  assert.equal(calls[0][1].current_password, 'wrong-current');
  assert.equal(calls[0][1].new_password, 'new-password-123');
  assert.equal(calls[0][2]._skipAuthRedirect, true);
});
