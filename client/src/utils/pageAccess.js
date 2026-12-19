// Display-only mirror of server permissionRegistry (isSuperAdmin) +
// checkPermission for the Manage Permissions page.
// Enforcement lives on the server (requirePermission); this helper only
// decides what UI to show, so it must stay in sync with:
//   server/utilities/permissionRegistry.js  (isSuperAdmin, SN-01 master admin)
//   server/middleware/checkPermission.js    (requirePermission)

const MASTER_ADMIN_IDS = new Set(["SN-01"]);

const normalizeRole = (role) => String(role || "").trim().toLowerCase();

export const currentUserFromStorage = () => {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}");
  } catch {
    return {};
  }
};

// Server parity: name-based super-admin applies ONLY to legacy users without
// a role_id. A custom role literally named "Super Admin" does NOT bypass.
export const isSuperAdminUser = (u) => {
  if (!u) return false;
  const emp = String(u.employee_id || u.emp_id || "").trim().toUpperCase();
  if (MASTER_ADMIN_IDS.has(emp)) return true;
  if (u.role_id) return false;
  const role = normalizeRole(u.role_name || u.role);
  return role === "super admin" || role === "superadmin";
};

export const canManagePermissions = (u) => {
  if (!u) return false;
  if (isSuperAdminUser(u)) return true;
  const p = u.permissions || {};
  return Boolean(
    u.all_access ||
      u["system.all_access"] ||
      p.all_access ||
      p["system.all_access"] ||
      p["permissions.manage"] ||
      p.p_manage_permissions ||
      u["permissions.manage"] ||
      u.p_manage_permissions,
  );
};

export const canViewAssets = (user) => {
  if (isSuperAdminUser(user)) return true;
  const grants = { ...user?.permissions, ...user };
  return ['all_access', 'system.all_access', 'assets.view', 'assets.manage', 'p_assets_view', 'p_assets_manage']
    .some(key => [true, 1, '1'].includes(grants[key]));
};

export const hasAnyGrant = (user, keys = []) => {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  const grants = { ...user?.permissions, ...user };
  const isGranted = (k) => [true, 1, '1'].includes(grants[k]);
  if (isGranted('all_access') || isGranted('system.all_access')) return true;
  return keys.some(isGranted);
};

export const canAccessAdminDashboard = (user) =>
  hasAnyGrant(user, [
    'users.manage',
    'p_manage_users',
    'leave.manage',
    'p_manage_leaves',
    'reports.view',
    'p_reports',
  ]);
