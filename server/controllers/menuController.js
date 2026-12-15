const pool = require('../utilities/db');
const { LEGACY_TO_CANONICAL, ALL_MENU_PERMISSIONS } = require('../utilities/permissionRegistry');

const SUGGESTED_CATEGORIES = [
  'Leave Management',
  'HR Documents',
  'Employees',
  'Work & Assets',
  'Internet',
  'Procurement',
  'System',
];

const CURATED_ICONS = [
  'fa-house',
  'fa-gauge-high',
  'fa-users',
  'fa-user-shield',
  'fa-user-tie',
  'fa-calendar-days',
  'fa-calendar-check',
  'fa-paper-plane',
  'fa-layer-group',
  'fa-chart-line',
  'fa-chart-pie',
  'fa-file-invoice-dollar',
  'fa-file-signature',
  'fa-file-contract',
  'fa-folder-open',
  'fa-clipboard-list',
  'fa-boxes-stacked',
  'fa-microchip',
  'fa-building',
  'fa-cart-shopping',
  'fa-receipt',
  'fa-wifi',
  'fa-network-wired',
  'fa-headset',
  'fa-headphones',
  'fa-phone',
  'fa-address-book',
  'fa-route',
  'fa-bullhorn',
  'fa-bars',
  'fa-sitemap',
  'fa-sliders',
  'fa-shield-halved',
  'fa-gear',
  'fa-photo-film',
  'fa-circle',
];

const UNSAFE_SCHEME_RE = /^(javascript|data|vbscript|file):/i;
const PERM_KEY_RE = /^[a-z0-9_.-]{2,100}$/i;

const normalizeMenuLink = (link) => {
  if (link === null || link === undefined) return '';
  let cleanPath = String(link).trim().replace(/\\/g, '/');
  if (!cleanPath) return '';

  if (UNSAFE_SCHEME_RE.test(cleanPath)) {
    throw Object.assign(new Error('Unsafe URL scheme is not allowed'), { statusCode: 400 });
  }

  if (cleanPath === '#!' || cleanPath === '/#!') return '#!';
  if (/^https?:\/\//i.test(cleanPath)) return cleanPath;

  if (!cleanPath.startsWith('/')) cleanPath = `/${cleanPath}`;
  cleanPath = cleanPath.replace(/_/g, '-');

  if (cleanPath === '/' || cleanPath === '/index' || cleanPath === '/dashboard') return '/dashboard';
  return cleanPath;
};

const normalizeIconClass = (iconRaw, menuName) => {
  const cleaned = String(iconRaw || '').trim().replace(/[^a-z0-9-\s]/gi, '');
  if (cleaned) {
    // Strip optional leading fa-solid/fas/far/fab prefix if user pasted full FontAwesome classes
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    const faIcon = tokens.find((t) => t.startsWith('fa-') && !['fa-solid', 'fa-regular', 'fa-brands', 'fa-light', 'fa-thin'].includes(t));
    if (faIcon) return faIcon;
    return tokens[0].startsWith('fa-') ? tokens[0] : `fa-${tokens[0]}`;
  }
  const nameLower = String(menuName || '').toLowerCase();
  if (nameLower.includes('user') || nameLower.includes('employee') || nameLower.includes('staff')) return 'fa-users';
  if (nameLower.includes('report') || nameLower.includes('chart')) return 'fa-chart-line';
  if (nameLower.includes('setting') || nameLower.includes('config')) return 'fa-gear';
  if (nameLower.includes('bill') || nameLower.includes('invoice') || nameLower.includes('payment')) return 'fa-file-invoice-dollar';
  if (nameLower.includes('leave') || nameLower.includes('holiday')) return 'fa-calendar-alt';
  if (nameLower.includes('reseller')) return 'fa-network-wired';
  return 'fa-circle';
};

const migrateLegacyMenuLinks = async () => {
  const result = await pool.query('SELECT id, link FROM sidebar_menus');
  const updates = [];

  for (const row of result.rows) {
    try {
      const normalized = normalizeMenuLink(row.link);
      if (normalized && normalized !== row.link) {
        updates.push(pool.query('UPDATE sidebar_menus SET link = $1 WHERE id = $2', [normalized, row.id]));
      }
    } catch {
      // Skip malformed legacy values during passive migration
    }
  }

  if (updates.length > 0) await Promise.all(updates);
};

let migrationRan = false;
const runMigrationOnce = async () => {
  if (migrationRan) return;
  try {
    await migrateLegacyMenuLinks();
    migrationRan = true;
  } catch (err) {
    console.error('Menu migration error:', err.message);
  }
};

const hasCircularParentChain = async (menuId, targetParentId) => {
  if (!menuId || !targetParentId) return false;
  if (menuId === targetParentId) return true;

  const { rows } = await pool.query('SELECT id, parent_id FROM sidebar_menus');
  const parentMap = new Map(rows.map((r) => [Number(r.id), r.parent_id != null ? Number(r.parent_id) : null]));

  const visited = new Set([Number(menuId)]);
  let current = Number(targetParentId);
  while (current != null && !Number.isNaN(current)) {
    if (visited.has(current)) return true;
    visited.add(current);
    current = parentMap.get(current) ?? null;
  }
  return false;
};

// Get all menus
const getMenus = async (req, res) => {
  try {
    await runMigrationOnce();
    const result = await pool.query('SELECT * FROM sidebar_menus ORDER BY sort_order ASC, id ASC');
    res.json(result.rows);
  } catch (error) {
    console.error('Get Menus Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Get permission / icon / category catalog for Manage Menus UI
const getMenuCatalog = async (req, res) => {
  try {
    const permMap = new Map();
    const registerPair = (legacy, canonical, label = null) => {
      if (legacy) {
        permMap.set(legacy, {
          key: legacy,
          alias: canonical || null,
          kind: 'legacy',
          label: label || legacy,
        });
      }
      if (canonical) {
        permMap.set(canonical, {
          key: canonical,
          alias: legacy || null,
          kind: 'canonical',
          label: label || canonical,
        });
      }
    };

    ALL_MENU_PERMISSIONS.forEach((legacyKey) => {
      registerPair(legacyKey, LEGACY_TO_CANONICAL[legacyKey] || null);
    });
    Object.entries(LEGACY_TO_CANONICAL).forEach(([legacy, canonical]) => {
      registerPair(legacy, canonical);
    });

    // Include DB permissions if table exists
    try {
      const dbPerms = await pool.query('SELECT permission_code, legacy_key, description FROM permissions ORDER BY permission_code ASC');
      for (const row of dbPerms.rows) {
        registerPair(row.legacy_key, row.permission_code, row.description);
      }
    } catch {
      // permissions table may not exist in all environments
    }

    let dbCategories = [];
    try {
      const catRes = await pool.query("SELECT DISTINCT category FROM sidebar_menus WHERE category IS NOT NULL AND category <> ''");
      dbCategories = catRes.rows.map((r) => r.category.trim()).filter(Boolean);
    } catch {
      // ignore
    }

    const categories = [...new Set([...SUGGESTED_CATEGORIES, ...dbCategories])].sort((a, b) => a.localeCompare(b));
    const permissions = Array.from(permMap.values()).sort((a, b) => a.key.localeCompare(b.key));

    res.json({
      permissions,
      categories,
      icons: CURATED_ICONS,
    });
  } catch (error) {
    console.error('Get Menu Catalog Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Save (Add/Update) Menu
const saveMenu = async (req, res) => {
  try {
    const { id, menu_name, link, permission_column, category, sort_order, parent_id, is_visible } = req.body;
    const rawIcon = req.body.icon;

    if (!menu_name || typeof menu_name !== 'string' || menu_name.trim().length === 0) {
      return res.status(400).json({ message: 'menu_name is required' });
    }
    if (menu_name.trim().length > 100) {
      return res.status(400).json({ message: 'menu_name must be under 100 characters' });
    }

    const cleanCategory = String(category || 'General').trim();
    if (cleanCategory.length > 80) {
      return res.status(400).json({ message: 'category must be under 80 characters' });
    }

    const cleanPerm = String(permission_column || '').trim();
    if (!cleanPerm || !PERM_KEY_RE.test(cleanPerm)) {
      return res.status(400).json({ message: 'Valid permission_column is required (letters, numbers, _, ., -)' });
    }

    let normalizedLink;
    try {
      normalizedLink = normalizeMenuLink(link);
    } catch (linkErr) {
      return res.status(linkErr.statusCode || 400).json({ message: linkErr.message });
    }
    if (!normalizedLink) {
      return res.status(400).json({ message: 'link is required' });
    }

    const parsedSortOrder = sort_order != null && sort_order !== '' ? parseInt(sort_order, 10) : 0;
    if (isNaN(parsedSortOrder)) {
      return res.status(400).json({ message: 'sort_order must be a number' });
    }

    const pId = parent_id !== null && parent_id !== undefined && parent_id !== '' ? parseInt(parent_id, 10) : null;
    if (pId !== null && (isNaN(pId) || pId <= 0)) {
      return res.status(400).json({ message: 'parent_id must be a positive number' });
    }

    const menuId = id !== null && id !== undefined && id !== '' ? parseInt(id, 10) : null;
    if (menuId !== null && (isNaN(menuId) || menuId <= 0)) {
      return res.status(400).json({ message: 'id must be a positive number' });
    }

    if (menuId && pId && menuId === pId) {
      return res.status(400).json({ message: 'A menu cannot be its own parent' });
    }

    if (pId !== null) {
      const parentCheck = await pool.query('SELECT id FROM sidebar_menus WHERE id = $1', [pId]);
      if (parentCheck.rows.length === 0) {
        return res.status(400).json({ message: 'Selected parent menu does not exist' });
      }
      if (menuId && (await hasCircularParentChain(menuId, pId))) {
        return res.status(400).json({ message: 'Circular parent hierarchy is not allowed' });
      }
    }

    const icon = normalizeIconClass(rawIcon, menu_name);
    const visible = is_visible === false || is_visible === 0 || is_visible === '0' ? 0 : 1;

    if (menuId) {
      const updateQuery = `
        UPDATE sidebar_menus
        SET menu_name=$1, link=$2, icon=$3, permission_column=$4, category=$5, sort_order=$6, parent_id=$7, is_visible=$8
        WHERE id=$9
        RETURNING *
      `;
      const result = await pool.query(updateQuery, [
        menu_name.trim(),
        normalizedLink,
        icon,
        cleanPerm,
        cleanCategory,
        parsedSortOrder,
        pId,
        visible,
        menuId,
      ]);

      if (result.rowCount === 0) {
        return res.status(404).json({ message: 'Menu not found' });
      }

      res.locals.auditAction = 'MENU_UPDATED';
      res.locals.auditTargetId = String(menuId);
      return res.json({ message: 'Menu updated successfully', menu: result.rows[0] });
    }

    const insertQuery = `
      INSERT INTO sidebar_menus (menu_name, link, icon, permission_column, category, sort_order, parent_id, is_visible)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;
    const insertResult = await pool.query(insertQuery, [
      menu_name.trim(),
      normalizedLink,
      icon,
      cleanPerm,
      cleanCategory,
      parsedSortOrder,
      pId,
      visible,
    ]);

    res.locals.auditAction = 'MENU_CREATED';
    res.locals.auditTargetId = String(insertResult.rows?.[0]?.id || '');
    return res.status(201).json({ message: 'Menu created successfully', menu: insertResult.rows[0] });
  } catch (error) {
    console.error('Save Menu Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  }
};

// Delete Menu (safely promotes children to root unless mode=cascade)
const deleteMenu = async (req, res) => {
  const menuId = parseInt(req.params.id, 10);
  if (isNaN(menuId) || menuId <= 0) {
    return res.status(400).json({ message: 'Invalid menu ID' });
  }

  const mode = String(req.query.mode || 'promote').toLowerCase();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query('SELECT id, menu_name FROM sidebar_menus WHERE id = $1', [menuId]);
    if (existing.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Menu not found' });
    }

    let childrenPromoted = 0;
    let childrenDeleted = 0;
    if (mode === 'cascade') {
      const delChildren = await client.query('DELETE FROM sidebar_menus WHERE parent_id = $1', [menuId]);
      childrenDeleted = delChildren.rowCount || 0;
    } else {
      const promoteRes = await client.query('UPDATE sidebar_menus SET parent_id = NULL WHERE parent_id = $1', [menuId]);
      childrenPromoted = promoteRes.rowCount || 0;
    }

    await client.query('DELETE FROM sidebar_menus WHERE id = $1', [menuId]);
    await client.query('COMMIT');

    res.locals.auditAction = 'MENU_DELETED';
    res.locals.auditTargetId = String(menuId);
    return res.json({
      message: 'Menu deleted successfully',
      deletedId: menuId,
      childrenPromoted,
      childrenDeleted,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Delete Menu Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

// Bulk Visibility Toggle
const updateMenuVisibilityBulk = async (req, res) => {
  const { ids, is_visible } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ message: 'ids array is required' });
  }
  const cleanIds = ids.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0);
  if (cleanIds.length === 0) {
    return res.status(400).json({ message: 'Valid menu IDs are required' });
  }
  const visible = is_visible === false || is_visible === 0 || is_visible === '0' ? 0 : 1;

  try {
    const result = await pool.query(
      'UPDATE sidebar_menus SET is_visible = $1 WHERE id = ANY($2::int[])',
      [visible, cleanIds],
    );
    res.locals.auditAction = visible ? 'MENU_BULK_PUBLISHED' : 'MENU_BULK_HIDDEN';
    return res.json({ message: 'Visibility updated', updatedCount: result.rowCount || 0 });
  } catch (error) {
    console.error('Bulk Visibility Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  }
};

// Update Order (Batch Update)
const updateMenuOrder = async (req, res) => {
  const items = req.body; // Expecting array of { id, parent_id, sort_order }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Invalid data format: non-empty array required' });
  }

  const sanitized = [];
  for (const item of items) {
    const itemId = item?.id != null ? parseInt(item.id, 10) : null;
    const pId = item?.parent_id != null && item.parent_id !== '' ? parseInt(item.parent_id, 10) : null;
    const sortOrder = item?.sort_order != null ? parseInt(item.sort_order, 10) : 0;

    if (!itemId || isNaN(itemId) || itemId <= 0 || isNaN(sortOrder)) {
      return res.status(400).json({ message: 'Each item requires a valid positive id and numeric sort_order' });
    }
    if (pId !== null && (isNaN(pId) || pId <= 0)) {
      return res.status(400).json({ message: 'Invalid parent_id in order payload' });
    }
    if (pId !== null && pId === itemId) {
      return res.status(400).json({ message: `Menu ${itemId} cannot reference itself as parent` });
    }
    sanitized.push({ id: itemId, parent_id: pId, sort_order: sortOrder });
  }

  // Detect cycles within submitted graph
  const nextParentMap = new Map(sanitized.map((x) => [x.id, x.parent_id]));
  for (const item of sanitized) {
    const seen = new Set([item.id]);
    let cur = item.parent_id;
    while (cur != null) {
      if (seen.has(cur)) {
        return res.status(400).json({ message: 'Circular parent hierarchy detected in reorder payload' });
      }
      seen.add(cur);
      cur = nextParentMap.get(cur) ?? null;
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updateQuery = 'UPDATE sidebar_menus SET parent_id = $1, sort_order = $2 WHERE id = $3';

    for (const item of sanitized) {
      await client.query(updateQuery, [item.parent_id, item.sort_order, item.id]);
    }

    await client.query('COMMIT');
    res.locals.auditAction = 'MENU_ORDER_UPDATED';
    return res.json({ message: 'Order updated successfully', updatedCount: sanitized.length });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update Order Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

module.exports = {
  getMenus,
  getMenuCatalog,
  saveMenu,
  deleteMenu,
  updateMenuVisibilityBulk,
  updateMenuOrder,
  normalizeMenuLink,
};
