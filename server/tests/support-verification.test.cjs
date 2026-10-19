const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeHarness({ existing = null } = {}) {
  let saved = existing;
  const revisions = [];
  const queries = [];
  const client = {
    async query(sql, values = []) {
      const params = Array.from(values);
      queries.push({ sql, values: params });
      if (sql === 'SELECT status FROM support_tickets WHERE id=$1 FOR UPDATE') {
        return { rows: [{ status: 'resolved' }], rowCount: 1 };
      }
      if (sql === 'SELECT * FROM support_verifications WHERE ticket_id=$1 FOR UPDATE') {
        return { rows: saved ? [saved] : [], rowCount: saved ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO support_verification_revisions')) {
        revisions.push({ values: params });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO support_verifications')) {
        saved = {
          id: 101,
          ticket_id: params[0],
          q1_technical: params[1],
          q2_media: params[2],
          q3_customercare: params[3],
          q4_payment: params[4],
          q5_service_satisfaction: params[5],
          q6_time_satisfaction: params[6],
          q7_technician_behavior: params[7],
          feedback_remarks: params[8],
          verified_by: params[9],
        };
        return { rows: [saved], rowCount: 1 };
      }
      if (sql.includes('UPDATE support_verifications SET')) {
        saved = {
          ...saved,
          q1_technical: params[1],
          q2_media: params[2],
          q3_customercare: params[3],
          q4_payment: params[4],
          q5_service_satisfaction: params[5],
          q6_time_satisfaction: params[6],
          q7_technician_behavior: params[7],
          feedback_remarks: params[8],
          verified_by: params[9],
        };
        return { rows: [saved], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const pool = { connect: async () => client };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'controllers', 'supportController.js'), 'utf8'), {
    module,
    exports: module.exports,
    console: { error() {} },
    require(name) {
      if (name.endsWith('/db')) return pool;
      if (name.endsWith('/apiResponse')) {
        return {
          success: (res, body) => res.json(body),
          fail: (res, message, status) => res.status(status).json({ message }),
          notFound: (res, message) => res.status(404).json({ message }),
          serverError: (res) => res.status(500).json({ message: 'Server error' }),
        };
      }
      if (name.endsWith('/technicianScope')) return { isFieldTechnician: () => false, blockFieldTechnician: () => false };
      if (name.endsWith('/mikrotikSupportService')) return { syncConfiguredDevices: async () => {} };
      if (name.endsWith('/branches')) return { normalizeOfficeName: (office) => office, ALLOWED_OFFICE_NAMES: new Set(['Corporate Office']) };
      if (name.endsWith('/supportOfficeScope')) return { resolveSupportOffice: () => null, appendSupportOfficeScope: () => {} };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const run = (body) => module.exports.saveVerificationCall({
    body,
    user: { id: 42 },
  }, res);
  return { run, res, queries, revisions, getSaved: () => saved };
}

const validAnswers = {
  q1_technical: true,
  q2_media: false,
  q3_customercare: true,
  q4_payment: true,
  q5_service_satisfaction: true,
  q6_time_satisfaction: false,
  q7_technician_behavior: true,
  feedback_remarks: 'Customer feedback',
};

test('first verification submission is saved once', async () => {
  const h = makeHarness();
  await h.run({ ticket_id: 7, ...validAnswers });
  assert.equal(h.res.statusCode, 200);
  assert.equal(h.getSaved().ticket_id, 7);
  assert.equal(h.getSaved().q2_media, false);
  assert.equal(h.queries.some(({ sql }) => sql === 'COMMIT'), true);
  assert.equal(h.revisions.length, 0);
});

test('resubmission without explicit correction is rejected without overwriting', async () => {
  const original = { id: 9, ticket_id: 7, q1_technical: false, created_at: '2026-10-18T10:00:00Z' };
  const h = makeHarness({ existing: original });
  await h.run({ ticket_id: 7, ...validAnswers });
  assert.equal(h.res.statusCode, 409);
  assert.equal(h.getSaved(), original);
  assert.equal(h.revisions.length, 0);
});

test('explicit correction archives the old verification before updating it', async () => {
  const original = {
    id: 9,
    ticket_id: 7,
    q1_technical: false,
    q2_media: true,
    q3_customercare: true,
    q4_payment: false,
    q5_service_satisfaction: false,
    q6_time_satisfaction: true,
    q7_technician_behavior: false,
    feedback_remarks: 'Original feedback',
    verified_by: 12,
    created_at: '2026-10-18T10:00:00Z',
  };
  const h = makeHarness({ existing: original });
  await h.run({ ticket_id: 7, is_correction: true, ...validAnswers });
  assert.equal(h.res.statusCode, 200);
  assert.equal(h.revisions.length, 1);
  assert.equal(h.revisions[0].values[0], 7);
  assert.equal(h.revisions[0].values[1], false);
  assert.equal(h.revisions[0].values[9], 12);
  assert.equal(h.getSaved().q1_technical, true);
  assert.equal(h.getSaved().feedback_remarks, 'Customer feedback');
  assert.ok(h.queries.findIndex(({ sql }) => sql.includes('INSERT INTO support_verification_revisions')) <
    h.queries.findIndex(({ sql }) => sql.includes('UPDATE support_verifications SET')));
  assert.equal(h.queries.some(({ sql }) => sql === 'COMMIT'), true);
});
