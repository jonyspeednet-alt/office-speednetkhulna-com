const pool = require('../utilities/db');
const { resolvePermission } = require('../utilities/permissionRegistry');

const normalizeText = (value) => String(value ?? '').trim();
const parseNum = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const parsePositiveInt = (value, fallback = 0) => {
  const str = String(value ?? '').trim();
  if (!/^\d+$/.test(str)) return fallback;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};

const requireProcurementAccess = (req, res, mode = 'view') => {
  if (mode === 'view') {
    if (
      resolvePermission(req.user, 'procurement.manage') ||
      resolvePermission(req.user, 'procurement.view')
    ) {
      return true;
    }
  } else if (resolvePermission(req.user, 'procurement.manage')) {
    return true;
  }
  res.status(403).json({ message: 'Unauthorized: missing procurement permission' });
  return false;
};

let schemaReady = false;
let schemaPromise = null;

const ensureProcurementSchema = async () => {
  if (schemaReady) return true;
  if (schemaPromise) return schemaPromise;
  if (!pool || pool.isMock || typeof pool.connect !== 'function' || typeof pool.query !== 'function') return false;

  schemaPromise = (async () => {
    let client;
    try {
      client = await pool.connect();
      if (!client || typeof client.query !== 'function') return false;

      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('procurement_schema_v2'))");

      await client.query(`
        CREATE TABLE IF NOT EXISTS purchase_orders (
          id SERIAL PRIMARY KEY,
          po_number VARCHAR(60) UNIQUE NOT NULL,
          vendor_id INTEGER NULL,
          vendor_name VARCHAR(200) NULL,
          order_date DATE NOT NULL DEFAULT CURRENT_DATE,
          po_date DATE NULL,
          expected_delivery_date DATE NULL,
          total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
          status VARCHAR(30) NOT NULL DEFAULT 'pending',
          notes TEXT NULL,
          created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          approved_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          approved_at TIMESTAMPTZ NULL,
          ordered_at TIMESTAMPTZ NULL,
          received_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          received_at TIMESTAMPTZ NULL,
          cancelled_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          cancelled_at TIMESTAMPTZ NULL,
          status_remarks TEXT NULL,
          challan_number VARCHAR(120) NULL,
          received_to_stock BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS purchase_order_items (
          id SERIAL PRIMARY KEY,
          po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
          item_name VARCHAR(255) NOT NULL,
          description TEXT NULL,
          quantity NUMERIC(12,2) NOT NULL DEFAULT 1,
          unit_price NUMERIC(14,2) NOT NULL DEFAULT 0,
          total_price NUMERIC(14,2) NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const alterStatements = [
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS vendor_name VARCHAR(200) NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS po_date DATE NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ordered_at TIMESTAMPTZ NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS cancelled_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS status_remarks TEXT NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS challan_number VARCHAR(120) NULL",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_to_stock BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        "CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status)",
        "CREATE INDEX IF NOT EXISTS idx_purchase_orders_order_date ON purchase_orders(order_date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_purchase_orders_vendor_id ON purchase_orders(vendor_id)",
        "CREATE INDEX IF NOT EXISTS idx_purchase_orders_expected_delivery ON purchase_orders(expected_delivery_date)",
        "CREATE INDEX IF NOT EXISTS idx_purchase_order_items_po_id ON purchase_order_items(po_id)",
      ];
      for (const stmt of alterStatements) {
        await client.query(stmt);
      }

      await client.query('COMMIT');
      schemaReady = true;
      return true;
    } catch (err) {
      if (client) {
        await client.query('ROLLBACK').catch(() => {});
      }
      console.warn('[Procurement] Schema check warning:', err.message);
      return false;
    } finally {
      if (client && typeof client.release === 'function') {
        client.release();
      }
      schemaPromise = null;
    }
  })();

  return schemaPromise;
};

const VALID_STATUSES = ['pending', 'approved', 'rejected', 'ordered', 'received', 'cancelled'];
const TERMINAL_STATUSES = new Set(['received', 'cancelled']);
// Allowed forward transitions; rejected can be reopened to pending
const STATUS_TRANSITIONS = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['ordered', 'cancelled'],
  rejected: ['pending'],
  ordered: ['received', 'cancelled'],
  received: [],
  cancelled: []
};

const SORT_COLUMNS = {
  order_date: 'po.order_date',
  total_amount: 'po.total_amount',
  po_number: 'po.po_number',
  status: 'po.status',
  vendor_name: 'COALESCE(v.name, po.vendor_name)',
  expected_delivery_date: 'po.expected_delivery_date',
  created_at: 'po.created_at'
};

const isValidDate = (v) => {
  if (v === null || v === undefined || v === '') return true;
  const d = new Date(v);
  return !Number.isNaN(d.getTime());
};

const escapeLike = (v) => String(v).replace(/[\\%_]/g, (m) => `\\${m}`);

const validatePOInput = (body = {}) => {
  const { vendor_id, order_date, expected_delivery_date, notes, items } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return { error: 'At least one item is required' };
  }
  if (items.length > 200) {
    return { error: 'At most 200 items per purchase order' };
  }
  const vendorId = parsePositiveInt(vendor_id, 0);
  if (!vendorId) {
    return { error: 'Valid vendor is required' };
  }
  if (!isValidDate(order_date) || !isValidDate(expected_delivery_date)) {
    return { error: 'Invalid date provided' };
  }
  for (const d of [order_date, expected_delivery_date]) {
    if (d == null || d === '') continue;
    const t = new Date(d);
    if (t < new Date('2000-01-01') || t > new Date(Date.now() + 366 * 24 * 60 * 60 * 1000)) {
      return { error: 'Date out of allowed range' };
    }
  }
  if (order_date && expected_delivery_date) {
    const orderYmd = String(order_date).slice(0, 10);
    const deliveryYmd = String(expected_delivery_date).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(orderYmd) && /^\d{4}-\d{2}-\d{2}$/.test(deliveryYmd) && deliveryYmd < orderYmd) {
      return { error: 'Expected delivery date cannot be earlier than order date' };
    }
  }

  const cleanItems = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    const name = normalizeText(it.item_name).slice(0, 255);
    const qty = Number(it.quantity);
    const price = Number(it.unit_price);
    if (!name) return { error: `Item #${i + 1}: name is required` };
    if (!Number.isFinite(qty) || qty <= 0) return { error: `Item #${i + 1}: quantity must be greater than 0` };
    if (!Number.isFinite(price) || price < 0) return { error: `Item #${i + 1}: unit price cannot be negative` };
    if (qty > 1000000) return { error: `Item #${i + 1}: quantity too large` };
    if (price > 100000000) return { error: `Item #${i + 1}: unit price too large` };
    cleanItems.push({
      item_name: name,
      description: normalizeText(it.description).slice(0, 2000),
      quantity: qty,
      unit_price: price,
      total_price: qty * price
    });
  }

  return {
    vendorId,
    orderDate: order_date || new Date(),
    expectedDeliveryDate: expected_delivery_date || null,
    notes: normalizeText(notes).slice(0, 4000),
    cleanItems,
    totalAmount: cleanItems.reduce((sum, item) => sum + item.total_price, 0),
  };
};

const PO_SELECT_FIELDS = `
  po.*,
  COALESCE(v.name, po.vendor_name) AS vendor_name,
  v.phone AS vendor_phone,
  v.email AS vendor_email,
  v.contact_person AS vendor_contact,
  v.warranty_contact AS vendor_warranty_contact,
  u.full_name AS creator_name,
  au.full_name AS approver_name,
  ru.full_name AS receiver_name,
  cu.full_name AS canceller_name
`;

const PO_JOINS = `
  LEFT JOIN asset_vendors v ON v.id = po.vendor_id
  LEFT JOIN users u ON u.id = po.created_by
  LEFT JOIN users au ON au.id = po.approved_by
  LEFT JOIN users ru ON ru.id = po.received_by
  LEFT JOIN users cu ON cu.id = po.cancelled_by
`;

const listProcurementVendors = async (req, res) => {
  try {
    if (!requireProcurementAccess(req, res, 'view')) return;
    await ensureProcurementSchema();
    const result = await pool.query(`
      SELECT id, name, contact_person, phone, email, warranty_contact
      FROM asset_vendors
      WHERE COALESCE(is_active, TRUE) = TRUE
      ORDER BY name ASC
    `);
    res.json(result.rows || []);
  } catch (error) {
    if (error.code === '42P01') return res.json([]);
    console.error('listProcurementVendors:', error);
    res.status(500).json({ message: 'Failed to load vendors' });
  }
};

const listPurchaseOrders = async (req, res) => {
  try {
    if (!requireProcurementAccess(req, res, 'view')) return;
    await ensureProcurementSchema();

    const {
      search = '',
      status = '',
      vendor_id = '',
      date_from = '',
      date_to = '',
      sort_by = 'order_date',
      sort_dir = 'desc',
      page,
      limit
    } = req.query;

    const baseConditions = [];
    const baseParams = [];

    const vendorIdNum = parsePositiveInt(vendor_id, 0);
    if (vendorIdNum > 0) {
      baseParams.push(vendorIdNum);
      baseConditions.push(`po.vendor_id = $${baseParams.length}`);
    }

    if (date_from && isValidDate(date_from)) {
      baseParams.push(String(date_from).slice(0, 10));
      baseConditions.push(`po.order_date >= $${baseParams.length}::date`);
    }

    if (date_to && isValidDate(date_to)) {
      baseParams.push(String(date_to).slice(0, 10));
      baseConditions.push(`po.order_date <= $${baseParams.length}::date`);
    }

    const q = String(search || '').trim();
    if (q) {
      baseParams.push(`%${escapeLike(q)}%`);
      const idx = baseParams.length;
      baseConditions.push(`(
        po.po_number ILIKE $${idx} ESCAPE '\\'
        OR COALESCE(v.name, po.vendor_name, '') ILIKE $${idx} ESCAPE '\\'
        OR COALESCE(po.notes, '') ILIKE $${idx} ESCAPE '\\'
        OR COALESCE(po.challan_number, '') ILIKE $${idx} ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM purchase_order_items poi_s
          WHERE poi_s.po_id = po.id AND poi_s.item_name ILIKE $${idx} ESCAPE '\\'
        )
      )`);
    }

    const statusConditions = [...baseConditions];
    const statusParams = [...baseParams];

    if (status === 'overdue') {
      statusConditions.push(
        `po.expected_delivery_date IS NOT NULL AND po.expected_delivery_date < CURRENT_DATE AND po.status IN ('pending', 'approved', 'ordered')`
      );
    } else if (status && VALID_STATUSES.includes(String(status))) {
      statusParams.push(String(status));
      statusConditions.push(`po.status = $${statusParams.length}`);
    }

    const baseWhere = baseConditions.length ? `WHERE ${baseConditions.join(' AND ')}` : '';
    const where = statusConditions.length ? `WHERE ${statusConditions.join(' AND ')}` : '';

    const sortCol = SORT_COLUMNS[String(sort_by)] || 'po.order_date';
    const sortOrder = String(sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const orderBy = sortCol === 'po.id' ? `po.id ${sortOrder}` : `${sortCol} ${sortOrder}, po.id DESC`;

    // Paginated mode: ?page&limit → { rows, total, page, limit, summary }
    const pageNum = parsePositiveInt(page, 0);
    if (pageNum > 0) {
      const lim = Math.min(Math.max(parsePositiveInt(limit, 20), 1), 500);
      const offset = (pageNum - 1) * lim;

      const [countResult, dataResult, summaryResult] = await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS total
           FROM purchase_orders po
           LEFT JOIN asset_vendors v ON v.id = po.vendor_id
           ${where}`,
          statusParams
        ),
        pool.query(
          `SELECT ${PO_SELECT_FIELDS},
            (SELECT COUNT(*)::int FROM purchase_order_items poi WHERE poi.po_id = po.id) AS item_count
          FROM purchase_orders po
          ${PO_JOINS}
          ${where}
          ORDER BY ${orderBy}
          LIMIT $${statusParams.length + 1} OFFSET $${statusParams.length + 2}`,
          [...statusParams, lim, offset]
        ),
        pool.query(
          `SELECT
            COUNT(*)::int AS all_count,
            COALESCE(SUM(po.total_amount), 0)::numeric(14,2) AS all_amount,
            COUNT(*) FILTER (WHERE po.status = 'pending')::int AS pending_count,
            COALESCE(SUM(po.total_amount) FILTER (WHERE po.status = 'pending'), 0)::numeric(14,2) AS pending_amount,
            COUNT(*) FILTER (WHERE po.status = 'approved')::int AS approved_count,
            COUNT(*) FILTER (WHERE po.status = 'ordered')::int AS ordered_count,
            COUNT(*) FILTER (WHERE po.status = 'received')::int AS received_count,
            COUNT(*) FILTER (WHERE po.status = 'cancelled')::int AS cancelled_count,
            COUNT(*) FILTER (WHERE po.status = 'rejected')::int AS rejected_count,
            COUNT(*) FILTER (
              WHERE po.expected_delivery_date IS NOT NULL
                AND po.expected_delivery_date < CURRENT_DATE
                AND po.status IN ('pending', 'approved', 'ordered')
            )::int AS overdue_count,
            COALESCE(SUM(po.total_amount) FILTER (
              WHERE po.status NOT IN ('cancelled', 'rejected')
                AND date_trunc('month', po.order_date) = date_trunc('month', CURRENT_DATE)
            ), 0)::numeric(14,2) AS month_spend
          FROM purchase_orders po
          LEFT JOIN asset_vendors v ON v.id = po.vendor_id
          ${baseWhere}`,
          baseParams
        )
      ]);

      const total = countResult.rows[0]?.total || 0;
      const summary = summaryResult.rows[0] || {};
      return res.json({ rows: dataResult.rows, total, page: pageNum, limit: lim, summary });
    }

    const result = await pool.query(`
      SELECT
        ${PO_SELECT_FIELDS},
        (SELECT COUNT(*)::int FROM purchase_order_items poi WHERE poi.po_id = po.id) AS item_count
      FROM purchase_orders po
      ${PO_JOINS}
      ${where}
      ORDER BY ${orderBy}
      LIMIT 200
    `, statusParams);

    res.json(result.rows);
  } catch (error) {
    console.error('listPurchaseOrders:', error);
    res.status(500).json({ message: 'Failed to load purchase orders' });
  }
};

const getPurchaseOrderDetails = async (req, res) => {
  try {
    if (!requireProcurementAccess(req, res, 'view')) return;
    await ensureProcurementSchema();

    const poId = parsePositiveInt(req.params.id, 0);
    if (!poId) return res.status(400).json({ message: 'Invalid PO ID' });

    const poResult = await pool.query(`
      SELECT ${PO_SELECT_FIELDS}
      FROM purchase_orders po
      ${PO_JOINS}
      WHERE po.id = $1
    `, [poId]);

    if (!poResult.rows.length) return res.status(404).json({ message: 'Purchase Order not found' });

    const itemsResult = await pool.query(`
      SELECT * FROM purchase_order_items WHERE po_id = $1 ORDER BY id ASC
    `, [poId]);

    res.json({
      ...poResult.rows[0],
      items: itemsResult.rows
    });
  } catch (error) {
    console.error('getPurchaseOrderDetails:', error);
    res.status(500).json({ message: 'Failed to load purchase order details' });
  }
};

const createPurchaseOrder = async (req, res) => {
  let client;
  try {
    if (!requireProcurementAccess(req, res, 'manage')) return;
    await ensureProcurementSchema();

    const validated = validatePOInput(req.body);
    if (validated.error) {
      return res.status(400).json({ message: validated.error });
    }

    const { vendorId, orderDate, expectedDeliveryDate, notes, cleanItems, totalAmount } = validated;

    client = await pool.connect();
    await client.query('BEGIN');

    // Verify vendor exists
    const vendorCheck = await client.query('SELECT id, name FROM asset_vendors WHERE id = $1', [vendorId]);
    if (!vendorCheck.rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Selected vendor does not exist' });
    }

    // Human-readable PO number: PO-YYYYMM-XXXX (monthly sequence)
    const now = new Date();
    const prefix = `PO-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    await client.query("SELECT pg_advisory_xact_lock(hashtext('purchase-order-number'), hashtext($1))", [prefix]);
    const seqResult = await client.query(
      `SELECT COALESCE(MAX(substring(po_number from '[0-9]+$')::numeric), 0) AS c
       FROM purchase_orders WHERE po_number LIKE $1 AND po_number ~ '^PO-[0-9]{6}-[0-9]+$'`,
      [`${prefix}-%`]
    );
    const seq = String(BigInt(seqResult.rows[0]?.c || 0) + 1n).padStart(4, '0');
    const poNumber = `${prefix}-${seq}`;

    const poResult = await client.query(`
      INSERT INTO purchase_orders (
        po_number, vendor_id, order_date, expected_delivery_date, total_amount, status, created_by, notes,
        vendor_name, po_date
      ) VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8, $3)
      RETURNING *
    `, [
      poNumber,
      vendorId || null,
      orderDate,
      expectedDeliveryDate,
      totalAmount,
      req.user?.id || null,
      notes,
      vendorCheck.rows[0].name
    ]);

    const poId = poResult.rows[0].id;

    for (const item of cleanItems) {
      await client.query(`
        INSERT INTO purchase_order_items (
          po_id, item_name, description, quantity, unit_price, total_price
        ) VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        poId,
        item.item_name,
        item.description,
        item.quantity,
        item.unit_price,
        item.total_price
      ]);
    }

    await client.query('COMMIT');
    if (res.locals) res.locals.auditAction = 'PO_CREATED';
    res.status(201).json(poResult.rows[0]);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('createPurchaseOrder:', error);
    res.status(500).json({ message: 'Failed to create purchase order' });
  } finally {
    if (client && typeof client.release === 'function') client.release();
  }
};

const updatePurchaseOrder = async (req, res) => {
  let client;
  try {
    if (!requireProcurementAccess(req, res, 'manage')) return;
    await ensureProcurementSchema();

    const poId = parsePositiveInt(req.params.id, 0);
    if (!poId) return res.status(400).json({ message: 'Invalid PO ID' });

    const validated = validatePOInput(req.body);
    if (validated.error) {
      return res.status(400).json({ message: validated.error });
    }

    const { vendorId, orderDate, expectedDeliveryDate, notes, cleanItems, totalAmount } = validated;

    client = await pool.connect();
    await client.query('BEGIN');

    const existing = await client.query('SELECT id, status FROM purchase_orders WHERE id = $1 FOR UPDATE', [poId]);
    if (!existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Purchase Order not found' });
    }
    if (existing.rows[0].status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Only pending purchase orders can be edited' });
    }

    const vendorCheck = await client.query('SELECT id, name FROM asset_vendors WHERE id = $1', [vendorId]);
    if (!vendorCheck.rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Selected vendor does not exist' });
    }

    await client.query(`
      UPDATE purchase_orders
      SET vendor_id = $1,
          vendor_name = $2,
          order_date = $3,
          po_date = $3,
          expected_delivery_date = $4,
          notes = $5,
          total_amount = $6,
          updated_at = NOW()
      WHERE id = $7
    `, [
      vendorId,
      vendorCheck.rows[0].name,
      orderDate,
      expectedDeliveryDate,
      notes,
      totalAmount,
      poId
    ]);

    await client.query('DELETE FROM purchase_order_items WHERE po_id = $1', [poId]);

    for (const item of cleanItems) {
      await client.query(`
        INSERT INTO purchase_order_items (
          po_id, item_name, description, quantity, unit_price, total_price
        ) VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        poId,
        item.item_name,
        item.description,
        item.quantity,
        item.unit_price,
        item.total_price
      ]);
    }

    await client.query('COMMIT');

    const [poResult, itemsResult] = await Promise.all([
      pool.query(`SELECT ${PO_SELECT_FIELDS} FROM purchase_orders po ${PO_JOINS} WHERE po.id = $1`, [poId]),
      pool.query('SELECT * FROM purchase_order_items WHERE po_id = $1 ORDER BY id ASC', [poId])
    ]);

    if (res.locals) res.locals.auditAction = 'PO_UPDATED';
    res.json({
      ...poResult.rows[0],
      items: itemsResult.rows
    });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('updatePurchaseOrder:', error);
    res.status(500).json({ message: 'Failed to update purchase order' });
  } finally {
    if (client && typeof client.release === 'function') client.release();
  }
};

const deletePurchaseOrder = async (req, res) => {
  let client;
  try {
    if (!requireProcurementAccess(req, res, 'manage')) return;
    await ensureProcurementSchema();

    const poId = parsePositiveInt(req.params.id, 0);
    if (!poId) return res.status(400).json({ message: 'Invalid PO ID' });

    client = await pool.connect();
    await client.query('BEGIN');
    const current = await client.query('SELECT id, po_number, status FROM purchase_orders WHERE id = $1 FOR UPDATE', [poId]);
    if (!current.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Purchase Order not found' });
    }
    const status = current.rows[0].status;
    if (status !== 'pending' && status !== 'rejected') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: `Cannot delete PO with status "${status}". Only pending or rejected orders can be deleted.` });
    }

    await client.query('DELETE FROM purchase_order_items WHERE po_id = $1', [poId]);
    await client.query('DELETE FROM purchase_orders WHERE id = $1', [poId]);
    await client.query('COMMIT');

    if (res.locals) res.locals.auditAction = 'PO_DELETED';
    res.json({ message: `PO #${current.rows[0].po_number} deleted`, id: poId });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('deletePurchaseOrder:', error);
    res.status(500).json({ message: 'Failed to delete purchase order' });
  } finally {
    if (client && typeof client.release === 'function') client.release();
  }
};

const syncPOItemsToStock = async (client, po, userId) => {
  const regCheck = await client.query(
    `SELECT to_regclass('public.asset_stock_items') AS stock_tbl, to_regclass('public.asset_stock_movements') AS move_tbl`
  );
  if (!regCheck.rows[0]?.stock_tbl || !regCheck.rows[0]?.move_tbl) {
    return 0;
  }

  const itemsRes = await client.query('SELECT * FROM purchase_order_items WHERE po_id = $1 ORDER BY id ASC', [po.id]);
  let synced = 0;

  for (let i = 0; i < itemsRes.rows.length; i++) {
    const it = itemsRes.rows[i];
    const qtyInt = Math.max(1, Math.round(Number(it.quantity) || 0));
    const unitPrice = Number(it.unit_price) || 0;

    const existing = await client.query(
      `SELECT id FROM asset_stock_items
       WHERE LOWER(item_name) = LOWER($1) AND COALESCE(vendor_id, 0) = COALESCE($2, 0)
       LIMIT 1`,
      [it.item_name, po.vendor_id || null]
    );

    let stockItemId;
    if (existing.rows.length) {
      stockItemId = existing.rows[0].id;
      await client.query(
        `UPDATE asset_stock_items
         SET quantity_on_hand = quantity_on_hand + $1,
             unit_price = CASE WHEN $2 > 0 THEN $2 ELSE unit_price END,
             status = 'available',
             updated_at = NOW()
         WHERE id = $3`,
        [qtyInt, unitPrice, stockItemId]
      );
    } else {
      const code = `${po.po_number}-${String(i + 1).padStart(2, '0')}`.slice(0, 80);
      const inserted = await client.query(
        `INSERT INTO asset_stock_items (
          item_code, item_name, item_type, vendor_id, quantity_on_hand, unit_price, status, notes
        ) VALUES ($1, $2, 'procurement', $3, $4, $5, 'available', $6)
        ON CONFLICT (item_code) DO UPDATE
          SET quantity_on_hand = asset_stock_items.quantity_on_hand + EXCLUDED.quantity_on_hand,
              unit_price = EXCLUDED.unit_price,
              updated_at = NOW()
        RETURNING id`,
        [code, String(it.item_name).slice(0, 180), po.vendor_id || null, qtyInt, unitPrice, it.description || `From ${po.po_number}`]
      );
      stockItemId = inserted.rows[0].id;
    }

    await client.query(
      `INSERT INTO asset_stock_movements (
        stock_item_id, movement_type, quantity_change, moved_by, reason, notes
      ) VALUES ($1, 'purchase_in', $2, $3, $4, $5)`,
      [
        stockItemId,
        qtyInt,
        userId || null,
        `PO #${po.po_number} received`,
        po.challan_number ? `Challan: ${po.challan_number}` : (it.description || null)
      ]
    );
    synced += 1;
  }

  return synced;
};

const updatePOStatus = async (req, res) => {
  let client;
  try {
    if (!requireProcurementAccess(req, res, 'manage')) return;
    await ensureProcurementSchema();

    const poId = parsePositiveInt(req.params.id, 0);
    const { status, remarks = '', challan_number = '', sync_to_stock = false } = req.body || {};

    if (!poId || !status) return res.status(400).json({ message: 'PO ID and status are required' });
    if (!VALID_STATUSES.includes(String(status))) {
      return res.status(400).json({ message: `Invalid status. Allowed: ${VALID_STATUSES.join(', ')}` });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    const current = await client.query('SELECT * FROM purchase_orders WHERE id = $1 FOR UPDATE', [poId]);
    if (!current.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Purchase Order not found' });
    }

    const poRow = current.rows[0];
    const from = poRow.status;
    const allowed = STATUS_TRANSITIONS[from] || [];
    if (TERMINAL_STATUSES.has(from) && !allowed.includes(status)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: `PO is ${from} — status cannot be changed` });
    }
    if (from !== status && !allowed.includes(status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: `Cannot move PO from ${from} to ${status}` });
    }

    const cleanRemarks = normalizeText(remarks).slice(0, 1000) || null;
    const cleanChallan = normalizeText(challan_number).slice(0, 120) || null;
    const userId = req.user?.id || null;

    let stockSyncedCount = 0;
    let receivedToStock = Boolean(poRow.received_to_stock);

    if (status === 'received' && sync_to_stock && !poRow.received_to_stock) {
      const poForStock = { ...poRow, challan_number: cleanChallan || poRow.challan_number };
      stockSyncedCount = await syncPOItemsToStock(client, poForStock, userId);
      if (stockSyncedCount > 0) receivedToStock = true;
    }

    const result = await client.query(`
      UPDATE purchase_orders
      SET status = $1,
          updated_at = NOW(),
          status_remarks = COALESCE($2, status_remarks),
          challan_number = COALESCE($3, challan_number),
          approved_by = CASE WHEN $1 = 'approved' THEN $4 ELSE approved_by END,
          approved_at = CASE WHEN $1 = 'approved' THEN NOW() ELSE approved_at END,
          ordered_at = CASE WHEN $1 = 'ordered' THEN NOW() ELSE ordered_at END,
          received_by = CASE WHEN $1 = 'received' THEN $4 ELSE received_by END,
          received_at = CASE WHEN $1 = 'received' THEN NOW() ELSE received_at END,
          cancelled_by = CASE WHEN $1 IN ('cancelled', 'rejected') THEN $4 WHEN $1 = 'pending' THEN NULL ELSE cancelled_by END,
          cancelled_at = CASE WHEN $1 IN ('cancelled', 'rejected') THEN NOW() WHEN $1 = 'pending' THEN NULL ELSE cancelled_at END,
          received_to_stock = $5
      WHERE id = $6 AND status = $7
      RETURNING id
    `, [status, cleanRemarks, cleanChallan, userId, receivedToStock, poId, from]);

    if (!result.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'Purchase Order changed; reload before changing its status' });
    }

    await client.query('COMMIT');

    const refreshed = await pool.query(
      `SELECT ${PO_SELECT_FIELDS} FROM purchase_orders po ${PO_JOINS} WHERE po.id = $1`,
      [poId]
    );

    if (res.locals) res.locals.auditAction = `PO_STATUS_${String(status).toUpperCase()}`;
    res.json({
      ...refreshed.rows[0],
      stock_synced_count: stockSyncedCount
    });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('updatePOStatus:', error);
    res.status(500).json({ message: 'Failed to update purchase order status' });
  } finally {
    if (client && typeof client.release === 'function') client.release();
  }
};

module.exports = {
  initProcurementSchema: ensureProcurementSchema,
  listPurchaseOrders,
  listProcurementVendors,
  getPurchaseOrderDetails,
  createPurchaseOrder,
  updatePurchaseOrder,
  deletePurchaseOrder,
  updatePOStatus
};
