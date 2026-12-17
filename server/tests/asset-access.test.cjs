const test = require('node:test');
const assert = require('node:assert/strict');

// Keep this suite independent of any configured database.
const dbPath = require.resolve('../utilities/db');
const pool = {};
require.cache[dbPath] = { exports: pool, loaded: true };
const { getSidebarData } = require('../controllers/sidebarController');
const { trackPublicByToken } = require('../controllers/assetManagementController');

function response() {
  return {
    statusCode: 200,
    setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; },
  };
}

test('asset menus respect grants even for unguarded legacy database links', async () => {
  const links = ['/it-assets', '/asset-management', '/vendor-list'];
  for (const [permissions, allowed] of [
    [{ 'audit.system_logs.view': true, 'assets.view': '0' }, false],
    [{ 'assets.view': true }, true],
    [{ 'assets.manage': 1 }, true],
    [{ p_assets_view: '1' }, true],
  ]) {
    pool.query = async sql => ({
      rows: sql.includes('sidebar_menus') ? [
        { id: 25, link: '/it-products', category: 'Work & Assets', menu_name: 'IT Asset' },
        { id: 26, link: '/vendor-list', category: 'Work & Assets', menu_name: 'Vendor List' },
      ] : [],
    });
    const res = response();
    await getSidebarData({ user: { id: 12, permissions } }, res);
    const actual = Object.values(res.body.menuData).flat().map(item => item.link);
    assert.ok(!actual.includes('/it-products'));
    for (const link of links) assert.equal(actual.filter(x => x === link).length, allowed ? 1 : 0);
  }
});

test('public verification rejects short codes before querying and only returns label fields', async () => {
  const token = '00000000-0000-4000-8000-000000000000';
  const lookup = async value => {
    const res = response();
    await trackPublicByToken({ params: { token: value } }, res);
    return res;
  };
  let calls = 0;
  pool.query = async (sql, args) => {
    calls++;
    assert.deepEqual(args, [token]);
    assert.doesNotMatch(sql, /users|email|phone|price|movements/i);
    return { rows: [{ kind: 'desk', code: 'TEST', phone: 'private', id: 8 }] };
  };
  assert.equal((await lookup('TEST')).statusCode, 400);
  assert.equal(calls, 0);
  assert.deepEqual((await lookup(token)).body, { kind: 'desk', code: 'TEST' });
  pool.query = async () => ({ rows: [] });
  assert.equal((await lookup(token)).statusCode, 404);
});
