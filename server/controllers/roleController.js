const pool = require('../utilities/db');
const { isSuperAdmin, isTruthyPermission } = require('../utilities/permissionRegistry');

const actorHasAllAccess = (user) => {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  const merged = { ...(user.permissions || {}), ...user };
  return (
    isTruthyPermission(merged.all_access) ||
    isTruthyPermission(merged['system.all_access'])
  );
};

const rolePayloadGrantsAllAccess = (permissions) => {
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) {
    return false;
  }
  return (
    isTruthyPermission(permissions.all_access) ||
    isTruthyPermission(permissions['system.all_access'])
  );
};

const roleRowGrantsAllAccess = async (dbClient, roleRow) => {
  if (!roleRow) return false;
  if (rolePayloadGrantsAllAccess(roleRow.permissions)) return true;
  if (!roleRow.id) return false;
  try {
    const res = await dbClient.query(
      `SELECT 1
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = $1
         AND (p.legacy_key IN ('all_access', 'system.all_access') OR p.code = 'system.all_access')
       LIMIT 1`,
      [roleRow.id]
    );
    return res.rowCount > 0;
  } catch (_) {
    return false;
  }
};
const permissionsSignature = (permissions) => {
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) return '';
  return Object.entries(permissions)
    .filter(([, val]) => isTruthyPermission(val))
    .map(([key]) => String(key))
    .sort()
    .join('|');
};

const targetAccountHasAllAccess = async (dbClient, targetUser) => {
  if (!targetUser) return false;
  if (isSuperAdmin(targetUser)) return true;
  if (!targetUser.role_id && String(targetUser.role || '').trim().toLowerCase() === 'admin') {
    return true;
  }
  if (targetUser.role_id) {
    const currentRoleRes = await dbClient.query('SELECT id, permissions FROM roles WHERE id = $1', [targetUser.role_id]);
    if (await roleRowGrantsAllAccess(dbClient, currentRoleRes.rows[0])) return true;
  }
  try {
    const upRes = await dbClient.query(
      `SELECT 1 FROM user_permissions
       WHERE user_id = $1 AND permission_key IN ('all_access', 'system.all_access')
       LIMIT 1`,
      [targetUser.id],
    );
    if (upRes.rowCount > 0 || (Array.isArray(upRes.rows) && upRes.rows.length > 0)) return true;
  } catch (_) {}
  try {
    const ovRes = await dbClient.query(
      `SELECT 1
       FROM user_permission_overrides o
       JOIN permissions p ON p.id = o.permission_id
       WHERE o.user_id = $1 AND o.effect = 'allow'
         AND (p.legacy_key IN ('all_access', 'system.all_access') OR p.code = 'system.all_access')
       LIMIT 1`,
      [targetUser.id],
    );
    if (ovRes.rowCount > 0 || (Array.isArray(ovRes.rows) && ovRes.rows.length > 0)) return true;
  } catch (_) {}
  return false;
};
// Get all roles
const getRoles = async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM roles ORDER BY name ASC');
    res.json(result.rows);
  } catch (error) {
    console.error('Get Roles Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Keep the RBAC v2 normalized table (role_permissions) in sync with
// roles.permissions JSONB after every create/update — see
// migrations/20260707_rbac_v2_phase1_up.sql. Permission keys not yet in the
// `permissions` catalog are silently skipped (no-op), not an error.
const syncRolePermissions = async (client, roleId, permissions) => {
  await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
  await client.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT DISTINCT $1::integer, p.id
     FROM jsonb_each($2::jsonb) AS kv(key, value)
     JOIN permissions p ON (p.legacy_key = kv.key OR p.code = kv.key)
     WHERE kv.value IN ('true'::jsonb, '1'::jsonb, '"1"'::jsonb)`,
    [roleId, JSON.stringify(permissions || {})],
  );
};

// Create or update role
const saveRole = async (req, res) => {
  const { id, name, permissions } = req.body || {};
  const hasId = id !== undefined && id !== null && id !== '';
  const parsedId = hasId ? Number(id) : null;

  // Input validation
  if (hasId && (!Number.isSafeInteger(parsedId) || parsedId <= 0)) {
    return res.status(400).json({ message: 'Valid role id is required' });
  }
  if (!name || !String(name).trim()) {
    return res.status(400).json({ message: 'Role name is required' });
  }
  if (
    permissions !== undefined &&
    (typeof permissions !== 'object' || permissions === null || Array.isArray(permissions))
  ) {
    return res.status(400).json({ message: 'Invalid permissions object' });
  }
  const trimmedName = String(name).trim();

  // Server-side invariant: only existing all-access actors can grant global all-access.
  if (rolePayloadGrantsAllAccess(permissions) && !actorHasAllAccess(req.user)) {
    return res.status(403).json({
      message: 'Only all-access administrators can grant global all-access',
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (parsedId) {
      const existingRes = await client.query('SELECT id, permissions FROM roles WHERE id = $1 FOR UPDATE', [parsedId]);
      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Role not found' });
      }
      if ((await roleRowGrantsAllAccess(client, existingRes.rows[0])) && !actorHasAllAccess(req.user)) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          message: 'Only all-access administrators can modify a global all-access role',
        });
      }

      // FIX: Check duplicate name on UPDATE (exclude self)
      const dupCheck = await client.query(
        'SELECT id FROM roles WHERE LOWER(name) = LOWER($1) AND id != $2 LIMIT 1',
        [trimmedName, parsedId]
      );
      if (dupCheck.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: `Role "${trimmedName}" already exists` });
      }

      const nextPermissions = permissions === undefined
        ? (existingRes.rows[0].permissions || {})
        : (permissions || {});
      const permsChanged =
        permissionsSignature(existingRes.rows[0].permissions) !== permissionsSignature(nextPermissions);

      const result = await client.query(
        'UPDATE roles SET name = $1, permissions = $2 WHERE id = $3 RETURNING *',
        [trimmedName, JSON.stringify(nextPermissions), parsedId]
      );
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Role not found' });
      }
      let selfAffected = false;
      let holdersRows = [];
      if (permsChanged) {
        await syncRolePermissions(client, parsedId, nextPermissions);
        // Permission set changed — force re-login for everyone holding this role
        await client.query('UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE role_id = $1', [parsedId]);
        const holders = await client.query('SELECT id FROM users WHERE role_id = $1', [parsedId]);
        holdersRows = holders.rows || [];
        selfAffected = holdersRows.some((h) => Number(h.id) === Number(req.user?.id));
      }
      await client.query('COMMIT');
      // Evict only after commit: a concurrent request must not recache the
      // pre-update role between invalidation and transaction visibility.
      if (holdersRows.length > 0) {
        const evict = require('../middleware/auth').evictAuthCache;
        for (const holder of holdersRows) evict(holder.id);
      }
      if (res.locals) res.locals.auditAction = 'ROLE_UPDATED';
      res.json({ message: 'Role updated successfully', role: result.rows[0], selfAffected });
    } else {
      // FIX: Check duplicate name on CREATE
      const dupCheck = await client.query(
        'SELECT id FROM roles WHERE LOWER(name) = LOWER($1) LIMIT 1',
        [trimmedName]
      );
      if (dupCheck.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: `Role "${trimmedName}" already exists` });
      }

      const result = await client.query(
        'INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING *',
        [trimmedName, JSON.stringify(permissions || {})]
      );
      await syncRolePermissions(client, result.rows[0].id, permissions);
      await client.query('COMMIT');
      if (res.locals) res.locals.auditAction = 'ROLE_CREATED';
      res.status(201).json({ message: 'Role created successfully', role: result.rows[0] });
    }
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Save Role Error:', error);
    res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

// Delete role
const deleteRole = async (req, res) => {
  const roleId = Number(req.params.id);
  if (!Number.isSafeInteger(roleId) || roleId <= 0) {
    return res.status(400).json({ message: 'Valid role id is required' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const roleRes = await client.query('SELECT id, name, permissions FROM roles WHERE id = $1 FOR UPDATE', [roleId]);
    if (roleRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Role not found' });
    }
    if ((await roleRowGrantsAllAccess(client, roleRes.rows[0])) && !actorHasAllAccess(req.user)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        message: 'Only all-access administrators can delete a global all-access role',
      });
    }

    // Check if role is assigned to any user (via role_id)
    const userCheck = await client.query('SELECT 1 FROM users WHERE role_id = $1 LIMIT 1', [roleId]);
    if (userCheck.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Cannot delete role assigned to users' });
    }
    // Also block when legacy text-only users (role_id IS NULL) still carry
    // this role's name — otherwise the semantic link is orphaned silently.
    const legacyCheck = await client.query(
      `SELECT 1 FROM users u WHERE u.role_id IS NULL
       AND LOWER(TRIM(COALESCE(u.role, ''))) = LOWER(TRIM($1)) LIMIT 1`,
      [roleRes.rows[0].name || '']
    );
    if (legacyCheck.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Cannot delete role assigned to users' });
    }

    try {
      await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
    } catch (_) {
      // Normalized table may not exist in older schemas
    }
    const delResult = await client.query('DELETE FROM roles WHERE id = $1', [roleId]);
    if (delResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Role not found' });
    }
    await client.query('COMMIT');
    if (res.locals) res.locals.auditAction = 'ROLE_DELETED';
    res.json({ message: 'Role deleted successfully' });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Delete Role Error:', error);
    res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

// Assign role to user
// FIX: Added rowCount check + input validation
// Sync fix: users.role TEXT is kept in sync with roles.name so the
// Employees list / Edit form (which read the text column) never disagree
// with Manage Permissions (which reads role_id).
const assignRoleToUser = async (req, res) => {
  const { user_id, role_id } = req.body || {};
  const parsedUserId = Number(user_id);
  const hasRoleId = role_id !== null && role_id !== undefined && role_id !== '';
  const parsedRoleId = hasRoleId ? Number(role_id) : null;

  if (!Number.isSafeInteger(parsedUserId) || parsedUserId <= 0) {
    return res.status(400).json({ message: 'Valid user_id is required' });
  }
  if (hasRoleId && (!Number.isSafeInteger(parsedRoleId) || parsedRoleId <= 0)) {
    return res.status(400).json({ message: 'Valid role_id is required' });
  }
  if (parsedUserId === Number(req.user?.id)) {
    return res.status(400).json({ message: 'You cannot reassign your own active account' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const beforeRes = await client.query(
      'SELECT id, employee_id, role, role_id FROM users WHERE id = $1 FOR UPDATE',
      [parsedUserId]
    );
    if (beforeRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found' });
    }
    const before = beforeRes.rows[0];
    const actorIsAllAccess = actorHasAllAccess(req.user);

    // Prevent non-all-access actors from modifying or demoting an existing all-access account
    // (covers Super Admin, legacy Admin, all-access role, or direct all_access overrides).
    if (!actorIsAllAccess && (await targetAccountHasAllAccess(client, before))) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        message: 'Only all-access administrators can modify a global all-access account',
      });
    }

    let roleName = null;
    if (parsedRoleId) {
      const roleCheck = await client.query('SELECT id, name, permissions FROM roles WHERE id = $1', [parsedRoleId]);
      if (roleCheck.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Role not found' });
      }
      if ((await roleRowGrantsAllAccess(client, roleCheck.rows[0])) && !actorIsAllAccess) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          message: 'Only all-access administrators can assign a global all-access role',
        });
      }
      roleName = roleCheck.rows[0].name;
    }

    const result = roleName
      ? await client.query(
        'UPDATE users SET role_id = $1, role = $2, token_version = COALESCE(token_version, 0) + 1 WHERE id = $3',
        [parsedRoleId, roleName, parsedUserId]
      )
      : await client.query(
        'UPDATE users SET role_id = NULL, role = $1, token_version = COALESCE(token_version, 0) + 1 WHERE id = $2',
        ['Staff', parsedUserId]
      );

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found' });
    }

    await client.query('COMMIT');
    try {
      require('../middleware/auth').evictAuthCache(parsedUserId);
    } catch (_) {}
    try {
      const { diffProfile, logProfileHistory: logHist3 } = require('../utilities/profileHistory');
      const nextRole = roleName || 'Staff';
      const changes = diffProfile(before, { role: nextRole, role_id: parsedRoleId });
      if (changes.length > 0) {
        await pool.query('UPDATE users SET updated_at = NOW(), updated_by = $2 WHERE id = $1', [parsedUserId, Number(req.user?.id || 0)]);
        logHist3({
          employeeId: parsedUserId,
          actorId: Number(req.user?.id || 0) || null,
          actorName: req.user?.full_name || req.user?.name || null,
          source: 'role_assign',
          changes,
        });
      }
    } catch (histErr) {
      console.error('[ProfileHistory] assignRole hook failed:', histErr.message);
    }

    if (res.locals) res.locals.auditAction = 'USER_ROLE_ASSIGNED';
    res.json({ message: 'Role assigned successfully', role: roleName || 'Staff', role_id: parsedRoleId });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Assign Role Error:', error);
    res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

// Bulk assign or unassign role to multiple users atomically
const bulkAssignRole = async (req, res) => {
  const { user_ids, role_id } = req.body || {};
  if (!Array.isArray(user_ids) || user_ids.length === 0) {
    return res.status(400).json({ message: 'user_ids non-empty array is required' });
  }
  const cleanIds = Array.from(
    new Set(
      user_ids
        .map((id) => Number(id))
        .filter((n) => Number.isSafeInteger(n) && n > 0),
    ),
  );
  if (cleanIds.length === 0) {
    return res.status(400).json({ message: 'Valid user IDs are required' });
  }
  if (cleanIds.length > 200) {
    return res.status(400).json({ message: 'Maximum 200 users per bulk assignment' });
  }
  if (cleanIds.includes(Number(req.user?.id))) {
    return res.status(400).json({ message: 'You cannot bulk-reassign your own active account' });
  }

  const hasRoleId = role_id !== null && role_id !== undefined && role_id !== '';
  const parsedRoleId = hasRoleId ? Number(role_id) : null;
  if (hasRoleId && (!Number.isSafeInteger(parsedRoleId) || parsedRoleId <= 0)) {
    return res.status(400).json({ message: 'Valid role_id is required' });
  }

  const actorIsAllAccess = actorHasAllAccess(req.user);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let roleName = null;
    if (parsedRoleId) {
      const roleCheck = await client.query('SELECT id, name, permissions FROM roles WHERE id = $1', [parsedRoleId]);
      if (roleCheck.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Role not found' });
      }
      if ((await roleRowGrantsAllAccess(client, roleCheck.rows[0])) && !actorIsAllAccess) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          message: 'Only all-access administrators can assign a global all-access role',
        });
      }
      roleName = roleCheck.rows[0].name;
    }

    const targetsRes = await client.query(
      'SELECT id, employee_id, role, role_id FROM users WHERE id = ANY($1::int[]) FOR UPDATE',
      [cleanIds]
    );
    if (targetsRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'No matching users found' });
    }

    if (!actorIsAllAccess) {
      for (const u of targetsRes.rows) {
        if (await targetAccountHasAllAccess(client, u)) {
          await client.query('ROLLBACK');
          return res.status(403).json({
            message: 'Only all-access administrators can modify a global all-access account',
          });
        }
      }
    }

    const targetIds = targetsRes.rows.map((u) => u.id);
    const nextRole = roleName || 'Staff';
    if (roleName) {
      await client.query(
        'UPDATE users SET role_id = $1, role = $2, token_version = COALESCE(token_version, 0) + 1 WHERE id = ANY($3::int[])',
        [parsedRoleId, roleName, targetIds]
      );
    } else {
      await client.query(
        'UPDATE users SET role_id = NULL, role = $1, token_version = COALESCE(token_version, 0) + 1 WHERE id = ANY($2::int[])',
        ['Staff', targetIds]
      );
    }

    await client.query('COMMIT');
    try {
      const evict = require('../middleware/auth').evictAuthCache;
      targetIds.forEach((uid) => evict(uid));
    } catch (_) {}
    try {
      const { diffProfile, logProfileHistory } = require('../utilities/profileHistory');
      const actorId = Number(req.user?.id || 0) || null;
      const actorName = req.user?.full_name || req.user?.name || null;
      const changedIds = [];
      for (const u of targetsRes.rows) {
        const changes = diffProfile(u, { role: nextRole, role_id: parsedRoleId });
        if (changes.length > 0) {
          changedIds.push(u.id);
          logProfileHistory({
            employeeId: Number(u.id),
            actorId,
            actorName,
            source: 'role_assign_bulk',
            changes,
          });
        }
      }
      if (changedIds.length > 0) {
        await pool.query(
          'UPDATE users SET updated_at = NOW(), updated_by = $2 WHERE id = ANY($1::int[])',
          [changedIds, actorId || 0],
        );
      }
    } catch (histErr) {
      console.error('[ProfileHistory] bulkAssignRole hook failed:', histErr.message);
    }

    if (res.locals) res.locals.auditAction = 'USER_ROLE_BULK_ASSIGNED';
    return res.json({
      message: 'Roles updated successfully',
      updatedCount: targetIds.length,
      role: nextRole,
      role_id: parsedRoleId,
      user_ids: targetIds,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Bulk Assign Role Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

module.exports = { getRoles, saveRole, deleteRole, assignRoleToUser, bulkAssignRole };
