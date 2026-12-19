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
       WHERE rp.role_id = $1 AND p.legacy_key IN ('all_access', 'system.all_access')
       LIMIT 1`,
      [roleRow.id]
    );
    return res.rowCount > 0;
  } catch (_) {
    return false;
  }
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
  const { id, name, permissions } = req.body;

  // Input validation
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
    if (id) {
      const existingRes = await client.query('SELECT id, permissions FROM roles WHERE id = $1', [id]);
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
        [trimmedName, id]
      );
      if (dupCheck.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: `Role "${trimmedName}" already exists` });
      }

      const result = await client.query(
        'UPDATE roles SET name = $1, permissions = $2 WHERE id = $3 RETURNING *',
        [trimmedName, JSON.stringify(permissions || {}), id]
      );
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Role not found' });
      }
      await syncRolePermissions(client, id, permissions);
      // Permission set changed — force re-login for everyone holding this role
      await client.query('UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE role_id = $1', [id]);
      const holders = await client.query('SELECT id FROM users WHERE role_id = $1', [id]);
      await client.query('COMMIT');
      // Evict only after commit: a concurrent request must not recache the
      // pre-update role between invalidation and transaction visibility.
      const evict = require('../middleware/auth').evictAuthCache;
      for (const holder of holders.rows) evict(holder.id);
      if (res.locals) res.locals.auditAction = 'ROLE_UPDATED';
      res.json({ message: 'Role updated successfully', role: result.rows[0] });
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
    await client.query('ROLLBACK');
    console.error('Save Role Error:', error);
    res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

// Delete role
const deleteRole = async (req, res) => {
  const { id } = req.params;
  try {
    const roleRes = await pool.query('SELECT id, permissions FROM roles WHERE id = $1', [id]);
    if (roleRes.rowCount === 0) {
      return res.status(404).json({ message: 'Role not found' });
    }
    if ((await roleRowGrantsAllAccess(pool, roleRes.rows[0])) && !actorHasAllAccess(req.user)) {
      return res.status(403).json({
        message: 'Only all-access administrators can delete a global all-access role',
      });
    }

    // Check if role is assigned to any user (via role_id)
    const userCheck = await pool.query('SELECT 1 FROM users WHERE role_id = $1 LIMIT 1', [id]);
    if (userCheck.rowCount > 0) {
      return res.status(400).json({ message: 'Cannot delete role assigned to users' });
    }
    // Also block when legacy text-only users (role_id IS NULL) still carry
    // this role's name — otherwise the semantic link is orphaned silently.
    const legacyCheck = await pool.query(
      `SELECT 1 FROM users u WHERE u.role_id IS NULL
       AND LOWER(TRIM(u.role)) = LOWER(TRIM((SELECT name FROM roles WHERE id = $1))) LIMIT 1`,
      [id]
    );
    if (legacyCheck.rowCount > 0) {
      return res.status(400).json({ message: 'Cannot delete role assigned to users' });
    }
    
    const delResult = await pool.query('DELETE FROM roles WHERE id = $1', [id]);
    if (delResult.rowCount === 0) {
      return res.status(404).json({ message: 'Role not found' });
    }
    if (res.locals) res.locals.auditAction = 'ROLE_DELETED';
    res.json({ message: 'Role deleted successfully' });
  } catch (error) {
    console.error('Delete Role Error:', error);
    res.status(500).json({ message: 'Database Error' });
  }
};

// Assign role to user
// FIX: Added rowCount check + input validation
// Sync fix: users.role TEXT is kept in sync with roles.name so the
// Employees list / Edit form (which read the text column) never disagree
// with Manage Permissions (which reads role_id).
const assignRoleToUser = async (req, res) => {
  const { user_id, role_id } = req.body;

  if (!user_id) {
    return res.status(400).json({ message: 'user_id is required' });
  }

  try {
    const beforeRes = await pool.query(
      'SELECT id, employee_id, role, role_id FROM users WHERE id = $1',
      [user_id]
    );
    if (beforeRes.rowCount === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    const before = beforeRes.rows[0];
    const actorIsAllAccess = actorHasAllAccess(req.user);

    // Prevent non-all-access actors from modifying or demoting an existing all-access account.
    if (!actorIsAllAccess) {
      if (isSuperAdmin(before)) {
        return res.status(403).json({
          message: 'Only all-access administrators can modify a global all-access account',
        });
      }
      if (before.role_id) {
        const currentRoleRes = await pool.query('SELECT id, permissions FROM roles WHERE id = $1', [before.role_id]);
        if (await roleRowGrantsAllAccess(pool, currentRoleRes.rows[0])) {
          return res.status(403).json({
            message: 'Only all-access administrators can modify a global all-access account',
          });
        }
      }
    }

    let roleName = null;
    if (role_id) {
      const roleCheck = await pool.query('SELECT id, name, permissions FROM roles WHERE id = $1', [role_id]);
      if (roleCheck.rowCount === 0) {
        return res.status(404).json({ message: 'Role not found' });
      }
      if ((await roleRowGrantsAllAccess(pool, roleCheck.rows[0])) && !actorIsAllAccess) {
        return res.status(403).json({
          message: 'Only all-access administrators can assign a global all-access role',
        });
      }
      roleName = roleCheck.rows[0].name;
    }

    const result = roleName
      ? await pool.query(
        'UPDATE users SET role_id = $1, role = $2, token_version = COALESCE(token_version, 0) + 1 WHERE id = $3',
        [role_id, roleName, user_id]
      )
      : await pool.query(
        'UPDATE users SET role_id = NULL, role = $1, token_version = COALESCE(token_version, 0) + 1 WHERE id = $2',
        ['Staff', user_id]
      );

    // FIX: If user not found, return 404 instead of silent success
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    try {
      require('../middleware/auth').evictAuthCache(user_id);
    } catch (_) {}
    try {
      const { diffProfile, logProfileHistory: logHist3 } = require('../utilities/profileHistory');
      const afterRes = await pool.query('SELECT role, role_id FROM users WHERE id = $1', [user_id]);
      const changes = diffProfile(before, afterRes.rows[0] || {});
      if (changes.length > 0) {
        await pool.query('UPDATE users SET updated_at = NOW(), updated_by = $2 WHERE id = $1', [user_id, Number(req.user?.id || 0)]);
        logHist3({
          employeeId: Number(user_id),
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
    res.json({ message: 'Role assigned successfully', role: roleName || 'Staff', role_id: role_id || null });
  } catch (error) {
    console.error('Assign Role Error:', error);
    res.status(500).json({ message: 'Database Error' });
  }
};

// Bulk assign or unassign role to multiple users atomically
const bulkAssignRole = async (req, res) => {
  const { user_ids, role_id } = req.body || {};
  if (!Array.isArray(user_ids) || user_ids.length === 0) {
    return res.status(400).json({ message: 'user_ids non-empty array is required' });
  }
  const cleanIds = Array.from(new Set(user_ids.map((id) => parseInt(id, 10)).filter((n) => Number.isSafeInteger(n) && n > 0)));
  if (cleanIds.length === 0) {
    return res.status(400).json({ message: 'Valid user IDs are required' });
  }
  if (cleanIds.length > 200) {
    return res.status(400).json({ message: 'Maximum 200 users per bulk assignment' });
  }
  if (cleanIds.includes(Number(req.user?.id))) {
    return res.status(400).json({ message: 'You cannot bulk-reassign your own active account' });
  }

  const actorIsAllAccess = actorHasAllAccess(req.user);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let roleName = null;
    const parsedRoleId = role_id !== null && role_id !== undefined && role_id !== '' ? parseInt(role_id, 10) : null;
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
        if (isSuperAdmin(u)) {
          await client.query('ROLLBACK');
          return res.status(403).json({
            message: 'Only all-access administrators can modify a global all-access account',
          });
        }
        if (u.role_id) {
          const rRes = await client.query('SELECT id, permissions FROM roles WHERE id = $1', [u.role_id]);
          if (await roleRowGrantsAllAccess(client, rRes.rows[0])) {
            await client.query('ROLLBACK');
            return res.status(403).json({
              message: 'Only all-access administrators can modify a global all-access account',
            });
          }
        }
      }
    }

    const targetIds = targetsRes.rows.map((u) => u.id);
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

    if (res.locals) res.locals.auditAction = 'USER_ROLE_BULK_ASSIGNED';
    return res.json({
      message: 'Roles updated successfully',
      updatedCount: targetIds.length,
      role: roleName || 'Staff',
      role_id: parsedRoleId,
      user_ids: targetIds,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Bulk Assign Role Error:', error);
    return res.status(500).json({ message: 'Database Error' });
  } finally {
    client.release();
  }
};

module.exports = { getRoles, saveRole, deleteRole, assignRoleToUser, bulkAssignRole };
