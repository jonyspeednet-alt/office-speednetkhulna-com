const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const loadAuth = (env = {}, registeredSns = ['DEV-01']) => {
  const module = { exports: {} };
  const pendingCalls = [];
  const poolMock = {
    query: async (_sql, params) => {
      const sn = params?.[0];
      return { rows: registeredSns.includes(sn) ? [{ id: 1 }] : [] };
    },
  };
  const pendingStoreMock = {
    recordPendingDevice: async (payload) => {
      pendingCalls.push(payload);
      return true;
    },
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'middleware', 'biometricAuth.js'), 'utf8'),
    {
      module,
      require: (name) => {
        if (name === 'crypto') return crypto;
        if (name === '../utilities/db') return poolMock;
        if (name === '../utilities/biometricPendingStore') return pendingStoreMock;
        throw new Error(`Unexpected dependency ${name}`);
      },
      process: { env },
      console: { error() {}, warn() {}, log() {} },
    }
  );
  return { ...module.exports, pendingCalls };
};

const makeRes = () => ({
  code: 200,
  body: undefined,
  status(c) { this.code = c; return this; },
  send(b) { this.body = b; return this; },
});

test('rejects missing or invalid device serial number', async () => {
  const { requireBiometricDevice, pendingCalls } = loadAuth({ NODE_ENV: 'production', BIOMETRIC_PUSH_ALLOWED_IPS: '10.0.0.5' });
  const res1 = makeRes();
  await requireBiometricDevice({ query: {}, ip: '10.0.0.5', headers: {} }, res1, () => {});
  assert.equal(res1.code, 400);

  const res2 = makeRes();
  await requireBiometricDevice({ query: { SN: '../etc' }, ip: '10.0.0.5', headers: {} }, res2, () => {});
  assert.equal(res2.code, 400);
  assert.equal(pendingCalls.length, 0);
});

test('fails closed in production when BIOMETRIC_AUTO_REGISTER=true without IP allowlist or secret', async () => {
  const { requireBiometricDevice, pendingCalls } = loadAuth({
    NODE_ENV: 'production',
    BIOMETRIC_AUTO_REGISTER: 'true',
  });
  const res = makeRes();
  let called = false;
  await requireBiometricDevice({ query: { SN: 'DEV-01' }, ip: '10.0.0.99', headers: {} }, res, () => { called = true; });
  assert.equal(called, false);
  assert.equal(res.code, 503);
  assert.equal(pendingCalls.length, 0);
});

test('records pending SN and returns 403 when neither IP allowlist nor secret is configured', async () => {
  const { requireBiometricDevice, pendingCalls } = loadAuth({ NODE_ENV: 'production' });
  const res = makeRes();
  let called = false;
  await requireBiometricDevice({ query: { SN: 'UNREGISTERED-SN' }, ip: '10.0.0.99', headers: {} }, res, () => { called = true; });
  assert.equal(called, false);
  assert.equal(res.code, 403);
  assert.equal(pendingCalls.length, 1);
});

test('enforces IP allowlist, records pending SN on allowed IP, and permits registered SN', async () => {
  const { requireBiometricDevice, pendingCalls } = loadAuth(
    { NODE_ENV: 'production', BIOMETRIC_PUSH_ALLOWED_IPS: '10.0.0.20' },
    ['DEV-01']
  );

  // Disallowed IP must NOT be queued as pending
  const resBadIp = makeRes();
  await requireBiometricDevice({ query: { SN: 'DEV-01' }, ip: '10.0.0.99', headers: {} }, resBadIp, () => {});
  assert.equal(resBadIp.code, 403);
  assert.equal(pendingCalls.length, 0);

  // Unregistered SN from allowed IP is still blocked with 403, and queued for admin approval
  const resBadSn = makeRes();
  await requireBiometricDevice(
    { query: { SN: 'FAKE-SN', model: 'SenseFace 3A' }, ip: '10.0.0.20', path: '/iclock/cdata', headers: {} },
    resBadSn,
    () => {}
  );
  assert.equal(resBadSn.code, 403);
  assert.equal(pendingCalls.length, 1);
  assert.deepEqual({ ...pendingCalls[0] }, {
    sn: 'FAKE-SN',
    ip: '10.0.0.20',
    model: 'SenseFace 3A',
    endpoint: '/iclock/cdata',
  });

  // Valid IP + registered SN
  const resOk = makeRes();
  let nextCalled = false;
  const req = { query: { SN: 'DEV-01' }, ip: '::ffff:10.0.0.20', headers: {} };
  await requireBiometricDevice(req, resOk, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(req.biometricDeviceSn, 'DEV-01');
});

test('enforces shared secret when BIOMETRIC_PUSH_SECRET is configured', async () => {
  const { requireBiometricDevice, pendingCalls } = loadAuth(
    { NODE_ENV: 'production', BIOMETRIC_PUSH_SECRET: 'super-secret-key' },
    ['DEV-01']
  );

  const resNoSecret = makeRes();
  await requireBiometricDevice({ query: { SN: 'DEV-01' }, ip: '10.0.0.99', headers: {} }, resNoSecret, () => {});
  assert.equal(resNoSecret.code, 401);
  assert.equal(pendingCalls.length, 0);

  const resGoodSecret = makeRes();
  let nextCalled = false;
  await requireBiometricDevice(
    { query: { SN: 'DEV-01' }, ip: '10.0.0.99', headers: { 'x-biometric-secret': 'super-secret-key' } },
    resGoodSecret,
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
});
