const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function load(relativePath, mocks = {}) {
  const filename = path.join(__dirname, '..', relativePath);
  const code = fs.readFileSync(filename, 'utf8');
  const mod = { exports: {} };
  const req = (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id.startsWith('.')) {
      const target = path.resolve(path.dirname(filename), id);
      const rel = path.relative(path.join(__dirname, '..'), target).replace(/\\/g, '/');
      return load(rel.endsWith('.js') ? rel : `${rel}.js`, mocks);
    }
    return require(id);
  };
  vm.runInNewContext(
    `(function(require,module,exports,__filename,__dirname){${code}\n})`,
    { process, console, Buffer, setTimeout, clearTimeout, URL, Date, Math, JSON, RegExp, Error, Set, Map, Number, String, Boolean, Array, Object, Promise },
    { filename },
  )(req, mod, mod.exports, filename, path.dirname(filename));
  return mod.exports;
}

const makeRes = () => ({
  code: 200,
  body: null,
  locals: {},
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
});

test('asset routes map Read, Ops, and Admin tiers strictly', () => {
  const routeSrc = fs.readFileSync(path.join(__dirname, '..', 'routes/assetManagementRoutes.js'), 'utf8');
  // Ops endpoints allow asset_management.manage or assets.manage
  for (const snippet of [
    "router.post('/warranties', requireAnyPermission(OPS_PERMS)",
    "router.post('/issues', requireAnyPermission(OPS_PERMS)",
    "router.patch('/issues/:id', requireAnyPermission(OPS_PERMS)",
    "router.post('/repairs', requireAnyPermission(OPS_PERMS)",
    "router.post('/replacements', requireAnyPermission(OPS_PERMS)",
    "router.post('/stock-movements', requireAnyPermission(OPS_PERMS)",
    "router.post('/desks/:id/assign-assets', requireAnyPermission(OPS_PERMS)",
    "router.post('/:id/move', requireAnyPermission(OPS_PERMS)",
    "router.post('/:id/components', requireAnyPermission(OPS_PERMS)",
    "router.put('/components/:componentId', requireAnyPermission(OPS_PERMS)",
    "router.post('/components/:componentId/replace', requireAnyPermission(OPS_PERMS)",
  ]) {
    assert.ok(routeSrc.includes(snippet), `Missing OPS route guard: ${snippet}`);
  }
  // Admin-only master/delete endpoints require assets.manage
  for (const snippet of [
    "router.post('/stock-items', requirePermission('assets.manage')",
    "router.put('/stock-items/:id', requirePermission('assets.manage')",
    "router.post('/offices', requirePermission('assets.manage')",
    "router.post('/desks', requirePermission('assets.manage')",
    "router.put('/desks/:id', requirePermission('assets.manage')",
    "router.post('/categories', requirePermission('assets.manage')",
    "router.post('/vendors', requirePermission('assets.manage')",
    "router.post('/', requirePermission('assets.manage')",
    "router.put('/:id', requirePermission('assets.manage')",
    "router.delete('/:id', requirePermission('assets.manage')",
  ]) {
    assert.ok(routeSrc.includes(snippet), `Missing ADMIN route guard: ${snippet}`);
  }
});

test('requireAssetAccess enforces strict view, ops, and manage modes without assets.view bypass', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'controllers/assetManagementController.js'), 'utf8');
  assert.match(
    src,
    /mode === 'manage'\s*\?\s*\['assets\.manage'\]\s*:\s*mode === 'ops'\s*\?\s*\['asset_management\.manage', 'assets\.manage'\]\s*:\s*\['assets\.view', 'asset_management\.manage', 'assets\.manage'\]/,
  );

  // Verify assets.view-only caller is blocked from creating an office (manage) and moving an asset (ops)
  const pool = {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} }),
  };
  const ctrl = load('controllers/assetManagementController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': {
      resolvePermission: (user, key) => (user.perms || []).includes(key),
    },
  });

  const officeRes = makeRes();
  await ctrl.createOffice({ user: { id: 1, perms: ['assets.view'] }, body: { code: 'O1', name: 'Office' } }, officeRes);
  assert.equal(officeRes.code, 403);

  const officeOpsRes = makeRes();
  await ctrl.createOffice({ user: { id: 1, perms: ['asset_management.manage'] }, body: { code: 'O1', name: 'Office' } }, officeOpsRes);
  assert.equal(officeOpsRes.code, 403);

  const moveViewRes = makeRes();
  await ctrl.moveAsset({ user: { id: 1, perms: ['assets.view'] }, params: { id: '5' }, body: {} }, moveViewRes);
  assert.equal(moveViewRes.code, 403);
});

test('getVendorPurchaseList masks financial spend totals unless user has assets.manage or procurement permission', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('it_product_vendors')) {
        return { rows: [{ id: 1, name: 'TechMart', phone: '01700000000', email: 'a@b.com', address: 'Khulna' }] };
      }
      if (sql.includes('it_products')) {
        return {
          rows: [{
            id: 11,
            name: 'Router',
            vendor: 'TechMart',
            quantity: 2,
            unit_price: 5000,
            total_price: 10000,
            status: 'active',
          }],
        };
      }
      return { rows: [] };
    },
  };
  const ctrl = load('controllers/itProductController.js', {
    '../utilities/db': pool,
    '../utilities/itProductInit': { initItProductSchema: async () => {} },
    '../utilities/permissionRegistry': {
      resolvePermission: (user, key) => (user.perms || []).includes(key),
    },
  });

  for (const perms of [['assets.view'], ['asset_management.manage']]) {
    const res = makeRes();
    await ctrl.getVendorPurchaseList({ user: { id: 1, perms }, query: {} }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.data.can_view_spend, false);
    assert.equal(res.body.data.summary.total_spend, null);
    assert.equal(res.body.data.vendors[0].total_spent, null);
    assert.equal(res.body.data.vendors[0].purchases[0].unit_price, null);
    assert.equal(res.body.data.vendors[0].purchases[0].total_price, null);
  }

  for (const perms of [['assets.manage'], ['procurement.view'], ['procurement.manage']]) {
    const res = makeRes();
    await ctrl.getVendorPurchaseList({ user: { id: 1, perms }, query: {} }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.data.can_view_spend, true);
    assert.equal(res.body.data.summary.total_spend, 10000);
    assert.equal(res.body.data.vendors[0].total_spent, 10000);
    assert.equal(res.body.data.vendors[0].purchases[0].unit_price, 5000);
    assert.equal(res.body.data.vendors[0].purchases[0].total_price, 10000);
  }
});

test('permissionController returns distinct standard labels for Assets & Inventory keys', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM sidebar_menus')) {
        return { rows: [{ permission_column: 'p_assets_view', menu_name: 'IT Asset' }] };
      }
      return { rows: [] };
    },
  };
  const ctrl = load('controllers/permissionController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': {
      resolvePermission: () => true,
      isSuperAdmin: () => false,
      isTruthyPermission: Boolean,
      LEGACY_TO_CANONICAL: {
        p_assets_view: 'assets.view',
        p_asset_management: 'asset_management.manage',
        p_assets_manage: 'assets.manage',
      },
      CANONICAL_TO_LEGACY: {
        'assets.view': ['p_assets_view'],
        'asset_management.manage': ['p_asset_management'],
        'assets.manage': ['p_assets_manage'],
      },
    },
    '../middleware/auth': { evictAuthCache() {} },
  });

  const res = makeRes();
  await ctrl.getManagePermissionsData({ user: { id: 1 } }, res);
  const byKey = new Map(res.body.columns.map((c) => [c.permission_column, c]));
  assert.equal(byKey.get('p_assets_view').menu_name, 'View Assets & Inventory');
  assert.equal(byKey.get('p_asset_management').menu_name, 'Asset Operations (IT / Store)');
  assert.equal(byKey.get('p_assets_manage').menu_name, 'Full Assets & Inventory Admin');
});
