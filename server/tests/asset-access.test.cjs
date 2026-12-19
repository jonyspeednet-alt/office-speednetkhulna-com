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

test('sidebar consolidates legacy reseller/billing DB rows into unified role-aware hubs', async () => {
  const legacyDbMenus = [
    { id: 1, link: '/reseller-list', category: 'Reseller Management', menu_name: 'Reseller List', permission_column: 'p_reseller_list', sort_order: 50 },
    { id: 2, link: '/reseller-status-noc', category: 'Reseller Management', menu_name: 'Reseller Status NOC', permission_column: 'p_noc_view', sort_order: 51 },
    { id: 3, link: '/add-reseller', category: 'Reseller Management', menu_name: 'Add Reseller', permission_column: 'p_add_reseller', sort_order: 52 },
    { id: 4, link: '/requests-admin', category: 'Reseller Management', menu_name: 'Requests Admin', permission_column: 'p_requests_admin', sort_order: 53 },
    { id: 5, link: '/tasks-engineer', category: 'Reseller Management', menu_name: 'Tasks Engineer', permission_column: 'p_tech_task', sort_order: 54 },
    { id: 6, link: '/bandwidth-report', category: 'Reseller Management', menu_name: 'Bandwidth Report', permission_column: 'p_bandwidth_report', sort_order: 55 },
    { id: 7, link: '/request-bw', category: 'Reseller Management', menu_name: 'Request BW', permission_column: 'p_request_bw', sort_order: 56 },
    { id: 8, link: '/generate-bill', category: 'Reseller Management', menu_name: 'Generate Bill', permission_column: 'p_generate_bill', sort_order: 57 },
    { id: 9, link: '/monthly-summary', category: 'Reseller Management', menu_name: 'Monthly Summary', permission_column: 'p_monthly_summary', sort_order: 58 },
    { id: 10, link: '/invoice', category: 'Reseller Management', menu_name: 'Invoice', permission_column: 'p_invoice', sort_order: 59 },
    { id: 11, link: '/view-static-invoice', category: 'Reseller Management', menu_name: 'Static Invoice', permission_column: 'p_view_static_invoice', sort_order: 60 },
    { id: 12, link: '/invoice', category: 'Billing', menu_name: 'Invoices', permission_column: 'p_invoice', sort_order: 61 },
    { id: 13, link: '/billing-logs', category: 'Billing', menu_name: 'Billing Logs', permission_column: 'p_billing_logs', sort_order: 62 },
    { id: 14, link: '/partner-report', category: 'Billing', menu_name: 'Partner Report', permission_column: 'p_monthly_summary', sort_order: 63 },
  ];
  pool.query = async (sql) => ({ rows: sql.includes('sidebar_menus') ? legacyDbMenus : [] });

  // 1. Admin / All access: all legacy reseller & billing duplicates collapsed into 4 standardized hubs
  const adminRes = response();
  await getSidebarData({ user: { id: 1, role_name: 'Super Admin', permissions: { all_access: true } } }, adminRes);
  const adminItems = (adminRes.body.menuData['Reseller Management'] || []).map((m) => ({ name: m.menu_name, link: m.link }));
  assert.deepEqual(adminItems.map((x) => x.link), [
    '/reseller-list',
    '/partner-onboarding-form',
    '/requests-admin',
    '/billing',
  ]);
  assert.deepEqual(adminItems.map((x) => x.name), [
    'Partners Hub',
    'Partner Onboarding',
    'Bandwidth Hub',
    'Billing Hub',
  ]);
  assert.equal(adminRes.body.menuData['Billing'], undefined);

  // 2. Engineer-only role: lands directly in Bandwidth Hub engineer tab without admin-only hubs
  const engRes = response();
  await getSidebarData({ user: { id: 2, permissions: { 'reseller.tasks.manage': true } } }, engRes);
  const engItems = (engRes.body.menuData['Reseller Management'] || []).map((m) => ({ name: m.menu_name, link: m.link }));
  assert.deepEqual(engItems, [{ name: 'Bandwidth Hub', link: '/requests-admin?tab=engineer' }]);

  // 3. NOC-only role: lands directly in Partners Hub (NOC) without full directory/billing menus
  const nocRes = response();
  await getSidebarData({ user: { id: 3, permissions: { 'reseller.status_noc.view': true } } }, nocRes);
  const nocItems = (nocRes.body.menuData['Reseller Management'] || []).map((m) => ({ name: m.menu_name, link: m.link }));
  assert.deepEqual(nocItems, [{ name: 'Partners Hub (NOC)', link: '/reseller-list?view=noc' }]);

  // 4. Invoice-only role: gets single Billing Hub pointing to invoices tab
  const invRes = response();
  await getSidebarData({ user: { id: 4, permissions: { 'billing.invoice.view': true } } }, invRes);
  const invItems = (invRes.body.menuData['Reseller Management'] || []).map((m) => ({ name: m.menu_name, link: m.link }));
  assert.deepEqual(invItems, [{ name: 'Billing Hub', link: '/billing?tab=invoices' }]);

  // 5. Billing-logs-only role: gets single Billing Hub pointing to logs tab
  const logRes = response();
  await getSidebarData({ user: { id: 5, permissions: { 'billing.logs.view': true } } }, logRes);
  const logItems = (logRes.body.menuData['Reseller Management'] || []).map((m) => ({ name: m.menu_name, link: m.link }));
  assert.deepEqual(logItems, [{ name: 'Billing Hub', link: '/billing?tab=logs' }]);
});

