const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadWithMocks(relativePath, requireMock) {
  const fullPath = path.join(__dirname, '..', relativePath);
  const code = fs.readFileSync(fullPath, 'utf8');
  const mod = { exports: {} };
  vm.runInNewContext(
    code,
    {
      module: mod,
      exports: mod.exports,
      require: requireMock,
      process,
      console: { ...console, warn() {}, error() {} },
      __dirname: path.dirname(fullPath),
    },
    { filename: relativePath },
  );
  return mod.exports;
}

const registry = loadWithMocks('utilities/permissionRegistry.js', () => ({
  query() {
    throw new Error('No DB in unit test');
  },
}));

const makeRes = () => ({
  statusCode: 200,
  body: null,
  locals: {},
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const buildMenuController = (seedMenus = []) => {
  const rows = seedMenus.map((m) => ({ ...m }));
  const executed = [];

  const runSql = async (sql, params = []) => {
    executed.push({ sql, params });
    if (/SELECT DISTINCT category FROM sidebar_menus/i.test(sql)) {
      return { rows: [{ category: 'Procurement' }] };
    }
    if (/FROM permissions/i.test(sql)) {
      return { rows: [{ permission_code: 'procurement.manage', legacy_key: 'p_manage_procurement', description: 'Manage POs' }] };
    }
    if (/SELECT id, parent_id FROM sidebar_menus$/i.test(sql)) {
      return { rows: rows.map((r) => ({ id: r.id, parent_id: r.parent_id })) };
    }
    if (/SELECT id FROM sidebar_menus WHERE id = \$1/i.test(sql) || /SELECT id, menu_name FROM sidebar_menus WHERE id = \$1/i.test(sql)) {
      const found = rows.filter((r) => r.id === Number(params[0]));
      return { rows: found };
    }
    if (/UPDATE sidebar_menus SET parent_id = NULL WHERE parent_id = \$1/i.test(sql)) {
      let count = 0;
      rows.forEach((r) => {
        if (r.parent_id === Number(params[0])) {
          r.parent_id = null;
          count += 1;
        }
      });
      return { rowCount: count };
    }
    if (/DELETE FROM sidebar_menus WHERE parent_id = \$1/i.test(sql)) {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i].parent_id === Number(params[0])) rows.splice(i, 1);
      }
      return { rowCount: before - rows.length };
    }
    if (/DELETE FROM sidebar_menus WHERE id = \$1/i.test(sql)) {
      const idx = rows.findIndex((r) => r.id === Number(params[0]));
      if (idx === -1) return { rowCount: 0 };
      rows.splice(idx, 1);
      return { rowCount: 1 };
    }
    if (/INSERT INTO sidebar_menus/i.test(sql)) {
      const created = {
        id: rows.length + 100,
        menu_name: params[0],
        link: params[1],
        icon: params[2],
        permission_column: params[3],
        category: params[4],
        sort_order: params[5],
        parent_id: params[6],
        is_visible: params[7],
      };
      rows.push(created);
      return { rows: [created], rowCount: 1 };
    }
    if (/UPDATE sidebar_menus\s+SET menu_name=\$1/i.test(sql)) {
      const target = rows.find((r) => r.id === Number(params[8]));
      if (!target) return { rows: [], rowCount: 0 };
      Object.assign(target, {
        menu_name: params[0],
        link: params[1],
        icon: params[2],
        permission_column: params[3],
        category: params[4],
        sort_order: params[5],
        parent_id: params[6],
        is_visible: params[7],
      });
      return { rows: [target], rowCount: 1 };
    }
    if (/UPDATE sidebar_menus SET is_visible = \$1 WHERE id = ANY/i.test(sql)) {
      let count = 0;
      rows.forEach((r) => {
        if (params[1].includes(r.id)) {
          r.is_visible = params[0];
          count += 1;
        }
      });
      return { rowCount: count };
    }
    if (/UPDATE sidebar_menus SET parent_id = \$1, sort_order = \$2 WHERE id = \$3/i.test(sql)) {
      const target = rows.find((r) => r.id === Number(params[2]));
      if (target) {
        target.parent_id = params[0];
        target.sort_order = params[1];
      }
      return { rowCount: target ? 1 : 0 };
    }
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql.trim())) {
      return { rows: [], rowCount: 0 };
    }
    return { rows, rowCount: rows.length };
  };

  const pool = {
    query: runSql,
    async connect() {
      return { query: runSql, release() {} };
    },
  };

  const controller = loadWithMocks('controllers/menuController.js', (id) => {
    if (id.includes('utilities/db')) return pool;
    if (id.includes('utilities/permissionRegistry')) return registry;
    throw new Error(`Unexpected require: ${id}`);
  });

  return { controller, rows, executed };
};

test('menuRoutes gates all menu endpoints behind menus.manage permission', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'menuRoutes.js'), 'utf8');
  assert.match(src, /router\.get\('\/',\s*authMiddleware,\s*requirePermission\('menus\.manage'\)/);
  assert.match(src, /router\.get\('\/catalog',\s*authMiddleware,\s*requirePermission\('menus\.manage'\)/);
  assert.match(src, /router\.post\('\/',\s*authMiddleware,\s*requirePermission\('menus\.manage'\)/);
  assert.match(src, /router\.post\('\/order',\s*authMiddleware,\s*requirePermission\('menus\.manage'\)/);
  assert.match(src, /router\.patch\('\/visibility',\s*authMiddleware,\s*requirePermission\('menus\.manage'\)/);
  assert.match(src, /router\.delete\('\/:id',\s*authMiddleware,\s*requirePermission\('menus\.manage'\)/);
});

test('routeConfig gates /manage-menus on menus.manage / p_manage_menus', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'routes', 'routeConfig.js'), 'utf8');
  assert.match(src, /path:\s*'\/manage-menus'.*permission:\s*'menus\.manage'.*legacy:\s*'p_manage_menus'/);
});

test('normalizeMenuLink keeps #! parent placeholder and rejects javascript: URLs', () => {
  const { controller } = buildMenuController();
  assert.equal(controller.normalizeMenuLink('#!'), '#!');
  assert.equal(controller.normalizeMenuLink('/#!'), '#!');
  assert.equal(controller.normalizeMenuLink('/'), '/dashboard');
  assert.equal(controller.normalizeMenuLink('manage_menus'), '/manage-menus');
  assert.throws(() => controller.normalizeMenuLink('javascript:alert(1)'), /Unsafe URL scheme/);
});

test('getMenuCatalog returns combined permission registry + DB categories + curated icons', async () => {
  const { controller } = buildMenuController();
  const res = makeRes();
  await controller.getMenuCatalog({}, res);

  assert.equal(res.statusCode, 200);
  assert.ok(res.body.permissions.some((p) => p.key === 'p_view_procurement'));
  assert.ok(res.body.permissions.some((p) => p.key === 'procurement.manage'));
  assert.ok(res.body.categories.includes('Procurement'));
  assert.ok(res.body.icons.includes('fa-house'));
});

test('saveMenu blocks self-parenting and circular parent chains, and emits audit tags', async () => {
  const { controller } = buildMenuController([
    { id: 1, menu_name: 'Parent', parent_id: null },
    { id: 2, menu_name: 'Child', parent_id: 1 },
  ]);

  // Self-parent
  const resSelf = makeRes();
  await controller.saveMenu({
    body: { id: 1, menu_name: 'Parent', link: '#!', permission_column: 'menus.manage', parent_id: 1 },
  }, resSelf);
  assert.equal(resSelf.statusCode, 400);

  // Circular chain: setting id=1 parent_id=2 when 2 -> 1
  const resCycle = makeRes();
  await controller.saveMenu({
    body: { id: 1, menu_name: 'Parent', link: '#!', permission_column: 'menus.manage', parent_id: 2 },
  }, resCycle);
  assert.equal(resCycle.statusCode, 400);
  assert.match(resCycle.body.message, /Circular/i);

  // Valid create
  const resCreate = makeRes();
  await controller.saveMenu({
    body: { menu_name: 'Purchase Orders', link: 'view_pos', permission_column: 'procurement.view', category: 'Procurement', is_visible: true },
  }, resCreate);
  assert.equal(resCreate.statusCode, 201);
  assert.equal(resCreate.locals.auditAction, 'MENU_CREATED');
  assert.equal(resCreate.body.menu.link, '/view-pos');
});

test('deleteMenu promotes submenus to root by default and supports cascade mode', async () => {
  const { controller, rows } = buildMenuController([
    { id: 10, menu_name: 'Parent A', parent_id: null },
    { id: 11, menu_name: 'Child A1', parent_id: 10 },
    { id: 20, menu_name: 'Parent B', parent_id: null },
    { id: 21, menu_name: 'Child B1', parent_id: 20 },
  ]);

  const resPromote = makeRes();
  await controller.deleteMenu({ params: { id: '10' }, query: {} }, resPromote);
  assert.equal(resPromote.statusCode, 200);
  assert.equal(resPromote.body.childrenPromoted, 1);
  assert.equal(resPromote.locals.auditAction, 'MENU_DELETED');
  assert.equal(rows.find((r) => r.id === 11).parent_id, null);

  const resCascade = makeRes();
  await controller.deleteMenu({ params: { id: '20' }, query: { mode: 'cascade' } }, resCascade);
  assert.equal(resCascade.statusCode, 200);
  assert.equal(resCascade.body.childrenDeleted, 1);
  assert.equal(rows.find((r) => r.id === 21), undefined);
});

test('updateMenuOrder rejects cycles and updates valid order inside transaction', async () => {
  const { controller, rows } = buildMenuController([
    { id: 1, parent_id: null, sort_order: 1 },
    { id: 2, parent_id: null, sort_order: 2 },
  ]);

  const resCycle = makeRes();
  await controller.updateMenuOrder({
    body: [
      { id: 1, parent_id: 2, sort_order: 1 },
      { id: 2, parent_id: 1, sort_order: 2 },
    ],
  }, resCycle);
  assert.equal(resCycle.statusCode, 400);

  const resOk = makeRes();
  await controller.updateMenuOrder({
    body: [
      { id: 2, parent_id: null, sort_order: 10 },
      { id: 1, parent_id: 2, sort_order: 20 },
    ],
  }, resOk);
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.locals.auditAction, 'MENU_ORDER_UPDATED');
  assert.equal(rows.find((r) => r.id === 1).parent_id, 2);
});
