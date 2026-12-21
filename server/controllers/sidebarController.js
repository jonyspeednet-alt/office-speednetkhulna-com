const pool = require('../utilities/db');
const { canManageCallRecordings, canManageContentStudio, resolvePermission, isSuperAdmin: resolveIsSuperAdmin } = require('../utilities/permissionRegistry');
const assetMenus = [
  { id: 1024, menu_name: 'IT Asset', link: '/it-assets', icon: 'fa-microchip', sort_order: 61 },
  { id: 1013, menu_name: 'Asset Management', link: '/asset-management', icon: 'fa-boxes-stacked', sort_order: 62 },
  { id: 1025, menu_name: 'Vendor List', link: '/vendor-list', icon: 'fa-building', sort_order: 63 },
];
const ALWAYS_VISIBLE_LINKS = new Set(['/employees']);
const HR_DOCUMENTS_LANDING_PATH = '/hr-documents';
const HR_DOCUMENTS_LEGACY_LINKS = new Set([
  '/appointment-generator',
  '/noc-generator',
  '/termination-generator',
  '/department-change-generator',
  '/device-handover-form',
  '/employee-of-the-month-generator',
  '/employee-of-the-year-generator',
  '/employee-issue-suggestion-form',
  '/experience-certificate-generator',
  '/monthly-all-employee-meeting-form',
  '/no-dues-certificate-generator',
  '/salary-increment-letter-generator',
  '/promotion-letter-generator',
  '/performance-improvement-plan-generator',
  '/punishment-letter-generator',
]);
const normalizeMenuLink = (link) => {
  if (!link) return '';
  let cleanPath = String(link).trim().replace(/\\/g, '/');
  if (!cleanPath.startsWith('/')) cleanPath = `/${cleanPath}`;
  cleanPath = cleanPath.replace(/_/g, '-');
  if (cleanPath === '/it-products') return '/it-assets';
  if (cleanPath === '/' || cleanPath === '/index' || cleanPath === '/dashboard') return '/dashboard';
  return cleanPath;
};

/**
 * Get Sidebar Data
 * Replaces logic in sidebar.php
 */
const getSidebarData = async (req, res) => {
  try {
    // Prevent any intermediary/browser cache from reusing sidebar data across users.
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');

    // 1. User Context from auth middleware
    const { id: userId, role_name, permissions } = req.user;
    const isSuperAdmin = resolveIsSuperAdmin(req.user);
    const canAccessCallRecordings = canManageCallRecordings(req.user);
    const contentStudioEnabled = process.env.CONTENT_STUDIO_MEDIA_ENABLED === 'true' &&
      canManageContentStudio(req.user);

    // 2. Fetch menus from DB (Super Admin sees all, others only visible)
    const menuQuery = isSuperAdmin
      ? 'SELECT * FROM sidebar_menus ORDER BY sort_order ASC'
      : 'SELECT * FROM sidebar_menus WHERE is_visible = 1 ORDER BY sort_order ASC';
    const menuResult = await pool.query(menuQuery);
    const allMenus = menuResult.rows;

    // Fallback: if DB menus are empty, provide a default set for Super Admin.
    if (isSuperAdmin && allMenus.length === 0) {
      return res.json({
        role: role_name || 'Super Admin',
        contentStudioEnabled,
        menuData: {
          'Leave Management': [
            { id: 1003, menu_name: 'Apply Leave', link: '/apply-leave', icon: 'fa-paper-plane', children: [] },
            { id: 1021, menu_name: 'My Attendance & Leaves', link: '/my-attendance', icon: 'fa-fingerprint', children: [] },
            { id: 1004, menu_name: 'Manage Leaves', link: '/manage-leaves', icon: 'fa-calendar-check', children: [] },
            { id: 1022, menu_name: 'Attendance & Reports', link: '/attendance', icon: 'fa-clock', children: [] },
            { id: 1023, menu_name: 'Door Logs & Devices', link: '/attendance/door-logs', icon: 'fa-door-open', children: [] },
            { id: 1005, menu_name: 'Entitlements', link: '/manage-entitlements', icon: 'fa-layer-group', children: [] },
          ],
          'HR Documents': [
            { id: 1014, menu_name: 'HR Documents', link: '/hr-documents', icon: 'fa-folder-open', children: [] },
          ],
          'Employees': [
            { id: 1002, menu_name: 'Employees', link: '/employees', icon: 'fa-users', children: [] },
            { id: 1008, menu_name: 'Phone Directory', link: '/phone-directory', icon: 'fa-address-book', children: [] },
          ],
          'Work & Assets': [
            { id: 1011, menu_name: 'Office Work Tracker', link: '/office-work-tracker', icon: 'fa-clipboard-list', children: [] },
            ...assetMenus.map(menu => ({ ...menu, children: [] })),
            { id: 1017, menu_name: 'Sales & Marketing', link: '/sales-marketing', icon: 'fa-route', children: [] },
          ],
          'Internet': [
            { id: 1012, menu_name: 'Internet Registration', link: '/internet-registration', icon: 'fa-wifi', children: [] },
            { id: 1015, menu_name: 'Support Tickets', link: '/support', icon: 'fa-headset', children: [] },
            { id: 1016, menu_name: 'MikroTik Routers', link: '/support/routers', icon: 'fa-network-wired', children: [] },
            { id: 1019, menu_name: 'Call Recordings', link: '/call-recordings', icon: 'fa-headphones', children: [] },
          ],
          'Reseller Management': [
            { id: 1031, menu_name: 'Partners Hub', link: '/reseller-list', icon: 'fa-users', children: [] },
            { id: 1032, menu_name: 'Partner Onboarding', link: '/partner-onboarding-form', icon: 'fa-user-plus', children: [] },
            { id: 1033, menu_name: 'Bandwidth Hub', link: '/requests-admin', icon: 'fa-sliders', children: [] },
            { id: 1034, menu_name: 'Billing Hub', link: '/billing', icon: 'fa-file-invoice-dollar', children: [] },
          ],
          'System': [
            { id: 1006, menu_name: 'Permissions', link: '/manage-permissions', icon: 'fa-user-shield', children: [] },
            { id: 1007, menu_name: 'Menus', link: '/manage-menus', icon: 'fa-bars', children: [] },
          ],
        }
      });
    }

    let isLeaveApprover = false;
    try {
      const appRes = await pool.query(
        "SELECT 1 FROM users WHERE (leave_approver_id = $1 OR final_leave_approver_id = $1) AND LOWER(COALESCE(status, 'active')) = 'active' LIMIT 1",
        [req.user.id]
      );
      isLeaveApprover = appRes.rows.length > 0;
    } catch { /* column may not exist yet */ }
    const canManageLeaves = isSuperAdmin || isLeaveApprover;

    const canAccessAssetManagement = resolvePermission(req.user, 'assets.view')
      || resolvePermission(req.user, 'asset_management.manage')
      || resolvePermission(req.user, 'assets.manage');
    const canAccessAttendance = isSuperAdmin
      || resolvePermission(req.user, 'attendance.view')
      || resolvePermission(req.user, 'attendance.manage')
      || resolvePermission(req.user, 'leave.manage');
    const canAccessRoster = isSuperAdmin
      || resolvePermission(req.user, 'attendance.roster.manage');
    const canAccessDoorLogs = isSuperAdmin
      || resolvePermission(req.user, 'attendance.door_logs.view')
      || resolvePermission(req.user, 'attendance.door_devices.manage');

    // 3. Filter Menus based on RBAC permissions
    const visibleMenus = allMenus.filter(menu => {
      const normalizedLink = normalizeMenuLink(menu.link);
      const isLegacyHrDocumentLink = HR_DOCUMENTS_LEGACY_LINKS.has(normalizedLink);
      const isHrDocumentCategory = (menu.category || '').trim() === 'HR Documents';

      if (isLegacyHrDocumentLink || isHrDocumentCategory) {
        return false;
      }

      if (assetMenus.some(item => item.link === normalizedLink)) return canAccessAssetManagement;
      if (normalizedLink === '/attendance') return canAccessAttendance;
      if (normalizedLink === '/attendance/door-logs') return canAccessDoorLogs;
      if (normalizedLink === '/manage-leaves') return canManageLeaves;
      if (normalizedLink === '/call-recordings') return canAccessCallRecordings;
      if (isSuperAdmin || (permissions && permissions['all_access'])) return true;
      if (ALWAYS_VISIBLE_LINKS.has(normalizedLink)) return true;
      // MikroTik Routers is strictly gated: only roles explicitly granted
      // router-manage (or super admin / all_access via resolvePermission)
      // see it. mikrotik-sync alone only permits the sync API, never the
      // routers UI — e.g. Noc Executive must not see /support/routers.
      if (normalizedLink === '/support/routers') {
        return resolvePermission(req.user, 'support.router.manage');
      }
      if (!menu.permission_column) return true;
      return resolvePermission(req.user, menu.permission_column);
    });

    // HR Documents hub is NOT public: only users with at least one HR-doc
    // permission (or all_access / super admin) get the landing menu.
    // Everyone else (e.g. Noc Executive) no longer sees /hr-documents.
    const canAccessHrDocuments = isSuperAdmin
      || resolvePermission(req.user, 'appointment_letters.generate')
      || resolvePermission(req.user, 'termination_letters.generate')
      || resolvePermission(req.user, 'employees.create_edit')
      || resolvePermission(req.user, 'users.manage');
    const hasHrDocumentsLandingMenu = visibleMenus.some((m) => normalizeMenuLink(m.link) === HR_DOCUMENTS_LANDING_PATH);
    if (canAccessHrDocuments && !hasHrDocumentsLandingMenu) {
      visibleMenus.unshift({
        id: 99999,
        menu_name: 'HR Documents',
        link: HR_DOCUMENTS_LANDING_PATH,
        icon: 'fa-folder-open',
        category: 'HR Documents',
        parent_id: null,
        sort_order: 20,
        children: [],
      });
    }

    if (canManageLeaves && !visibleMenus.some(menu => normalizeMenuLink(menu.link) === '/manage-leaves')) {
      visibleMenus.push({
        id: 'assigned-manage-leaves',
        menu_name: 'Manage Leaves',
        link: '/manage-leaves',
        icon: 'fa-calendar-check',
        category: 'Leave Management',
        parent_id: null,
        sort_order: 24,
      });
    }

    const hasMyAttendance = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/my-attendance');
    if (!hasMyAttendance) {
      visibleMenus.push({
        id: 1021,
        menu_name: 'My Attendance & Leaves',
        link: '/my-attendance',
        icon: 'fa-fingerprint',
        category: 'Leave Management',
        parent_id: null,
        sort_order: 25,
      });
    }

    const hasEmployeesMenu = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/employees');
    if (!hasEmployeesMenu) {
      visibleMenus.push({
        id: 1002,
        menu_name: 'Employees',
        link: '/employees',
        icon: 'fa-users',
        category: 'Employees',
        parent_id: null,
        sort_order: 30,
      });
    }

    const hasOfficeWorkTracker = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/office-work-tracker');
    if (!hasOfficeWorkTracker) {
      visibleMenus.push({
        id: 1011,
        menu_name: 'Office Work Tracker',
        link: '/office-work-tracker',
        icon: 'fa-clipboard-list',
        category: 'Work & Assets',
        parent_id: null,
        sort_order: 40,
      });
    }

    const hasRouteVisits = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/sales-marketing');
    if (!hasRouteVisits) {
      visibleMenus.push({
        id: 1017,
        menu_name: 'Sales & Marketing',
        link: '/sales-marketing',
        icon: 'fa-route',
        category: 'Work & Assets',
        parent_id: null,
        sort_order: 42,
      });
    }

    const hasInternetRegistration = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/internet-registration');
    if (!hasInternetRegistration) {
      visibleMenus.push({
        id: 1012,
        menu_name: 'Internet Registration',
        link: '/internet-registration',
        icon: 'fa-wifi',
        category: 'Internet',
        parent_id: null,
        sort_order: 50,
      });
    }

    const canAccessSupport = isSuperAdmin || (permissions && (permissions['all_access'] || resolvePermission(req.user, 'support.ticket.view')));
    const hasSupport = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/support');
    if (canAccessSupport && !hasSupport) {
      visibleMenus.push({ id: 1015, menu_name: 'Support Tickets', link: '/support', icon: 'fa-headset', category: 'Internet', parent_id: null, sort_order: 51 });
    }

    // MikroTik Routers — manage-only UI (mirrors the strict filter above and the
    // SupportRouters page gate): sync-only users get "No access" on the page,
    // so the menu stays hidden for them instead of leading to a dead page.
    // The sync API itself still accepts support.mikrotik.sync.
    const canAccessRouters = isSuperAdmin
      || resolvePermission(req.user, 'support.router.manage');
    const hasRouters = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/support/routers');
    if (canAccessRouters && !hasRouters) {
      visibleMenus.push({ id: 1016, menu_name: 'MikroTik Routers', link: '/support/routers', icon: 'fa-network-wired', category: 'Internet', parent_id: null, sort_order: 52 });
    }

    const hasCallRecordings = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/call-recordings');
    if (canAccessCallRecordings && !hasCallRecordings) {
      visibleMenus.push({
        id: 1019,
        menu_name: 'Call Recordings',
        link: '/call-recordings',
        icon: 'fa-headphones',
        category: 'Internet',
        parent_id: null,
        sort_order: 55,
      });
    }

    if (canAccessAssetManagement) {
      for (const item of assetMenus) {
        const existing = visibleMenus.find(menu => normalizeMenuLink(menu.link) === item.link);
        if (existing) existing.link = item.link;
        else visibleMenus.push({ ...item, category: 'Work & Assets', parent_id: null });
      }
    }

    // Role-aware Reseller & Billing Hub standardization (works seamlessly against
    // existing production sidebar_menus tables without requiring destructive SQL).
    const hasNormalizedPath = (target) =>
      visibleMenus.some((m) => normalizeMenuLink(m.link).split('?')[0] === target);

    const canDirectory = isSuperAdmin || resolvePermission(req.user, 'reseller.list');
    const canNocView = isSuperAdmin || resolvePermission(req.user, 'reseller.status_noc.view');
    const legacyNocMenu = visibleMenus.find((m) => normalizeMenuLink(m.link).split('?')[0] === '/reseller-status-noc');
    if (!hasNormalizedPath('/reseller-list') && (canDirectory || canNocView || legacyNocMenu)) {
      visibleMenus.push({
        id: 1031,
        menu_name: canDirectory ? 'Partners Hub' : 'Partners Hub (NOC)',
        link: canDirectory ? '/reseller-list' : '/reseller-list?view=noc',
        icon: 'fa-users',
        category: legacyNocMenu?.category || 'Reseller Management',
        parent_id: legacyNocMenu?.parent_id ?? null,
        sort_order: legacyNocMenu?.sort_order ?? 50,
      });
    }

    const canOnboarding =
      isSuperAdmin ||
      resolvePermission(req.user, 'reseller.add') ||
      resolvePermission(req.user, 'partner_onboarding.create') ||
      resolvePermission(req.user, 'partner_onboarding.manage');
    const legacyAddResellerMenu = visibleMenus.find((m) => normalizeMenuLink(m.link).split('?')[0] === '/add-reseller');
    if (!hasNormalizedPath('/partner-onboarding-form') && (canOnboarding || legacyAddResellerMenu)) {
      visibleMenus.push({
        id: 1032,
        menu_name: 'Partner Onboarding',
        link: '/partner-onboarding-form',
        icon: 'fa-user-plus',
        category: legacyAddResellerMenu?.category || 'Reseller Management',
        parent_id: legacyAddResellerMenu?.parent_id ?? null,
        sort_order: legacyAddResellerMenu?.sort_order ?? 51,
      });
    }

    const canReviewBw = isSuperAdmin || resolvePermission(req.user, 'reseller.requests.review');
    const canEngineerBw = isSuperAdmin || resolvePermission(req.user, 'reseller.tasks.manage');
    const canReportBw = isSuperAdmin || resolvePermission(req.user, 'reseller.bandwidth_report.view');
    const canCreateBw = isSuperAdmin || resolvePermission(req.user, 'reseller.requests.create');
    const bwAnchorMenu = visibleMenus.find((m) =>
      ['/requests-admin', '/tasks-engineer', '/bandwidth-report', '/request-bw'].includes(
        normalizeMenuLink(m.link).split('?')[0],
      ),
    );
    if (!hasNormalizedPath('/requests-admin') && (canReviewBw || canEngineerBw || canReportBw || canCreateBw)) {
      const bwHubLink = canReviewBw
        ? '/requests-admin'
        : canEngineerBw
          ? '/requests-admin?tab=engineer'
          : canReportBw
            ? '/requests-admin?tab=report'
            : '/requests-admin?tab=new';
      visibleMenus.push({
        id: 1033,
        menu_name: 'Bandwidth Hub',
        link: bwHubLink,
        icon: 'fa-sliders',
        category: bwAnchorMenu?.category || 'Reseller Management',
        parent_id: bwAnchorMenu?.parent_id ?? null,
        sort_order: bwAnchorMenu?.sort_order ?? 52,
      });
    }

    const canMonthlySummary =
      isSuperAdmin ||
      resolvePermission(req.user, 'billing.monthly_summary.view') ||
      resolvePermission(req.user, 'billing.generate_bill');
    const canInvoice =
      isSuperAdmin ||
      resolvePermission(req.user, 'billing.invoice.view') ||
      resolvePermission(req.user, 'billing.invoice.static_view');
    const canBillingLogs =
      isSuperAdmin ||
      resolvePermission(req.user, 'billing.logs.view');
    const BILLING_LEGACY_PATHS = new Set([
      '/monthly-summary',
      '/generate-bill',
      '/invoice',
      '/view-static-invoice',
      '/billing-logs',
      '/partner-report',
    ]);
    const billingAnchorMenu = visibleMenus.find((m) =>
      BILLING_LEGACY_PATHS.has(normalizeMenuLink(m.link).split('?')[0]),
    );
    if (
      !hasNormalizedPath('/billing') &&
      (canMonthlySummary || canInvoice || canBillingLogs || billingAnchorMenu)
    ) {
      const billingHubLink = canMonthlySummary
        ? '/billing'
        : canInvoice
          ? '/billing?tab=invoices'
          : '/billing?tab=logs';
      visibleMenus.push({
        id: 1034,
        menu_name: 'Billing Hub',
        link: billingHubLink,
        icon: 'fa-file-invoice-dollar',
        category: 'Reseller Management',
        parent_id: billingAnchorMenu?.parent_id ?? null,
        sort_order: billingAnchorMenu?.sort_order ?? 53,
      });
    }

    const canAccessPayroll =
      isSuperAdmin
      || resolvePermission(req.user, 'payroll.manage')
      || resolvePermission(req.user, 'payroll.view');
    const hasPayroll = visibleMenus.some((m) => normalizeMenuLink(m.link) === '/payroll');
    if (canAccessPayroll && !hasPayroll) {
      visibleMenus.push({
        id: 1020,
        menu_name: 'Payroll',
        link: '/payroll',
        icon: 'fa-money-check-dollar',
        category: 'Employees',
        parent_id: null,
        sort_order: 31,
      });
    }

    // Consolidate duplicate/tab-merged Attendance, Leave, Reseller, Bandwidth & Billing
    // sidebar entries when their unified hub entry is already visible to this user.
    const visibleLinksSet = new Set(visibleMenus.map((m) => normalizeMenuLink(m.link).split('?')[0]));
    const hasAttendanceHubLink = visibleLinksSet.has('/attendance');
    const hasDoorLogsLink = visibleLinksSet.has('/attendance/door-logs');
    const hasLeaveReportLink = visibleLinksSet.has('/leave-report');
    const hasMyAttendanceHubLink = visibleLinksSet.has('/my-attendance');
    const hasResellerListLink = visibleLinksSet.has('/reseller-list');
    const hasRequestsAdminLink = visibleLinksSet.has('/requests-admin');
    const hasBillingHubLink = visibleLinksSet.has('/billing');
    const hasOnboardingFormLink = visibleLinksSet.has('/partner-onboarding-form');

    if (canAccessRoster && !canAccessAttendance && !visibleLinksSet.has('/attendance/weekend-duty')) {
      visibleMenus.push({
        id: 1029,
        menu_name: 'Friday Duty Roster',
        link: '/attendance/weekend-duty',
        icon: 'fa-calendar-check',
        category: 'Leave Management',
        parent_id: null,
        sort_order: 26,
      });
    }

    if (canAccessDoorLogs && !hasDoorLogsLink) {
      const attendanceMenu = visibleMenus.find((m) => normalizeMenuLink(m.link) === '/attendance');
      visibleMenus.push({
        id: 1023,
        menu_name: 'Door Logs & Devices',
        link: '/attendance/door-logs',
        icon: 'fa-door-open',
        category: attendanceMenu?.category || 'Leave Management',
        parent_id: attendanceMenu?.parent_id ?? null,
        sort_order: attendanceMenu ? (Number(attendanceMenu.sort_order ?? 26) + 1) : 27,
      });
    }

    const seenConsolidatedLinks = new Set();
    const consolidatedMenus = visibleMenus
      .filter((m) => {
        const link = normalizeMenuLink(m.link).split('?')[0];
        if (link === '/reports' && (hasLeaveReportLink || hasAttendanceHubLink)) return false;
        if ((link === '/attendance/monthly' || link === '/leave-report') && hasAttendanceHubLink) return false;
        if ((link === '/my-leaves' || link === '/leave-calendar') && hasMyAttendanceHubLink) return false;
        if (link === '/reseller-status-noc' && hasResellerListLink) return false;
        if ((link === '/tasks-engineer' || link === '/bandwidth-report' || link === '/request-bw') && hasRequestsAdminLink) return false;
        if (BILLING_LEGACY_PATHS.has(link) && hasBillingHubLink) return false;
        if (link === '/add-reseller' && hasOnboardingFormLink) return false;
        return true;
      })
      .map((m) => {
        const rawLink = normalizeMenuLink(m.link);
        const link = rawLink.split('?')[0];
        if (link === '/attendance' && hasAttendanceHubLink) {
          return { ...m, menu_name: 'Attendance & Reports' };
        }
        if (link === '/attendance/door-logs') {
          return { ...m, menu_name: 'Door Logs & Devices', icon: m.icon || 'fa-door-open' };
        }
        if (link === '/my-attendance' && hasMyAttendanceHubLink) {
          return { ...m, menu_name: 'My Attendance & Leaves' };
        }
        if (link === '/reseller-list') {
          return {
            ...m,
            menu_name: rawLink.includes('view=noc') || !canDirectory ? 'Partners Hub (NOC)' : 'Partners Hub',
            icon: 'fa-users',
          };
        }
        if (link === '/partner-onboarding-form') {
          return { ...m, menu_name: 'Partner Onboarding', icon: 'fa-user-plus' };
        }
        if (link === '/requests-admin') {
          return { ...m, menu_name: 'Bandwidth Hub', icon: 'fa-sliders' };
        }
        if (link === '/billing') {
          return { ...m, menu_name: 'Billing Hub', icon: 'fa-file-invoice-dollar', category: 'Reseller Management' };
        }
        return m;
      })
      .sort((a, b) => (a.sort_order ?? 9999) - (b.sort_order ?? 9999))
      .filter((m) => {
        // Strict link-based deduplication so duplicate DB rows with differing
        // titles or categories never render twice in the sidebar.
        const rawLink = normalizeMenuLink(m.link);
        const basePath = rawLink.split('?')[0];
        if (!basePath || basePath === '#!') return true;
        if (seenConsolidatedLinks.has(basePath)) return false;
        seenConsolidatedLinks.add(basePath);
        return true;
      });

    // 4. Structure Data
    const groupedMenus = {};
    const subMenusMap = {};

    // First pass: Identify submenus (children)
    consolidatedMenus.forEach(menu => {
      if (menu.parent_id) {
        if (!subMenusMap[menu.parent_id]) {
          subMenusMap[menu.parent_id] = [];
        }
        subMenusMap[menu.parent_id].push(menu);
      }
    });

    // Second pass: Group top-level menus by category and filter out parents without permissions (if children have permissions)
    consolidatedMenus.forEach(menu => {
      if (!menu.parent_id) {
        const category = menu.category || 'General';
        
        // Attach children if any
        const children = subMenusMap[menu.id] || [];
        
        // If it's not a super admin, we should only show the parent if it has permission OR if it has children that are visible
        // However, visibleMenus already contains only menus the user has permission for (including children)
        // So if a parent is in visibleMenus, the user has permission for it.
        // If it's NOT in visibleMenus but has children that ARE (though children usually require parent's category), 
        // we might need to adjust logic. In the PHP version, it seems parents are checked individually.
        
        if (!groupedMenus[category]) {
          groupedMenus[category] = [];
        }

        groupedMenus[category].push({
          ...menu,
          children
        });
      }
    });

    // Orphan children: a child can survive the RBAC filter while its parent
    // is filtered out. Keep such children reachable under a synthetic
    // top-level 'General' parent grouped by the child's own category, so the
    // response shape {role, menuData:{category:[items]}} is unchanged for
    // normal cases (no orphans => no synthetic entries).
    const visibleIds = new Set(consolidatedMenus.map((m) => String(m.id)));
    Object.entries(subMenusMap).forEach(([parentId, orphanChildren]) => {
      if (!visibleIds.has(String(parentId))) {
        const byCategory = {};
        orphanChildren.forEach((child) => {
          const cat = child.category || 'General';
          if (!byCategory[cat]) byCategory[cat] = [];
          byCategory[cat].push(child);
        });
        Object.entries(byCategory).forEach(([cat, items]) => {
          if (!groupedMenus[cat]) {
            groupedMenus[cat] = [];
          }
          groupedMenus[cat].push({
            id: `orphan-${parentId}`,
            menu_name: 'General',
            category: cat,
            link: null,
            children: items,
          });
        });
      }
    });

    // Final pass: Remove empty categories
    const finalGroupedMenus = {};
    Object.keys(groupedMenus).forEach(cat => {
      if (groupedMenus[cat].length > 0) {
        finalGroupedMenus[cat] = groupedMenus[cat];
      }
    });

    res.json({
      role: role_name || 'Staff',
      contentStudioEnabled,
      menuData: finalGroupedMenus
    });

  } catch (error) {
    console.error('Sidebar Data Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { getSidebarData };
