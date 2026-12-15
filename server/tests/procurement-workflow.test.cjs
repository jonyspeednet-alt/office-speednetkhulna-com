const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadProcurementController(pool, resolvePermission) {
  const mod = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'controllers', 'procurementController.js'), 'utf8'),
    {
      module: mod,
      exports: mod.exports,
      console: { error() {}, warn() {}, log() {} },
      require(name) {
        if (name.endsWith('/db')) return pool;
        if (name.endsWith('/permissionRegistry')) return { resolvePermission };
        throw new Error('Unexpected dependency ' + name);
      },
    }
  );
  return mod.exports;
}

function mockRes() {
  return {
    code: 200,
    body: null,
    locals: {},
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('procurement.view grants read access but blocks mutations', async () => {
  const pool = {
    isMock: true,
    async query(sql) {
      if (/COUNT\(\*\)::int AS total/.test(sql)) return { rows: [{ total: 0 }] };
      if (/all_count/.test(sql)) return { rows: [{ all_count: 0 }] };
      return { rows: [] };
    },
    async connect() {
      return { async query() { return { rows: [] }; }, release() {} };
    },
  };
  const resolvePermission = (user, key) =>
    Boolean(user?.perms?.includes(key));

  const api = loadProcurementController(pool, resolvePermission);

  const listRes = mockRes();
  await api.listPurchaseOrders({ user: { id: 5, perms: ['procurement.view'] }, query: { page: 1, limit: 20 } }, listRes);
  assert.equal(listRes.code, 200);
  assert.deepEqual(listRes.body.rows, []);

  const editRes = mockRes();
  await api.updatePurchaseOrder({ user: { id: 5, perms: ['procurement.view'] }, params: { id: '1' }, body: {} }, editRes);
  assert.equal(editRes.code, 403);

  const delRes = mockRes();
  await api.deletePurchaseOrder({ user: { id: 5, perms: ['procurement.view'] }, params: { id: '1' } }, delRes);
  assert.equal(delRes.code, 403);
});

test('updatePurchaseOrder rejects non-pending POs and updates pending POs cleanly', async () => {
  let updatedTotal = null;
  const queries = [];
  const client = {
    async query(sql, args) {
      queries.push({ sql, args });
      if (/SELECT id, status FROM purchase_orders/.test(sql)) {
        return { rows: [{ id: 10, status: args[0] === 99 ? 'approved' : 'pending' }] };
      }
      if (/SELECT id, name FROM asset_vendors/.test(sql)) {
        return { rows: [{ id: 2, name: 'Vendor X' }] };
      }
      if (/UPDATE purchase_orders/.test(sql)) {
        updatedTotal = args[5];
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = {
    isMock: true,
    async connect() { return client; },
    async query(sql) {
      if (/FROM purchase_orders po/.test(sql)) {
        return { rows: [{ id: 10, po_number: 'PO-202612-0001', status: 'pending', total_amount: updatedTotal }] };
      }
      if (/FROM purchase_order_items/.test(sql)) {
        return { rows: [{ id: 1, item_name: 'Switch', quantity: 3, unit_price: 500, total_price: 1500 }] };
      }
      return { rows: [] };
    },
  };

  const api = loadProcurementController(pool, () => true);

  const approvedRes = mockRes();
  await api.updatePurchaseOrder({
    user: { id: 1 },
    params: { id: '99' },
    body: { vendor_id: 2, order_date: '2026-12-10', items: [{ item_name: 'Switch', quantity: 3, unit_price: 500 }] },
  }, approvedRes);
  assert.equal(approvedRes.code, 400);

  const okRes = mockRes();
  await api.updatePurchaseOrder({
    user: { id: 1 },
    params: { id: '10' },
    body: { vendor_id: 2, order_date: '2026-12-10', items: [{ item_name: 'Switch', quantity: 3, unit_price: 500 }] },
  }, okRes);
  assert.equal(okRes.code, 200);
  assert.equal(updatedTotal, 1500);
  assert.equal(okRes.locals.auditAction, 'PO_UPDATED');
});

test('deletePurchaseOrder blocks non-pending/non-rejected orders and deletes pending ones', async () => {
  const client = {
    async query(sql, args) {
      if (/SELECT id, po_number, status FROM purchase_orders/.test(sql)) {
        return { rows: [{ id: args[0], po_number: 'PO-1', status: args[0] === 2 ? 'received' : 'pending' }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = { isMock: true, async connect() { return client; } };
  const api = loadProcurementController(pool, () => true);

  const blocked = mockRes();
  await api.deletePurchaseOrder({ user: { id: 1 }, params: { id: '2' } }, blocked);
  assert.equal(blocked.code, 400);

  const deleted = mockRes();
  await api.deletePurchaseOrder({ user: { id: 1 }, params: { id: '1' } }, deleted);
  assert.equal(deleted.code, 200);
  assert.equal(deleted.locals.auditAction, 'PO_DELETED');
});
