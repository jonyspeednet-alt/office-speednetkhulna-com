const defaultPool = require('./db');

const ATTENDANCE_DOOR_PERMISSIONS = [
  {
    legacyKey: 'p_attendance_view',
    code: 'attendance.view',
    module: 'attendance',
    name: 'View Attendance & Reports',
    description: 'Read-only access to daily/monthly attendance sheets and Friday duty roster.',
    defaultRoleNames: [],
  },
  {
    legacyKey: 'p_attendance_manage',
    code: 'attendance.manage',
    module: 'attendance',
    name: 'Edit Attendance Logs',
    description: 'Manual attendance punch and status adjustments (separate from duty roster).',
    defaultRoleNames: ['admin', 'super admin', 'superadmin'],
  },
  {
    legacyKey: 'p_roster_manage',
    code: 'attendance.roster.manage',
    module: 'attendance',
    name: 'Manage Duty Roster',
    description: 'Assign, edit, and copy Friday / weekend duty rosters (separate from attendance edits).',
    defaultRoleNames: ['admin', 'super admin', 'superadmin'],
  },
  {
    legacyKey: 'p_door_logs_view',
    code: 'attendance.door_logs.view',
    module: 'attendance',
    name: 'View Door Access Logs',
    description: 'Read-only access to door entry summaries and raw punch logs.',
    defaultRoleNames: [],
  },
  {
    legacyKey: 'p_door_devices_manage',
    code: 'attendance.door_devices.manage',
    module: 'attendance',
    name: 'Manage Doors & Biometric Devices',
    description: 'Biometric device setup, pending approvals, sync/reboot commands, and remote door unlock.',
    defaultRoleNames: [
      'admin',
      'super admin',
      'superadmin',
      'it',
      'it admin',
      'it / security',
      'it & security',
      'security',
      'security admin',
    ],
  },
];

/**
 * Idempotent, zero-data-loss startup initializer for Attendance & Door Logs RBAC keys.
 * - Never drops, updates, or overwrites existing permission rows, role settings, or user denials.
 * - Auto-grants default roles ONLY when a new permission row is inserted for the very first time,
 *   so subsequent admin revocations survive restarts permanently.
 */
const initAttendancePermissions = async ({ pool = defaultPool } = {}) => {
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    const colRes = await client.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'permissions'`
    );
    const colSet = new Set(colRes.rows.map((r) => r.column_name));
    if (colSet.size === 0 || (!colSet.has('code') && !colSet.has('legacy_key'))) {
      await client.query('ROLLBACK');
      return { skipped: true, created: [] };
    }

    const created = [];

    for (const def of ATTENDANCE_DOOR_PERMISSIONS) {
      const existing = await client.query(
        `SELECT id FROM permissions WHERE legacy_key = $1 OR code = $2 LIMIT 1`,
        [def.legacyKey, def.code]
      );
      if (existing.rows.length > 0) continue;

      const insertCols = [];
      const insertVals = [];
      if (colSet.has('code')) {
        insertCols.push('code');
        insertVals.push(def.code);
      }
      if (colSet.has('legacy_key')) {
        insertCols.push('legacy_key');
        insertVals.push(def.legacyKey);
      }
      if (colSet.has('module')) {
        insertCols.push('module');
        insertVals.push(def.module);
      }
      if (colSet.has('name')) {
        insertCols.push('name');
        insertVals.push(def.name);
      }
      if (colSet.has('description')) {
        insertCols.push('description');
        insertVals.push(def.description);
      }

      const placeholders = insertCols.map((_, idx) => `$${idx + 1}`).join(', ');
      const conflictCol = colSet.has('code') ? 'code' : 'legacy_key';
      const ins = await client.query(
        `INSERT INTO permissions (${insertCols.join(', ')})
         VALUES (${placeholders})
         ON CONFLICT (${conflictCol}) DO NOTHING
         RETURNING id`,
        insertVals
      );

      const permId = ins.rows[0]?.id;
      if (!permId) continue;
      created.push(def.legacyKey);

      if (def.defaultRoleNames.length > 0) {
        const rolesRes = await client.query(
          `SELECT id, name FROM roles WHERE LOWER(TRIM(name)) = ANY($1::text[])`,
          [def.defaultRoleNames]
        );
        for (const role of rolesRes.rows) {
          await client.query(
            `INSERT INTO role_permissions (role_id, permission_id)
             SELECT $1, $2
             WHERE NOT EXISTS (
               SELECT 1 FROM role_permissions WHERE role_id = $1 AND permission_id = $2
             )`,
            [role.id, permId]
          );
          await client.query(
            `UPDATE roles
             SET permissions = jsonb_set(COALESCE(permissions, '{}'::jsonb), $2::text[], 'true'::jsonb, true)
             WHERE id = $1
               AND NOT (COALESCE(permissions, '{}'::jsonb) ? $3)`,
            [role.id, `{${def.legacyKey}}`, def.legacyKey]
          ).catch(() => {});
        }
      }
    }

    await client.query('COMMIT');
    if (created.length > 0) {
      console.log(`[RBAC] Attendance/Door permissions initialized: ${created.join(', ')}`);
    }
    return { skipped: false, created };
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.warn('[RBAC] Attendance/Door permissions init skipped:', err.message);
    return { skipped: true, error: err.message, created: [] };
  } finally {
    if (client) client.release();
  }
};

module.exports = {
  ATTENDANCE_DOOR_PERMISSIONS,
  initAttendancePermissions,
};
