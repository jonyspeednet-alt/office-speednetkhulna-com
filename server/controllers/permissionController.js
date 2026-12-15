const pool = require('../utilities/db');
const { resolvePermission, LEGACY_TO_CANONICAL, CANONICAL_TO_LEGACY } = require('../utilities/permissionRegistry');

const toTitle = (value) =>
  String(value || '')
    .replace(/^p_/, '')
    .replace(/\./g, ' ')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

const isPermissionKey = (key) => {
  const s = String(key || '');
  return s === 'all_access' || s.startsWith('p_') || s.includes('.');
};

/**
 * Update User Permission Override
 * Supports value = 1 / true ('allow'), 0 / false ('deny'), or 'reset' / null (remove override -> inherit role)
 */
const updatePermission = async (req, res) => {
  let client;
  try {
    if (!resolvePermission(req.user, 'permissions.manage')) {
      return res.status(403).json({ message: 'Unauthorized Access' });
    }
    const { user_id, column, value } = req.body;
    const isReset = value === 'reset' || value === null;
    if (
      !Number.isSafeInteger(Number(user_id)) ||
      Number(user_id) <= 0 ||
      typeof column !== 'string' ||
      !/^[a-zA-Z0-9_.]+$/.test(column) ||
      (!isReset && ![0, 1, '0', '1', false, true].includes(value))
    ) {
      return res.status(400).json({ message: 'Invalid permission update' });
    }

    const legacyKey = (CANONICAL_TO_LEGACY && CANONICAL_TO_LEGACY[column]?.[0]) || column;
    const canonicalFromLegacy = (LEGACY_TO_CANONICAL || {})[legacyKey] || (column.includes('.') ? column : null);
    const isAllAccessKey = legacyKey === 'all_access' || canonicalFromLegacy === 'system.all_access';
    if (isAllAccessKey && !resolvePermission(req.user, 'system.all_access')) {
      return res.status(403).json({ message: 'Only all-access administrators can modify global all-access' });
    }

    const allow = value === 1 || value === '1' || value === true;
    client = await pool.connect();
    await client.query('BEGIN');

    const target = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user_id]);
    if (!target.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found' });
    }

    let catalog = await client.query(
      'SELECT id FROM permissions WHERE legacy_key = $1 OR ($2::text IS NOT NULL AND code = $2) LIMIT 1',
      [legacyKey, canonicalFromLegacy]
    );

    if (!catalog.rows.length) {
      if (!canonicalFromLegacy) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'Unknown permission key' });
      }
      const colRes = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'permissions'`,
      );
      const colSet = new Set(colRes.rows.map((r) => r.column_name));
      const insertCols = [];
      const insertVals = [];
      if (colSet.has('code')) {
        insertCols.push('code');
        insertVals.push(canonicalFromLegacy);
      }
      if (colSet.has('legacy_key')) {
        insertCols.push('legacy_key');
        insertVals.push(legacyKey);
      }
      if (colSet.has('module')) {
        insertCols.push('module');
        insertVals.push(canonicalFromLegacy.split('.')[0] || 'general');
      }
      if (colSet.has('name')) {
        insertCols.push('name');
        insertVals.push(toTitle(legacyKey));
      }
      if (colSet.has('description')) {
        insertCols.push('description');
        insertVals.push(toTitle(legacyKey));
      }
      const placeholders = insertCols.map((_, idx) => `$${idx + 1}`).join(', ');
      const conflictCol = colSet.has('code') ? 'code' : 'legacy_key';
      catalog = await client.query(
        `INSERT INTO permissions (${insertCols.join(', ')})
         VALUES (${placeholders})
         ON CONFLICT (${conflictCol}) DO UPDATE SET legacy_key = COALESCE(permissions.legacy_key, EXCLUDED.legacy_key)
         RETURNING id`,
        insertVals,
      );
    }

    if (isReset) {
      await client.query(
        'DELETE FROM user_permissions WHERE user_id = $1 AND permission_key = ANY($2::text[])',
        [user_id, Array.from(new Set([legacyKey, column, canonicalFromLegacy].filter(Boolean)))]
      );
      await client.query(
        'DELETE FROM user_permission_overrides WHERE user_id = $1 AND permission_id = $2',
        [user_id, catalog.rows[0].id]
      );
    } else {
      if (allow) {
        await client.query(
          `INSERT INTO user_permissions (user_id, permission_key)
           VALUES ($1, $2) ON CONFLICT (user_id, permission_key) DO NOTHING`,
          [user_id, legacyKey]
        );
      } else {
        await client.query(
          'DELETE FROM user_permissions WHERE user_id = $1 AND permission_key = ANY($2::text[])',
          [user_id, Array.from(new Set([legacyKey, column, canonicalFromLegacy].filter(Boolean)))]
        );
      }
      // A revoke must deny inherited role grants, not merely remove an override.
      await client.query(
        `INSERT INTO user_permission_overrides (user_id, permission_id, effect)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, permission_id) DO UPDATE SET effect = EXCLUDED.effect`,
        [user_id, catalog.rows[0].id, allow ? 'allow' : 'deny']
      );
    }

    await client.query('UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1', [user_id]);
    await client.query('COMMIT');
    require('../middleware/auth').evictAuthCache(user_id);
    if (res.locals) {
      res.locals.auditAction = isReset
        ? 'PERMISSION_OVERRIDE_RESET'
        : allow
          ? 'PERMISSION_USER_GRANTED'
          : 'PERMISSION_USER_DENIED';
    }
    return res.status(200).json({ message: 'Success', effect: isReset ? null : allow ? 'allow' : 'deny' });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (_) {}
    }
    console.error('Database Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  } finally {
    if (client) client.release();
  }
};

/**
 * Get Data for Permission Management Page
 * Replaces logic in manage_permissions.php
 */
const getManagePermissionsData = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    if (!resolvePermission(req.user, 'permissions.manage')) {
      return res.status(403).json({ message: 'Unauthorized Access' });
    }

    const menuPermResult = await pool.query(`
      SELECT permission_column, menu_name
      FROM sidebar_menus
      WHERE permission_column IS NOT NULL AND permission_column <> ''
    `);

    const rolePermsResult = await pool.query(`
      SELECT permissions FROM roles WHERE permissions IS NOT NULL
    `);

    const overrideKeysResult = await pool.query(`
      SELECT DISTINCT permission_key FROM user_permissions WHERE permission_key IS NOT NULL AND permission_key <> ''
    `);

    // Normalize canonical dot-keys onto their primary legacy key so each logical
    // permission appears ONCE cleanly instead of duplicating in "Other".
    const resolvePrimaryKey = (key) => {
      if (!key) return null;
      if (CANONICAL_TO_LEGACY && CANONICAL_TO_LEGACY[key]?.length) {
        return CANONICAL_TO_LEGACY[key][0];
      }
      return key;
    };

    const permissionMap = new Map();

    // 1. Registry-defined legacy permission keys (source-of-truth for UI groups).
    Object.keys(LEGACY_TO_CANONICAL || {}).forEach((key) => {
      if (key === 'all_access') return;
      if (isPermissionKey(key)) {
        permissionMap.set(key, {
          permission_column: key,
          canonical_key: LEGACY_TO_CANONICAL[key] || null,
          menu_name: toTitle(key),
          used_by_menus: [],
        });
      }
    });

    // 2. Menu-derived labels (merge onto canonical->legacy key if aliased, keeping all menu names).
    menuPermResult.rows.forEach((row) => {
      if (!row?.permission_column) return;
      const primary = resolvePrimaryKey(row.permission_column);
      if (!primary || primary === 'all_access') return;
      const existing = permissionMap.get(primary);
      const menuName = row.menu_name ? String(row.menu_name).trim() : '';
      const nextMenus = existing?.used_by_menus ? [...existing.used_by_menus] : [];
      if (menuName && !nextMenus.includes(menuName)) nextMenus.push(menuName);

      // Prefer canonical title if multiple menus share the same permission; single-menu uses its menu_name directly
      const resolvedLabel =
        nextMenus.length === 1
          ? nextMenus[0]
          : existing?.menu_name || menuName || toTitle(primary);

      permissionMap.set(primary, {
        permission_column: primary,
        canonical_key: existing?.canonical_key || (LEGACY_TO_CANONICAL || {})[primary] || null,
        menu_name: resolvedLabel,
        used_by_menus: nextMenus,
      });
    });

    // 3. Role JSON keys (only truly unmapped keys added).
    rolePermsResult.rows.forEach((row) => {
      const perms = row?.permissions && typeof row.permissions === 'object' ? row.permissions : {};
      Object.keys(perms).forEach((key) => {
        const primary = resolvePrimaryKey(key);
        if (!primary || primary === 'all_access' || !isPermissionKey(primary)) return;
        if (!permissionMap.has(primary)) {
          permissionMap.set(primary, {
            permission_column: primary,
            canonical_key: (LEGACY_TO_CANONICAL || {})[primary] || null,
            menu_name: toTitle(primary),
            used_by_menus: [],
          });
        }
      });
    });

    // 4. User override keys.
    overrideKeysResult.rows.forEach((row) => {
      const primary = resolvePrimaryKey(row?.permission_key);
      if (!primary || primary === 'all_access' || !isPermissionKey(primary)) return;
      if (!permissionMap.has(primary)) {
        permissionMap.set(primary, {
          permission_column: primary,
          canonical_key: (LEGACY_TO_CANONICAL || {})[primary] || null,
          menu_name: toTitle(primary),
          used_by_menus: [],
        });
      }
    });

    const permissionColumns = Array.from(permissionMap.values())
      .sort((a, b) => a.permission_column.localeCompare(b.permission_column));

    // Fetch users excluding Super Admin / SN-01 / self
    let userResult;
    try {
      userResult = await pool.query(
        `SELECT id, employee_id, full_name, role, role_id, phone, email, status
         FROM users
         WHERE role NOT ILIKE 'super admin'
           AND UPPER(COALESCE(employee_id, '')) != 'SN-01'
           AND id != $1
         ORDER BY full_name ASC`,
        [currentUserId]
      );
    } catch {
      userResult = await pool.query(
        `SELECT id, employee_id, full_name, role, role_id, phone, email
         FROM users
         WHERE role NOT ILIKE 'super admin' AND id != $1
         ORDER BY full_name ASC`,
        [currentUserId]
      );
    }

    // Legacy allow map + RBAC v2 allow/deny overrides
    const activePermResult = await pool.query(`SELECT user_id, permission_key FROM user_permissions`);
    const activePermissions = {};
    const overrideEffects = {};

    activePermResult.rows.forEach((row) => {
      const key = resolvePrimaryKey(row.permission_key);
      if (!key) return;
      if (!activePermissions[row.user_id]) activePermissions[row.user_id] = {};
      if (!overrideEffects[row.user_id]) overrideEffects[row.user_id] = {};
      activePermissions[row.user_id][key] = true;
      overrideEffects[row.user_id][key] = 'allow';
    });

    try {
      const v2Overrides = await pool.query(`
        SELECT o.user_id, o.effect, p.legacy_key, p.code
        FROM user_permission_overrides o
        JOIN permissions p ON p.id = o.permission_id
      `);
      v2Overrides.rows.forEach((row) => {
        const key = resolvePrimaryKey(row.legacy_key || row.code);
        if (!key) return;
        if (!overrideEffects[row.user_id]) overrideEffects[row.user_id] = {};
        if (!activePermissions[row.user_id]) activePermissions[row.user_id] = {};
        overrideEffects[row.user_id][key] = row.effect;
        if (row.effect === 'allow') {
          activePermissions[row.user_id][key] = true;
        } else if (row.effect === 'deny') {
          delete activePermissions[row.user_id][key];
        }
      });
    } catch {
      // user_permission_overrides / permissions may not exist in older schemas
    }

    res.json({
      columns: permissionColumns,
      users: userResult.rows,
      activePermissions,
      overrideEffects,
      actorHasAllAccess: resolvePermission(req.user, 'system.all_access'),
    });
  } catch (error) {
    console.error('Get Permissions Data Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { updatePermission, getManagePermissionsData };
