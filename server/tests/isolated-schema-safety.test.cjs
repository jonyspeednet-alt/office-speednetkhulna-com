const test = require('node:test');
const assert = require('node:assert/strict');
const { skipReason, createIsolatedSchema, parseTestUrl, ensureSafeDatabase } = require('./helpers/isolatedPg.cjs');

// Guard tests need no database: they must always run in CI.
const SECRET = 'SECRETPW-DO-NOT-LOG-77';

test('guard rejects a non-loopback host, and the error never echoes the credentials', () => {
  assert.throws(() => parseTestUrl(`postgres://tester:${SECRET}@10.20.30.40:5432/attendance_test`), (e) => {
    assert.match(e.message, /loopback/);
    assert.equal(e.message.includes(SECRET), false);
    return true;
  });
});

test('guard rejects production-like names even when "test" is present', () => {
  for (const name of ['office_db', 'attendance_prod_test', 'speednet_live_test', 'office_db_test']) {
    assert.throws(() => parseTestUrl(`postgres://u:p@127.0.0.1:5432/${name}`), /production-like|must match/, name);
  }
});

test('guard rejects a name that only contains "test" or "tmp" without the attendance_test pattern', () => {
  for (const name of ['my_test_db', 'tmp', 'scratch', 'public']) {
    assert.throws(() => parseTestUrl(`postgres://u:p@127.0.0.1:5432/${name}`), /must match/, name);
  }
});

test('guard accepts the approved loopback name with an optional suffix', () => {
  assert.equal(parseTestUrl('postgres://u:p@127.0.0.1:5432/attendance_test').dbName, 'attendance_test');
  assert.equal(parseTestUrl('postgres://u:p@127.0.0.1:5432/attendance_test_ci').dbName, 'attendance_test_ci');
  assert.equal(parseTestUrl('postgres://u:p@[::1]:5432/attendance_test').dbName, 'attendance_test');
});

test('server-side guard rejects wrong current_database() and remote peer in local mode', async () => {
  const wrongDbPool = { query: async () => ({ rows: [{ db: 'office_db', server_addr: '127.0.0.1', client_addr: '127.0.0.1' }] }) };
  await assert.rejects(ensureSafeDatabase(wrongDbPool, 'attendance_test', {}), /does not match/);

  const remotePeerPool = { query: async () => ({ rows: [{ db: 'attendance_test', server_addr: '172.17.0.2', client_addr: '172.17.0.1' }] }) };
  await assert.rejects(ensureSafeDatabase(remotePeerPool, 'attendance_test', {}), /remote or forwarded/);
});

test('server-side guard accepts Docker bridge peer only when GITHUB_ACTIONS=true', async () => {
  const ciPeerPool = { query: async () => ({ rows: [{ db: 'attendance_test', server_addr: '172.17.0.2', client_addr: '172.17.0.1' }] }) };
  await assert.doesNotReject(ensureSafeDatabase(ciPeerPool, 'attendance_test', { GITHUB_ACTIONS: 'true' }));
  await assert.rejects(ensureSafeDatabase(ciPeerPool, 'attendance_test', { GITHUB_ACTIONS: 'false' }), /remote or forwarded/);
});

const withDb = (name, fn) => test(name, { skip: skipReason() }, fn);

withDb('a test schema is created, used via search_path, and dropped on cleanup', async () => {
  const env = await createIsolatedSchema();
  assert.match(env.schema, /^attn_test_[0-9a-f]{12}$/);
  const { rows } = await env.pool.query('SELECT current_schema() AS s');
  assert.equal(rows[0].s, env.schema);
  await env.pool.query('CREATE TABLE probe (id INT)');
  await env.cleanup();
  const left = await env.adminPool.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [env.schema]).catch(() => ({ rows: [] }));
  assert.equal(left.rows.length, 0, 'schema must be dropped');
});

withDb('cleanup removes only its own schema; public and sibling schemas are untouched', async () => {
  const sentinel = await createIsolatedSchema();
  const other = await createIsolatedSchema();
  try {
    const publicBefore = await other.adminPool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    await sentinel.pool.query('CREATE TABLE own_sentinel (id INT)');
    await other.pool.query('CREATE TABLE keep_me (id INT)');
    await other.pool.query('INSERT INTO keep_me VALUES (7)');
    await sentinel.cleanup();
    const kept = await other.pool.query('SELECT id FROM keep_me');
    assert.deepEqual(kept.rows, [{ id: 7 }]);
    const publicAfter = await other.adminPool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    assert.deepEqual(publicAfter.rows, publicBefore.rows, 'public schema tables must remain untouched');
  } finally {
    await other.cleanup();
  }
});

withDb('parallel runs get distinct schemas and do not see each other', async () => {
  const a = await createIsolatedSchema();
  const b = await createIsolatedSchema();
  try {
    assert.notEqual(a.schema, b.schema);
    await a.pool.query('CREATE TABLE users (id INT)');
    await a.pool.query('INSERT INTO users VALUES (1)');
    await b.pool.query('CREATE TABLE users (id INT)');
    const rowsB = await b.pool.query('SELECT COUNT(*)::int AS n FROM users');
    assert.equal(rowsB.rows[0].n, 0);
  } finally {
    await a.cleanup();
    await b.cleanup();
  }
});

withDb('cleanup still drops the schema when the test body fails', async () => {
  const probe = await createIsolatedSchema();
  let schemaName = null;
  try {
    await assert.rejects(async () => {
      const env = await createIsolatedSchema();
      try {
        schemaName = env.schema;
        await env.pool.query('CREATE TABLE t (id INT)');
        throw new Error('simulated test failure');
      } finally {
        await env.cleanup();
      }
    }, /simulated test failure/);
    const { rows } = await probe.adminPool.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [schemaName]);
    assert.equal(rows.length, 0, 'failing test schema must be dropped');
  } finally {
    await probe.cleanup();
  }
});
