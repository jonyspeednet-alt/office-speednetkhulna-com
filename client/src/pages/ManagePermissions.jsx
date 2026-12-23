import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  clearUserOverrides,
  getManagePermissionsData,
  updatePermission,
} from "../services/permissionService";
import {
  getRoles,
  saveRole,
  deleteRole,
  assignRoleToUser,
  bulkAssignRole,
} from "../services/roleService";
import { t } from "../i18n";
import { canManagePermissions, currentUserFromStorage } from "../utils/pageAccess";
import "../styles/ManagePermissions.css";

// Consolidated, non-overlapping permission groups (no duplicate Asset/Work groups, includes Route Visits)
const permissionGroups = {
  user_management: [
    "p_employees",
    "p_edit_any_profile",
    "p_employee_create_edit",
    "p_manage_users",
  ],
  leave_management: [
    "p_manage_leaves",
  ],
  attendance: ["p_attendance_view", "p_attendance_manage", "p_roster_manage"],
  door_access: ["p_door_logs_view", "p_door_devices_manage"],
  payroll: ["p_payroll_manage", "p_payroll_view"],
  reseller_management: [
    "p_reseller_list",
    "p_reseller_profile",
    "p_request_bw",
    "p_requests_admin",
    "p_approve_request",
    "p_tech_task",
    "p_bandwidth_report",
    "p_billing_logs",
    "p_add_discount",
    "p_monthly_summary",
    "p_generate_bill",
    "p_invoice",
    "p_view_static_invoice",
    "p_add_reseller",
    "p_noc_view",
  ],
  support: [
    "p_support_view",
    "p_support_create",
    "p_support_update",
    "p_support_assign",
    "p_support_revert",
    "p_support_mikrotik_sync",
    "p_support_router_manage",
  ],
  sales_route: ["p_route_visit", "p_route_visit_verify"],
  hr_documents: ["p_appointment_letter", "p_termination_letter"],
  procurement: ["p_manage_procurement", "p_view_procurement"],
  assets: ["p_assets_view", "p_asset_management", "p_assets_manage"],
  work_tracker: ["p_office_work", "p_office_work_tracker", "p_work_tracker_admin"],
  content_studio: ["p_content_studio_manage"],
  call_recordings: ["p_call_recordings_manage"],
  system: [
    "p_manage_permissions",
    "p_manage_menus",
    "p_reports",
    "p_notices",
    "p_calendar",
    "p_phone_directory",
    "p_system_logs",
  ],
};

const GROUP_ICONS = {
  user_management: "fa-users-cog",
  leave_management: "fa-calendar-check",
  attendance: "fa-clock",
  door_access: "fa-door-open",
  payroll: "fa-money-check-dollar",
  content_studio: "fa-photo-film",
  call_recordings: "fa-headphones",
  system: "fa-cog",
  reseller_management: "fa-network-wired",
  support: "fa-headset",
  sales_route: "fa-route",
  hr_documents: "fa-file-lines",
  procurement: "fa-boxes-stacked",
  work_tracker: "fa-briefcase",
  assets: "fa-cubes",
  other: "fa-shield-halved",
};

// Kept hidden from /manage-permissions UI (always-on self-service or superseded
// by assigned approvers). Never delete DB keys or role JSON.
const HIDDEN_LEGACY_LEAVE_KEY_SET = new Set([
  "p_apply_leave",
  "p_my_leaves",
  "p_leave_submission",
  "p_approvals",
  "leave.apply",
  "leave.my",
  "leave.submit",
  "leave.approvals.view",
]);

// Superseded by p_manage_leaves, but still enforced server-side for backward
// compatibility. Shown in UI with a "Legacy Active" badge ONLY if a role
// currently grants it or a user currently has an override on it.
const CONDITIONAL_LEGACY_LEAVE_KEY_SET = new Set([
  "p_entitlements",
  "leave.entitlements.manage",
]);

const groupTitle = (g) => {
  if (g === "user_management") return t("managePermissions.userManagement");
  if (g === "leave_management") return t("managePermissions.leaveManagement");
  if (g === "attendance") return t("managePermissions.attendance");
  if (g === "door_access") return t("managePermissions.doorAccess");
  if (g === "payroll") return t("managePermissions.payroll");
  if (g === "content_studio") return t("managePermissions.contentStudio");
  if (g === "call_recordings") return t("managePermissions.callRecordings");
  if (g === "system") return t("managePermissions.system");
  if (g === "reseller_management") return t("managePermissions.resellerManagement");
  if (g === "support") return t("managePermissions.supportTicket");
  if (g === "sales_route") return t("managePermissions.salesRouteVisits");
  if (g === "hr_documents") return t("managePermissions.hrDocuments");
  if (g === "procurement") return t("managePermissions.procurement");
  if (g === "work_tracker") return t("managePermissions.workTracker");
  if (g === "assets") return t("managePermissions.assets");
  return t("managePermissions.other");
};

const isTruthyPerm = (val) => val === true || val === 1 || val === "1";

const isUserInactive = (u) =>
  Boolean(u?.status && String(u.status).trim().toLowerCase() !== "active");

const titleize = (k) => {
  const s = String(k ?? "").trim();
  if (!s) return "—";
  if (!/^[A-Za-z0-9_.]+$/.test(s)) return s;
  return s
    .replace(/^p_/, "")
    .replace(/\./g, " ")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

const PERMISSION_UI_META = {
  p_employees: { level: "read", labelKey: "managePermissions.permLabel_p_employees", descKey: "managePermissions.permDesc_p_employees" },
  p_edit_any_profile: { level: "edit", labelKey: "managePermissions.permLabel_p_edit_any_profile", descKey: "managePermissions.permDesc_p_edit_any_profile" },
  p_employee_create_edit: { level: "hr", labelKey: "managePermissions.permLabel_p_employee_create_edit", descKey: "managePermissions.permDesc_p_employee_create_edit" },
  p_manage_users: { level: "admin", labelKey: "managePermissions.permLabel_p_manage_users", descKey: "managePermissions.permDesc_p_manage_users" },
  p_assets_view: { level: "read", labelKey: "managePermissions.permLabel_p_assets_view", descKey: "managePermissions.permDesc_p_assets_view" },
  p_asset_management: { level: "ops", labelKey: "managePermissions.permLabel_p_asset_management", descKey: "managePermissions.permDesc_p_asset_management" },
  p_assets_manage: { level: "admin", labelKey: "managePermissions.permLabel_p_assets_manage", descKey: "managePermissions.permDesc_p_assets_manage" },
  p_manage_leaves: { level: "hr", labelKey: "managePermissions.permLabel_p_manage_leaves", descKey: "managePermissions.permDesc_p_manage_leaves" },
  p_entitlements: { level: "legacy", labelKey: "managePermissions.permLabel_p_entitlements", descKey: "managePermissions.permDesc_p_entitlements" },
  p_attendance_view: { level: "read", labelKey: "managePermissions.permLabel_p_attendance_view", descKey: "managePermissions.permDesc_p_attendance_view" },
  p_attendance_manage: { level: "hr", labelKey: "managePermissions.permLabel_p_attendance_manage", descKey: "managePermissions.permDesc_p_attendance_manage" },
  p_roster_manage: { level: "ops", labelKey: "managePermissions.permLabel_p_roster_manage", descKey: "managePermissions.permDesc_p_roster_manage" },
  p_door_logs_view: { level: "read", labelKey: "managePermissions.permLabel_p_door_logs_view", descKey: "managePermissions.permDesc_p_door_logs_view" },
  p_door_devices_manage: { level: "it", labelKey: "managePermissions.permLabel_p_door_devices_manage", descKey: "managePermissions.permDesc_p_door_devices_manage" },
};

const getLevelLabel = (level) => {
  if (level === "read") return t("managePermissions.levelRead");
  if (level === "edit") return t("managePermissions.levelEdit");
  if (level === "hr") return t("managePermissions.levelHr");
  if (level === "ops") return t("managePermissions.levelOps");
  if (level === "it") return t("managePermissions.levelIt");
  if (level === "admin") return t("managePermissions.levelAdmin");
  if (level === "legacy") return t("managePermissions.levelLegacy");
  return "";
};

const escapeCsv = (val) => {
  const raw = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const downloadCsvFile = (filename, headers, rows) => {
  const lines = [headers.map(escapeCsv).join(",")];
  rows.forEach((r) => lines.push(r.map(escapeCsv).join(",")));
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const useAutoMessage = () => {
  const [msg, setMsg] = useState(null);
  const timerRef = useRef(null);
  const clear = useCallback(() => {
    clearTimeout(timerRef.current);
    setMsg(null);
  }, []);
  const show = useCallback((type, text) => {
    setMsg({ type, text });
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setMsg(null), type === "danger" ? 8000 : 4500);
  }, []);
  return [msg, show, clear];
};

const ManagePermissions = () => {
  const currentUser = currentUserFromStorage();
  const canAccessPage = canManagePermissions(currentUser);

  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState([]);
  const [columns, setColumns] = useState([]);
  const [roles, setRoles] = useState([]);
  const [activePermissions, setActivePermissions] = useState({});
  const [overrideEffects, setOverrideEffects] = useState({});
  const [actorHasAllAccess, setActorHasAllAccess] = useState(false);

  const [activeTab, setActiveTab] = useState("roles");
  const [roleViewMode, setRoleViewMode] = useState("editor"); // 'editor' | 'matrix'
  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [permSearch, setPermSearch] = useState("");

  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("ALL");
  const [userStatusFilter, setUserStatusFilter] = useState("ACTIVE"); // 'ACTIVE' | 'INACTIVE' | 'ALL'
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [bulkRoleId, setBulkRoleId] = useState("");
  const [bulkAssigning, setBulkAssigning] = useState(false);

  const [overrideSearch, setOverrideSearch] = useState("");
  const [overrideGroupFilter, setOverrideGroupFilter] = useState(null);
  const [showOnlyOverrides, setShowOnlyOverrides] = useState(false);
  const [overrideColSearch, setOverrideColSearch] = useState("");

  const [message, showMessage, clearMessage] = useAutoMessage();

  // Effective Access preview modal user
  const [previewUser, setPreviewUser] = useState(null);

  // Role Create / Rename / Clone Modal State
  const [roleModal, setRoleModal] = useState({
    open: false,
    mode: "create",
    role: null,
    name: "",
    error: "",
    saving: false,
  });

  // In-theme Confirm Dialog
  const [confirmState, setConfirmState] = useState({
    open: false,
    title: "",
    text: "",
    confirmLabel: "",
    danger: true,
    onConfirm: null,
  });

  const [clearingIds, setClearingIds] = useState({});
  const [assigningIds, setAssigningIds] = useState({});
  const [toggling, setToggling] = useState({});
  const [bulkPending, setBulkPending] = useState({});
  const [loadErrors, setLoadErrors] = useState({ perms: null, roles: null });

  const roleModalInputRef = useRef(null);
  const roleSavingRef = useRef(new Set());

  const fetchData = useCallback(async () => {
    if (!canAccessPage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setLoadErrors({ perms: null, roles: null });
      const [pr, rr] = await Promise.allSettled([
        getManagePermissionsData(),
        getRoles(),
      ]);
      if (pr.status === "fulfilled") {
        const permData = pr.value || {};
        setUsers(Array.isArray(permData.users) ? permData.users : []);
        setColumns(Array.isArray(permData.columns) ? permData.columns : []);
        setActivePermissions(permData.activePermissions || {});
        setOverrideEffects(permData.overrideEffects || {});
        setActorHasAllAccess(Boolean(permData.actorHasAllAccess));
      } else {
        setLoadErrors((e) => ({
          ...e,
          perms: pr.reason?.message || t("managePermissions.loadFailed"),
        }));
      }
      if (rr.status === "fulfilled") {
        const loadedRoles = Array.isArray(rr.value) ? rr.value : [];
        setRoles(loadedRoles);
        setSelectedRoleId((prev) =>
          loadedRoles.some((r) => r.id === prev) ? prev : (loadedRoles[0]?.id ?? null),
        );
      } else {
        setLoadErrors((e) => ({
          ...e,
          roles: rr.reason?.message || t("managePermissions.loadFailed"),
        }));
      }
    } finally {
      setLoading(false);
    }
  }, [canAccessPage]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (overrideGroupFilter !== null || columns.length === 0) return;
    if (columns.length > 30) {
      const present = new Set(columns.map((c) => c.permission_column));
      const first = Object.keys(permissionGroups).find((g) =>
        permissionGroups[g].some((k) => present.has(k)),
      );
      setOverrideGroupFilter(first || "all");
    } else {
      setOverrideGroupFilter("all");
    }
  }, [columns, overrideGroupFilter]);

  useEffect(() => {
    if (!roleModal.open) return;
    const tId = setTimeout(() => roleModalInputRef.current?.focus(), 20);
    const onKey = (e) => {
      if (e.key === "Escape") {
        setRoleModal((s) => ({ ...s, open: false, error: "" }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(tId);
      window.removeEventListener("keydown", onKey);
    };
  }, [roleModal.open]);

  useEffect(() => {
    if (!previewUser && !confirmState.open) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (confirmState.open) confirmState.onConfirm?.(false);
      else if (previewUser) setPreviewUser(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewUser, confirmState]);

  const askConfirm = useCallback(({ title, text = "", confirmLabel, danger = true }) => {
    return new Promise((resolve) => {
      setConfirmState({
        open: true,
        title,
        text,
        confirmLabel: confirmLabel || t("managePermissions.confirmBtn"),
        danger,
        onConfirm: (accepted) => {
          setConfirmState((s) => ({ ...s, open: false, onConfirm: null }));
          resolve(accepted);
        },
      });
    });
  }, []);

  const colMetaMap = useMemo(() => {
    const m = new Map();
    columns.forEach((c) => {
      m.set(c.permission_column, {
        name: c.menu_name || titleize(c.permission_column),
        canonical: c.canonical_key || null,
        usedByMenus: Array.isArray(c.used_by_menus) ? c.used_by_menus : [],
      });
    });
    return m;
  }, [columns]);

  const getColName = useCallback(
    (k) => {
      const uiMeta = PERMISSION_UI_META[k];
      if (uiMeta?.labelKey) return t(uiMeta.labelKey);
      return colMetaMap.get(k)?.name || titleize(k);
    },
    [colMetaMap],
  );

  const getColDesc = useCallback(
    (k) => {
      const uiMeta = PERMISSION_UI_META[k];
      return uiMeta?.descKey ? t(uiMeta.descKey) : "";
    },
    [],
  );

  const getColLevel = useCallback(
    (k) => PERMISSION_UI_META[k]?.level || null,
    [],
  );

  const getColMenus = useCallback(
    (k) => colMetaMap.get(k)?.usedByMenus || [],
    [colMetaMap],
  );

  const roleHasPerm = useCallback(
    (role, pk) => {
      const perms = role?.permissions || {};
      if (isTruthyPerm(perms[pk])) return true;
      const canonical = colMetaMap.get(pk)?.canonical;
      if (canonical && isTruthyPerm(perms[canonical])) return true;
      return false;
    },
    [colMetaMap],
  );

  const countRoleEnabledPerms = useCallback((role) => {
    const perms = role?.permissions || {};
    return Object.values(perms).filter(isTruthyPerm).length;
  }, []);

  const groupMap = useMemo(() => {
    const m = new Map();
    Object.entries(permissionGroups).forEach(([g, ks]) =>
      ks.forEach((k) => {
        if (!m.has(k)) m.set(k, g);
      }),
    );
    return m;
  }, []);

  const getGroup = useCallback((pk) => groupMap.get(pk) || "other", [groupMap]);

  const hasLegacyEntitlementRoleGrant = useMemo(
    () =>
      roles.some((r) => {
        const perms = r?.permissions || {};
        return (
          isTruthyPerm(perms.p_entitlements) ||
          isTruthyPerm(perms["leave.entitlements.manage"])
        );
      }),
    [roles],
  );

  const hasLegacyEntitlementOverride = useMemo(
    () =>
      users.some((u) => {
        const eff = overrideEffects[u.id] || {};
        const act = activePermissions[u.id] || {};
        return ["p_entitlements", "leave.entitlements.manage"].some(
          (k) => eff[k] === "allow" || eff[k] === "deny" || (!eff[k] && act[k]),
        );
      }),
    [activePermissions, overrideEffects, users],
  );

  const extraKeys = useMemo(() => {
    const grouped = new Set(Object.values(permissionGroups).flat());
    return columns
      .map((c) => c.permission_column)
      .filter(
        (k) =>
          k !== "all_access" &&
          k !== "system.all_access" &&
          !grouped.has(k) &&
          !HIDDEN_LEGACY_LEAVE_KEY_SET.has(k) &&
          !CONDITIONAL_LEGACY_LEAVE_KEY_SET.has(k),
      );
  }, [columns]);

  const roleNameMap = useMemo(() => {
    const m = new Map();
    roles.forEach((r) => m.set(r.id, r.name));
    users.forEach((u) => {
      if (u.role_id != null && !m.has(u.role_id) && u.role) m.set(u.role_id, u.role);
    });
    return m;
  }, [roles, users]);

  const matchUser = useCallback(
    (u, raw) => {
      const tokens = String(raw || "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
      if (!tokens.length) return true;
      const hay = [
        u.full_name,
        u.employee_id,
        roleNameMap.get(u.role_id) || u.role,
        u.phone,
        u.email,
      ]
        .map((v) => String(v || "").toLowerCase())
        .join(" ");
      return tokens.every((tok) => hay.includes(tok));
    },
    [roleNameMap],
  );

  const { activeUsersCount, inactiveUsersCount } = useMemo(() => {
    let active = 0;
    let inactive = 0;
    users.forEach((u) => {
      if (isUserInactive(u)) inactive += 1;
      else active += 1;
    });
    return { activeUsersCount: active, inactiveUsersCount: inactive };
  }, [users]);

  const matchesStatus = useCallback(
    (u) => {
      if (userStatusFilter === "ALL") return true;
      const inactive = isUserInactive(u);
      return userStatusFilter === "INACTIVE" ? inactive : !inactive;
    },
    [userStatusFilter],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim();
    return users.filter((u) => {
      if (!matchesStatus(u)) return false;
      if (userRoleFilter === "UNASSIGNED" && u.role_id) return false;
      if (userRoleFilter !== "ALL" && userRoleFilter !== "UNASSIGNED" && String(u.role_id) !== String(userRoleFilter)) {
        return false;
      }
      return !q || matchUser(u, q);
    });
  }, [users, userSearch, userRoleFilter, matchesStatus, matchUser]);

  const getUserOverrideCount = useCallback(
    (uid) => {
      const eff = overrideEffects[uid] || {};
      const act = activePermissions[uid] || {};
      const keys = new Set([...Object.keys(eff), ...Object.keys(act)]);
      let cnt = 0;
      keys.forEach((k) => {
        if (HIDDEN_LEGACY_LEAVE_KEY_SET.has(k)) return;
        if (CONDITIONAL_LEGACY_LEAVE_KEY_SET.has(k) && !hasLegacyEntitlementOverride) return;
        if (eff[k] === "allow" || eff[k] === "deny" || (!eff[k] && act[k])) cnt += 1;
      });
      return cnt;
    },
    [activePermissions, hasLegacyEntitlementOverride, overrideEffects],
  );

  const filteredOverrideUsers = useMemo(() => {
    const q = overrideSearch.trim();
    const base = users.filter((u) => matchesStatus(u) && (!q || matchUser(u, q)));
    if (!showOnlyOverrides) return base;
    return base.filter((u) => getUserOverrideCount(u.id) > 0);
  }, [users, overrideSearch, showOnlyOverrides, matchesStatus, matchUser, getUserOverrideCount]);

  const getRoleHasForUser = useCallback(
    (user, userRole, pk) => {
      if (user?.role_id) return roleHasPerm(userRole, pk);
      const legacyRoleName = String(user?.role || "").trim().toLowerCase();
      if (["admin", "super admin", "superadmin"].includes(legacyRoleName)) return true;
      return pk === "p_apply_leave" || pk === "p_my_leaves" || pk === "leave.apply" || pk === "leave.my";
    },
    [roleHasPerm],
  );

  const { usersWithOverrides, activeUsersWithOverrides, overrideCount, activeOverrideCount, inactiveOverrideCount } = useMemo(() => {
    let totalUsers = 0;
    let activeUsers = 0;
    let totalOv = 0;
    let activeOv = 0;
    let inactiveOv = 0;
    users.forEach((u) => {
      const cnt = getUserOverrideCount(u.id);
      if (cnt > 0) {
        totalUsers += 1;
        totalOv += cnt;
        if (isUserInactive(u)) {
          inactiveOv += cnt;
        } else {
          activeUsers += 1;
          activeOv += cnt;
        }
      }
    });
    return {
      usersWithOverrides: totalUsers,
      activeUsersWithOverrides: activeUsers,
      overrideCount: totalOv,
      activeOverrideCount: activeOv,
      inactiveOverrideCount: inactiveOv,
    };
  }, [users, getUserOverrideCount]);

  const overrideColumns = useMemo(() => {
    const filter = overrideGroupFilter || "all";
    const visibleCols = columns.filter(
      (c) =>
        !HIDDEN_LEGACY_LEAVE_KEY_SET.has(c.permission_column) &&
        (!CONDITIONAL_LEGACY_LEAVE_KEY_SET.has(c.permission_column) ||
          hasLegacyEntitlementOverride),
    );
    const base =
      filter === "all"
        ? visibleCols
        : visibleCols.filter((c) => getGroup(c.permission_column) === filter);
    const q = overrideColSearch.trim().toLowerCase();
    const searched = !q
      ? base
      : base.filter((c) => {
          const meta = colMetaMap.get(c.permission_column);
          const label = (meta?.name || "").toLowerCase();
          const key = (c.permission_column || "").toLowerCase();
          const menusText = (meta?.usedByMenus || []).join(" ").toLowerCase();
          return label.includes(q) || key.includes(q) || menusText.includes(q);
        });
    const groupOrder = [...Object.keys(permissionGroups), "other"];
    return [...searched].sort((a, b) => {
      const ga = groupOrder.indexOf(getGroup(a.permission_column));
      const gb = groupOrder.indexOf(getGroup(b.permission_column));
      return ga - gb;
    });
  }, [columns, getGroup, hasLegacyEntitlementOverride, overrideGroupFilter, overrideColSearch, colMetaMap]);

  const overrideHeaderGroups = useMemo(() => {
    const out = [];
    overrideColumns.forEach((col) => {
      const g = getGroup(col.permission_column);
      const last = out[out.length - 1];
      if (last && last.group === g) last.cols.push(col);
      else out.push({ group: g, cols: [col] });
    });
    return out;
  }, [getGroup, overrideColumns]);

  const overrideGroupOptions = useMemo(
    () => [
      "all",
      ...Array.from(
        new Set(
          columns
            .filter(
              (c) =>
                !HIDDEN_LEGACY_LEAVE_KEY_SET.has(c.permission_column) &&
                (!CONDITIONAL_LEGACY_LEAVE_KEY_SET.has(c.permission_column) ||
                  hasLegacyEntitlementOverride),
            )
            .map((c) => getGroup(c.permission_column)),
        ),
      ),
    ],
    [columns, getGroup, hasLegacyEntitlementOverride],
  );

  const { roleUserCount, roleInactiveCount } = useMemo(() => {
    const total = {};
    const inactive = {};
    const nameToId = new Map();
    roles.forEach((r) => {
      const norm = String(r.name || "").trim().toLowerCase();
      if (norm) nameToId.set(norm, r.id);
    });
    users.forEach((u) => {
      let targetRoleId = u.role_id || null;
      if (!targetRoleId) {
        const legacyNorm = String(u.role || "").trim().toLowerCase();
        targetRoleId = nameToId.get(legacyNorm) || null;
      }
      if (targetRoleId) {
        total[targetRoleId] = (total[targetRoleId] || 0) + 1;
        if (isUserInactive(u)) {
          inactive[targetRoleId] = (inactive[targetRoleId] || 0) + 1;
        }
      }
    });
    return { roleUserCount: total, roleInactiveCount: inactive };
  }, [roles, users]);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || roles[0] || null,
    [roles, selectedRoleId],
  );

  const withDetail = (key, err) => {
    const base = t(key);
    const raw = err?.message ? String(err.message) : "";
    return raw && raw !== base ? `${base} (${raw})` : base;
  };

  const handleRoleToggle = async (role, pk) => {
    const key = `${role.id}:${pk}`;
    if (roleSavingRef.current.has(role.id) || toggling[key] || bulkPending[role.id]) return;
    const wasOn = roleHasPerm(role, pk);
    const previous = { ...(role.permissions || {}) };
    const updated = { ...previous };
    const canonical = colMetaMap.get(pk)?.canonical;
    if (wasOn) {
      delete updated[pk];
      if (canonical) delete updated[canonical];
    } else {
      updated[pk] = true;
    }

    roleSavingRef.current.add(role.id);
    setToggling((p) => ({ ...p, [key]: true }));
    setBulkPending((p) => ({ ...p, [role.id]: true }));
    setRoles((p) => p.map((r) => (r.id === role.id ? { ...r, permissions: updated } : r)));
    try {
      const res = await saveRole({ ...role, permissions: updated });
      const baseMsg = t("managePermissions.roleUpdated")
        .replace("{name}", role.name)
        .replace("{perm}", pk === "all_access" ? t("managePermissions.allAccessLabel") : getColName(pk))
        .replace("{state}", wasOn ? t("managePermissions.stateOff") : t("managePermissions.stateOn"));
      if (res?.selfAffected) {
        showMessage("danger", `${baseMsg} — ${t("managePermissions.selfRoleUpdatedWarning")}`);
      } else {
        showMessage("info", baseMsg);
      }
    } catch (err) {
      setRoles((p) => p.map((r) => (r.id === role.id ? { ...r, permissions: previous } : r)));
      showMessage("danger", withDetail("managePermissions.roleUpdateFailed", err));
    } finally {
      roleSavingRef.current.delete(role.id);
      setToggling((p) => {
        const n = { ...p };
        delete n[key];
        return n;
      });
      setBulkPending((p) => {
        const n = { ...p };
        delete n[role.id];
        return n;
      });
    }
  };

  const handleBulkRole = async (role, perms, grant) => {
    if (roleSavingRef.current.has(role.id) || bulkPending[role.id]) return;
    const previous = { ...(role.permissions || {}) };
    const updated = { ...previous };
    perms.forEach((pk) => {
      const canonical = colMetaMap.get(pk)?.canonical;
      if (grant) {
        updated[pk] = true;
      } else {
        delete updated[pk];
        if (canonical) delete updated[canonical];
      }
    });
    roleSavingRef.current.add(role.id);
    setBulkPending((p) => ({ ...p, [role.id]: true }));
    setRoles((p) => p.map((r) => (r.id === role.id ? { ...r, permissions: updated } : r)));
    try {
      const res = await saveRole({ ...role, permissions: updated });
      const baseMsg = t("managePermissions.bulkUpdated")
        .replace("{name}", role.name)
        .replace("{count}", String(perms.length))
        .replace("{state}", grant ? t("managePermissions.stateOn") : t("managePermissions.stateOff"));
      if (res?.selfAffected) {
        showMessage("danger", `${baseMsg} — ${t("managePermissions.selfRoleUpdatedWarning")}`);
      } else {
        showMessage("info", baseMsg);
      }
    } catch (err) {
      setRoles((p) => p.map((r) => (r.id === role.id ? { ...r, permissions: previous } : r)));
      showMessage("danger", withDetail("managePermissions.roleUpdateFailed", err));
    } finally {
      roleSavingRef.current.delete(role.id);
      setBulkPending((p) => {
        const n = { ...p };
        delete n[role.id];
        return n;
      });
    }
  };

  const handleOverrideCycle = async (uid, col, roleHas, currentEffect) => {
    const key = `u:${uid}:${col}`;
    if (toggling[key]) return;

    let nextValue;
    let nextEffect;
    let feedbackKey;
    if (roleHas) {
      if (currentEffect === "deny") {
        nextValue = "reset";
        nextEffect = null;
        feedbackKey = "managePermissions.overrideReset";
      } else {
        nextValue = 0;
        nextEffect = "deny";
        feedbackKey = "managePermissions.overrideDenied";
      }
    } else if (currentEffect === "allow") {
      nextValue = "reset";
      nextEffect = null;
      feedbackKey = "managePermissions.overrideRemoved";
    } else {
      nextValue = 1;
      nextEffect = "allow";
      feedbackKey = "managePermissions.overrideGranted";
    }

    const prevEff = overrideEffects[uid]?.[col] || null;
    const prevAct = Boolean(activePermissions[uid]?.[col]);

    setToggling((p) => ({ ...p, [key]: true }));
    setOverrideEffects((p) => {
      const nextUser = { ...(p[uid] || {}) };
      if (nextEffect) nextUser[col] = nextEffect;
      else delete nextUser[col];
      return { ...p, [uid]: nextUser };
    });
    setActivePermissions((p) => {
      const nextUser = { ...(p[uid] || {}) };
      if (nextEffect === "allow") nextUser[col] = true;
      else delete nextUser[col];
      return { ...p, [uid]: nextUser };
    });

    try {
      await updatePermission(uid, col, nextValue);
      showMessage("info", t(feedbackKey).replace("{perm}", getColName(col)));
    } catch (err) {
      setOverrideEffects((p) => {
        const nextUser = { ...(p[uid] || {}) };
        if (prevEff) nextUser[col] = prevEff;
        else delete nextUser[col];
        return { ...p, [uid]: nextUser };
      });
      setActivePermissions((p) => {
        const nextUser = { ...(p[uid] || {}) };
        if (prevAct) nextUser[col] = true;
        else delete nextUser[col];
        return { ...p, [uid]: nextUser };
      });
      showMessage("danger", withDetail("managePermissions.overrideUpdateFailed", err));
    } finally {
      setToggling((p) => {
        const n = { ...p };
        delete n[key];
        return n;
      });
    }
  };

  const handleClearOverrides = async (uid) => {
    if (clearingIds[uid]) return;
    const target = users.find((u) => u.id === uid);
    const eff = overrideEffects[uid] || {};
    const act = activePermissions[uid] || {};
    const overrideKeys = Array.from(
      new Set([
        ...Object.entries(eff).filter(([, v]) => v === "allow" || v === "deny").map(([k]) => k),
        ...Object.entries(act).filter(([, v]) => !!v).map(([k]) => k),
      ]),
    );
    if (!overrideKeys.length) return;

    const ok = await askConfirm({
      title: t("managePermissions.clearConfirmTitle"),
      text: t("managePermissions.clearConfirmText")
        .replace("{count}", String(overrideKeys.length))
        .replace("{name}", target?.full_name || `#${uid}`),
      confirmLabel: t("managePermissions.clearAction"),
      danger: true,
    });
    if (!ok) return;

    const snapEff = { ...eff };
    const snapAct = { ...act };
    setClearingIds((p) => ({ ...p, [uid]: true }));
    setOverrideEffects((p) => ({ ...p, [uid]: {} }));
    setActivePermissions((p) => ({ ...p, [uid]: {} }));

    try {
      await clearUserOverrides(uid);
      showMessage("info", t("managePermissions.overrideCleared"));
    } catch (err) {
      setOverrideEffects((p) => ({ ...p, [uid]: snapEff }));
      setActivePermissions((p) => ({ ...p, [uid]: snapAct }));
      showMessage("danger", withDetail("managePermissions.overrideClearFailed", err));
    } finally {
      setClearingIds((p) => {
        const n = { ...p };
        delete n[uid];
        return n;
      });
    }
  };

  const handleAssignRole = async (uid, rid) => {
    if (assigningIds[uid]) return;
    const target = users.find((u) => u.id === uid);
    if (!rid) {
      const ok = await askConfirm({
        title: t("managePermissions.unassignConfirmTitle"),
        text: t("managePermissions.unassignConfirmText").replace("{name}", target?.full_name || `#${uid}`),
        confirmLabel: t("managePermissions.removeAction"),
        danger: true,
      });
      if (!ok) return;
    }

    setAssigningIds((p) => ({ ...p, [uid]: true }));
    const prevRoleId = target?.role_id ?? null;
    const prevRoleText = target?.role ?? null;
    try {
      const res = await assignRoleToUser(uid, rid);
      const syncedName = res?.role || (rid ? roleNameMap.get(Number(rid)) || null : "Staff");
      setUsers((p) =>
        p.map((u) => (u.id === uid ? { ...u, role_id: rid ? Number(rid) : null, role: syncedName ?? u.role } : u)),
      );
      showMessage(
        "info",
        t("managePermissions.roleAssignedDetail")
          .replace("{user}", target?.full_name || `#${uid}`)
          .replace("{role}", syncedName || (rid ? `#${rid}` : t("managePermissions.noRole"))),
      );
    } catch (err) {
      setUsers((p) => p.map((u) => (u.id === uid ? { ...u, role_id: prevRoleId, role: prevRoleText } : u)));
      showMessage("danger", withDetail("managePermissions.roleAssignFailed", err));
    } finally {
      setAssigningIds((p) => {
        const n = { ...p };
        delete n[uid];
        return n;
      });
    }
  };

  const handleBulkAssignSubmit = async () => {
    if (selectedUserIds.length === 0 || bulkAssigning) return;
    const roleLabel = bulkRoleId
      ? roleNameMap.get(Number(bulkRoleId)) || `#${bulkRoleId}`
      : t("managePermissions.staff");
    const inactiveSelectedCount = selectedUserIds.filter((id) =>
      isUserInactive(users.find((u) => u.id === id)),
    ).length;
    const baseConfirmText = t("managePermissions.bulkAssignConfirmText")
      .replace("{count}", String(selectedUserIds.length))
      .replace("{role}", roleLabel);
    const confirmText = inactiveSelectedCount > 0
      ? `${baseConfirmText} ${t("managePermissions.bulkAssignInactiveWarning").replace("{count}", String(inactiveSelectedCount))}`
      : baseConfirmText;
    const ok = await askConfirm({
      title: t("managePermissions.bulkAssignConfirmTitle"),
      text: confirmText,
      confirmLabel: t("managePermissions.bulkAssignBtn"),
      danger: !bulkRoleId || inactiveSelectedCount > 0,
    });
    if (!ok) return;

    setBulkAssigning(true);
    try {
      const res = await bulkAssignRole(selectedUserIds, bulkRoleId || null);
      const idSet = new Set(res.user_ids || selectedUserIds);
      setUsers((prev) =>
        prev.map((u) =>
          idSet.has(u.id)
            ? { ...u, role_id: res.role_id || null, role: res.role || "Staff" }
            : u,
        ),
      );
      setSelectedUserIds([]);
      showMessage(
        "info",
        t("managePermissions.bulkAssignSuccess")
          .replace("{count}", String(res.updatedCount || idSet.size))
          .replace("{role}", res.role || roleLabel),
      );
    } catch (err) {
      showMessage("danger", withDetail("managePermissions.roleAssignFailed", err));
    } finally {
      setBulkAssigning(false);
    }
  };

  const openRoleModal = (mode, role = null) => {
    let initialName = "";
    if (mode === "rename" && role) initialName = role.name || "";
    if (mode === "clone" && role) initialName = `${role.name} (${t("managePermissions.cloneSuffix")})`;
    setRoleModal({ open: true, mode, role, name: initialName, error: "", saving: false });
  };

  const handleRoleModalSubmit = async (e) => {
    e.preventDefault();
    const name = roleModal.name.trim();
    if (!name) return;

    const dup = roles.some(
      (r) =>
        String(r.name || "").toLowerCase() === name.toLowerCase() &&
        (roleModal.mode !== "rename" || r.id !== roleModal.role?.id),
    );
    if (dup) {
      setRoleModal((s) => ({ ...s, error: t("managePermissions.modalDuplicate") }));
      return;
    }

    setRoleModal((s) => ({ ...s, saving: true, error: "" }));
    try {
      if (roleModal.mode === "rename" && roleModal.role) {
        const res = await saveRole({
          id: roleModal.role.id,
          name,
        });
        const updatedRole = res?.role || { ...roleModal.role, name };
        setRoles((prev) => prev.map((r) => (r.id === updatedRole.id ? updatedRole : r)));
        setUsers((prev) => prev.map((u) => (u.role_id === updatedRole.id ? { ...u, role: updatedRole.name } : u)));
        showMessage("info", t("managePermissions.roleRenamedDetail").replace("{name}", updatedRole.name));
      } else {
        const basePerms = roleModal.mode === "clone" && roleModal.role
          ? { ...(roleModal.role.permissions || {}) }
          : {};
        const res = await saveRole({ name, permissions: basePerms });
        if (!res?.role) throw new Error("Server did not return the created role");
        const nr = res.role;
        setRoles((p) => [...p, nr]);
        setSelectedRoleId(nr.id);
        showMessage(
          "info",
          roleModal.mode === "clone"
            ? t("managePermissions.roleClonedDetail")
                .replace("{source}", roleModal.role?.name || "")
                .replace("{name}", nr.name)
            : t("managePermissions.roleCreatedDetail").replace("{name}", nr.name),
        );
      }
      setRoleModal({ open: false, mode: "create", role: null, name: "", error: "", saving: false });
    } catch (err) {
      setRoleModal((s) => ({
        ...s,
        saving: false,
        error: withDetail("managePermissions.createFailedInline", err),
      }));
    }
  };

  const handleDeleteRole = async (role) => {
    const uc = roleUserCount[role.id] || 0;
    if (uc > 0) {
      showMessage(
        "danger",
        t("managePermissions.roleDeleteBlocked")
          .replace("{name}", role.name)
          .replace("{count}", String(uc)),
      );
      return;
    }
    const ok = await askConfirm({
      title: t("managePermissions.deleteRoleTitle").replace("{name}", role.name),
      text: t("managePermissions.deleteRoleConfirm"),
      confirmLabel: t("managePermissions.deleteAction"),
      danger: true,
    });
    if (!ok) return;

    try {
      await deleteRole(role.id);
      setRoles((p) => {
        const next = p.filter((r) => r.id !== role.id);
        if (selectedRoleId === role.id) {
          setSelectedRoleId(next[0]?.id ?? null);
        }
        return next;
      });
      showMessage("info", t("managePermissions.roleDeletedDetail").replace("{name}", role.name));
    } catch (err) {
      showMessage("danger", withDetail("managePermissions.roleDeleteFailed", err));
    }
  };

  const jumpToRoleUsers = (roleId) => {
    const total = roleUserCount[roleId] || 0;
    const inactive = roleInactiveCount[roleId] || 0;
    if (total > 0 && inactive === total) {
      setUserStatusFilter("INACTIVE");
    } else if (userStatusFilter === "INACTIVE" && total > inactive) {
      setUserStatusFilter("ALL");
    }
    setUserRoleFilter(String(roleId));
    setSelectedUserIds([]);
    setActiveTab("users");
  };

  const permQueryLower = permSearch.trim().toLowerCase();
  const filterPermList = useCallback(
    (keys) => {
      if (!permQueryLower) return keys;
      return keys.filter((pk) => {
        const label = getColName(pk).toLowerCase();
        const desc = getColDesc(pk).toLowerCase();
        const menus = getColMenus(pk).join(" ").toLowerCase();
        return label.includes(permQueryLower) || desc.includes(permQueryLower) || pk.toLowerCase().includes(permQueryLower) || menus.includes(permQueryLower);
      });
    },
    [getColDesc, getColMenus, getColName, permQueryLower],
  );

  const groupedCatalogForMatrix = useMemo(() => {
    const entries = Object.entries(permissionGroups).map(([gid, keys]) => {
      const expanded =
        gid === "leave_management" && hasLegacyEntitlementRoleGrant
          ? [...keys, "p_entitlements"]
          : keys;
      return {
        gid,
        keys: filterPermList(expanded),
      };
    });
    const filteredExtra = filterPermList(extraKeys);
    if (filteredExtra.length > 0) {
      entries.push({ gid: "other", keys: filteredExtra });
    }
    return entries.filter((g) => g.keys.length > 0);
  }, [extraKeys, filterPermList, hasLegacyEntitlementRoleGrant]);

  const handleExportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (activeTab === "roles") {
      const headers = ["Group", "Permission Key", "Label", ...roles.map((r) => r.name)];
      const rows = [];
      groupedCatalogForMatrix.forEach(({ gid, keys }) => {
        keys.forEach((pk) => {
          rows.push([
            groupTitle(gid),
            pk,
            getColName(pk),
            ...roles.map((r) => (roleHasPerm(r, pk) ? "YES" : "NO")),
          ]);
        });
      });
      downloadCsvFile(`roles-matrix-${stamp}.csv`, headers, rows);
    } else {
      const headers = ["Employee ID", "Name", "Status", "Assigned Role", "Allow Overrides", "Deny Overrides"];
      const rows = users.map((u) => {
        const eff = overrideEffects[u.id] || {};
        const act = activePermissions[u.id] || {};
        const allows = Object.keys({ ...act, ...eff }).filter((k) => eff[k] === "allow" || (!eff[k] && act[k]));
        const denies = Object.keys(eff).filter((k) => eff[k] === "deny");
        return [
          u.employee_id || "",
          u.full_name || "",
          u.status || "active",
          roleNameMap.get(u.role_id) || u.role || "Staff",
          allows.join("; "),
          denies.join("; "),
        ];
      });
      downloadCsvFile(`user-permissions-${stamp}.csv`, headers, rows);
    }
    showMessage("info", t("managePermissions.exportedCsv"));
  };

  // Compute Effective Permissions breakdown for previewUser modal
  const previewBreakdown = useMemo(() => {
    if (!previewUser) return null;
    const userRole = previewUser.role_id ? roles.find((r) => r.id === previewUser.role_id) : null;
    const legacyRoleName = String(previewUser.role || "").trim().toLowerCase();
    const isLegacyAdmin = !previewUser.role_id && ["admin", "super admin", "superadmin"].includes(legacyRoleName);
    const legacyDefaultPerms = !previewUser.role_id
      ? (isLegacyAdmin ? { all_access: true } : { p_apply_leave: true, p_my_leaves: true })
      : {};
    const effectiveRolePerms = previewUser.role_id ? (userRole?.permissions || {}) : legacyDefaultPerms;

    const eff = overrideEffects[previewUser.id] || {};
    const act = activePermissions[previewUser.id] || {};
    const allKeys = Array.from(
      new Set([
        "all_access",
        ...columns.map((c) => c.permission_column),
        ...Object.keys(effectiveRolePerms),
        ...Object.keys(eff),
        ...Object.keys(act),
      ]),
    ).filter((k) => k !== "system.all_access");

    const items = [];
    let activeCount = 0;
    let fromRoleCount = 0;
    let allowCount = 0;
    let denyCount = 0;

    allKeys.forEach((pk) => {
      const roleHas = pk === "all_access"
        ? isTruthyPerm(effectiveRolePerms.all_access) || isTruthyPerm(effectiveRolePerms["system.all_access"])
        : previewUser.role_id
          ? roleHasPerm(userRole, pk)
          : isTruthyPerm(effectiveRolePerms[pk]) || isLegacyAdmin;
      const override = eff[pk] || (act[pk] ? "allow" : null);

      if (override === "deny") {
        denyCount += 1;
        items.push({ key: pk, label: pk === "all_access" ? t("managePermissions.allAccessLabel") : getColName(pk), source: "deny" });
      } else if (override === "allow") {
        allowCount += 1;
        activeCount += 1;
        items.push({ key: pk, label: pk === "all_access" ? t("managePermissions.allAccessLabel") : getColName(pk), source: "allow" });
      } else if (roleHas) {
        fromRoleCount += 1;
        activeCount += 1;
        items.push({ key: pk, label: pk === "all_access" ? t("managePermissions.allAccessLabel") : getColName(pk), source: "role" });
      }
    });

    items.sort((a, b) => a.source.localeCompare(b.source) || a.label.localeCompare(b.label));
    return {
      items,
      activeCount,
      fromRoleCount,
      allowCount,
      denyCount,
      roleName: userRole?.name || previewUser.role || t("managePermissions.staff"),
    };
  }, [activePermissions, columns, getColName, overrideEffects, previewUser, roleHasPerm, roles]);

  const allFilteredUserSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.includes(u.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredUserSelected) {
      const fSet = new Set(filteredUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      const merged = new Set([...selectedUserIds, ...filteredUsers.map((u) => u.id)]);
      setSelectedUserIds(Array.from(merged));
    }
  };

  const toggleUserCheck = (uid) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  if (loading) {
    return (
      <div className="manage-permissions-page">
        <div className="mp-container">
          <div className="mp-loading-status" role="status" aria-live="polite">
            {t("managePermissions.loading")}
          </div>
          <div className="mp-skeleton-hero" aria-hidden="true" />
          <div className="mp-skeleton-bar" aria-hidden="true" />
          {[1, 2, 3].map((i) => (
            <div key={i} className="mp-skeleton-card" aria-hidden="true" />
          ))}
        </div>
      </div>
    );
  }

  if (!canAccessPage) {
    return (
      <div className="manage-permissions-page">
        <div className="mp-container">
          <div className="mp-alert danger" role="alert">
            <i className="fas fa-lock" aria-hidden="true" />
            <span>{t("managePermissions.accessDenied")}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="manage-permissions-page fade-in">
      <div className="mp-container">
        <header className="mp-header">
          <div className="mp-header-left">
            <div className="mp-header-icon">
              <i className="fas fa-user-shield" aria-hidden="true" />
            </div>
            <div>
              <h1>{t("managePermissions.centerTitle")}</h1>
              <p>{t("managePermissions.centerSubtitle")}</p>
            </div>
          </div>

          <div className="mp-header-actions">
            <button type="button" className="mp-btn-secondary" onClick={handleExportCsv}>
              <i className="fas fa-file-csv" aria-hidden="true" />
              <span>{t("managePermissions.exportCsv")}</span>
            </button>
            <button type="button" className="mp-btn-secondary" onClick={fetchData}>
              <i className="fas fa-rotate-right" aria-hidden="true" />
              <span>{t("managePermissions.refreshAction")}</span>
            </button>
            <button
              type="button"
              className="mp-btn-primary"
              onClick={() => openRoleModal("create")}
            >
              <i className="fas fa-plus" aria-hidden="true" />
              <span>{t("managePermissions.addRole")}</span>
            </button>
          </div>
        </header>

        <section className="mp-metrics" aria-label="Permissions summary">
          <button
            type="button"
            className={`mp-metric ${activeTab === "roles" ? "is-active" : ""}`}
            onClick={() => setActiveTab("roles")}
          >
            <span className="mp-metric-body">
              <span>{t("managePermissions.totalRoles")}</span>
              <strong>{roles.length}</strong>
            </span>
            <span className="mp-metric-icon" aria-hidden="true">
              <i className="fas fa-layer-group" />
            </span>
          </button>
          <button
            type="button"
            className={`mp-metric ${activeTab === "users" ? "is-active" : ""}`}
            onClick={() => setActiveTab("users")}
          >
            <span className="mp-metric-body">
              <span>{t("managePermissions.totalUsers")}</span>
              <strong>{activeUsersCount}</strong>
              {inactiveUsersCount > 0 && (
                <small className="mp-metric-sub">
                  {t("managePermissions.inactiveCountSub").replace("{count}", String(inactiveUsersCount))}
                </small>
              )}
            </span>
            <span className="mp-metric-icon" aria-hidden="true">
              <i className="fas fa-users" />
            </span>
          </button>
          <button
            type="button"
            className={`mp-metric ${activeTab === "overrides" && !showOnlyOverrides ? "is-active" : ""}`}
            onClick={() => {
              setShowOnlyOverrides(false);
              setActiveTab("overrides");
            }}
          >
            <span className="mp-metric-body">
              <span>{t("managePermissions.permissions")}</span>
              <strong>{columns.length}</strong>
            </span>
            <span className="mp-metric-icon" aria-hidden="true">
              <i className="fas fa-key" />
            </span>
          </button>
          <button
            type="button"
            className={`mp-metric ${activeTab === "overrides" && showOnlyOverrides ? "is-active" : ""}`}
            title={t("managePermissions.userOverridesHint")}
            onClick={() => {
              if (activeUsersWithOverrides === 0 && usersWithOverrides > 0) {
                setUserStatusFilter("ALL");
              }
              setShowOnlyOverrides(true);
              setActiveTab("overrides");
            }}
          >
            <span className="mp-metric-body">
              <span>{t("managePermissions.userOverrides")}</span>
              <strong>{activeOverrideCount}</strong>
              {inactiveOverrideCount > 0 && (
                <small className="mp-metric-sub">
                  {t("managePermissions.inactiveCountSub").replace("{count}", String(inactiveOverrideCount))}
                </small>
              )}
            </span>
            <span className="mp-metric-icon" aria-hidden="true">
              <i className="fas fa-sliders" />
            </span>
          </button>
        </section>

        {message && (
          <div
            className={`mp-alert ${message.type === "danger" ? "danger" : "info"}`}
            role={message.type === "danger" ? "alert" : "status"}
          >
            <i
              className={`fas ${message.type === "danger" ? "fa-triangle-exclamation" : "fa-circle-check"}`}
              aria-hidden="true"
            />
            <span>{message.text}</span>
            <button
              type="button"
              className="mp-alert-close"
              aria-label={t("managePermissions.closeAction")}
              onClick={clearMessage}
            >
              <i className="fas fa-times" aria-hidden="true" />
            </button>
          </div>
        )}

        {(loadErrors.perms || loadErrors.roles) && (
          <div className="mp-alert danger" role="alert">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <span>
              {loadErrors.perms && loadErrors.roles
                ? `${t("managePermissions.loadFailed")} (${loadErrors.perms}; ${loadErrors.roles})`
                : loadErrors.perms
                  ? `${t("managePermissions.permsLoadFailed")} (${loadErrors.perms})`
                  : `${t("managePermissions.rolesLoadFailed")} (${loadErrors.roles})`}
            </span>
            <button type="button" className="mp-btn-secondary" onClick={fetchData}>
              <i className="fas fa-rotate-right" aria-hidden="true" /> {t("managePermissions.retryAction")}
            </button>
          </div>
        )}

        <section className="mp-toolbar">
          <div className="mp-tabs" role="tablist" aria-label={t("managePermissions.centerTitle")}>
            {[
              ["roles", "fa-layer-group", t("managePermissions.tabRoles"), roles.length],
              ["users", "fa-users", t("managePermissions.tabUsers"), activeUsersCount],
              ["overrides", "fa-sliders", t("managePermissions.tabOverrides"), activeUsersWithOverrides],
            ].map(([id, icon, label, cnt]) => (
              <button
                key={id}
                id={`mp-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={`mp-tab ${activeTab === id ? "active" : ""}`}
                onClick={() => setActiveTab(id)}
              >
                <i className={`fas ${icon}`} aria-hidden="true" />
                <span>{label}</span>
                <span className="mp-tab-count">{cnt}</span>
              </button>
            ))}
          </div>

          <div className="mp-toolbar-right">
            {activeTab === "roles" && (
              <>
                <div className="mp-segmented" role="group" aria-label="Role view mode">
                  <button
                    type="button"
                    className={`mp-seg-btn ${roleViewMode === "editor" ? "active" : ""}`}
                    onClick={() => setRoleViewMode("editor")}
                  >
                    <i className="fas fa-sliders" aria-hidden="true" />
                    <span>{t("managePermissions.viewEditor")}</span>
                  </button>
                  <button
                    type="button"
                    className={`mp-seg-btn ${roleViewMode === "matrix" ? "active" : ""}`}
                    onClick={() => setRoleViewMode("matrix")}
                  >
                    <i className="fas fa-table-cells" aria-hidden="true" />
                    <span>{t("managePermissions.viewMatrix")}</span>
                  </button>
                </div>
                <div className="mp-search">
                  <i className="fas fa-search" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder={t("managePermissions.permSearchPlaceholder")}
                    aria-label={t("managePermissions.permSearchPlaceholder")}
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                  />
                  {permSearch && (
                    <button type="button" className="mp-search-clear" aria-label={t("managePermissions.clearSearch")} onClick={() => setPermSearch("")}>
                      <i className="fas fa-times" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </>
            )}

            {activeTab === "users" && (
              <>
                <div className="mp-search">
                  <i className="fas fa-search" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder={t("managePermissions.searchUser")}
                    aria-label={t("managePermissions.searchUser")}
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                  {userSearch && (
                    <button type="button" className="mp-search-clear" aria-label={t("managePermissions.clearSearch")} onClick={() => setUserSearch("")}>
                      <i className="fas fa-times" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <select
                  className="mp-role-select"
                  value={userStatusFilter}
                  aria-label={t("managePermissions.statusFilterLabel")}
                  onChange={(e) => {
                    setUserStatusFilter(e.target.value);
                    setSelectedUserIds([]);
                  }}
                >
                  <option value="ACTIVE">{t("managePermissions.statusActive")} ({activeUsersCount})</option>
                  <option value="INACTIVE">{t("managePermissions.statusInactive")} ({inactiveUsersCount})</option>
                  <option value="ALL">{t("managePermissions.statusAll")} ({users.length})</option>
                </select>
                <select
                  className="mp-role-select"
                  value={userRoleFilter}
                  aria-label={t("managePermissions.currentRole")}
                  onChange={(e) => {
                    setUserRoleFilter(e.target.value);
                    setSelectedUserIds([]);
                  }}
                >
                  <option value="ALL">{t("managePermissions.roleFilterAll")}</option>
                  <option value="UNASSIGNED">{t("managePermissions.roleFilterUnassigned")}</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </>
            )}

            {activeTab === "overrides" && (
              <div className="mp-search">
                <i className="fas fa-search" aria-hidden="true" />
                <input
                  type="text"
                  placeholder={t("managePermissions.searchUser")}
                  aria-label={t("managePermissions.searchUser")}
                  value={overrideSearch}
                  onChange={(e) => setOverrideSearch(e.target.value)}
                />
                {overrideSearch && (
                  <button type="button" className="mp-search-clear" aria-label={t("managePermissions.clearSearch")} onClick={() => setOverrideSearch("")}>
                    <i className="fas fa-times" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ============ TAB 1: GLOBAL ROLES (MASTER-DETAIL EDITOR OR MATRIX) ============ */}
        {activeTab === "roles" && (
          <div className="roles-section" role="tabpanel" id="mp-panel-roles">
            {roles.length === 0 && !loadErrors.roles ? (
              <div className="mp-table-card p-4 text-center">
                <p className="mp-muted-text mb-3">{t("managePermissions.noRoles")}</p>
                <button type="button" className="mp-btn-primary" onClick={() => openRoleModal("create")}>
                  <i className="fas fa-plus" aria-hidden="true" /> {t("managePermissions.addRole")}
                </button>
              </div>
            ) : roleViewMode === "matrix" ? (
              /* -------- COMPARISON MATRIX VIEW (ZERO REPETITION) -------- */
              <div className="mp-table-card">
                <header>
                  <h2>{t("managePermissions.viewMatrix")}</h2>
                  <span className="mp-muted-text mp-tabular">
                    {roles.length} {t("managePermissions.tabRoles")} · {columns.length} {t("managePermissions.permissions")}
                  </span>
                </header>
                <div className="mp-matrix-scroll">
                  <table className="table mp-table mp-matrix-table align-middle mb-0">
                    <thead>
                      <tr>
                        <th scope="col" className="mp-sticky-col">{t("managePermissions.permissions")}</th>
                        {roles.map((r) => (
                          <th key={r.id} scope="col" className="text-center mp-matrix-role-th">
                            <div>{r.name}</div>
                            <small className="mp-muted-text fw-normal mp-tabular">
                              {countRoleEnabledPerms(r)} / {roleUserCount[r.id] || 0}
                            </small>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {actorHasAllAccess && (!permQueryLower || "all access system".includes(permQueryLower)) && (
                        <tr className="mp-matrix-all-access-row">
                          <th scope="row" className="mp-sticky-col">
                            <div className="fw-semibold">
                              <i className="fas fa-triangle-exclamation text-warning me-2" aria-hidden="true" />
                              {t("managePermissions.allAccessLabel")}
                            </div>
                            <div className="mp-muted-text mp-mono mp-perm-code-sub">
                              all_access
                            </div>
                          </th>
                          {roles.map((r) => {
                            const active =
                              isTruthyPerm(r.permissions?.all_access) ||
                              isTruthyPerm(r.permissions?.["system.all_access"]);
                            const busy = !!toggling[`${r.id}:all_access`];
                            return (
                              <td key={r.id} className="text-center">
                                <button
                                  type="button"
                                  className={`mp-matrix-toggle ${active ? "active" : ""}`}
                                  disabled={busy || !!bulkPending[r.id]}
                                  onClick={() => handleRoleToggle(r, "all_access")}
                                  aria-label={`${t("managePermissions.allAccessLabel")} — ${r.name}`}
                                >
                                  <i className={`fas ${busy ? "fa-spinner fa-spin" : active ? "fa-check" : "fa-minus"}`} aria-hidden="true" />
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      )}
                      {groupedCatalogForMatrix.map(({ gid, keys }) => (
                        <React.Fragment key={gid}>
                          <tr className="mp-matrix-group-row">
                            <td colSpan={roles.length + 1}>
                              <i className={`fas ${GROUP_ICONS[gid] || "fa-shield-halved"} me-2`} aria-hidden="true" />
                              {groupTitle(gid)}
                            </td>
                          </tr>
                          {keys.map((pk) => {
                            const menus = getColMenus(pk);
                            const desc = getColDesc(pk);
                            const level = getColLevel(pk);
                            return (
                              <tr key={pk}>
                                <th scope="row" className="mp-sticky-col">
                                  <div className="mp-perm-chip-head">
                                    <span className="fw-semibold">{getColName(pk)}</span>
                                    {level && (
                                      <span className={`mp-perm-level is-${level}`}>
                                        {getLevelLabel(level)}
                                      </span>
                                    )}
                                  </div>
                                  {desc && <div className="mp-matrix-desc">{desc}</div>}
                                  <div className="mp-muted-text mp-mono mp-perm-code-sub">
                                    {pk}
                                    {menus.length > 0 ? ` · ${menus.join(" / ")}` : ""}
                                  </div>
                                </th>
                                {roles.map((r) => {
                                  const active = roleHasPerm(r, pk);
                                  const busy = !!toggling[`${r.id}:${pk}`];
                                  return (
                                    <td key={r.id} className="text-center">
                                      <button
                                        type="button"
                                        className={`mp-matrix-toggle ${active ? "active" : ""}`}
                                        disabled={busy || !!bulkPending[r.id]}
                                        onClick={() => handleRoleToggle(r, pk)}
                                        aria-label={`${getColName(pk)} — ${r.name}`}
                                      >
                                        <i className={`fas ${busy ? "fa-spinner fa-spin" : active ? "fa-check" : "fa-minus"}`} aria-hidden="true" />
                                      </button>
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              /* -------- MASTER-DETAIL ROLE EDITOR (DEFAULT — 1 ROLE AT A TIME) -------- */
              <div className="mp-master-detail">
                <aside className="mp-role-rail" aria-label={t("managePermissions.tabRoles")}>
                  <div className="mp-role-rail-head">
                    <span>{t("managePermissions.tabRoles")}</span>
                    <span className="mp-tabular">{roles.length}</span>
                  </div>
                  <div className="mp-role-rail-list">
                    {roles.map((r) => {
                      const isSel = selectedRole?.id === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          className={`mp-role-rail-item ${isSel ? "active" : ""}`}
                          onClick={() => setSelectedRoleId(r.id)}
                        >
                          <span className="mp-role-rail-name">{r.name}</span>
                          <span className="mp-role-rail-meta">
                            {t("managePermissions.permsBadge").replace("{count}", String(countRoleEnabledPerms(r)))}
                            {" · "}
                            {t("managePermissions.usersBadge").replace("{count}", String(roleUserCount[r.id] || 0))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {selectedRole ? (
                  (() => {
                    const role = selectedRole;
                    const enabledCnt = countRoleEnabledPerms(role);
                    const uc = roleUserCount[role.id] || 0;
                    const bulkBusy = !!bulkPending[role.id];
                    const hasAllAccess =
                      isTruthyPerm(role.permissions?.all_access) ||
                      isTruthyPerm(role.permissions?.["system.all_access"]);

                    return (
                      <div key={role.id} id={`mp-role-${role.id}`} className="mp-table-card">
                        <header>
                          <div className="mp-role-header-info">
                            <h2>{role.name}</h2>
                            <span className="mp-role-meta mp-tabular">
                              <span>{t("managePermissions.permsBadge").replace("{count}", String(enabledCnt))}</span>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                className="mp-role-users-link mp-tabular"
                                onClick={() => jumpToRoleUsers(role.id)}
                                title={t("managePermissions.viewRoleUsers")}
                              >
                                {t("managePermissions.usersBadge").replace("{count}", String(uc))}
                              </button>
                              {(roleInactiveCount[role.id] || 0) > 0 && (
                                <span className="mp-delete-hint">
                                  · {t("managePermissions.inactiveRoleHint").replace("{count}", String(roleInactiveCount[role.id]))}
                                </span>
                              )}
                              {uc > 0 && (
                                <span className="mp-delete-hint">
                                  · {t("managePermissions.deleteBlockedHint").replace("{count}", String(uc))}
                                </span>
                              )}
                            </span>
                          </div>

                          <div className="mp-role-header-actions">
                            <button
                              type="button"
                              className="mp-icon-btn"
                              onClick={() => openRoleModal("rename", role)}
                              title={t("managePermissions.renameRole")}
                              aria-label={t("managePermissions.renameRole")}
                            >
                              <i className="fas fa-pen" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="mp-icon-btn"
                              onClick={() => openRoleModal("clone", role)}
                              title={t("managePermissions.duplicateRole")}
                              aria-label={t("managePermissions.duplicateRole")}
                            >
                              <i className="fas fa-copy" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="mp-icon-btn is-danger"
                              onClick={() => handleDeleteRole(role)}
                              disabled={uc > 0}
                              title={
                                uc > 0
                                  ? t("managePermissions.deleteBlockedHint").replace("{count}", String(uc))
                                  : t("managePermissions.deleteRole")
                              }
                              aria-label={t("managePermissions.deleteRole")}
                            >
                              <i className="fas fa-trash" aria-hidden="true" />
                            </button>
                          </div>
                        </header>

                        <div className="mp-editor-body">
                          {actorHasAllAccess && (!permQueryLower || "all access system".includes(permQueryLower)) && (
                            <div className="mp-all-access-bar">
                              <div>
                                <strong className="d-block small">
                                  <i className="fas fa-triangle-exclamation text-warning me-2" aria-hidden="true" />
                                  {t("managePermissions.allAccessLabel")}
                                </strong>
                                <small className="mp-muted-text">{t("managePermissions.allAccessWarning")}</small>
                              </div>
                              <label className={`mp-perm-chip ${hasAllAccess ? "active" : ""}`}>
                                <input
                                  type="checkbox"
                                  className="visually-hidden"
                                  checked={hasAllAccess}
                                  disabled={!!toggling[`${role.id}:all_access`] || bulkBusy}
                                  onChange={() => handleRoleToggle(role, "all_access")}
                                />
                                <i className={`fas ${hasAllAccess ? "fa-check-circle" : "fa-circle"}`} aria-hidden="true" />
                                <span>all_access</span>
                              </label>
                            </div>
                          )}

                          {Object.entries(permissionGroups).map(([gid, rawPerms]) => {
                            const effectiveRawPerms =
                              gid === "leave_management" && roleHasPerm(role, "p_entitlements")
                                ? [...rawPerms, "p_entitlements"]
                                : rawPerms;
                            const perms = filterPermList(effectiveRawPerms);
                            if (perms.length === 0) return null;
                            const activeInGroup = effectiveRawPerms.filter((k) => roleHasPerm(role, k)).length;
                            const bulkEnablePerms =
                              gid === "leave_management"
                                ? perms.filter((k) => !CONDITIONAL_LEGACY_LEAVE_KEY_SET.has(k))
                                : perms;

                            return (
                              <div key={gid} className="mp-perm-group">
                                <div className="mp-group-label">
                                  <i className={`fas ${GROUP_ICONS[gid] || "fa-shield-halved"}`} aria-hidden="true" />
                                  <span>{groupTitle(gid)}</span>
                                  <span className="mp-group-count">
                                    {activeInGroup}/{effectiveRawPerms.length}
                                  </span>
                                  <span className="mp-group-actions">
                                    <button
                                      type="button"
                                      className="mp-mini-btn"
                                      disabled={bulkBusy || bulkEnablePerms.length === 0}
                                      onClick={() => handleBulkRole(role, bulkEnablePerms, true)}
                                    >
                                      {t("managePermissions.enableAll")}
                                    </button>
                                    <button
                                      type="button"
                                      className="mp-mini-btn"
                                      disabled={bulkBusy}
                                      onClick={() => handleBulkRole(role, perms, false)}
                                    >
                                      {t("managePermissions.clearGroup")}
                                    </button>
                                  </span>
                                </div>
                                {gid === "leave_management" && (
                                  <div className="mp-group-note" role="note">
                                    <i className="fas fa-circle-info" aria-hidden="true" />
                                    <span>{t("managePermissions.leaveApproverAutoNote")}</span>
                                  </div>
                                )}
                                <div className="mp-chip-grid">
                                  {perms.map((pk) => {
                                    const active = roleHasPerm(role, pk);
                                    const busy = !!toggling[`${role.id}:${pk}`];
                                    const menus = getColMenus(pk);
                                    const desc = getColDesc(pk);
                                    const level = getColLevel(pk);
                                    const tip = [
                                      pk,
                                      desc,
                                      menus.length > 0 ? `${t("managePermissions.usedByMenus")} ${menus.join(", ")}` : "",
                                    ].filter(Boolean).join(" · ");
                                    return (
                                      <label
                                        key={pk}
                                        className={`mp-perm-chip ${active ? "active" : ""}${busy ? " busy" : ""}${desc ? " has-desc" : ""}`}
                                        title={tip}
                                      >
                                        <input
                                          type="checkbox"
                                          className="visually-hidden"
                                          checked={active}
                                          disabled={busy || bulkBusy}
                                          onChange={() => handleRoleToggle(role, pk)}
                                        />
                                        <i className={`fas ${active ? "fa-check-circle" : "fa-circle"}`} aria-hidden="true" />
                                        <span className="mp-perm-chip-body">
                                          <span className="mp-perm-chip-head">
                                            <span>{getColName(pk)}</span>
                                            {level && (
                                              <span className={`mp-perm-level is-${level}`}>
                                                {getLevelLabel(level)}
                                              </span>
                                            )}
                                          </span>
                                          {desc && <span className="mp-perm-chip-desc">{desc}</span>}
                                          {menus.length > 0 && (desc || menus.length > 1) && (
                                            <span className="mp-perm-chip-menus">
                                              {t("managePermissions.usedByMenus")} {menus.join(" · ")}
                                            </span>
                                          )}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}

                          {(() => {
                            const filteredExtras = filterPermList(extraKeys);
                            if (filteredExtras.length === 0) return null;
                            return (
                              <div className="mp-perm-group">
                                <div className="mp-group-label">
                                  <i className="fas fa-shield-halved" aria-hidden="true" />
                                  <span>{t("managePermissions.other")}</span>
                                  <span className="mp-group-count">
                                    {extraKeys.filter((k) => roleHasPerm(role, k)).length}/{extraKeys.length}
                                  </span>
                                  <span className="mp-group-actions">
                                    <button
                                      type="button"
                                      className="mp-mini-btn"
                                      disabled={bulkBusy}
                                      onClick={() => handleBulkRole(role, filteredExtras, true)}
                                    >
                                      {t("managePermissions.enableAll")}
                                    </button>
                                    <button
                                      type="button"
                                      className="mp-mini-btn"
                                      disabled={bulkBusy}
                                      onClick={() => handleBulkRole(role, filteredExtras, false)}
                                    >
                                      {t("managePermissions.clearGroup")}
                                    </button>
                                  </span>
                                </div>
                                <div className="mp-chip-grid">
                                  {filteredExtras.map((pk) => {
                                    const active = roleHasPerm(role, pk);
                                    const busy = !!toggling[`${role.id}:${pk}`];
                                    return (
                                      <label
                                        key={pk}
                                        className={`mp-perm-chip ${active ? "active" : ""}${busy ? " busy" : ""}`}
                                        title={pk}
                                      >
                                        <input
                                          type="checkbox"
                                          className="visually-hidden"
                                          checked={active}
                                          disabled={busy || bulkBusy}
                                          onChange={() => handleRoleToggle(role, pk)}
                                        />
                                        <i className={`fas ${active ? "fa-check-circle" : "fa-circle"}`} aria-hidden="true" />
                                        <span className="mp-perm-chip-body">
                                          <span>{getColName(pk)}</span>
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="mp-table-card p-4 text-center mp-muted-text">
                    {t("managePermissions.selectRolePrompt")}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ============ TAB 2: ROLE ASSIGNMENT (USERS) ============ */}
        {activeTab === "users" && (
          <div className="mp-table-card" role="tabpanel" id="mp-panel-users">
            <header>
              <h2>{t("managePermissions.tabUsers")}</h2>
              <span className="mp-muted-text mp-tabular">
                {t("managePermissions.shownBadge").replace("{count}", String(filteredUsers.length))}
              </span>
            </header>

            {selectedUserIds.length > 0 && (
              <div className="mp-bulk-bar">
                <strong className="small mp-tabular">
                  {t("managePermissions.selectedCount").replace("{count}", String(selectedUserIds.length))}
                </strong>
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  <select
                    className="mp-role-select"
                    value={bulkRoleId}
                    aria-label={t("managePermissions.assignRole")}
                    onChange={(e) => setBulkRoleId(e.target.value)}
                  >
                    <option value="">{t("managePermissions.selectRole")} ({t("managePermissions.staff")})</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="mp-btn-primary"
                    disabled={bulkAssigning}
                    onClick={handleBulkAssignSubmit}
                  >
                    <i className="fas fa-check" aria-hidden="true" />
                    <span>{t("managePermissions.bulkAssignBtn")}</span>
                  </button>
                  <button
                    type="button"
                    className="mp-btn-secondary"
                    onClick={() => setSelectedUserIds([])}
                  >
                    {t("managePermissions.cancelAction")}
                  </button>
                </div>
              </div>
            )}

            <div className="mp-users-scroll">
              <table className="table mp-table mp-users-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col" className="mp-col-check">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={allFilteredUserSelected}
                        onChange={toggleSelectAllFiltered}
                        aria-label="Select all filtered users"
                      />
                    </th>
                    <th scope="col">{t("managePermissions.employee")}</th>
                    <th scope="col">{t("managePermissions.currentRole")}</th>
                    <th scope="col">{t("managePermissions.overrides")}</th>
                    <th scope="col">{t("managePermissions.assignRole")}</th>
                    <th scope="col" className="text-end">{t("managePermissions.action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.length === 0 && (
                    <tr className="mp-empty-row">
                      <td colSpan={6}>
                        {t("managePermissions.noUsers")}{" "}
                        {(userSearch || userRoleFilter !== "ALL" || userStatusFilter !== "ACTIVE") && (
                          <button
                            type="button"
                            onClick={() => {
                              setUserSearch("");
                              setUserRoleFilter("ALL");
                              setUserStatusFilter(userStatusFilter === "INACTIVE" ? "ACTIVE" : "ALL");
                              setSelectedUserIds([]);
                            }}
                          >
                            {t("managePermissions.clearSearch")}
                          </button>
                        )}
                      </td>
                    </tr>
                  )}
                  {filteredUsers.map((user) => {
                    const oc = getUserOverrideCount(user.id);
                    const isInactive = isUserInactive(user);
                    const initials = String(user.full_name || "?")
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0] || "")
                      .join("")
                      .toUpperCase();
                    return (
                      <tr key={user.id} className={isInactive ? "is-inactive-row" : undefined}>
                        <td>
                          <input
                            type="checkbox"
                            className="form-check-input"
                            checked={selectedUserIds.includes(user.id)}
                            onChange={() => toggleUserCheck(user.id)}
                            aria-label={`Select ${user.full_name}`}
                          />
                        </td>
                        <th className="mp-user-col" scope="row">
                          <div className="mp-user-cell">
                            <span className="mp-user-avatar" aria-hidden="true">{initials}</span>
                            <div>
                              <strong>
                                {user.full_name}
                                {isInactive && (
                                  <span className="mp-inactive-tag">· {t("managePermissions.inactiveUserBadge")}</span>
                                )}
                              </strong>
                              <small className="mp-mono">{user.employee_id}</small>
                            </div>
                          </div>
                        </th>
                        <td>
                          <span className="mp-muted-text fw-semibold">
                            {roleNameMap.get(user.role_id) || user.role || t("managePermissions.noRole")}
                          </span>
                        </td>
                        <td className="mp-tabular">
                          {oc > 0 ? <strong>{oc}</strong> : <span className="mp-muted-text">{t("managePermissions.noneText")}</span>}
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-2">
                            <select
                              className="mp-role-select"
                              value={user.role_id || ""}
                              disabled={!!assigningIds[user.id]}
                              aria-label={`${t("managePermissions.assignRole")} — ${user.full_name}`}
                              onChange={(e) => handleAssignRole(user.id, e.target.value)}
                            >
                              <option value="">{t("managePermissions.selectRole")}</option>
                              {roles.map((r) => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                              ))}
                            </select>
                            {assigningIds[user.id] && (
                              <span className="mp-muted-text" role="status">
                                <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="text-end">
                          <button
                            type="button"
                            className="mp-mini-btn"
                            onClick={() => setPreviewUser(user)}
                          >
                            <i className="fas fa-eye me-1" aria-hidden="true" />
                            {t("managePermissions.effectiveAccessBtn")}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ============ TAB 3: INDIVIDUAL OVERRIDES (3-STATE MATRIX) ============ */}
        {activeTab === "overrides" && (
          <div className="mp-table-card" role="tabpanel" id="mp-panel-overrides">
            <header>
              <h2>{t("managePermissions.tabOverrides")}</h2>
              <div className="d-flex gap-2 flex-wrap align-items-center">
                <div className="mp-search">
                  <i className="fas fa-search" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder={t("managePermissions.columnSearch")}
                    aria-label={t("managePermissions.columnSearch")}
                    value={overrideColSearch}
                    onChange={(e) => setOverrideColSearch(e.target.value)}
                  />
                  {overrideColSearch && (
                    <button type="button" className="mp-search-clear" aria-label={t("managePermissions.clearSearch")} onClick={() => setOverrideColSearch("")}>
                      <i className="fas fa-times" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <select
                  className="mp-role-select"
                  value={userStatusFilter}
                  aria-label={t("managePermissions.statusFilterLabel")}
                  onChange={(e) => setUserStatusFilter(e.target.value)}
                >
                  <option value="ACTIVE">{t("managePermissions.statusActive")} ({activeUsersCount})</option>
                  <option value="INACTIVE">{t("managePermissions.statusInactive")} ({inactiveUsersCount})</option>
                  <option value="ALL">{t("managePermissions.statusAll")} ({users.length})</option>
                </select>
                <select
                  className="mp-role-select"
                  value={overrideGroupFilter || "all"}
                  aria-label={t("managePermissions.permissions")}
                  onChange={(e) => setOverrideGroupFilter(e.target.value)}
                >
                  {overrideGroupOptions.map((g) => (
                    <option key={g} value={g}>
                      {g === "all"
                        ? t("managePermissions.allWithCount").replace("{count}", String(columns.length))
                        : groupTitle(g)}
                    </option>
                  ))}
                </select>
                <label className="mp-override-filter-label">
                  <input
                    type="checkbox"
                    checked={showOnlyOverrides}
                    onChange={(e) => setShowOnlyOverrides(e.target.checked)}
                  />
                  <span>{t("managePermissions.showOnlyOverridden")}</span>
                </label>
                <span className="mp-muted-text mp-tabular">
                  {filteredOverrideUsers.length}/{userStatusFilter === "ACTIVE" ? activeUsersCount : userStatusFilter === "INACTIVE" ? inactiveUsersCount : users.length}
                </span>
              </div>
            </header>

            <div className="mp-override-hint" role="group" aria-label={t("managePermissions.legendLabel")}>
              <span className="mp-legend-item">
                <i className="fas fa-lock is-brand" aria-hidden="true" />
                {t("managePermissions.enabledByRole")}
              </span>
              <span className="mp-legend-item">
                <i className="fas fa-check is-success" aria-hidden="true" />
                {t("managePermissions.userOverride")}
              </span>
              <span className="mp-legend-item">
                <i className="fas fa-ban is-danger" aria-hidden="true" />
                {t("managePermissions.legendDeny")}
              </span>
              <span className="mp-legend-item">
                <i className="fas fa-minus is-muted" aria-hidden="true" />
                {t("managePermissions.noAccess")}
              </span>
            </div>

            <div className="table-responsive mp-override-scroll">
              <table className="table mp-table mp-override-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col" className="mp-sticky-col" rowSpan={2}>
                      {t("managePermissions.employee")}
                    </th>
                    {overrideHeaderGroups.map(({ group, cols }) => (
                      <th key={group} scope="colgroup" colSpan={cols.length} className="mp-group-header-cell">
                        <i className={`fas ${GROUP_ICONS[group] || "fa-shield-halved"} me-1`} aria-hidden="true" />
                        {groupTitle(group)}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {overrideColumns.map((col) => {
                      const colKey = col.permission_column;
                      const colDesc = getColDesc(colKey);
                      const colLevel = getColLevel(colKey);
                      const tip = [getColName(colKey), `(${colKey})`, colDesc].filter(Boolean).join(" — ");
                      return (
                        <th
                          key={colKey}
                          scope="col"
                          className="mp-col-header"
                          title={tip}
                        >
                          <div>{getColName(colKey)}</div>
                          {colLevel && (
                            <span className={`mp-perm-level is-${colLevel} mp-col-level`}>
                              {getLevelLabel(colLevel)}
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {filteredOverrideUsers.length === 0 && (
                    <tr className="mp-empty-row">
                      <td colSpan={overrideColumns.length + 1}>
                        {t("managePermissions.noUsers")}{" "}
                        {(overrideSearch || showOnlyOverrides || userStatusFilter !== "ACTIVE") && (
                          <button
                            type="button"
                            onClick={() => {
                              setOverrideSearch("");
                              setShowOnlyOverrides(false);
                              setUserStatusFilter(userStatusFilter === "INACTIVE" ? "ACTIVE" : "ALL");
                            }}
                          >
                            {t("managePermissions.clearSearch")}
                          </button>
                        )}
                      </td>
                    </tr>
                  )}
                  {filteredOverrideUsers.map((user) => {
                    const userRole = roles.find((r) => r.id === user.role_id);
                    const uoc = getUserOverrideCount(user.id);
                    const clearing = !!clearingIds[user.id];
                    const isInactive = isUserInactive(user);

                    return (
                      <tr key={user.id} className={isInactive ? "is-inactive-row" : undefined}>
                        <th className="mp-user-col mp-sticky-col" scope="row">
                          <strong>
                            {user.full_name}
                            {isInactive && (
                              <span className="mp-inactive-tag">· {t("managePermissions.inactiveUserBadge")}</span>
                            )}
                          </strong>
                          <small className="mp-mono">
                            {user.employee_id} · {userRole?.name || user.role || t("managePermissions.staff")}
                          </small>
                          <div className="d-flex align-items-center gap-1 flex-wrap mt-1">
                            <button
                              className="mp-clear-btn mt-0"
                              onClick={() => handleClearOverrides(user.id)}
                              disabled={uoc === 0 || clearing}
                              type="button"
                            >
                              {clearing
                                ? t("managePermissions.clearing")
                                : uoc > 0
                                  ? t("managePermissions.clearOverrides").replace("{count}", String(uoc))
                                  : t("managePermissions.noOverrides")}
                            </button>
                            <button
                              type="button"
                              className="mp-mini-btn"
                              onClick={() => setPreviewUser(user)}
                              title={t("managePermissions.effectiveAccessBtn")}
                            >
                              <i className="fas fa-eye" aria-hidden="true" />
                            </button>
                          </div>
                        </th>

                        {overrideColumns.map((col) => {
                          const colKey = col.permission_column;
                          const roleHas = getRoleHasForUser(user, userRole, colKey);
                          const eff = overrideEffects[user.id]?.[colKey] || (activePermissions[user.id]?.[colKey] ? "allow" : null);
                          const busy = !!toggling[`u:${user.id}:${colKey}`];
                          const colLabel = getColName(colKey);

                          let stateClass = "";
                          let iconClass = "fa-minus";
                          let titleText = t("managePermissions.grantOverride");
                          if (eff === "deny") {
                            stateClass = "is-deny";
                            iconClass = "fa-ban";
                            titleText = t("managePermissions.resetOverride");
                          } else if (eff === "allow") {
                            stateClass = "is-allow";
                            iconClass = "fa-check";
                            titleText = t("managePermissions.removeOverride");
                          } else if (roleHas) {
                            stateClass = "is-inherited";
                            iconClass = "fa-lock";
                            titleText = t("managePermissions.denyOverride");
                          }

                          return (
                            <td key={colKey} className="text-center">
                              <button
                                type="button"
                                className={`mp-state-btn ${stateClass}`}
                                disabled={busy}
                                title={`${colLabel} — ${titleText}`}
                                aria-label={`${colLabel} — ${user.full_name} — ${titleText}`}
                                onClick={() => handleOverrideCycle(user.id, colKey, roleHas, eff)}
                              >
                                <i className={`fas ${busy ? "fa-spinner fa-spin" : iconClass}`} aria-hidden="true" />
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Effective Permissions Preview Modal */}
      {previewUser && previewBreakdown && (
        <div className="mp-modal-overlay" onClick={() => setPreviewUser(null)}>
          <div className="mp-modal mp-modal-lg" role="dialog" aria-modal="true" aria-labelledby="mp-preview-modal-title" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-preview-modal-title">
                {t("managePermissions.effectiveAccessTitle").replace("{name}", previewUser.full_name)}
              </h3>
              <button type="button" onClick={() => setPreviewUser(null)} aria-label={t("managePermissions.closeAction")}>
                <i className="fas fa-times" aria-hidden="true" />
              </button>
            </div>
            <div className="mp-modal-body">
              <div className="mp-effective-summary">
                <span className="mp-mono me-2">{previewUser.employee_id}</span>
                <span className="me-2">· {previewBreakdown.roleName} ·</span>
                {t("managePermissions.effectiveSummary")
                  .replace("{total}", String(previewBreakdown.activeCount))
                  .replace("{role}", String(previewBreakdown.fromRoleCount))
                  .replace("{allow}", String(previewBreakdown.allowCount))
                  .replace("{deny}", String(previewBreakdown.denyCount))}
              </div>
              {previewBreakdown.items.length === 0 ? (
                <p className="mp-muted-text mb-0">{t("managePermissions.noEffectivePerms")}</p>
              ) : (
                <div className="mp-effective-list">
                  {previewBreakdown.items.map((item) => (
                    <div key={item.key} className="mp-effective-row">
                      <div>
                        <strong className="d-block">{item.label}</strong>
                        <small className="mp-muted-text mp-mono">{item.key}</small>
                      </div>
                      <span className={`mp-effective-source is-${item.source}`}>
                        {item.source === "role"
                          ? t("managePermissions.sourceRole")
                          : item.source === "allow"
                            ? t("managePermissions.sourceAllow")
                            : t("managePermissions.sourceDeny")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="mp-modal-footer">
                <button type="button" className="mp-btn-secondary" onClick={() => setPreviewUser(null)}>
                  {t("managePermissions.closeAction")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Rename / Clone Role Modal */}
      {roleModal.open && (
        <div
          className="mp-modal-overlay"
          onClick={() => setRoleModal((s) => ({ ...s, open: false, error: "" }))}
        >
          <div className="mp-modal" role="dialog" aria-modal="true" aria-labelledby="mp-role-modal-title" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-role-modal-title">
                {roleModal.mode === "rename"
                  ? t("managePermissions.renameRoleTitle")
                  : roleModal.mode === "clone"
                    ? t("managePermissions.duplicateRole")
                    : t("managePermissions.addRole")}
              </h3>
              <button
                type="button"
                onClick={() => setRoleModal((s) => ({ ...s, open: false, error: "" }))}
                aria-label={t("managePermissions.closeAction")}
              >
                <i className="fas fa-times" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleRoleModalSubmit} className="mp-modal-body">
              <label className="mp-form-label" htmlFor="mp-role-name-input">
                {t("managePermissions.roleName")}
              </label>
              <input
                id="mp-role-name-input"
                ref={roleModalInputRef}
                className="mp-form-input"
                type="text"
                placeholder={t("managePermissions.roleNamePlaceholder")}
                value={roleModal.name}
                onChange={(e) => setRoleModal((s) => ({ ...s, name: e.target.value, error: "" }))}
                required
              />
              {roleModal.error && (
                <p className="mp-modal-error" role="alert">
                  <i className="fas fa-triangle-exclamation me-1" aria-hidden="true" />
                  {roleModal.error}
                </p>
              )}
              {roleModal.mode === "create" && (
                <p className="small mp-muted-text mt-2 mb-0">{t("managePermissions.assignAfter")}</p>
              )}
              <div className="mp-modal-footer">
                <button
                  type="button"
                  className="mp-btn-secondary"
                  onClick={() => setRoleModal((s) => ({ ...s, open: false, error: "" }))}
                >
                  {t("managePermissions.cancelAction")}
                </button>
                <button
                  type="submit"
                  className="mp-btn-primary"
                  disabled={roleModal.saving || !roleModal.name.trim()}
                >
                  {roleModal.saving
                    ? t("managePermissions.creating")
                    : roleModal.mode === "rename"
                      ? t("managePermissions.saveName")
                      : t("managePermissions.saveRole")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Token-Themed Confirmation Dialog */}
      {confirmState.open && (
        <div
          className="mp-modal-overlay"
          onClick={() => confirmState.onConfirm?.(false)}
        >
          <div className="mp-modal" role="alertdialog" aria-modal="true" aria-labelledby="mp-confirm-modal-title" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-confirm-modal-title">{confirmState.title}</h3>
              <button type="button" onClick={() => confirmState.onConfirm?.(false)} aria-label={t("managePermissions.closeAction")}>
                <i className="fas fa-times" aria-hidden="true" />
              </button>
            </div>
            <div className="mp-modal-body">
              {confirmState.text && <p className="mb-0 small">{confirmState.text}</p>}
              <div className="mp-modal-footer">
                <button
                  type="button"
                  className="mp-btn-secondary"
                  onClick={() => confirmState.onConfirm?.(false)}
                >
                  {t("managePermissions.cancelAction")}
                </button>
                <button
                  type="button"
                  className={confirmState.danger ? "mp-btn-danger" : "mp-btn-primary"}
                  onClick={() => confirmState.onConfirm?.(true)}
                >
                  {confirmState.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManagePermissions;
