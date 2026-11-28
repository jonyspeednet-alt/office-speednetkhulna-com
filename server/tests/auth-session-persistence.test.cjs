const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const loadController = ({ query, compare = async () => true, sign, decode }) => {
  const module = { exports: {} };
  const file = path.join(__dirname, '..', 'controllers', 'authController.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    module,
    require: (name) => {
      const mocks = {
        '../utilities/db': { query },
        jsonwebtoken: { sign, decode },
        bcrypt: { compare },
        '../utilities/authSecret': { getAuthSecret: () => 'test-only-secret' }, '../utilities/sensitiveUserFields': require('../utilities/sensitiveUserFields'),
        '../utilities/permissionRegistry': {
          isMasterAdminUser: () => false,
          getEffectivePermissions: async () => ({ permissions: {}, isSuperAdmin: false }),
        },
        '../middleware/auth': { evictAuthCache() {} },
      };
      if (!Object.hasOwn(mocks, name)) throw new Error('Unexpected dependency ' + name);
      return mocks[name];
    },
    console: { log() {}, error() {}, warn() {} },
    process: { env: { NODE_ENV: 'production' } },
    __dirname: path.dirname(file),
  });
  return module.exports;
};

const response = () => ({
  code: 200,
  locals: {},
  status(status) { this.code = status; return this; },
  cookie(name, value, options) { this.cookieData = { name, value, options }; return this; },
  json(body) { this.body = body; return this; },
});

const user = {
  id: 42,
  role: 'Staff',
  employee_id: 'SN-42',
  full_name: 'Test Staff',
  password: '$2b$10$existing-hash',
  token_version: 3,
  status: 'active',
};

const loginRequest = (keepSignedIn) => ({
  body: { identifier: '01700000000', password: 'correct-password', keepSignedIn },
  headers: {},
});

test('web login defaults to a browser-session cookie and a 12-hour token', async () => {
  let signedPayload;
  let signOptions;
  const controller = loadController({
    query: async () => ({ rows: [user] }),
    sign: (payload, secret, options) => {
      signedPayload = payload;
      signOptions = options;
      return 'session-token';
    },
    decode() { return null; },
  });
  const res = response();

  await controller.login(loginRequest(false), res);

  assert.equal(res.code, 200);
  assert.equal(signedPayload.keep_signed_in, false);
  assert.equal(signOptions.expiresIn, 12 * 60 * 60);
  assert.equal(Object.hasOwn(res.cookieData.options, 'maxAge'), false);
  assert.equal(res.body.expiresAt, signedPayload.session_start + 12 * 60 * 60 * 1000);
});

test('web login creates a seven-day persistent cookie only when explicitly requested', async () => {
  let signedPayload;
  let signOptions;
  const controller = loadController({
    query: async () => ({ rows: [user] }),
    sign: (payload, secret, options) => {
      signedPayload = payload;
      signOptions = options;
      return 'persistent-token';
    },
    decode() { return null; },
  });
  const res = response();

  await controller.login(loginRequest(true), res);

  assert.equal(res.code, 200);
  assert.equal(signedPayload.keep_signed_in, true);
  assert.equal(signOptions.expiresIn, 7 * 24 * 60 * 60);
  assert.equal(res.cookieData.options.maxAge, 7 * 24 * 60 * 60 * 1000);
});

test('refresh preserves session-only choice and does not turn it into a persistent cookie', async () => {
  let signedPayload;
  let signOptions;
  const sessionStart = Date.now() - 60 * 60 * 1000;
  const controller = loadController({
    query: async () => ({ rows: [{ token_version: 3, status: 'active' }] }),
    sign: (payload, secret, options) => {
      signedPayload = payload;
      signOptions = options;
      return 'refreshed-session-token';
    },
    decode: (token) => {
      assert.equal(token, 'old-session-token');
      return { session_start: sessionStart, keep_signed_in: false };
    },
  });
  const req = {
    user: { id: 42, role: 'Staff', employee_id: 'SN-42', full_name: 'Test Staff', token_version: 3 },
    // An empty Bearer header must fall back to the cookie, just like auth middleware.
    headers: { authorization: 'Bearer ' },
    cookies: { token: 'old-session-token' },
  };
  const res = response();

  await controller.refreshToken(req, res);

  assert.equal(res.code, 200);
  assert.equal(signedPayload.keep_signed_in, false);
  assert.equal(signOptions.expiresIn, 12 * 60 * 60);
  assert.equal(Object.hasOwn(res.cookieData.options, 'maxAge'), false);
  assert.ok(res.body.expiresAt > Date.now());
});
