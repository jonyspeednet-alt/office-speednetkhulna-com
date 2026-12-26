import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import ImageWithFallback from '../components/ImageWithFallback';
import EmployeeQRModal from '../components/EmployeeQRModal';
import EmployeeDropdown from '../components/EmployeeDropdown';
import {
  getEmployees,
  getDepartments,
  getNextEmployeeId,
  addEmployee,
  toggleEmployeeStatus,
  getEmployeePresence,
} from '../services/employeeService';
import { getRoles } from '../services/roleService';
import { getSidebarMenus } from '../services/sidebarService';
import apiClient from '../config/axiosConfig';
import { BRANCHES, normalizeOfficeName } from '../constants/branches';
import { compareEmployeeNames } from '../utils/employeeForm';
import { t } from '../i18n';
import '../styles/Employees.css';

const DHAKA_TZ = 'Asia/Dhaka';
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const PAGE_SIZES = [20, 50, 100];

const escapeHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getDhakaTodayStr = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(new Date());

const encodeUploadSegments = (p) =>
  String(p)
    .split('/')
    .map((seg) => (seg ? encodeURIComponent(seg) : seg))
    .join('/');

const encodeUploadPath = (p) => {
  const m = String(p).match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  if (!m) return String(p);
  return `${encodeUploadSegments(m[1])}${m[2] || ''}${m[3] || ''}`;
};

const resolveUploadUrl = (pic) => {
  if (!pic || pic === 'default.png') return null;
  if (/^https?:\/\//i.test(pic)) return pic;
  if (String(pic).startsWith('/api/')) return pic;
  const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  const path = String(pic).startsWith('/') ? encodeUploadPath(pic) : `/uploads/${encodeUploadSegments(pic)}`;
  return `${base}${path}`;
};

const formatShiftTime = (timeStr) => {
  if (!timeStr) return '';
  const [hStr, mStr] = String(timeStr).split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h) || !mStr) return '';
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${mStr.slice(0, 2)} ${ampm}`;
};

const formatShiftRange = (start, end) => {
  const s = formatShiftTime(start || '09:30:00');
  const e = formatShiftTime(end || '19:30:00');
  if (!s || !e) return '';
  return `${s} – ${e}`;
};

const passwordsMatch = (a, b) => {
  const x = String(a || '');
  return x !== '' && x === String(b || '');
};

const copyToClipboard = async (value) => {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(String(value));
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = String(value);
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      /* ignore */
    }
  }
};

const Employees = () => {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const FILTER_KEY = 'employees-filters';
  const SCROLL_KEY = 'employees-scroll';
  const HIGHLIGHT_KEY = 'employees-highlight';
  const RETURN_PAGE_KEY = 'employees-return-page';

  const getInitialFilters = () => {
    try {
      const saved = sessionStorage.getItem(FILTER_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          search: typeof parsed.search === 'string' ? parsed.search : '',
          dept: typeof parsed.dept === 'string' ? parsed.dept : '',
          workLocation: typeof parsed.workLocation === 'string' ? parsed.workLocation : '',
          bloodGroup: typeof parsed.bloodGroup === 'string' ? parsed.bloodGroup : '',
          status: typeof parsed.status === 'string' ? parsed.status : 'all',
          sort: typeof parsed.sort === 'string' ? parsed.sort : 'default',
        };
      }
    } catch {
      /* ignore */
    }
    return { search: '', dept: '', workLocation: '', bloodGroup: '', status: 'all', sort: 'default' };
  };

  const [filters, setFilters] = useState(getInitialFilters);
  const [highlightId, setHighlightId] = useState(() => {
    try {
      return location.state?.highlightId
        ? String(location.state.highlightId)
        : sessionStorage.getItem(HIGHLIGHT_KEY) || null;
    } catch {
      return location.state?.highlightId ? String(location.state.highlightId) : null;
    }
  });

  const restoredRef = useRef(false);
  const listSeqRef = useRef(0);
  const addBtnRef = useRef(null);
  const addModalWasOpenRef = useRef(false);
  const fileInputRef = useRef(null);

  // Server-authoritative permissions (/api/auth/me + /api/sidebar)
  const { data: meData } = useQuery({
    queryKey: ['me'],
    queryFn: async () => (await apiClient.get('/api/auth/me')).data,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });
  const { data: sidebarData } = useQuery({
    queryKey: ['sidebarMenus'],
    queryFn: getSidebarMenus,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const serverUser = meData?.user || {};
  const serverPerms = serverUser.permissions || {};
  const hasServerPerm = (key) =>
    Boolean(serverUser.all_access || serverPerms.all_access || serverPerms[key] || serverUser[key]);

  const allAccess = hasServerPerm('all_access') || hasServerPerm('system.all_access');
  const canAssignAdmin = allAccess;
  const canManageUsers =
    hasServerPerm('users.manage') ||
    hasServerPerm('p_manage_users') ||
    hasServerPerm('employees.create_edit') ||
    hasServerPerm('p_employee_create_edit');
  const canFullManageUsers = hasServerPerm('users.manage') || hasServerPerm('p_manage_users') || allAccess;
  const canEditAnyProfile = hasServerPerm('users.edit.any') || hasServerPerm('p_edit_any_profile') || canManageUsers;

  const sidebarLinks = useMemo(() => {
    try {
      return Object.values(sidebarData?.menuData || {})
        .flat()
        .map((m) => String(m?.link || ''));
    } catch {
      return [];
    }
  }, [sidebarData]);
  const canViewEmployees = sidebarLinks.length === 0 || sidebarLinks.some((l) => l.includes('/employees'));

  const loggedInUserId = Number(
    serverUser?.id ||
      (() => {
        try {
          return JSON.parse(localStorage.getItem('user') || '{}')?.id || 0;
        } catch {
          return 0;
        }
      })()
  );

  // Dynamic role list
  const [availableRoles, setAvailableRoles] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await getRoles();
        if (!cancelled && Array.isArray(list)) setAvailableRoles(list);
      } catch {
        /* fallback below */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const roleOptions = useMemo(() => {
    const isPrivileged = (n) => ['admin', 'super admin', 'superadmin'].includes(String(n || '').trim().toLowerCase());
    const names = availableRoles.length > 0 ? availableRoles.map((r) => r.name).filter(Boolean) : ['Staff', 'HR', 'Manager'];
    ['Staff', 'HR', 'Manager'].forEach((legacy) => {
      if (!names.some((n) => String(n).toLowerCase() === legacy.toLowerCase())) names.push(legacy);
    });
    if (!names.some((n) => String(n).toLowerCase() === 'admin') && canAssignAdmin) names.push('Admin');
    return names.filter((n) => !isPrivileged(n) || canAssignAdmin);
  }, [availableRoles, canAssignAdmin]);

  const roleLabel = (name) => {
    const k = String(name || '').trim().toLowerCase();
    if (k === 'staff') return t('employees.staff');
    if (k === 'hr') return t('employees.roleHr');
    if (k === 'admin') return t('employees.roleAdmin');
    if (k === 'manager') return t('employees.roleManager');
    return name;
  };

  // Search debounce
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(filters.search), 300);
    return () => clearTimeout(handler);
  }, [filters.search]);

  // Persist filters across navigation
  useEffect(() => {
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify(filters));
    } catch {
      /* ignore */
    }
  }, [filters]);

  // Save scroll position continuously
  useEffect(() => {
    let ticking = false;
    const save = () => {
      try {
        sessionStorage.setItem(SCROLL_KEY, String(window.scrollY || 0));
      } catch {
        /* ignore */
      }
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        save();
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      save();
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const [returnPage] = useState(() => {
    try {
      return highlightId ? JSON.parse(sessionStorage.getItem(RETURN_PAGE_KEY)) : null;
    } catch {
      return null;
    }
  });
  const [page, setPage] = useState(Number.isSafeInteger(returnPage?.page) && returnPage.page > 0 ? returnPage.page : 1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES.includes(returnPage?.pageSize) ? returnPage.pageSize : 50);

  const filterSignature = JSON.stringify([
    debouncedSearch,
    filters.dept,
    filters.workLocation,
    filters.bloodGroup,
    filters.status,
    filters.sort,
    pageSize,
  ]);
  const prevFilterSigRef = useRef(filterSignature);
  useEffect(() => {
    if (prevFilterSigRef.current === filterSignature) return;
    prevFilterSigRef.current = filterSignature;
    setPage(1);
  }, [filterSignature]);

  // Departments query
  const { data: departments = [], isError: deptIsError, refetch: refetchDepts } = useQuery({
    queryKey: ['departments'],
    queryFn: getDepartments,
    staleTime: 1000 * 60 * 10,
    retry: 1,
  });
  const deptList = Array.isArray(departments) ? departments : [];

  // Main paginated employees query (returns rows, total, page, limit, stats in a single call)
  const listKey = [
    'employees',
    debouncedSearch,
    filters.dept,
    filters.workLocation,
    filters.bloodGroup,
    filters.status,
    filters.sort,
    page,
    pageSize,
  ];
  const {
    data: employeesPayload,
    isLoading: loading,
    isFetching,
    isPlaceholderData,
    isError,
    error: employeesError,
    refetch: refetchEmployees,
  } = useQuery({
    queryKey: listKey,
    queryFn: async () => {
      const seq = ++listSeqRef.current;
      const res = await getEmployees({
        search: debouncedSearch,
        dept: filters.dept,
        workLocation: filters.workLocation,
        bloodGroup: filters.bloodGroup,
        status: filters.status,
        sort: filters.sort,
        page,
        limit: pageSize,
      });
      if (seq !== listSeqRef.current) return queryClient.getQueryData(listKey) ?? res;
      return res;
    },
    placeholderData: (prev) => prev,
  });

  const normalized = useMemo(() => {
    if (Array.isArray(employeesPayload)) {
      const active = employeesPayload.filter((e) => String(e.status || 'Active').toLowerCase() === 'active').length;
      return {
        rows: employeesPayload,
        total: employeesPayload.length,
        stats: { total: employeesPayload.length, active, inactive: Math.max(employeesPayload.length - active, 0) },
      };
    }
    if (employeesPayload && Array.isArray(employeesPayload.rows)) {
      const total = Number(employeesPayload.total ?? employeesPayload.rows.length);
      const serverStats = employeesPayload.stats;
      const fallbackActive = employeesPayload.rows.filter(
        (e) => String(e.status || 'Active').toLowerCase() === 'active'
      ).length;
      return {
        rows: employeesPayload.rows,
        total,
        stats: serverStats || { total, active: fallbackActive, inactive: Math.max(total - fallbackActive, 0) },
      };
    }
    return { rows: [], total: 0, stats: { total: 0, active: 0, inactive: 0 } };
  }, [employeesPayload]);

  const [onlyOnline, setOnlyOnline] = useState(false);

  const { data: presenceData } = useQuery({
    queryKey: ['employeePresence'],
    queryFn: getEmployeePresence,
    staleTime: 25000,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const presenceMap = presenceData?.users || {};
  const canSeePresenceAlerts = Boolean(presenceData?.can_see_alerts);
  const onlineSummaryCount = Number(presenceData?.summary?.online_users || 0);
  const idleSummaryCount = Number(presenceData?.summary?.idle_users || 0);

  const formatPresenceRelative = (ts) => {
    if (!ts) return '';
    const diff = Date.now() - new Date(ts).getTime();
    if (!Number.isFinite(diff) || diff < 0) return '';
    if (diff < 60 * 1000) return 'এইমাত্র';
    const min = Math.floor(diff / 60000);
    if (min < 60) return `${min} মি. আগে`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} ঘ. আগে`;
    return `${Math.floor(hr / 24)} দি. আগে`;
  };

  const rawEmployees = normalized.rows;
  const employees = useMemo(() => {
    if (!onlyOnline) return rawEmployees;
    return rawEmployees.filter((u) => {
      const p = presenceMap[String(u.id)];
      return p && (p.status === 'online' || p.status === 'idle');
    });
  }, [rawEmployees, onlyOnline, presenceMap]);

  const totalCount = normalized.total;
  const stats = normalized.stats;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (employeesPayload && !isPlaceholderData && page > totalPages) setPage(totalPages);
  }, [employeesPayload, isPlaceholderData, page, totalPages]);

  const saveRowNav = (userId) => () => {
    try {
      sessionStorage.setItem(SCROLL_KEY, String(window.scrollY || 0));
      sessionStorage.setItem(HIGHLIGHT_KEY, String(userId));
      sessionStorage.setItem(RETURN_PAGE_KEY, JSON.stringify({ page: safePage, pageSize }));
    } catch {
      /* ignore */
    }
  };

  // Modal & Add Employee state
  const [showModal, setShowModal] = useState(false);
  const [qrEmployee, setQrEmployee] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [nextIdLoading, setNextIdLoading] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [exporting, setExporting] = useState(false);

  // Lazy load active employees for approver/manager dropdowns ONLY when Add modal opens
  const { data: modalDirectoryRaw = [] } = useQuery({
    queryKey: ['employees-approver-options'],
    queryFn: () => getEmployees({ status: 'active' }),
    enabled: showModal,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const activeDirectoryOptions = useMemo(() => {
    const list = Array.isArray(modalDirectoryRaw)
      ? modalDirectoryRaw
      : Array.isArray(modalDirectoryRaw?.rows)
      ? modalDirectoryRaw.rows
      : [];
    return list
      .filter((e) => String(e.status || 'Active').toLowerCase() === 'active')
      .sort(compareEmployeeNames);
  }, [modalDirectoryRaw]);

  const designationSuggestions = useMemo(
    () => Array.from(new Set(activeDirectoryOptions.map((e) => e.designation).filter(Boolean))).sort(),
    [activeDirectoryOptions]
  );

  const getBlankFormData = () => ({
    employee_id: '',
    role: 'Staff',
    blood_group: '',
    emergency_phone: '',
    present_address: '',
    permanent_address: '',
    nid_number: '',
    password: '',
    confirm_password: '',
    full_name: '',
    father_name: '',
    email: '',
    phone: '',
    department: '',
    designation: '',
    status: 'Active',
    joining_date: getDhakaTodayStr(),
    reporting_manager: '',
    leave_approver_id: '',
    final_leave_approver_id: '',
    work_location: '',
    employment_type: '',
    office_start_time: '09:30',
    office_end_time: '19:30',
    grace_period_minutes: 10,
    is_night_shift: false,
    exclude_from_attendance: false,
    exclude_from_payroll: false,
    biometric_pin: '',
  });

  const [formData, setFormData] = useState(getBlankFormData);
  const [errors, setErrors] = useState({});
  const blankSignature = useMemo(() => JSON.stringify(getBlankFormData()), []);
  const dirty = useMemo(() => {
    try {
      const cur = { ...formData };
      const blank = JSON.parse(blankSignature);
      const baseDirty = Object.keys(blank).some((k) => String(cur[k] ?? '') !== String(blank[k] ?? ''));
      if (baseDirty) return true;
      return Object.keys(cur).some((k) => !(k in blank) && cur[k] !== '' && cur[k] != null);
    } catch {
      return false;
    }
  }, [formData, blankSignature]);

  const filtersActive = Boolean(
    filters.search ||
      filters.dept ||
      filters.workLocation ||
      filters.bloodGroup ||
      filters.status !== 'all' ||
      filters.sort !== 'default'
  );
  const isSearching = filters.search !== debouncedSearch;

  // Restore scroll & highlight when returning from profile/edit
  const highlightedRowVisible = employees.some((emp) => String(emp.id) === highlightId);
  useEffect(() => {
    if (loading || isPlaceholderData || page !== safePage || restoredRef.current) return;
    let cancelled = false;
    let delayTimer = null;
    let clearTimer = null;
    let y = 0;
    try {
      y = parseInt(sessionStorage.getItem(SCROLL_KEY) || '0', 10) || 0;
    } catch {
      y = 0;
    }
    const doRestore = () => {
      if (cancelled) return;
      restoredRef.current = true;
      try {
        sessionStorage.removeItem(RETURN_PAGE_KEY);
      } catch {
        /* ignore */
      }
      if (highlightId) {
        const el = highlightedRowVisible ? document.getElementById(`emp-row-${highlightId}`) : null;
        if (el) {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          clearTimer = setTimeout(() => {
            if (cancelled) return;
            setHighlightId(null);
            try {
              sessionStorage.removeItem(HIGHLIGHT_KEY);
            } catch {
              /* ignore */
            }
            try {
              navigate(location.pathname, { replace: true });
            } catch {
              /* ignore */
            }
          }, 3500);
          return;
        }
        setHighlightId(null);
        try {
          sessionStorage.removeItem(HIGHLIGHT_KEY);
        } catch {
          /* ignore */
        }
        try {
          navigate(location.pathname, { replace: true });
        } catch {
          /* ignore */
        }
      }
      if (y > 0) window.scrollTo(0, y);
    };
    const raf = requestAnimationFrame(() => {
      delayTimer = setTimeout(doRestore, 60);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (delayTimer) clearTimeout(delayTimer);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [loading, isPlaceholderData, page, safePage, highlightedRowVisible, highlightId, location.pathname, navigate]);

  // Return focus to Add button when modal closes
  useEffect(() => {
    if (showModal) {
      addModalWasOpenRef.current = true;
      return;
    }
    if (addModalWasOpenRef.current) {
      addModalWasOpenRef.current = false;
      try {
        addBtnRef.current?.focus();
      } catch {
        /* ignore */
      }
    }
  }, [showModal]);

  const handleCopy = async (key, value) => {
    if (!value) return;
    await copyToClipboard(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
  };

  // Add Employee mutation (XSS-safe credential modal)
  const addMutation = useMutation({
    mutationFn: addEmployee,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employees-approver-options'] });
      const createdName = String(formData.full_name || '');
      const createdId = String(data?.employee_id || formData.employee_id || '');
      const createdPass = String(formData.password || '');
      const copyValues = { id: createdId, pass: createdPass };

      setShowModal(false);
      setFormData(getBlankFormData());
      setErrors({});
      if (photoPreview) {
        try {
          URL.revokeObjectURL(photoPreview);
        } catch {
          /* ignore */
        }
      }
      setPhotoPreview(null);
      try {
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch {
        /* ignore */
      }

      Swal.fire({
        icon: 'success',
        title: t('employees.createdTitle'),
        html:
          `<p>${escapeHtml(t('employees.createdText', { name: createdName, employee_id: createdId }))}</p>` +
          (createdId
            ? `<p style="margin:.45rem 0 0"><strong>ID:</strong> <code>${escapeHtml(createdId)}</code> <button type="button" data-copy-key="id" class="emp-micro-btn">${escapeHtml(t('employees.copyLabel'))}</button></p>`
            : '') +
          (createdPass
            ? `<p style="margin:.45rem 0 0"><strong>${escapeHtml(t('employees.password'))}:</strong> <code>${escapeHtml(createdPass)}</code> <button type="button" data-copy-key="pass" class="emp-micro-btn">${escapeHtml(t('employees.copyLabel'))}</button></p>`
            : '') +
          `<p style="margin:.6rem 0 0;color:#64748b;font-size:.82rem">${escapeHtml(t('employees.credentialsKeepNote'))}</p>`,
        customClass: { popup: 'emp-swal' },
        didOpen: (el) => {
          el.querySelectorAll('[data-copy-key]').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const key = btn.getAttribute('data-copy-key');
              const val = copyValues[key] || '';
              await copyToClipboard(val);
              const orig = btn.textContent;
              btn.textContent = t('employees.copiedLabel');
              setTimeout(() => {
                btn.textContent = orig;
              }, 1500);
            });
          });
        },
      });
    },
    onError: (error) => {
      const resp = error.response?.data || {};
      if (resp.field) {
        setErrors({ [resp.field]: resp.message || t('employees.addFailed') });
        setTimeout(() => {
          try {
            document.querySelector(`[name="${resp.field}"]`)?.focus();
          } catch {
            /* ignore */
          }
        }, 60);
      }
      const msg = resp.field && resp.message ? `${resp.field}: ${resp.message}` : resp.message || t('employees.addFailed');
      Swal.fire({ title: t('employees.errorTitle'), text: msg, icon: 'error', customClass: { popup: 'emp-swal' } });
    },
  });

  // Toggle Active/Inactive mutation
  const toggleStatusMutation = useMutation({
    mutationFn: toggleEmployeeStatus,
    onMutate: (id) => setTogglingId(Number(id)),
    onSettled: () => setTogglingId(null),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employees-approver-options'] });
      const nowActive = String(data.new_status || '').toLowerCase() === 'active';
      Swal.fire({
        icon: nowActive ? 'success' : 'warning',
        title: nowActive ? t('employees.activateTitle') : t('employees.deactivateTitle'),
        text: nowActive
          ? t('employees.activateText', { name: data.name || '' })
          : t('employees.deactivateText', { name: data.name || '' }),
        timer: 2200,
        showConfirmButton: false,
        customClass: { popup: 'emp-swal' },
      });
    },
    onError: (error) => {
      Swal.fire({
        title: t('employees.errorTitle'),
        text: error.response?.data?.message || t('employees.toggleFailed'),
        icon: 'error',
        customClass: { popup: 'emp-swal' },
      });
    },
  });

  const handleToggleStatus = (emp) => {
    const isActive = String(emp.status || 'Active').toLowerCase() === 'active';
    Swal.fire({
      title: isActive
        ? t('employees.confirmDeactivateTitle', { name: emp.full_name || '' })
        : t('employees.confirmActivateTitle', { name: emp.full_name || '' }),
      text: isActive ? t('employees.confirmDeactivateHint') : t('employees.confirmActivateHint'),
      icon: isActive ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonColor: isActive ? '#dc2626' : '#059669',
      cancelButtonColor: '#64748b',
      confirmButtonText: isActive ? t('employees.confirmDeactivateBtn') : t('employees.confirmActivateBtn'),
      cancelButtonText: t('employees.cancel'),
      customClass: { popup: 'emp-swal' },
    }).then((result) => {
      if (result.isConfirmed) toggleStatusMutation.mutate(emp.id);
    });
  };

  // Real Excel (.xlsx) Export — preserves Bengali text & exports complete HR columns
  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await getEmployees({
        search: debouncedSearch,
        dept: filters.dept,
        workLocation: filters.workLocation,
        bloodGroup: filters.bloodGroup,
        status: filters.status,
        sort: filters.sort,
        page: 1,
        limit: Math.min(Math.max(totalCount || employees.length, 1), 500),
      });
      const rows = Array.isArray(res) ? res : res?.rows || employees;
      if (!rows.length) {
        Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো কর্মীর রেকর্ড নেই।', 'info');
        return;
      }

      const sheetRows = rows.map((u, idx) => ({
        SL: idx + 1,
        'Employee ID': u.employee_id || '-',
        'Full Name': u.full_name || '-',
        Designation: u.designation || '-',
        Department: u.department || '-',
        Branch: normalizeOfficeName(u.work_location) || '-',
        Role: u.role || 'Staff',
        Phone: u.phone || '-',
        Email: u.email || '-',
        'Blood Group': u.blood_group || '-',
        'Joining Date': u.joining_date ? String(u.joining_date).slice(0, 10) : '-',
        Shift: formatShiftRange(u.office_start_time, u.office_end_time) || '-',
        Status: u.status || 'Active',
      }));

      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Employees');
      XLSX.writeFile(wb, `Employees_${getDhakaTodayStr()}.xlsx`);
    } catch (err) {
      Swal.fire({
        title: t('employees.errorTitle'),
        text: err?.response?.data?.message || t('employees.loadFailed'),
        icon: 'error',
        customClass: { popup: 'emp-swal' },
      });
    } finally {
      setExporting(false);
    }
  };

  const handleFilterChange = (e) => setFilters((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleReset = () => {
    setFilters({ search: '', dept: '', workLocation: '', bloodGroup: '', status: 'all', sort: 'default' });
    setPage(1);
    try {
      sessionStorage.removeItem(FILTER_KEY);
      sessionStorage.removeItem(SCROLL_KEY);
    } catch {
      /* ignore */
    }
  };

  const openAddModal = async () => {
    if (!canManageUsers) {
      Swal.fire({
        title: t('employees.unauthorizedTitle'),
        text: t('employees.unauthorizedAdd'),
        icon: 'warning',
        customClass: { popup: 'emp-swal' },
      });
      return;
    }
    setFormData(getBlankFormData());
    setErrors({});
    if (photoPreview) {
      try {
        URL.revokeObjectURL(photoPreview);
      } catch {
        /* ignore */
      }
    }
    setPhotoPreview(null);
    try {
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch {
      /* ignore */
    }
    setShowModal(true);
    setNextIdLoading(true);
    try {
      const nextId = await getNextEmployeeId();
      if (nextId) setFormData((prev) => ({ ...prev, employee_id: prev.employee_id || nextId }));
    } catch {
      /* keep blank for server auto-generate */
    } finally {
      setNextIdLoading(false);
    }
  };

  const handleModalHide = () => {
    if (addMutation.isPending) return;
    if (dirty) {
      Swal.fire({
        title: t('employees.unsavedTitle'),
        text: t('employees.unsavedText'),
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: t('employees.discardChanges'),
        cancelButtonText: t('employees.keepEditing'),
        confirmButtonColor: '#dc2626',
        cancelButtonColor: '#64748b',
        customClass: { popup: 'emp-swal' },
      }).then((r) => {
        if (r.isConfirmed) {
          setShowModal(false);
          setErrors({});
        }
      });
      return;
    }
    setShowModal(false);
    setErrors({});
  };

  const removePhoto = () => {
    if (photoPreview) {
      try {
        URL.revokeObjectURL(photoPreview);
      } catch {
        /* ignore */
      }
    }
    setPhotoPreview(null);
    setFormData((prev) => {
      const next = { ...prev };
      delete next.profile_pic;
      return next;
    });
    try {
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch {
      /* ignore */
    }
  };

  const openPhotoDialog = () => {
    if (!photoPreview) return;
    Swal.fire({
      imageUrl: photoPreview,
      imageAlt: t('employees.photoPreview'),
      showConfirmButton: false,
      showCloseButton: true,
      customClass: { popup: 'emp-swal' },
    });
  };

  const validatePhotoFile = (file) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) return t('employees.photoBadType');
    if (file.size > 5 * 1024 * 1024) return t('employees.photoTooLarge');
    return null;
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const err = validatePhotoFile(file);
    if (err) {
      Swal.fire({ title: t('employees.errorTitle'), text: err, icon: 'error', customClass: { popup: 'emp-swal' } });
      try {
        e.target.value = '';
      } catch {
        /* ignore */
      }
      return;
    }
    setFormData((prev) => ({ ...prev, [e.target.name]: file }));
    if (e.target.name === 'profile_pic') {
      if (photoPreview) {
        try {
          URL.revokeObjectURL(photoPreview);
        } catch {
          /* ignore */
        }
      }
      setPhotoPreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if ((formData.password || '') !== (formData.confirm_password || '')) {
      setErrors((prev) => ({ ...prev, confirm_password: t('employees.passwordMismatch') }));
      Swal.fire({
        title: t('employees.errorTitle'),
        text: t('employees.passwordMismatch'),
        icon: 'error',
        customClass: { popup: 'emp-swal' },
      });
      try {
        document.querySelector('[name="confirm_password"]')?.focus();
      } catch {
        /* ignore */
      }
      return;
    }
    const file = formData.profile_pic;
    if (file instanceof File) {
      const err = validatePhotoFile(file);
      if (err) {
        Swal.fire({ title: t('employees.errorTitle'), text: err, icon: 'error', customClass: { popup: 'emp-swal' } });
        return;
      }
    }
    const payload = new FormData();
    Object.keys(formData).forEach((key) => {
      if (key === 'confirm_password') return;
      if (formData[key] !== undefined && formData[key] !== null && formData[key] !== '') {
        payload.append(key, formData[key]);
      }
    });
    addMutation.mutate(payload);
  };

  return (
    <div className="emp-shell">
      {/* Top Bar */}
      <div className="emp-topbar">
        <div>
          <h1 className="emp-title">{t('employees.heroTitle')}</h1>
          <p className="emp-subtitle">{t('employees.heroSubtitle')}</p>
        </div>

        <div className="emp-top-actions">
          <button
            type="button"
            className="emp-btn"
            onClick={() => refetchEmployees()}
            disabled={isFetching}
            title="তালিকা রিফ্রেশ করুন"
          >
            <i className={`fas ${isFetching ? 'fa-spinner fa-spin' : 'fa-rotate-right'}`} aria-hidden="true" />
            <span>রিফ্রেশ</span>
          </button>

          <button
            type="button"
            className="emp-btn is-success"
            onClick={handleExportExcel}
            disabled={loading || exporting || totalCount === 0}
          >
            <i className={`fas ${exporting ? 'fa-spinner fa-spin' : 'fa-file-excel'}`} aria-hidden="true" />
            <span>এক্সপোর্ট</span>
          </button>

          {canManageUsers && (
            <button ref={addBtnRef} type="button" className="emp-btn is-primary" onClick={openAddModal}>
              <i className="fas fa-user-plus" aria-hidden="true" />
              <span>{t('employees.addEmployee')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Elevation 4-Cell KPI Strip */}
      <section className="emp-kpi-strip" aria-label={t('employees.listTitle')}>
        <button
          type="button"
          className={`emp-kpi-btn ${filters.status === 'all' ? 'is-active' : ''}`}
          aria-pressed={filters.status === 'all'}
          onClick={() => setFilters((f) => ({ ...f, status: 'all' }))}
        >
          <span className="emp-kpi-label">{t('employees.total')}</span>
          <strong className="emp-kpi-value">{loading ? '—' : stats.total}</strong>
          <span className="emp-kpi-sub">সকল কর্মী দেখুন</span>
        </button>

        <button
          type="button"
          className={`emp-kpi-btn ${filters.status === 'active' ? 'is-active' : ''}`}
          aria-pressed={filters.status === 'active'}
          onClick={() => setFilters((f) => ({ ...f, status: f.status === 'active' ? 'all' : 'active' }))}
        >
          <span className="emp-kpi-label">{t('employees.active')}</span>
          <strong className="emp-kpi-value tone-success">{loading ? '—' : stats.active}</strong>
          <span className="emp-kpi-sub">সক্রিয় কর্মী ফিল্টার</span>
        </button>

        <button
          type="button"
          className={`emp-kpi-btn ${filters.status === 'inactive' ? 'is-active' : ''}`}
          aria-pressed={filters.status === 'inactive'}
          onClick={() => setFilters((f) => ({ ...f, status: f.status === 'inactive' ? 'all' : 'inactive' }))}
        >
          <span className="emp-kpi-label">{t('employees.inactive')}</span>
          <strong className="emp-kpi-value tone-danger">{loading ? '—' : stats.inactive}</strong>
          <span className="emp-kpi-sub">নিষ্ক্রিয় কর্মী ফিল্টার</span>
        </button>

        <div className="emp-kpi-cell">
          <span className="emp-kpi-label">বিভাগ ও শাখা</span>
          <strong className="emp-kpi-value tone-brand">{deptList.length}</strong>
          <span className="emp-kpi-sub">{BRANCHES.length} টি অফিস শাখা</span>
        </div>
      </section>

      {/* Inline Error Banner */}
      {(deptIsError || isError) && (
        <section className="emp-banner" role="alert">
          <div className="emp-banner-copy">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <span>
              <strong>{deptIsError ? t('employees.departmentsFailed') : t('employees.loadFailed')}</strong>
              {!deptIsError && employeesError?.response?.data?.message ? ` — ${employeesError.response.data.message}` : ''}
            </span>
          </div>
          <button
            type="button"
            className="emp-btn is-compact"
            onClick={() => {
              if (deptIsError) refetchDepts();
              if (isError) refetchEmployees();
            }}
          >
            <i className="fas fa-rotate-right" aria-hidden="true" />
            <span>{t('employees.retry')}</span>
          </button>
        </section>
      )}

      {/* Main Workspace Panel */}
      <section className="emp-panel" aria-label={t('employees.listTitle')}>
        {/* Filter Bar */}
        <div className="emp-filters">
          <div className="emp-search-box">
            <i className={`fas ${isSearching ? 'fa-spinner fa-spin' : 'fa-search'}`} aria-hidden="true" />
            <input
              id="emp-search"
              type="text"
              name="search"
              className="emp-search-input"
              placeholder={t('employees.searchPlaceholder')}
              value={filters.search}
              onChange={handleFilterChange}
              autoComplete="off"
            />
            {filters.search && (
              <button
                type="button"
                className="emp-search-clear"
                aria-label={t('employees.reset')}
                onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            name="dept"
            className="emp-select"
            aria-label={t('employees.department')}
            value={filters.dept}
            onChange={handleFilterChange}
          >
            <option value="">{t('employees.allDepartments')}</option>
            {deptList.map((dept) => (
              <option key={dept.id} value={dept.dept_name}>
                {dept.dept_name}
              </option>
            ))}
          </select>

          <select
            name="workLocation"
            className="emp-select"
            aria-label={t('employees.officeLabel')}
            value={filters.workLocation}
            onChange={handleFilterChange}
          >
            <option value="">সকল ব্রাঞ্চ</option>
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            name="bloodGroup"
            className="emp-select"
            aria-label={t('employees.bloodGroup')}
            value={filters.bloodGroup}
            onChange={handleFilterChange}
          >
            <option value="">সব ব্লাড গ্রুপ</option>
            {BLOOD_GROUPS.map((bg) => (
              <option key={bg} value={bg}>
                {bg}
              </option>
            ))}
          </select>

          <select
            name="status"
            className="emp-select"
            aria-label={t('employees.status')}
            value={filters.status}
            onChange={handleFilterChange}
          >
            <option value="all">{t('employees.statusAll')}</option>
            <option value="active">{t('employees.statusActive')}</option>
            <option value="inactive">{t('employees.statusInactive')}</option>
          </select>

          <select
            name="sort"
            className="emp-select"
            aria-label="Sort employees"
            value={filters.sort}
            onChange={handleFilterChange}
          >
            <option value="default">সাজান: সাম্প্রতিক</option>
            <option value="name_asc">নাম (A → Z)</option>
            <option value="name_desc">নাম (Z → A)</option>
            <option value="joining_desc">নতুন জয়েনিং আগে</option>
            <option value="joining_asc">পুরাতন জয়েনিং আগে</option>
            <option value="dept_asc">বিভাগ অনুযায়ী</option>
          </select>
        </div>

        {/* Result Meta Bar */}
        <div className="emp-result-meta">
          <div className="emp-meta-left">
            <span role="status">
              {loading
                ? t('employees.loadingRecords')
                : t('employees.showingXofY', { shown: employees.length, total: totalCount })}
            </span>
            {presenceData && (
              <button
                type="button"
                className={`emp-online-filter-chip ${onlyOnline ? 'is-active' : ''}`}
                onClick={() => setOnlyOnline((v) => !v)}
                title={idleSummaryCount > 0 ? `${onlineSummaryCount} অনলাইন · ${idleSummaryCount} আইডল` : `${onlineSummaryCount} অনলাইন`}
              >
                <span className="emp-live-dot is-online" aria-hidden="true" />
                <span>{onlineSummaryCount} অনলাইন{idleSummaryCount > 0 ? ` · ${idleSummaryCount} আইডল` : ''}</span>
              </button>
            )}
            {(filtersActive || onlyOnline) && (
              <button
                type="button"
                className="emp-reset-link"
                onClick={() => {
                  setOnlyOnline(false);
                  handleReset();
                }}
              >
                ফিল্টার রিসেট করুন
              </button>
            )}
          </div>

          <div className="emp-meta-right">
            <label className="emp-pagesize">
              <span>{t('employees.pageSizeLabel')}</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label={t('employees.pageSizeLabel')}
              >
                {PAGE_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Loading / Empty / Table + Mobile Cards */}
        {loading ? (
          <div className="emp-state">
            <i className="fas fa-spinner fa-spin" aria-hidden="true" />
            <p>{t('employees.loadingRecords')}</p>
          </div>
        ) : employees.length === 0 ? (
          <div className="emp-state">
            <i className="fas fa-users-slash" aria-hidden="true" />
            <p>{t('employees.noEmployees')}</p>
            <div className="emp-state-actions">
              {filtersActive && (
                <button type="button" className="emp-btn is-compact" onClick={handleReset}>
                  <i className="fas fa-rotate" aria-hidden="true" />
                  <span>{t('employees.reset')}</span>
                </button>
              )}
              {canManageUsers && (
                <button type="button" className="emp-btn is-compact is-primary" onClick={openAddModal}>
                  <i className="fas fa-user-plus" aria-hidden="true" />
                  <span>{t('employees.addEmployee')}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="emp-table-wrap">
              <table className="emp-table">
                <thead>
                  <tr>
                    <th scope="col">{t('employees.memberDetails')}</th>
                    <th scope="col">{t('employees.contact')}</th>
                    <th scope="col">বিভাগ ও ব্রাঞ্চ</th>
                    <th scope="col">রোল ও শিফট</th>
                    <th scope="col" className="is-center">ব্লাড</th>
                    <th scope="col">{t('employees.status')}</th>
                    <th scope="col" className="is-right">{t('employees.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((user) => {
                    const isActive = String(user.status || 'Active').toLowerCase() === 'active';
                    const isSelf = Number(user.id) === Number(loggedInUserId);
                    const canEditRow = isSelf || canEditAnyProfile;
                    const canToggleRow = canManageUsers && !isSelf;
                    const isToggling = togglingId === Number(user.id);
                    const isHighlighted = highlightId && String(user.id) === String(highlightId);
                    const gotoWithScroll = saveRowNav(user.id);
                    const branchName = normalizeOfficeName(user.work_location) || t('employees.na');
                    const shiftLabel = formatShiftRange(user.office_start_time, user.office_end_time);
                    const presence = presenceMap[String(user.id)] || null;
                    const pStatus = presence?.status || 'offline';
                    const pTitle =
                      pStatus === 'online'
                        ? `অনলাইন এখন${presence?.active_sessions > 1 ? ` (${presence.active_sessions}টি ডিভাইস/ট্যাব)` : ''}`
                        : pStatus === 'idle'
                          ? `আইডল · ${formatPresenceRelative(presence?.last_active_at || presence?.last_seen_at)}`
                          : presence?.last_seen_at
                            ? `অফলাইন · শেষ দেখা ${formatPresenceRelative(presence.last_seen_at)}`
                            : 'অফলাইন';

                    return (
                      <tr
                        key={user.id}
                        id={`emp-row-${user.id}`}
                        className={`${isActive ? '' : 'is-inactive'} ${isHighlighted ? 'is-highlighted' : ''}`.trim()}
                      >
                        <td>
                          <div className="emp-member">
                            <Link
                              to={`/profile/${user.id}`}
                              state={{ from: '/employees' }}
                              onClick={gotoWithScroll}
                              className="emp-avatar-wrap"
                              title={pTitle}
                            >
                              <ImageWithFallback
                                src={resolveUploadUrl(user.profile_pic)}
                                fallbackName={user.full_name}
                                className={`emp-avatar ${isActive ? '' : 'is-inactive'}`}
                                alt={t('employees.profileAlt')}
                                width="40px"
                                height="40px"
                              />
                              {(pStatus === 'online' || pStatus === 'idle') && (
                                <span
                                  className={`emp-avatar-presence is-${pStatus}`}
                                  aria-label={pTitle}
                                />
                              )}
                            </Link>
                            <div className="emp-member-info">
                              <div className="emp-name-presence-row">
                                <Link
                                  to={`/profile/${user.id}`}
                                  state={{ from: '/employees' }}
                                  onClick={gotoWithScroll}
                                  className={`emp-name-link ${isActive ? '' : 'is-inactive'}`}
                                >
                                  {user.full_name}
                                </Link>
                                {(pStatus === 'online' || pStatus === 'idle') && (
                                  <span
                                    className={`emp-presence-chip is-${pStatus}`}
                                    title={pTitle}
                                  >
                                    {pStatus === 'online' ? 'অনলাইন' : 'আইডল'}
                                  </span>
                                )}
                                {canSeePresenceAlerts && presence?.has_alert && (
                                  <Link
                                    to={`/profile/${user.id}`}
                                    state={{ from: '/employees' }}
                                    className="emp-presence-chip is-alert"
                                    title="একাধিক ডিভাইস/আইপি বা শেয়ার্ড ডিভাইস সনাক্ত হয়েছে — বিস্তারিত দেখতে প্রোফাইল খুলুন"
                                  >
                                    {presence.flags?.includes('multi_ip')
                                      ? 'ভিন্ন IP'
                                      : presence.flags?.includes('shared_device')
                                        ? 'শেয়ার্ড'
                                        : `${presence.active_sessions || 2} ডিভাইস`}
                                  </Link>
                                )}
                              </div>
                              <div className="emp-sub-line">
                                {user.employee_id && (
                                  <>
                                    <span className="emp-id-code">{user.employee_id}</span>
                                    <button
                                      type="button"
                                      className={`emp-copy-btn ${copiedKey === `id-${user.id}` ? 'is-copied' : ''}`}
                                      aria-label={`Copy ID: ${user.employee_id}`}
                                      title={copiedKey === `id-${user.id}` ? t('employees.copiedLabel') : t('employees.copyLabel')}
                                      onClick={() => handleCopy(`id-${user.id}`, user.employee_id)}
                                    >
                                      <i className={`fas fa-${copiedKey === `id-${user.id}` ? 'check' : 'copy'}`} aria-hidden="true" />
                                    </button>
                                    <span className="emp-sep" aria-hidden="true">·</span>
                                  </>
                                )}
                                <span>{user.designation || t('employees.positionNa')}</span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td>
                          <div className="emp-contact-line">
                            <i className="fas fa-phone" aria-hidden="true" />
                            {user.phone ? (
                              <>
                                <a href={`tel:${String(user.phone).replace(/[^\d+]/g, '')}`}>{user.phone}</a>
                                <button
                                  type="button"
                                  className={`emp-copy-btn ${copiedKey === `p-${user.id}` ? 'is-copied' : ''}`}
                                  aria-label={`${t('employees.copyLabel')}: ${user.phone}`}
                                  title={copiedKey === `p-${user.id}` ? t('employees.copiedLabel') : t('employees.copyLabel')}
                                  onClick={() => handleCopy(`p-${user.id}`, user.phone)}
                                >
                                  <i className={`fas fa-${copiedKey === `p-${user.id}` ? 'check' : 'copy'}`} aria-hidden="true" />
                                </button>
                              </>
                            ) : (
                              <span className="emp-contact-muted">{t('employees.na')}</span>
                            )}
                          </div>
                          {user.email && (
                            <div className="emp-contact-line">
                              <i className="fas fa-envelope" aria-hidden="true" />
                              <a href={`mailto:${user.email}`}>{user.email}</a>
                              <button
                                type="button"
                                className={`emp-copy-btn ${copiedKey === `e-${user.id}` ? 'is-copied' : ''}`}
                                aria-label={`${t('employees.copyLabel')}: ${user.email}`}
                                title={copiedKey === `e-${user.id}` ? t('employees.copiedLabel') : t('employees.copyLabel')}
                                onClick={() => handleCopy(`e-${user.id}`, user.email)}
                              >
                                <i className={`fas fa-${copiedKey === `e-${user.id}` ? 'check' : 'copy'}`} aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </td>

                        <td>
                          <div className="emp-dept-main">{user.department || t('employees.general')}</div>
                          <div className="emp-sub-line">
                            <i className="fas fa-location-dot" aria-hidden="true" />
                            <span>{branchName}</span>
                          </div>
                        </td>

                        <td>
                          <div className="emp-role-main">{user.role || t('employees.staff')}</div>
                          {shiftLabel && (
                            <div className="emp-shift-meta">
                              {user.is_night_shift && (
                                <i className="fas fa-moon" style={{ marginRight: '0.3rem', color: 'var(--brand)' }} aria-hidden="true" />
                              )}
                              {shiftLabel}
                            </div>
                          )}
                          {(user.exclude_from_attendance || user.exclude_from_payroll) && (
                            <div className="emp-shift-meta" style={{ color: '#9a3412', fontWeight: 500 }}>
                              {[
                                user.exclude_from_attendance ? 'হাজিরা বাদ' : null,
                                user.exclude_from_payroll ? 'পেরোল বাদ' : null,
                              ].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>

                        <td className="is-center">
                          <span className={`emp-blood ${user.blood_group ? '' : 'is-empty'}`}>
                            {user.blood_group || '—'}
                          </span>
                        </td>

                        <td>
                          <span className={`emp-status ${isActive ? 'is-active' : 'is-inactive'}`}>
                            <i className={`fas ${isActive ? 'fa-circle-check' : 'fa-circle-xmark'}`} aria-hidden="true" />
                            <span>{isActive ? t('employees.active') : t('employees.inactive')}</span>
                          </span>
                        </td>

                        <td className="is-right">
                          <div className="emp-actions">
                            {canViewEmployees && (
                              <Link
                                className="emp-icon-btn"
                                title={t('employees.viewProfile')}
                                aria-label={`${t('employees.viewProfile')}: ${user.full_name}`}
                                to={`/profile/${user.id}`}
                                state={{ from: '/employees' }}
                                onClick={gotoWithScroll}
                              >
                                <i className="fas fa-eye" aria-hidden="true" />
                              </Link>
                            )}
                            {user.public_id && (
                              <button
                                type="button"
                                className="emp-icon-btn"
                                title="QR Code / ID Card"
                                aria-label={`QR Code / ID Card: ${user.full_name}`}
                                onClick={() => setQrEmployee(user)}
                              >
                                <i className="fas fa-qrcode" aria-hidden="true" />
                              </button>
                            )}
                            {canEditRow && (
                              <Link
                                className="emp-icon-btn is-warn"
                                title={t('employees.editProfile')}
                                aria-label={`${t('employees.editProfile')}: ${user.full_name}`}
                                to={`/edit-employee/${user.id}`}
                                state={{ from: '/employees' }}
                                onClick={gotoWithScroll}
                              >
                                <i className="fas fa-user-pen" aria-hidden="true" />
                              </Link>
                            )}
                            {canToggleRow && (
                              <button
                                type="button"
                                className={`emp-icon-btn ${isActive ? 'is-danger' : 'is-success'}`}
                                title={isActive ? t('employees.confirmDeactivateBtn') : t('employees.confirmActivateBtn')}
                                aria-label={isActive ? t('employees.confirmDeactivateBtn') : t('employees.confirmActivateBtn')}
                                onClick={() => handleToggleStatus(user)}
                                disabled={isToggling}
                              >
                                <i
                                  className={`fas fa-${isToggling ? 'spinner fa-spin' : isActive ? 'user-slash' : 'user-check'}`}
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="emp-mobile-list">
              {employees.map((user) => {
                const isActive = String(user.status || 'Active').toLowerCase() === 'active';
                const isSelf = Number(user.id) === Number(loggedInUserId);
                const canEditRow = isSelf || canEditAnyProfile;
                const canToggleRow = canManageUsers && !isSelf;
                const isToggling = togglingId === Number(user.id);
                const isHighlighted = highlightId && String(user.id) === String(highlightId);
                const gotoWithScroll = saveRowNav(user.id);
                const branchName = normalizeOfficeName(user.work_location) || t('employees.na');
                const presence = presenceMap[String(user.id)] || null;
                const pStatus = presence?.status || 'offline';

                return (
                  <article
                    key={user.id}
                    className={`emp-mcard ${isActive ? '' : 'is-inactive'} ${isHighlighted ? 'is-highlighted' : ''}`.trim()}
                  >
                    <div className="emp-mcard-head">
                      <div className="emp-member">
                        <div className="emp-avatar-wrap">
                          <ImageWithFallback
                            src={resolveUploadUrl(user.profile_pic)}
                            fallbackName={user.full_name}
                            className={`emp-avatar ${isActive ? '' : 'is-inactive'}`}
                            alt={t('employees.profileAlt')}
                            width="40px"
                            height="40px"
                          />
                          {(pStatus === 'online' || pStatus === 'idle') && (
                            <span className={`emp-avatar-presence is-${pStatus}`} />
                          )}
                        </div>
                        <div className="emp-member-info">
                          <div className="emp-name-presence-row">
                            <Link
                              to={`/profile/${user.id}`}
                              state={{ from: '/employees' }}
                              onClick={gotoWithScroll}
                              className={`emp-name-link ${isActive ? '' : 'is-inactive'}`}
                            >
                              {user.full_name}
                            </Link>
                            {(pStatus === 'online' || pStatus === 'idle') && (
                              <span className={`emp-presence-chip is-${pStatus}`}>
                                {pStatus === 'online' ? 'অনলাইন' : 'আইডল'}
                              </span>
                            )}
                            {canSeePresenceAlerts && presence?.has_alert && (
                              <span className="emp-presence-chip is-alert">
                                {presence.flags?.includes('multi_ip') ? 'ভিন্ন IP' : 'সতর্কতা'}
                              </span>
                            )}
                          </div>
                          <div className="emp-sub-line">
                            {user.employee_id && <span className="emp-id-code">{user.employee_id}</span>}
                            <span>{user.designation || t('employees.positionNa')}</span>
                          </div>
                        </div>
                      </div>
                      <span className={`emp-status ${isActive ? 'is-active' : 'is-inactive'}`}>
                        {isActive ? t('employees.active') : t('employees.inactive')}
                      </span>
                    </div>

                    <div className="emp-mcard-grid">
                      <div className="emp-mcard-item">
                        <span className="emp-mcard-label">বিভাগ ও ব্রাঞ্চ</span>
                        <span className="emp-mcard-val">
                          {user.department || t('employees.general')} · {branchName}
                        </span>
                      </div>
                      <div className="emp-mcard-item">
                        <span className="emp-mcard-label">রোল ও ব্লাড গ্রুপ</span>
                        <span className="emp-mcard-val">
                          {user.role || t('employees.staff')}
                          {user.blood_group ? ` · ${user.blood_group}` : ''}
                        </span>
                      </div>
                      <div className="emp-mcard-item">
                        <span className="emp-mcard-label">{t('employees.phone')}</span>
                        <span className="emp-mcard-val">
                          {user.phone ? <a href={`tel:${String(user.phone).replace(/[^\d+]/g, '')}`}>{user.phone}</a> : '—'}
                        </span>
                      </div>
                      <div className="emp-mcard-item">
                        <span className="emp-mcard-label">{t('employees.email')}</span>
                        <span className="emp-mcard-val">{user.email || '—'}</span>
                      </div>
                    </div>

                    <div className="emp-mcard-actions">
                      {canViewEmployees && (
                        <Link
                          className="emp-btn is-compact"
                          to={`/profile/${user.id}`}
                          state={{ from: '/employees' }}
                          onClick={gotoWithScroll}
                        >
                          <i className="fas fa-eye" aria-hidden="true" />
                          <span>প্রোফাইল</span>
                        </Link>
                      )}
                      {user.public_id && (
                        <button type="button" className="emp-btn is-compact" onClick={() => setQrEmployee(user)}>
                          <i className="fas fa-qrcode" aria-hidden="true" />
                          <span>ID কার্ড</span>
                        </button>
                      )}
                      {canEditRow && (
                        <Link
                          className="emp-btn is-compact"
                          to={`/edit-employee/${user.id}`}
                          state={{ from: '/employees' }}
                          onClick={gotoWithScroll}
                        >
                          <i className="fas fa-user-pen" aria-hidden="true" />
                          <span>এডিট</span>
                        </Link>
                      )}
                      {canToggleRow && (
                        <button
                          type="button"
                          className="emp-btn is-compact"
                          onClick={() => handleToggleStatus(user)}
                          disabled={isToggling}
                        >
                          <i
                            className={`fas fa-${isToggling ? 'spinner fa-spin' : isActive ? 'user-slash' : 'user-check'}`}
                            aria-hidden="true"
                          />
                          <span>{isActive ? 'নিষ্ক্রিয়' : 'সক্রিয়'}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="emp-pagination" role="navigation" aria-label={t('employees.listTitle')}>
                <span>
                  {t('employees.pageInfo', { page: safePage, pages: totalPages })} · {totalCount} জন
                </span>
                <div className="emp-page-controls">
                  {totalPages > 3 && (
                    <button
                      type="button"
                      className="emp-btn is-compact"
                      disabled={safePage <= 1}
                      onClick={() => setPage(1)}
                    >
                      <i className="fas fa-angles-left" aria-hidden="true" />
                      <span>{t('employees.pageFirst')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="emp-btn is-compact"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <i className="fas fa-angle-left" aria-hidden="true" />
                    <span>{t('employees.pagePrev')}</span>
                  </button>
                  <span className="emp-page-info">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="emp-btn is-compact"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <span>{t('employees.pageNext')}</span>
                    <i className="fas fa-angle-right" aria-hidden="true" />
                  </button>
                  {totalPages > 3 && (
                    <button
                      type="button"
                      className="emp-btn is-compact"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage(totalPages)}
                    >
                      <span>{t('employees.pageLast')}</span>
                      <i className="fas fa-angles-right" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <EmployeeQRModal show={Boolean(qrEmployee)} onHide={() => setQrEmployee(null)} employee={qrEmployee} />

      {/* Dark-Mode-Safe Add Employee Modal */}
      {showModal && (
        <div
          className="emp-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleModalHide();
          }}
        >
          <div className="emp-modal" role="dialog" aria-modal="true" aria-label={t('employees.modalTitle')}>
            <div className="emp-modal-head">
              <div>
                <h2 className="emp-modal-title">
                  <i className="fas fa-user-plus" style={{ color: 'var(--brand)' }} aria-hidden="true" />
                  <span>{t('employees.modalTitle')}</span>
                </h2>
                <p className="emp-modal-sub">* {t('employees.requiredNote')}</p>
              </div>
              <button
                type="button"
                className="emp-modal-close"
                aria-label="Close"
                onClick={handleModalHide}
                disabled={addMutation.isPending}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmit} autoComplete="off" noValidate>
              <div className="emp-modal-body">
                {/* Section 1: Basic Info */}
                <div className="emp-form-section">{t('employees.sectionBasic')}</div>
                <div className="emp-form-grid-id">
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.employeeId')}</label>
                    <input
                      type="text"
                      name="employee_id"
                      className={`emp-form-input ${errors.employee_id ? 'is-invalid' : ''}`}
                      placeholder={nextIdLoading ? t('employees.generating') : t('employees.nextIdPlaceholder')}
                      value={formData.employee_id || ''}
                      onChange={handleInputChange}
                      autoComplete="off"
                    />
                    <span className="emp-field-hint">{t('employees.autoIdHint')}</span>
                    {errors.employee_id && <span className="emp-field-error">{errors.employee_id}</span>}
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label required">{t('employees.fullName')}</label>
                    <input
                      type="text"
                      name="full_name"
                      className={`emp-form-input ${errors.full_name ? 'is-invalid' : ''}`}
                      value={formData.full_name || ''}
                      onChange={handleInputChange}
                      required
                      autoFocus
                      autoComplete="name"
                    />
                    {errors.full_name && <span className="emp-field-error">{errors.full_name}</span>}
                  </div>
                </div>

                <div className="emp-form-grid-3">
                  <div className="emp-field">
                    <label className="emp-form-label required">{t('employees.phone')}</label>
                    <input
                      type="tel"
                      name="phone"
                      className={`emp-form-input ${errors.phone ? 'is-invalid' : ''}`}
                      value={formData.phone || ''}
                      onChange={handleInputChange}
                      required
                      pattern="01[3-9][0-9]{8}"
                      title={t('employees.phoneHint')}
                      placeholder="01XXXXXXXXX"
                      autoComplete="tel"
                      inputMode="tel"
                    />
                    <span className="emp-field-hint">{t('employees.phoneHint')}</span>
                    {errors.phone && <span className="emp-field-error">{errors.phone}</span>}
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.email')}</label>
                    <input
                      type="email"
                      name="email"
                      className={`emp-form-input ${errors.email ? 'is-invalid' : ''}`}
                      value={formData.email || ''}
                      onChange={handleInputChange}
                      autoComplete="email"
                    />
                    {errors.email && <span className="emp-field-error">{errors.email}</span>}
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.fatherName')}</label>
                    <input
                      type="text"
                      name="father_name"
                      className={`emp-form-input ${errors.father_name ? 'is-invalid' : ''}`}
                      value={formData.father_name || ''}
                      onChange={handleInputChange}
                      autoComplete="off"
                    />
                    {errors.father_name && <span className="emp-field-error">{errors.father_name}</span>}
                  </div>
                </div>

                {/* Section 2: Official Info */}
                <div className="emp-form-section">{t('employees.sectionOfficial')}</div>
                <div className="emp-form-grid-3">
                  <div className="emp-field">
                    <label className="emp-form-label required">{t('employees.department')}</label>
                    <input
                      list="emp-dept-list"
                      name="department"
                      className={`emp-form-input ${errors.department ? 'is-invalid' : ''}`}
                      value={formData.department || ''}
                      onChange={handleInputChange}
                      required
                      placeholder={t('employees.selectDepartment')}
                      autoComplete="off"
                    />
                    <datalist id="emp-dept-list">
                      {deptList.map((dept) => (
                        <option key={dept.id} value={dept.dept_name} />
                      ))}
                    </datalist>
                    {errors.department && <span className="emp-field-error">{errors.department}</span>}
                  </div>

                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.designation')}</label>
                    <input
                      type="text"
                      list="emp-designation-list"
                      name="designation"
                      className={`emp-form-input ${errors.designation ? 'is-invalid' : ''}`}
                      value={formData.designation || ''}
                      onChange={handleInputChange}
                      autoComplete="off"
                    />
                    <datalist id="emp-designation-list">
                      {designationSuggestions.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                    {errors.designation && <span className="emp-field-error">{errors.designation}</span>}
                  </div>

                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.role')}</label>
                    <select
                      name="role"
                      className="emp-form-input"
                      value={canFullManageUsers ? (formData.role || 'Staff') : 'Staff'}
                      disabled={!canFullManageUsers}
                      onChange={handleInputChange}
                    >
                      {canFullManageUsers ? (
                        roleOptions.map((rName) => (
                          <option key={rName} value={rName}>
                            {roleLabel(rName)}
                          </option>
                        ))
                      ) : (
                        <option value="Staff">{roleLabel('Staff')}</option>
                      )}
                      {canFullManageUsers &&
                        formData.role &&
                        !roleOptions.some((n) => String(n).toLowerCase() === String(formData.role).toLowerCase()) && (
                          <option value={formData.role}>{formData.role}</option>
                        )}
                    </select>
                  </div>
                </div>

                <div className="emp-form-grid-3">
                  <div className="emp-field">
                    <label className="emp-form-label required">{t('employees.workLocation')}</label>
                    <select
                      name="work_location"
                      className={`emp-form-input ${errors.work_location ? 'is-invalid' : ''}`}
                      value={formData.work_location || ''}
                      onChange={handleInputChange}
                      required
                    >
                      <option value="">{t('employees.select')}</option>
                      {BRANCHES.map((b) => (
                        <option key={b.id} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    {errors.work_location && <span className="emp-field-error">{errors.work_location}</span>}
                  </div>

                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.employmentType')}</label>
                    <select
                      name="employment_type"
                      className="emp-form-input"
                      value={formData.employment_type || ''}
                      onChange={handleInputChange}
                    >
                      <option value="">{t('employees.select')}</option>
                      <option value="পূর্ণকালীন (Full-Time, Permanent)">Full-Time (Permanent)</option>
                      <option value="আংশিককালীন (Part-Time)">Part-Time</option>
                      <option value="চুক্তিভিত্তিক (Contract)">Contract</option>
                      <option value="ইন্টার্ন (Intern)">Intern</option>
                    </select>
                  </div>

                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.status')}</label>
                    <select name="status" className="emp-form-input" value={formData.status || 'Active'} onChange={handleInputChange}>
                      <option value="Active">{t('employees.active')}</option>
                      <option value="Inactive">{t('employees.inactive')}</option>
                    </select>
                  </div>
                </div>

                <div className="emp-form-grid-2">
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.joiningDate')}</label>
                    <input
                      type="date"
                      name="joining_date"
                      className="emp-form-input"
                      value={formData.joining_date || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.reportingManager')}</label>
                    <input
                      list="emp-manager-list"
                      name="reporting_manager"
                      className={`emp-form-input ${errors.reporting_manager ? 'is-invalid' : ''}`}
                      value={formData.reporting_manager || ''}
                      onChange={handleInputChange}
                      placeholder={t('employees.select')}
                      autoComplete="off"
                    />
                    <datalist id="emp-manager-list">
                      {activeDirectoryOptions.map((emp) => (
                        <option key={emp.id} value={emp.full_name}>
                          {emp.designation || ''}
                        </option>
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="emp-form-grid-2">
                  <div className="emp-field">
                    <label className="emp-form-label">Primary Leave Approver (প্রাথমিক অনুমোদনকারী)</label>
                    <EmployeeDropdown
                      label="Primary Leave Approver"
                      name="leave_approver_id"
                      employees={activeDirectoryOptions}
                      placeholder={t('employees.select')}
                      value={formData.leave_approver_id || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">Final Leave Approver (চূড়ান্ত অনুমোদনকারী)</label>
                    <EmployeeDropdown
                      label="Final Leave Approver"
                      name="final_leave_approver_id"
                      employees={activeDirectoryOptions}
                      placeholder={t('employees.select')}
                      value={formData.final_leave_approver_id || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                </div>

                {/* Section 3: Office Timing & Biometric */}
                <div className="emp-form-section">অফিস সময়, শিফট ও বায়োমেট্রিক পিন</div>
                <div className="emp-form-grid-4">
                  <div className="emp-field">
                    <label className="emp-form-label">বায়োমেট্রিক পিন</label>
                    <input
                      type="text"
                      name="biometric_pin"
                      className="emp-form-input"
                      value={formData.biometric_pin || ''}
                      onChange={handleInputChange}
                      placeholder="উদাঃ 101"
                    />
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">অফিস শুরু</label>
                    <input
                      type="time"
                      name="office_start_time"
                      className="emp-form-input"
                      value={formData.office_start_time || '09:30'}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">অফিস শেষ</label>
                    <input
                      type="time"
                      name="office_end_time"
                      className="emp-form-input"
                      value={formData.office_end_time || '19:30'}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">গ্রেস পিরিয়ড (মি.)</label>
                    <input
                      type="number"
                      name="grace_period_minutes"
                      className="emp-form-input"
                      value={formData.grace_period_minutes ?? 10}
                      onChange={handleInputChange}
                      min="0"
                      max="60"
                    />
                  </div>
                </div>

                <label className="emp-switch-box" htmlFor="addIsNightShift">
                  <input
                    id="addIsNightShift"
                    type="checkbox"
                    name="is_night_shift"
                    checked={Boolean(formData.is_night_shift)}
                    onChange={(e) => setFormData((prev) => ({ ...prev, is_night_shift: e.target.checked }))}
                  />
                  <i className="fas fa-moon" style={{ color: 'var(--brand)' }} aria-hidden="true" />
                  <span>নাইট শিফট ডিউটি (Overnight / Night Shift)</span>
                </label>

                <label className="emp-switch-box" htmlFor="addExcludeAttendance">
                  <input
                    id="addExcludeAttendance"
                    type="checkbox"
                    name="exclude_from_attendance"
                    checked={Boolean(formData.exclude_from_attendance)}
                    onChange={(e) => setFormData((prev) => ({ ...prev, exclude_from_attendance: e.target.checked }))}
                  />
                  <i className="fas fa-calendar-xmark" style={{ color: '#9a3412' }} aria-hidden="true" />
                  <span>হাজিরা থেকে বাদ (দৈনিক, মাসিক হাজিরা ও রিপোর্টে আসবে না)</span>
                </label>

                <label className="emp-switch-box" htmlFor="addExcludePayroll">
                  <input
                    id="addExcludePayroll"
                    type="checkbox"
                    name="exclude_from_payroll"
                    checked={Boolean(formData.exclude_from_payroll)}
                    onChange={(e) => setFormData((prev) => ({ ...prev, exclude_from_payroll: e.target.checked }))}
                  />
                  <i className="fas fa-money-bill-wave" style={{ color: '#9a3412' }} aria-hidden="true" />
                  <span>পেরোল থেকে বাদ (স্যালারি শিট ও পেরোল জেনারেশনে আসবে না)</span>
                </label>

                {/* Section 4: Additional Info */}
                <div className="emp-form-section">{t('employees.sectionAdditional')}</div>
                <div className="emp-form-grid-3">
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.bloodGroup')}</label>
                    <select
                      name="blood_group"
                      className="emp-form-input"
                      value={formData.blood_group || ''}
                      onChange={handleInputChange}
                    >
                      <option value="">{t('employees.select')}</option>
                      {BLOOD_GROUPS.map((blood) => (
                        <option key={blood} value={blood}>
                          {blood}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.emergencyPhone')}</label>
                    <input
                      type="tel"
                      name="emergency_phone"
                      className={`emp-form-input ${errors.emergency_phone ? 'is-invalid' : ''}`}
                      value={formData.emergency_phone || ''}
                      onChange={handleInputChange}
                      autoComplete="tel"
                      inputMode="tel"
                    />
                    {errors.emergency_phone && <span className="emp-field-error">{errors.emergency_phone}</span>}
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.nidNumber')}</label>
                    <input
                      type="text"
                      name="nid_number"
                      className={`emp-form-input ${errors.nid_number ? 'is-invalid' : ''}`}
                      value={formData.nid_number || ''}
                      onChange={handleInputChange}
                      pattern="([0-9]{10}|[0-9]{13}|[0-9]{17})"
                      title={t('employees.nidHint')}
                      inputMode="numeric"
                    />
                    <span className="emp-field-hint">{t('employees.nidHint')}</span>
                    {errors.nid_number && <span className="emp-field-error">{errors.nid_number}</span>}
                  </div>
                </div>

                <div className="emp-form-grid-2">
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.presentAddress')}</label>
                    <textarea
                      name="present_address"
                      className={`emp-form-input ${errors.present_address ? 'is-invalid' : ''}`}
                      rows="2"
                      value={formData.present_address || ''}
                      onChange={handleInputChange}
                    />
                    <button
                      type="button"
                      className="emp-micro-btn"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          permanent_address: prev.present_address || prev.permanent_address,
                        }))
                      }
                    >
                      {t('employees.copyAddress')}
                    </button>
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label">{t('employees.permanentAddress')}</label>
                    <textarea
                      name="permanent_address"
                      className={`emp-form-input ${errors.permanent_address ? 'is-invalid' : ''}`}
                      rows="2"
                      value={formData.permanent_address || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                </div>

                <div className="emp-field">
                  <label className="emp-form-label">{t('employees.profilePic')}</label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    name="profile_pic"
                    className="emp-form-input"
                    onChange={handleFileChange}
                    accept="image/jpeg,image/png,image/webp,image/gif"
                  />
                  <span className="emp-field-hint">{t('employees.photoHint')}</span>
                  {photoPreview && (
                    <div className="emp-photo-preview-row">
                      <img
                        src={photoPreview}
                        alt={t('employees.photoPreview')}
                        title={t('employees.photoPreview')}
                        onClick={openPhotoDialog}
                        className="emp-photo-preview"
                      />
                      <button type="button" className="emp-btn is-compact" onClick={removePhoto}>
                        {t('employees.removePhoto')}
                      </button>
                    </div>
                  )}
                </div>

                {/* Section 5: Credentials */}
                <div className="emp-form-section">{t('employees.sectionCredentials')}</div>
                <div className="emp-form-grid-2">
                  <div className="emp-field">
                    <label className="emp-form-label required">{t('employees.password')}</label>
                    <input
                      type="password"
                      name="password"
                      className={`emp-form-input ${errors.password ? 'is-invalid' : ''}`}
                      value={formData.password || ''}
                      onChange={handleInputChange}
                      required
                      minLength={8}
                      placeholder={t('employees.passwordHint')}
                      autoComplete="new-password"
                    />
                    <span className="emp-field-hint">{t('employees.passwordHint')}</span>
                    {errors.password && <span className="emp-field-error">{errors.password}</span>}
                  </div>
                  <div className="emp-field">
                    <label className="emp-form-label required">{t('employees.confirmPassword')}</label>
                    <input
                      type="password"
                      name="confirm_password"
                      className={`emp-form-input ${errors.confirm_password ? 'is-invalid' : ''}`}
                      value={formData.confirm_password || ''}
                      onChange={handleInputChange}
                      required
                      minLength={8}
                      autoComplete="new-password"
                    />
                    {(formData.password || formData.confirm_password) &&
                      (passwordsMatch(formData.password, formData.confirm_password) ? (
                        <span className="emp-match-ok">{t('employees.passwordMatch')}</span>
                      ) : (
                        <span className="emp-match-bad">{t('employees.passwordNoMatch')}</span>
                      ))}
                    {errors.confirm_password && <span className="emp-field-error">{errors.confirm_password}</span>}
                  </div>
                </div>
              </div>

              <div className="emp-modal-foot">
                <button type="button" className="emp-btn" onClick={handleModalHide} disabled={addMutation.isPending}>
                  {t('employees.cancel')}
                </button>
                <button type="submit" className="emp-btn is-primary" disabled={addMutation.isPending}>
                  <i className={`fas ${addMutation.isPending ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                  <span>{addMutation.isPending ? t('employees.saving') : t('employees.saveEmployee')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Employees;
