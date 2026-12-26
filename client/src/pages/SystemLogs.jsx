import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  getSystemLogs,
  getAuditLogDetail,
  updateErrorStatus,
  getSystemAnalytics,
  exportSystemLogsData,
} from '../services/systemLogService';
import { formatDateTime } from '../utils/formatters';
import { currentUserFromStorage, isSuperAdminUser } from '../utils/pageAccess';
import { exportSystemLogsExcel } from '../utils/systemLogExportExcel';
import { t } from '../i18n';
import LiveSessionsPanel from '../components/LiveSessionsPanel';
import '../styles/SystemLogs.css';

const fmtDate = (v) => {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return formatDateTime(d);
};

const toIsoOrEmpty = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};

const toLocalDatetimeInput = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const toLabel = (value = '') =>
  String(value)
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

const actionText = (action) => {
  const raw = String(action || '').trim();
  if (!raw) return '-';
  const upper = raw.toUpperCase();
  if (upper.includes('LOGIN_SUCCESS')) return t('systemLogs.loginSuccess');
  if (upper.includes('LOGIN_FAILED')) return t('systemLogs.loginFailed');
  if (upper.includes('LOGOUT')) return t('systemLogs.logoutText');
  if (upper.includes('CREATE')) return `${t('systemLogs.create')} (${toLabel(raw)})`;
  if (upper.includes('UPDATE')) return `${t('systemLogs.update')} (${toLabel(raw)})`;
  if (upper.includes('DELETE')) return `${t('systemLogs.delete')} (${toLabel(raw)})`;
  if (upper.includes('APPROVE')) return `${t('systemLogs.approve')} (${toLabel(raw)})`;
  if (upper.includes('REJECT')) return `${t('systemLogs.reject')} (${toLabel(raw)})`;
  return toLabel(raw);
};

const moneyText = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const isTruthyPerm = (value) => value === true || value === 1 || value === '1';

const hasLogAccess = (u) => {
  if (!u) return false;
  if (isSuperAdminUser(u)) return true;
  const p = u.permissions || {};
  return Boolean(
    u.is_super_admin === true ||
      isTruthyPerm(u.all_access) ||
      isTruthyPerm(p.all_access) ||
      isTruthyPerm(p['system.all_access']) ||
      isTruthyPerm(p['audit.system_logs.view']) ||
      isTruthyPerm(p.p_system_logs),
  );
};

const methodTagClass = (method) => {
  const m = String(method || '').toUpperCase();
  if (m === 'DELETE') return 'syslog-tag-danger';
  if (m === 'POST') return 'syslog-tag-info';
  if (m === 'PUT' || m === 'PATCH') return 'syslog-tag-warn';
  return 'syslog-tag-neutral';
};

const errorStatusTagClass = (status) => {
  const s = String(status || 'open').toLowerCase();
  if (s === 'resolved') return 'syslog-tag-success';
  if (s === 'ignored') return 'syslog-tag-neutral';
  return 'syslog-tag-danger';
};

const formatFinancialChangeSummary = (r) => {
  const label = r.field_name
    ? toLabel(r.field_name)
    : r.reference_table
      ? toLabel(r.reference_table)
      : '';
  const prefix = label ? `${label} · ` : '';

  if (r.old_value !== null && r.old_value !== undefined || r.new_value !== null && r.new_value !== undefined) {
    return `${prefix}${r.old_value ?? '-'} → ${r.new_value ?? '-'}`;
  }
  if (r.amount_before !== null && r.amount_before !== undefined || r.amount_after !== null && r.amount_after !== undefined) {
    return `${prefix}${moneyText(r.amount_before)} → ${moneyText(r.amount_after)}`;
  }
  if (r.due_before !== null && r.due_before !== undefined || r.due_after !== null && r.due_after !== undefined) {
    return `${prefix}Due: ${moneyText(r.due_before)} → ${moneyText(r.due_after)}`;
  }
  let fc = r.field_changes;
  if (typeof fc === 'string') {
    try { fc = JSON.parse(fc); } catch { fc = null; }
  }
  if (fc && typeof fc === 'object' && !Array.isArray(fc)) {
    const keys = Object.keys(fc).slice(0, 3);
    if (keys.length > 0) {
      const parts = keys.map((k) => {
        const v = fc[k];
        if (v && typeof v === 'object' && ('old' in v || 'new' in v || 'before' in v || 'after' in v)) {
          const fromVal = v.old ?? v.before ?? '-';
          const toVal = v.new ?? v.after ?? '-';
          return `${toLabel(k)}: ${fromVal} → ${toVal}`;
        }
        return `${toLabel(k)}: ${typeof v === 'object' ? JSON.stringify(v) : String(v ?? '-')}`;
      });
      return `${prefix}${parts.join(' | ')}`;
    }
  }
  return label || '-';
};

const prettyJson = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsed = JSON.parse(trimmed);
        return prettyJson(parsed);
      } catch {
        return value;
      }
    }
    return value;
  }
  if (typeof value === 'object') {
    if (Array.isArray(value) && value.length === 0) return '[]';
    if (!Array.isArray(value) && Object.keys(value).length === 0) return null;
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

const INITIAL_FILTERS = {
  source: 'all',
  limit: 50,
  from: '',
  to: '',
  search: '',
  action_type: '',
  route_path: '',
  http_method: '',
  success: '',
  source_type: '',
  error_status: '',
  direction: '',
  user_id: '',
  actor_user_id: '',
  reseller_id: '',
  ip_address: '',
};

const SystemLogs = () => {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(() => currentUserFromStorage());
  useEffect(() => {
    const sync = () => setUser(currentUserFromStorage());
    window.addEventListener('auth-change', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('auth-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [debouncedText, setDebouncedText] = useState({
    search: '',
    action_type: '',
    route_path: '',
    user_id: '',
    actor_user_id: '',
    reseller_id: '',
    ip_address: '',
  });
  const [datePreset, setDatePreset] = useState('all');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [autoRefreshMs, setAutoRefreshMs] = useState(0);
  const [errorGrouped, setErrorGrouped] = useState(false);

  const [auditPage, setAuditPage] = useState(1);
  const [secPage, setSecPage] = useState(1);
  const [finPage, setFinPage] = useState(1);
  const [errPage, setErrPage] = useState(1);

  const [auditModalId, setAuditModalId] = useState(null);
  const [errorModalRow, setErrorModalRow] = useState(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolveSimilar, setResolveSimilar] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedText({
        search: filters.search,
        action_type: filters.action_type,
        route_path: filters.route_path,
        user_id: filters.user_id,
        actor_user_id: filters.actor_user_id,
        reseller_id: filters.reseller_id,
        ip_address: filters.ip_address,
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    filters.search,
    filters.action_type,
    filters.route_path,
    filters.user_id,
    filters.actor_user_id,
    filters.reseller_id,
    filters.ip_address,
  ]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setAuditModalId(null);
        setErrorModalRow(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const dateInvalid = useMemo(() => {
    if (filters.from) {
      const f = new Date(filters.from);
      if (Number.isNaN(f.getTime())) return true;
    }
    if (filters.to) {
      const tDate = new Date(filters.to);
      if (Number.isNaN(tDate.getTime())) return true;
    }
    if (!filters.from || !filters.to) return false;
    return new Date(filters.from) > new Date(filters.to);
  }, [filters.from, filters.to]);

  const accessOk = hasLogAccess(user);
  const isAnomaliesTab = filters.source === 'anomalies';
  const isLiveTab = filters.source === 'live';
  const isSpecialTab = isAnomaliesTab || isLiveTab;
  const logsQueryEnabled = accessOk && !dateInvalid && !isSpecialTab;

  const queryParams = useMemo(() => {
    const merged = {
      source: isSpecialTab ? 'all' : filters.source,
      limit: filters.limit,
      from: toIsoOrEmpty(filters.from),
      to: toIsoOrEmpty(filters.to),
      http_method: filters.http_method,
      success: filters.success,
      source_type: filters.source_type,
      error_status: filters.error_status,
      error_grouped: errorGrouped ? 'true' : '',
      direction: filters.direction,
      ...debouncedText,
      audit_page: auditPage,
      security_page: secPage,
      financial_page: finPage,
      errors_page: errPage,
    };
    const out = {};
    Object.entries(merged).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) out[k] = v;
    });
    return out;
  }, [
    isSpecialTab,
    filters.source,
    filters.limit,
    filters.from,
    filters.to,
    filters.http_method,
    filters.success,
    filters.source_type,
    filters.error_status,
    errorGrouped,
    filters.direction,
    debouncedText,
    auditPage,
    secPage,
    finPage,
    errPage,
  ]);

  const effectiveInterval = autoRefreshMs > 0 && !auditModalId && !errorModalRow ? autoRefreshMs : false;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['systemLogs', queryParams],
    queryFn: () => getSystemLogs(queryParams),
    enabled: logsQueryEnabled,
    placeholderData: keepPreviousData,
    refetchInterval: isSpecialTab ? false : effectiveInterval,
  });

  const {
    data: analyticsData,
    isLoading: analyticsLoading,
    isError: analyticsError,
    error: analyticsErr,
    isFetching: analyticsFetching,
    refetch: refetchAnalytics,
  } = useQuery({
    queryKey: ['systemLogsAnalytics'],
    queryFn: () => getSystemAnalytics(24),
    enabled: accessOk && isAnomaliesTab,
    refetchInterval: isAnomaliesTab ? effectiveInterval : false,
  });

  const hourlyMax = useMemo(() => {
    const arr = analyticsData?.hourly_series || [];
    return Math.max(1, ...arr.map((b) => Number(b.audit_total || 0) + Number(b.errors || 0)));
  }, [analyticsData]);

  const {
    data: auditDetail,
    isLoading: auditDetailLoading,
    isError: auditDetailError,
  } = useQuery({
    queryKey: ['systemLogAuditDetail', auditModalId],
    queryFn: () => getAuditLogDetail(auditModalId),
    enabled: Boolean(auditModalId),
  });

  const errorStatusMutation = useMutation({
    mutationFn: ({ id, payload }) => updateErrorStatus(id, payload),
    onSuccess: (res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['systemLogs'] });
      if (vars.payload.status === 'open') setResolutionNote('');
      setErrorModalRow((prev) =>
        prev && prev.id === vars.id
          ? {
              ...prev,
              status: res?.status || vars.payload.status,
              resolution_note: res?.resolution_note ?? (vars.payload.status === 'open' ? null : vars.payload.resolution_note),
              resolved_by_name: res?.resolved_by_name ?? prev.resolved_by_name,
            }
          : prev,
      );
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || err?.message || t('systemLogs.loadError'));
    },
  });

  if (!accessOk) {
    return (
      <div className="syslog-page">
        <div className="syslog-container">
          <div className="syslog-alert syslog-alert-danger">{t('systemLogs.accessDenied')}</div>
        </div>
      </div>
    );
  }

  const resetPages = () => {
    setAuditPage(1);
    setSecPage(1);
    setFinPage(1);
    setErrPage(1);
  };

  const onFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    if (key === 'from' || key === 'to') setDatePreset('custom');
    if (key !== 'source') resetPages();
  };

  const traceByUser = (userId) => {
    if (!userId) return;
    setFilters((prev) => ({
      ...prev,
      source: prev.source === 'anomalies' || prev.source === 'live' ? 'all' : prev.source,
      user_id: String(userId),
    }));
    setShowAdvanced(true);
    resetPages();
    setAuditModalId(null);
  };

  const traceByIp = (ip) => {
    if (!ip || ip === 'unknown') return;
    setFilters((prev) => ({
      ...prev,
      source: prev.source === 'anomalies' || prev.source === 'live' ? 'security' : prev.source,
      ip_address: String(ip),
    }));
    setShowAdvanced(true);
    resetPages();
    setAuditModalId(null);
  };

  const traceByRoute = (routePath) => {
    if (!routePath) return;
    setFilters((prev) => ({
      ...prev,
      source: 'audit',
      route_path: String(routePath),
    }));
    setShowAdvanced(true);
    resetPages();
  };

  const applyPreset = (preset) => {
    setDatePreset(preset);
    resetPages();
    const now = new Date();
    if (preset === 'all') {
      setFilters((prev) => ({ ...prev, from: '', to: '' }));
      return;
    }
    let start = new Date(now);
    if (preset === 'today') {
      start.setHours(0, 0, 0, 0);
    } else if (preset === '24h') {
      start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    } else if (preset === '7d') {
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (preset === '30d') {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }
    setFilters((prev) => ({
      ...prev,
      from: toLocalDatetimeInput(start),
      to: toLocalDatetimeInput(now),
    }));
  };

  const clearAllFilters = () => {
    setFilters((prev) => ({ ...INITIAL_FILTERS, source: prev.source === 'anomalies' || prev.source === 'live' ? 'all' : prev.source }));
    setDatePreset('all');
    resetPages();
  };

  const activeFilterCount = Object.entries(filters).filter(
    ([k, v]) => k !== 'source' && k !== 'limit' && String(v || '').trim() !== '',
  ).length;

  const auditRows = data?.audit?.rows || [];
  const secRows = data?.security?.rows || [];
  const finRows = data?.financial?.rows || [];
  const errRows = data?.errors?.rows || [];

  const auditSummary = data?.audit?.summary || { total: 0, success_count: 0, failed_count: 0, avg_duration_ms: 0 };
  const secSummary = data?.security?.summary || { total: 0, failed_logins: 0, breakglass_count: 0, denied_401_403: 0, permission_changes: 0 };
  const finSummary = data?.financial?.summary || { total: 0, increase_count: 0, decrease_count: 0, net_delta: 0 };
  const errSummary = data?.errors?.summary || { total: 0, open_count: 0, request_count: 0, uncaught_count: 0, rejection_count: 0, velocity_count: 0, frontend_count: 0 };

  const copyText = async (key, text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS context
    }
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const exportSource = filters.source === 'anomalies' || filters.source === 'live' ? 'all' : filters.source;
      const fullPayload = await exportSystemLogsData({ ...queryParams, source: exportSource, max_rows: 5000 });
      await exportSystemLogsExcel(fullPayload, {
        source: exportSource,
        from: filters.from,
        to: filters.to,
        search: filters.search,
      });
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || t('systemLogs.loadError'));
    } finally {
      setExporting(false);
    }
  };

  const renderPager = (currentPage, totalPages, totalRows, onChangePage) => {
    const limitNum = Number(filters.limit) || 50;
    const startIdx = totalRows === 0 ? 0 : (currentPage - 1) * limitNum + 1;
    const endIdx = Math.min(currentPage * limitNum, totalRows);
    return (
      <div className="syslog-section-footer">
        <span className="syslog-tabular">
          {t('systemLogs.showing')} {startIdx}–{endIdx} {t('systemLogs.of')} {totalRows}
        </span>
        <div className="syslog-pager">
          <button
            type="button"
            className="syslog-btn syslog-btn-xs"
            onClick={() => onChangePage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1 || isFetching}
          >
            {t('systemLogs.prev')}
          </button>
          <span className="syslog-tabular">
            {t('systemLogs.page')} {currentPage}
            {totalPages > 0 ? ` / ${totalPages}` : ''}
          </span>
          <button
            type="button"
            className="syslog-btn syslog-btn-xs"
            onClick={() => onChangePage((p) => (totalPages ? Math.min(totalPages, p + 1) : p + 1))}
            disabled={isFetching || totalPages === 0 || currentPage >= totalPages}
          >
            {t('systemLogs.next')}
          </button>
        </div>
      </div>
    );
  };

  const renderSkeletonRows = (cols) =>
    Array.from({ length: 5 }).map((_, i) => (
      <tr key={`sk-${i}`}>
        {Array.from({ length: cols }).map((__, j) => (
          <td key={`sk-${i}-${j}`}>
            <div className="syslog-skeleton-line" style={{ width: j === 0 ? '70%' : '88%' }} />
          </td>
        ))}
      </tr>
    ));

  const renderAuditTableRows = (rows, emptyKey) => {
    if (isLoading) return renderSkeletonRows(6);
    if (rows.length === 0) {
      return (
        <tr>
          <td colSpan="6">
            <div className="syslog-empty">
              <p>{t(emptyKey)}</p>
              {activeFilterCount > 0 && (
                <button type="button" className="syslog-btn syslog-btn-xs" onClick={clearAllFilters}>
                  {t('systemLogs.clearFilters')}
                </button>
              )}
            </div>
          </td>
        </tr>
      );
    }
    return rows.map((r) => (
      <tr
        key={`row-${r.id}`}
        className="syslog-row-clickable"
        onClick={() => setAuditModalId(r.id)}
      >
        <td className="syslog-tabular" style={{ whiteSpace: 'nowrap' }}>
          <div>{fmtDate(r.created_at)}</div>
          <div className="syslog-sub syslog-mono">#{r.id}</div>
        </td>
        <td>
          <div className="syslog-primary-cell">{r.user_name || '-'}</div>
          <div className="syslog-sub syslog-tabular">
            {r.user_id ? (
              <button
                type="button"
                className="syslog-trace-link"
                onClick={(e) => {
                  e.stopPropagation();
                  traceByUser(r.user_id);
                }}
              >
                {t('systemLogs.id')}: {r.user_id}
              </button>
            ) : (
              <span>{t('systemLogs.id')}: -</span>
            )}{' '}
            · {r.role_name || '-'}
          </div>
        </td>
        <td>
          <div className="syslog-primary-cell">{actionText(r.action_type)}</div>
          <div className="syslog-sub syslog-mono">
            {r.ip_address ? (
              <button
                type="button"
                className="syslog-trace-link syslog-mono"
                onClick={(e) => {
                  e.stopPropagation();
                  traceByIp(r.ip_address);
                }}
              >
                {r.ip_address}
              </button>
            ) : (
              '-'
            )}
          </div>
        </td>
        <td>
          <div className="syslog-route-line">
            <span className={`syslog-tag ${methodTagClass(r.http_method)}`}>
              {r.http_method || '-'}
            </span>
            <span className="syslog-route-path">{r.route_path || '-'}</span>
          </div>
          <div className="syslog-sub syslog-tabular">
            {t('systemLogs.http')} {r.response_status || '-'} · {r.duration_ms ?? '-'} ms
          </div>
        </td>
        <td>
          <span className={`syslog-tag ${r.success ? 'syslog-tag-success' : 'syslog-tag-danger'}`}>
            {r.success ? t('systemLogs.success') : t('systemLogs.failed')}
          </span>
          {r.error_message ? (
            <div className="syslog-error-inline">{String(r.error_message).slice(0, 120)}</div>
          ) : null}
        </td>
        <td onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="syslog-btn syslog-btn-xs"
            onClick={() => setAuditModalId(r.id)}
          >
            {t('systemLogs.inspect')}
          </button>
        </td>
      </tr>
    ));
  };

  return (
    <div className="syslog-page">
      <div className="syslog-container">
        {/* Header */}
        <header className="syslog-header">
          <div className="syslog-header-left">
            <div className="syslog-header-icon" aria-hidden="true">
              <i className="fas fa-shield-alt" />
            </div>
            <div>
              <h1 className="syslog-title">{t('systemLogs.title')}</h1>
              <p className="syslog-subtitle">{t('systemLogs.subtitle')}</p>
            </div>
          </div>

          <div className="syslog-header-actions">
            <select
              aria-label={t('systemLogs.autoRefresh')}
              className="syslog-live-select syslog-tabular"
              value={autoRefreshMs}
              onChange={(e) => setAutoRefreshMs(Number(e.target.value))}
            >
              <option value={0}>{t('systemLogs.autoRefresh')}: {t('systemLogs.liveOff')}</option>
              <option value={10000}>{t('systemLogs.autoRefresh')}: 10s</option>
              <option value={30000}>{t('systemLogs.autoRefresh')}: 30s</option>
            </select>
            <button
              type="button"
              className="syslog-btn syslog-btn-excel"
              onClick={handleExport}
              disabled={exporting || isLoading}
            >
              <i className="fas fa-file-excel" aria-hidden="true" />
              {exporting ? t('systemLogs.exporting') : t('systemLogs.exportExcel')}
            </button>
            <button
              type="button"
              className="syslog-btn syslog-btn-primary"
              onClick={() => {
                if (isLiveTab) queryClient.invalidateQueries({ queryKey: ['systemLogsActiveSessions'] });
                else if (isAnomaliesTab) refetchAnalytics();
                else refetch();
              }}
              disabled={isFetching || analyticsFetching || dateInvalid}
            >
              <i className={`fas fa-sync-alt ${isFetching || analyticsFetching ? 'fa-spin' : ''}`} aria-hidden="true" />
              {isFetching || analyticsFetching ? t('systemLogs.refreshing') : t('systemLogs.refresh')}
            </button>
          </div>
        </header>

        {/* KPI Metric Strip */}
        <div className="syslog-kpi-grid">
          <button
            type="button"
            className={`syslog-kpi-card ${filters.source === 'audit' ? 'is-active' : ''}`}
            onClick={() => onFilter('source', filters.source === 'audit' ? 'all' : 'audit')}
          >
            <span className="syslog-kpi-label">{t('systemLogs.auditLogs')}</span>
            <span className="syslog-kpi-value syslog-tabular">{auditSummary.total}</span>
            <span className="syslog-kpi-meta syslog-tabular">
              <span className="syslog-meta-good">{t('systemLogs.success')}: {auditSummary.success_count}</span>
              <span>·</span>
              <span className="syslog-meta-bad">{t('systemLogs.failed')}: {auditSummary.failed_count}</span>
              <span>·</span>
              <span>{auditSummary.avg_duration_ms} ms</span>
            </span>
          </button>

          <button
            type="button"
            className={`syslog-kpi-card ${filters.source === 'security' ? 'is-active' : ''}`}
            onClick={() => onFilter('source', filters.source === 'security' ? 'all' : 'security')}
          >
            <span className="syslog-kpi-label">{t('systemLogs.security')}</span>
            <span className="syslog-kpi-value syslog-tabular">{secSummary.total}</span>
            <span className="syslog-kpi-meta syslog-tabular">
              <span className={secSummary.failed_logins > 0 ? 'syslog-meta-bad' : ''}>
                {t('systemLogs.failedLogins')}: {secSummary.failed_logins}
              </span>
              <span>·</span>
              <span>{t('systemLogs.breakglassLogins')}: {secSummary.breakglass_count}</span>
            </span>
          </button>

          <button
            type="button"
            className={`syslog-kpi-card ${filters.source === 'financial' ? 'is-active' : ''}`}
            onClick={() => onFilter('source', filters.source === 'financial' ? 'all' : 'financial')}
          >
            <span className="syslog-kpi-label">{t('systemLogs.financialLogs')}</span>
            <span className="syslog-kpi-value syslog-tabular">{finSummary.total}</span>
            <span className="syslog-kpi-meta syslog-tabular">
              <span>{t('systemLogs.netDelta')}: {moneyText(finSummary.net_delta)}</span>
            </span>
          </button>

          <button
            type="button"
            className={`syslog-kpi-card ${filters.source === 'errors' ? 'is-active' : ''}`}
            onClick={() => onFilter('source', filters.source === 'errors' ? 'all' : 'errors')}
          >
            <span className="syslog-kpi-label">{t('systemLogs.errors')}</span>
            <span className="syslog-kpi-value syslog-tabular">{errSummary.total}</span>
            <span className="syslog-kpi-meta syslog-tabular">
              <span className={errSummary.open_count > 0 ? 'syslog-meta-bad' : 'syslog-meta-good'}>
                {t('systemLogs.statusOpen')}: {errSummary.open_count}
              </span>
              <span>·</span>
              <span>velocity: {errSummary.velocity_count}</span>
              <span>·</span>
              <span>client: {errSummary.frontend_count}</span>
            </span>
          </button>
        </div>

        {/* Toolbar & Filters */}
        <section className="syslog-toolbar">
          <div className="syslog-toolbar-top">
            <div className="syslog-segmented" role="tablist" aria-label={t('systemLogs.source')}>
              {[
                { key: 'all', label: t('systemLogs.all'), count: auditSummary.total + finSummary.total + errSummary.total },
                { key: 'audit', label: t('systemLogs.audit'), count: auditSummary.total },
                { key: 'security', label: t('systemLogs.security'), count: secSummary.total },
                { key: 'financial', label: t('systemLogs.financial'), count: finSummary.total },
                { key: 'errors', label: t('systemLogs.errors'), count: errSummary.total },
                { key: 'anomalies', label: t('systemLogs.anomalies'), count: null },
                { key: 'live', label: 'Live Online', count: null },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filters.source === tab.key}
                  className={`syslog-seg-btn ${filters.source === tab.key ? 'is-active' : ''}`}
                  onClick={() => onFilter('source', tab.key)}
                >
                  <span>{tab.label}</span>
                  {tab.count !== null ? <span className="syslog-seg-count">({tab.count})</span> : null}
                </button>
              ))}
            </div>

            {!isSpecialTab && (
              <div className="syslog-segmented" aria-label="Date presets">
                {[
                  { key: 'today', label: t('systemLogs.presetToday') },
                  { key: '24h', label: t('systemLogs.preset24h') },
                  { key: '7d', label: t('systemLogs.preset7d') },
                  { key: '30d', label: t('systemLogs.preset30d') },
                  { key: 'all', label: t('systemLogs.presetAll') },
                ].map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    className={`syslog-seg-btn ${datePreset === preset.key ? 'is-active' : ''}`}
                    onClick={() => applyPreset(preset.key)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isSpecialTab && (
            <>
              <div className="syslog-filter-row">
                <div className="syslog-field">
                  <label className="syslog-label" htmlFor="syslog-search">{t('systemLogs.search')}</label>
                  <input
                    id="syslog-search"
                    className="syslog-input"
                    value={filters.search}
                    onChange={(e) => onFilter('search', e.target.value)}
                    placeholder={t('systemLogs.searchPlaceholder')}
                  />
                </div>

                <div className="syslog-field">
                  <label className="syslog-label" htmlFor="syslog-method">{t('systemLogs.httpMethod')}</label>
                  <select
                    id="syslog-method"
                    className="syslog-select"
                    value={filters.http_method}
                    onChange={(e) => onFilter('http_method', e.target.value)}
                  >
                    <option value="">{t('systemLogs.all')}</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                    <option value="GET">GET</option>
                  </select>
                </div>

                <div className="syslog-field">
                  <label className="syslog-label" htmlFor="syslog-status">{t('systemLogs.statusFilter')}</label>
                  <select
                    id="syslog-status"
                    className="syslog-select"
                    value={filters.success}
                    onChange={(e) => onFilter('success', e.target.value)}
                  >
                    <option value="">{t('systemLogs.all')}</option>
                    <option value="true">{t('systemLogs.success')}</option>
                    <option value="false">{t('systemLogs.failed')}</option>
                  </select>
                </div>

                <div className="syslog-field">
                  <label className="syslog-label" htmlFor="syslog-err-source">{t('systemLogs.errorSourceFilter')}</label>
                  <select
                    id="syslog-err-source"
                    className="syslog-select"
                    value={filters.source_type}
                    onChange={(e) => onFilter('source_type', e.target.value)}
                  >
                    <option value="">{t('systemLogs.all')}</option>
                    <option value="request">request</option>
                    <option value="uncaughtException">uncaughtException</option>
                    <option value="unhandledRejection">unhandledRejection</option>
                    <option value="velocity-alert">velocity-alert</option>
                    <option value="frontend">frontend</option>
                  </select>
                </div>

                <div className="syslog-field">
                  <label className="syslog-label" htmlFor="syslog-limit">{t('systemLogs.limit')}</label>
                  <select
                    id="syslog-limit"
                    className="syslog-select syslog-tabular"
                    value={filters.limit}
                    onChange={(e) => onFilter('limit', Number(e.target.value))}
                  >
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={200}>200</option>
                  </select>
                </div>

                <div className="syslog-filter-actions">
                  <button
                    type="button"
                    className="syslog-btn"
                    onClick={() => setShowAdvanced((s) => !s)}
                    aria-expanded={showAdvanced}
                  >
                    <i className="fas fa-sliders-h" aria-hidden="true" />
                    {t('systemLogs.advancedFilters')}
                  </button>
                  {activeFilterCount > 0 && (
                    <button type="button" className="syslog-btn" onClick={clearAllFilters}>
                      <i className="fas fa-times" aria-hidden="true" />
                      {t('systemLogs.clearFilters')} ({activeFilterCount})
                    </button>
                  )}
                </div>
              </div>

              {showAdvanced && (
                <div className="syslog-advanced-grid">
                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-from">{t('systemLogs.from')}</label>
                    <input
                      id="syslog-from"
                      className="syslog-input syslog-tabular"
                      type="datetime-local"
                      value={filters.from}
                      onChange={(e) => onFilter('from', e.target.value)}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-to">{t('systemLogs.to')}</label>
                    <input
                      id="syslog-to"
                      className="syslog-input syslog-tabular"
                      type="datetime-local"
                      value={filters.to}
                      onChange={(e) => onFilter('to', e.target.value)}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-action">{t('systemLogs.action')}</label>
                    <input
                      id="syslog-action"
                      className="syslog-input"
                      value={filters.action_type}
                      onChange={(e) => onFilter('action_type', e.target.value)}
                      placeholder={t('systemLogs.actionPlaceholder')}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-route">{t('systemLogs.routePath')}</label>
                    <input
                      id="syslog-route"
                      className="syslog-input syslog-mono"
                      value={filters.route_path}
                      onChange={(e) => onFilter('route_path', e.target.value)}
                      placeholder={t('systemLogs.routePlaceholder')}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-user">{t('systemLogs.userId')}</label>
                    <input
                      id="syslog-user"
                      className="syslog-input"
                      value={filters.user_id}
                      onChange={(e) => onFilter('user_id', e.target.value)}
                      placeholder={t('systemLogs.auditUserPlaceholder')}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-actor">{t('systemLogs.actorUserId')}</label>
                    <input
                      id="syslog-actor"
                      className="syslog-input"
                      value={filters.actor_user_id}
                      onChange={(e) => onFilter('actor_user_id', e.target.value)}
                      placeholder={t('systemLogs.actorPlaceholder')}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-reseller">{t('systemLogs.resellerId')}</label>
                    <input
                      id="syslog-reseller"
                      className="syslog-input"
                      value={filters.reseller_id}
                      onChange={(e) => onFilter('reseller_id', e.target.value)}
                      placeholder={t('systemLogs.resellerPlaceholder')}
                    />
                  </div>

                  <div className="syslog-field">
                    <label className="syslog-label" htmlFor="syslog-ip">{t('systemLogs.ipAddress')}</label>
                    <input
                      id="syslog-ip"
                      className="syslog-input syslog-mono"
                      value={filters.ip_address}
                      onChange={(e) => onFilter('ip_address', e.target.value)}
                      placeholder="192.168..."
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {dateInvalid && (
          <div className="syslog-alert syslog-alert-warn" role="alert">
            <span>{t('systemLogs.invalidDateRange')}</span>
            <button type="button" className="syslog-btn syslog-btn-xs" onClick={() => applyPreset('all')}>
              {t('systemLogs.clearFilters')}
            </button>
          </div>
        )}

        {isError && !isSpecialTab && (
          <div className="syslog-alert syslog-alert-danger" role="alert">
            <span>
              {t('systemLogs.loadError')} {error?.response?.data?.message || error?.message || ''}
            </span>
            <button type="button" className="syslog-btn syslog-btn-xs" onClick={() => refetch()}>
              {t('systemLogs.retry')}
            </button>
          </div>
        )}

        {analyticsError && isAnomaliesTab && (
          <div className="syslog-alert syslog-alert-danger" role="alert">
            <span>
              {t('systemLogs.loadError')} {analyticsErr?.response?.data?.message || analyticsErr?.message || ''}
            </span>
            <button type="button" className="syslog-btn syslog-btn-xs" onClick={() => refetchAnalytics()}>
              {t('systemLogs.retry')}
            </button>
          </div>
        )}

        {/* Live Online / Active Sessions Panel */}
        {isLiveTab && (
          <LiveSessionsPanel
            currentUserId={user?.id}
            autoRefreshMs={autoRefreshMs > 0 ? autoRefreshMs : 30000}
            onTraceUser={traceByUser}
            onTraceIp={traceByIp}
          />
        )}

        {/* Anomalies & Health Dashboard */}
        {isAnomaliesTab && (
          <>
            <section className="syslog-section">
              <div className="syslog-section-header">
                <div className="syslog-section-title-group">
                  <h2 className="syslog-section-title">{t('systemLogs.hourlyTraffic')}</h2>
                  <span className="syslog-section-meta">
                    <span className={`syslog-tag ${analyticsData?.webhook_configured ? 'syslog-tag-success' : 'syslog-tag-neutral'}`}>
                      {analyticsData?.webhook_configured ? t('systemLogs.webhookActive') : t('systemLogs.webhookUnconfigured')}
                    </span>
                  </span>
                </div>
              </div>
              {analyticsLoading ? (
                <div className="syslog-empty"><p>{t('systemLogs.loading')}</p></div>
              ) : (analyticsData?.hourly_series || []).length === 0 ? (
                <div className="syslog-empty"><p>{t('systemLogs.noneAudit')}</p></div>
              ) : (
                <>
                  <div className="syslog-chart-bars" role="img" aria-label={t('systemLogs.hourlyTraffic')}>
                    {(analyticsData?.hourly_series || []).map((b) => {
                      const totalH = Math.max(4, Math.round(((Number(b.audit_total || 0) + Number(b.errors || 0)) / hourlyMax) * 100));
                      const failH = Math.round(((Number(b.audit_failed || 0) + Number(b.errors || 0)) / Math.max(1, Number(b.audit_total || 0) + Number(b.errors || 0))) * 100);
                      return (
                        <div
                          key={b.hour}
                          className="syslog-chart-col"
                          title={`${b.hour} — Total: ${b.audit_total}, Failed: ${b.audit_failed}, Errors: ${b.errors}`}
                        >
                          <div className="syslog-chart-bar-total" style={{ height: `${totalH}%` }}>
                            {failH > 0 && <div className="syslog-chart-bar-fail" style={{ height: `${failH}%` }} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="syslog-chart-legend syslog-tabular">
                    <span>{(analyticsData?.hourly_series || [])[0]?.hour || ''}</span>
                    <span>
                      {(analyticsData?.hourly_series || []).slice(-1)[0]?.hour || ''}
                    </span>
                  </div>
                </>
              )}
            </section>

            <div className="syslog-analytics-grid">
              <section className="syslog-section">
                <div className="syslog-section-header">
                  <h2 className="syslog-section-title">{t('systemLogs.topFailedRoutes')}</h2>
                </div>
                <div className="syslog-table-wrap">
                  <table className="syslog-table">
                    <thead>
                      <tr>
                        <th>{t('systemLogs.routePath')}</th>
                        <th style={{ textAlign: 'right' }}>{t('systemLogs.failed')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(analyticsData?.top_failed_routes || []).length === 0 ? (
                        <tr><td colSpan="2"><div className="syslog-empty"><p>{t('systemLogs.noneErrors')}</p></div></td></tr>
                      ) : (
                        analyticsData.top_failed_routes.map((row, idx) => (
                          <tr key={`fr-${idx}`} className="syslog-row-clickable" onClick={() => traceByRoute(row.route_path)}>
                            <td>
                              <span className={`syslog-tag ${methodTagClass(row.http_method)}`}>{row.http_method}</span>{' '}
                              <span className="syslog-route-path">{row.route_path}</span>
                              <div className="syslog-sub syslog-tabular">5xx: {row.server_error_count} · {row.avg_ms} ms</div>
                            </td>
                            <td style={{ textAlign: 'right' }} className="syslog-tabular syslog-meta-bad">
                              {row.fail_count}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="syslog-section">
                <div className="syslog-section-header">
                  <h2 className="syslog-section-title">{t('systemLogs.topSlowRoutes')}</h2>
                </div>
                <div className="syslog-table-wrap">
                  <table className="syslog-table">
                    <thead>
                      <tr>
                        <th>{t('systemLogs.routePath')}</th>
                        <th style={{ textAlign: 'right' }}>{t('systemLogs.avgLatency')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(analyticsData?.top_slow_routes || []).length === 0 ? (
                        <tr><td colSpan="2"><div className="syslog-empty"><p>{t('systemLogs.noneAudit')}</p></div></td></tr>
                      ) : (
                        analyticsData.top_slow_routes.map((row, idx) => (
                          <tr key={`sr-${idx}`} className="syslog-row-clickable" onClick={() => traceByRoute(row.route_path)}>
                            <td>
                              <span className={`syslog-tag ${methodTagClass(row.http_method)}`}>{row.http_method}</span>{' '}
                              <span className="syslog-route-path">{row.route_path}</span>
                              <div className="syslog-sub syslog-tabular">hits: {row.hits} · max: {row.max_ms} ms</div>
                            </td>
                            <td style={{ textAlign: 'right' }} className="syslog-tabular">
                              {row.avg_ms} ms
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="syslog-section">
                <div className="syslog-section-header">
                  <h2 className="syslog-section-title">{t('systemLogs.topSuspiciousIps')}</h2>
                </div>
                <div className="syslog-table-wrap">
                  <table className="syslog-table">
                    <thead>
                      <tr>
                        <th>{t('systemLogs.ipAddress')}</th>
                        <th style={{ textAlign: 'right' }}>{t('systemLogs.failed')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(analyticsData?.top_suspicious_ips || []).length === 0 ? (
                        <tr><td colSpan="2"><div className="syslog-empty"><p>{t('systemLogs.noneSecurity')}</p></div></td></tr>
                      ) : (
                        analyticsData.top_suspicious_ips.map((row, idx) => (
                          <tr key={`ip-${idx}`} className="syslog-row-clickable" onClick={() => traceByIp(row.ip_address)}>
                            <td>
                              <div className="syslog-mono syslog-primary-cell">{row.ip_address}</div>
                              <div className="syslog-sub syslog-tabular">
                                users: {row.distinct_users} · {fmtDate(row.last_seen)}
                              </div>
                            </td>
                            <td style={{ textAlign: 'right' }} className="syslog-tabular syslog-meta-bad">
                              {row.fail_count}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </>
        )}

        {/* Security & Auth Section */}
        {(filters.source === 'all' || filters.source === 'security') && (
          <section className="syslog-section">
            <div className="syslog-section-header">
              <div className="syslog-section-title-group">
                <h2 className="syslog-section-title">{t('systemLogs.securityLogs')}</h2>
                <span className="syslog-section-meta syslog-tabular">
                  <span>{t('systemLogs.total')}: {secSummary.total}</span>
                  <span>·</span>
                  <span className="syslog-meta-bad">{t('systemLogs.failedLogins')}: {secSummary.failed_logins}</span>
                  <span>·</span>
                  <span>{t('systemLogs.deniedRequests')}: {secSummary.denied_401_403}</span>
                  <span>·</span>
                  <span>{t('systemLogs.permissionChanges')}: {secSummary.permission_changes}</span>
                </span>
              </div>
            </div>

            <div className="syslog-table-wrap">
              <table className="syslog-table">
                <thead>
                  <tr>
                    <th>{t('systemLogs.time')}</th>
                    <th>{t('systemLogs.user')}</th>
                    <th>{t('systemLogs.happened')}</th>
                    <th>{t('systemLogs.request')}</th>
                    <th>{t('systemLogs.result')}</th>
                    <th>{t('systemLogs.details')}</th>
                  </tr>
                </thead>
                <tbody>{renderAuditTableRows(secRows, 'systemLogs.noneSecurity')}</tbody>
              </table>
            </div>

            {!isLoading &&
              renderPager(secPage, data?.security?.totalPages || 0, data?.security?.total || 0, setSecPage)}
          </section>
        )}

        {/* Audit Logs Table */}
        {(filters.source === 'all' || filters.source === 'audit') && (
          <section className="syslog-section">
            <div className="syslog-section-header">
              <div className="syslog-section-title-group">
                <h2 className="syslog-section-title">{t('systemLogs.auditLogs')}</h2>
                <span className="syslog-section-meta syslog-tabular">
                  <span>{t('systemLogs.total')}: {auditSummary.total}</span>
                  <span>·</span>
                  <span className="syslog-meta-good">{t('systemLogs.success')}: {auditSummary.success_count}</span>
                  <span>·</span>
                  <span className="syslog-meta-bad">{t('systemLogs.failed')}: {auditSummary.failed_count}</span>
                </span>
              </div>
            </div>

            <div className="syslog-table-wrap">
              <table className="syslog-table">
                <thead>
                  <tr>
                    <th>{t('systemLogs.time')}</th>
                    <th>{t('systemLogs.user')}</th>
                    <th>{t('systemLogs.happened')}</th>
                    <th>{t('systemLogs.request')}</th>
                    <th>{t('systemLogs.result')}</th>
                    <th>{t('systemLogs.details')}</th>
                  </tr>
                </thead>
                <tbody>{renderAuditTableRows(auditRows, 'systemLogs.noneAudit')}</tbody>
              </table>
            </div>

            {!isLoading &&
              renderPager(auditPage, data?.audit?.totalPages || 0, data?.audit?.total || 0, setAuditPage)}
          </section>
        )}

        {/* Financial Logs Table */}
        {(filters.source === 'all' || filters.source === 'financial') && (
          <section className="syslog-section">
            <div className="syslog-section-header">
              <div className="syslog-section-title-group">
                <h2 className="syslog-section-title">{t('systemLogs.financialLogs')}</h2>
                <span className="syslog-section-meta syslog-tabular">
                  <span>{t('systemLogs.total')}: {finSummary.total}</span>
                  <span>·</span>
                  <span className="syslog-meta-good">{t('systemLogs.increase')}: {finSummary.increase_count}</span>
                  <span>·</span>
                  <span className="syslog-meta-bad">{t('systemLogs.decrease')}: {finSummary.decrease_count}</span>
                </span>
              </div>
            </div>

            <div className="syslog-table-wrap">
              <table className="syslog-table">
                <thead>
                  <tr>
                    <th>{t('systemLogs.time')}</th>
                    <th>{t('systemLogs.reseller')}</th>
                    <th>{t('systemLogs.actor')}</th>
                    <th>{t('systemLogs.changed')}</th>
                    <th>{t('systemLogs.note')}</th>
                    <th style={{ textAlign: 'right' }}>{t('systemLogs.amountEffect')}</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    renderSkeletonRows(6)
                  ) : finRows.length === 0 ? (
                    <tr>
                      <td colSpan="6">
                        <div className="syslog-empty">
                          <p>{t('systemLogs.noneFinancial')}</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    finRows.map((r) => {
                      const rawDelta = r.amount_delta !== null && r.amount_delta !== undefined && r.amount_delta !== ''
                        ? r.amount_delta
                        : r.due_delta;
                      const hasDelta = rawDelta !== null && rawDelta !== undefined && rawDelta !== '';
                      const delta = hasDelta ? Number(rawDelta) : NaN;
                      const isNeg = Number.isFinite(delta) && delta < 0;
                      const isPos = Number.isFinite(delta) && delta > 0;
                      return (
                        <tr key={`f-${r.id}`}>
                          <td className="syslog-tabular" style={{ whiteSpace: 'nowrap' }}>
                            <div>{fmtDate(r.created_at)}</div>
                            <div className="syslog-sub syslog-mono">#{r.id ?? '-'}</div>
                          </td>
                          <td>
                            <div className="syslog-primary-cell">{r.reseller_name || '-'}</div>
                            <div className="syslog-sub syslog-tabular">
                              {t('systemLogs.id')}: {r.reseller_id || '-'}
                            </div>
                          </td>
                          <td>
                            <div className="syslog-primary-cell">{r.actor_user_name || '-'}</div>
                            <div className="syslog-sub syslog-tabular">
                              {t('systemLogs.id')}: {r.actor_user_id || '-'}
                              {r.actor_role ? ` · ${r.actor_role}` : ''}
                            </div>
                          </td>
                          <td>
                            <div className="syslog-primary-cell">{actionText(r.action_type)}</div>
                            <div className="syslog-sub syslog-mono">{formatFinancialChangeSummary(r)}</div>
                          </td>
                          <td>
                            <div className="syslog-sub" style={{ color: 'var(--text)', marginTop: 0 }}>
                              {r.note || '-'}
                            </div>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {isNeg ? (
                              <span className="syslog-tag syslog-tag-danger">{t('systemLogs.decrease')}</span>
                            ) : isPos ? (
                              <span className="syslog-tag syslog-tag-success">{t('systemLogs.increase')}</span>
                            ) : (
                              <span className="syslog-tag syslog-tag-neutral">-</span>
                            )}
                            <div className="syslog-sub syslog-mono syslog-tabular">{hasDelta ? moneyText(rawDelta) : '-'}</div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {!isLoading &&
              renderPager(finPage, data?.financial?.totalPages || 0, data?.financial?.total || 0, setFinPage)}
          </section>
        )}

        {/* Application Errors Table */}
        {(filters.source === 'all' || filters.source === 'errors') && (
          <section className="syslog-section">
            <div className="syslog-section-header">
              <div className="syslog-section-title-group">
                <h2 className="syslog-section-title">{t('systemLogs.errors')}</h2>
                <span className="syslog-section-meta syslog-tabular">
                  <span>{t('systemLogs.total')}: {errSummary.total}</span>
                  <span>·</span>
                  <span className={errSummary.open_count > 0 ? 'syslog-meta-bad' : 'syslog-meta-good'}>
                    {t('systemLogs.statusOpen')}: {errSummary.open_count}
                  </span>
                  <span>·</span>
                  <span>request: {errSummary.request_count}</span>
                  <span>·</span>
                  <span>velocity: {errSummary.velocity_count}</span>
                  <span>·</span>
                  <span>client: {errSummary.frontend_count}</span>
                </span>
              </div>

              <div className="syslog-filter-actions">
                <label className="syslog-inline-check">
                  <input
                    type="checkbox"
                    checked={errorGrouped}
                    onChange={(e) => {
                      setErrorGrouped(e.target.checked);
                      setErrPage(1);
                    }}
                  />
                  <span>{t('systemLogs.errorGrouped')}</span>
                </label>

                <select
                  aria-label={t('systemLogs.errorStatus')}
                  className="syslog-live-select"
                  value={filters.error_status}
                  onChange={(e) => onFilter('error_status', e.target.value)}
                >
                  <option value="">{t('systemLogs.errorStatus')}: {t('systemLogs.all')}</option>
                  <option value="open">{t('systemLogs.statusOpen')}</option>
                  <option value="resolved">{t('systemLogs.statusResolved')}</option>
                  <option value="ignored">{t('systemLogs.statusIgnored')}</option>
                </select>
              </div>
            </div>

            <div className="syslog-table-wrap">
              <table className="syslog-table">
                <thead>
                  <tr>
                    <th>{t('systemLogs.time')}</th>
                    <th>{t('systemLogs.errorSource')}</th>
                    <th>{t('systemLogs.errorMessage')}</th>
                    <th>{t('systemLogs.request')}</th>
                    <th>{t('systemLogs.errorStatus')}</th>
                    <th>{t('systemLogs.details')}</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    renderSkeletonRows(6)
                  ) : errRows.length === 0 ? (
                    <tr>
                      <td colSpan="6">
                        <div className="syslog-empty">
                          <p>{t('systemLogs.noneErrors')}</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    errRows.map((r) => (
                      <tr
                        key={`e-${r.id}`}
                        className="syslog-row-clickable"
                        onClick={() => {
                          setResolutionNote(r.resolution_note || '');
                          setResolveSimilar(errorGrouped);
                          setErrorModalRow(r);
                        }}
                      >
                        <td className="syslog-tabular" style={{ whiteSpace: 'nowrap' }}>
                          <div>{fmtDate(r.created_at)}</div>
                          <div className="syslog-sub syslog-mono">
                            #{r.id}
                            {r.occurrence_count > 1 ? ` · ${r.occurrence_count}x` : ''}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`syslog-tag ${
                              r.source === 'request' || r.source === 'frontend'
                                ? 'syslog-tag-warn'
                                : 'syslog-tag-danger'
                            }`}
                          >
                            {r.source || '-'}
                          </span>
                          <div className="syslog-sub syslog-tabular">
                            {t('systemLogs.id')}: {r.user_id || '-'}
                          </div>
                        </td>
                        <td>
                          <div className="syslog-error-inline" style={{ marginTop: 0, fontWeight: 600 }}>
                            {String(r.message || '-').slice(0, 180)}
                          </div>
                          {r.resolved_by_name ? (
                            <div className="syslog-sub">
                              {r.status}: {r.resolved_by_name}
                              {r.resolution_note ? ` — ${r.resolution_note}` : ''}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div className="syslog-route-line">
                            {r.http_method ? (
                              <span className={`syslog-tag ${methodTagClass(r.http_method)}`}>
                                {r.http_method}
                              </span>
                            ) : null}
                            <span className="syslog-route-path">{r.route_path || '-'}</span>
                          </div>
                        </td>
                        <td>
                          <span className={`syslog-tag ${errorStatusTagClass(r.status)}`}>
                            {r.status || 'open'}
                          </span>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="syslog-filter-actions">
                            <button
                              type="button"
                              className="syslog-btn syslog-btn-xs"
                              onClick={() => {
                                setResolutionNote(r.resolution_note || '');
                                setResolveSimilar(errorGrouped);
                                setErrorModalRow(r);
                              }}
                            >
                              {t('systemLogs.viewStack')}
                            </button>
                            {(r.status || 'open') === 'open' && (
                              <button
                                type="button"
                                className="syslog-btn syslog-btn-xs"
                                disabled={errorStatusMutation.isPending}
                                onClick={() =>
                                  errorStatusMutation.mutate({
                                    id: r.id,
                                    payload: { status: 'resolved', resolve_similar: errorGrouped },
                                  })
                                }
                              >
                                {t('systemLogs.statusResolved')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {!isLoading &&
              renderPager(errPage, data?.errors?.totalPages || 0, data?.errors?.total || 0, setErrPage)}
          </section>
        )}
      </div>

      {/* Audit Log Inspector Modal */}
      {auditModalId && (
        <div
          className="syslog-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="syslog-audit-modal-title"
          onClick={() => setAuditModalId(null)}
        >
          <div className="syslog-modal" onClick={(e) => e.stopPropagation()}>
            <div className="syslog-modal-header">
              <h3 id="syslog-audit-modal-title" className="syslog-modal-title">
                {t('systemLogs.auditDetailTitle')} · #{auditModalId}
              </h3>
              <button type="button" className="syslog-btn syslog-btn-xs" onClick={() => setAuditModalId(null)}>
                {t('systemLogs.close')}
              </button>
            </div>

            <div className="syslog-modal-body">
              {auditDetailLoading && <div>{t('systemLogs.loading')}</div>}
              {auditDetailError && (
                <div className="syslog-alert syslog-alert-danger">{t('systemLogs.loadError')}</div>
              )}
              {auditDetail && (
                <>
                  <div className="syslog-kv-grid">
                    <div>
                      <div className="syslog-kv-label">{t('systemLogs.time')}</div>
                      <div className="syslog-kv-val syslog-tabular">{fmtDate(auditDetail.created_at)}</div>
                    </div>
                    <div>
                      <div className="syslog-kv-label">{t('systemLogs.user')}</div>
                      <div className="syslog-kv-val">
                        {auditDetail.user_name || '-'} ({t('systemLogs.id')}: {auditDetail.user_id || '-'})
                      </div>
                    </div>
                    <div>
                      <div className="syslog-kv-label">{t('systemLogs.roleLabel')}</div>
                      <div className="syslog-kv-val">{auditDetail.role_name || '-'}</div>
                    </div>
                    <div>
                      <div className="syslog-kv-label">{t('systemLogs.happened')}</div>
                      <div className="syslog-kv-val">{actionText(auditDetail.action_type)}</div>
                    </div>
                    <div>
                      <div className="syslog-kv-label">{t('systemLogs.ipAddress')}</div>
                      <div className="syslog-kv-val syslog-mono">{auditDetail.ip_address || '-'}</div>
                    </div>
                    <div>
                      <div className="syslog-kv-label">{t('systemLogs.result')}</div>
                      <div className="syslog-kv-val syslog-tabular">
                        <span className={`syslog-tag ${auditDetail.success ? 'syslog-tag-success' : 'syslog-tag-danger'}`}>
                          {auditDetail.success ? t('systemLogs.success') : t('systemLogs.failed')}
                        </span>{' '}
                        <span className="syslog-mono">
                          {auditDetail.response_status} · {auditDetail.duration_ms} ms
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="syslog-kv-label">{t('systemLogs.request')}</div>
                    <div className="syslog-kv-val syslog-mono">
                      {auditDetail.http_method} {auditDetail.route_path}
                    </div>
                    {auditDetail.error_message && (
                      <div className="syslog-error-inline">{auditDetail.error_message}</div>
                    )}
                  </div>

                  {prettyJson(auditDetail.query_params) && (
                    <div>
                      <div className="syslog-code-block-title">{t('systemLogs.queryParams')}</div>
                      <pre className="syslog-code-pre">{prettyJson(auditDetail.query_params)}</pre>
                    </div>
                  )}

                  {prettyJson(auditDetail.request_body) && (
                    <div>
                      <div className="syslog-code-block-title">{t('systemLogs.requestBody')}</div>
                      <pre className="syslog-code-pre">{prettyJson(auditDetail.request_body)}</pre>
                    </div>
                  )}

                  {prettyJson(auditDetail.response_body) && (
                    <div>
                      <div className="syslog-code-block-title">{t('systemLogs.responseBody')}</div>
                      <pre className="syslog-code-pre">{prettyJson(auditDetail.response_body)}</pre>
                    </div>
                  )}

                  {!prettyJson(auditDetail.query_params) &&
                    !prettyJson(auditDetail.request_body) &&
                    !prettyJson(auditDetail.response_body) && (
                      <div className="syslog-sub">{t('systemLogs.emptyPayload')}</div>
                    )}

                  {auditDetail.user_agent && (
                    <div>
                      <div className="syslog-code-block-title">{t('systemLogs.userAgent')}</div>
                      <div className="syslog-kv-val syslog-mono">{auditDetail.user_agent}</div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="syslog-modal-footer">
              {auditDetail?.user_id && (
                <button type="button" className="syslog-btn" onClick={() => traceByUser(auditDetail.user_id)}>
                  {t('systemLogs.traceUser')}
                </button>
              )}
              {auditDetail?.ip_address && (
                <button type="button" className="syslog-btn" onClick={() => traceByIp(auditDetail.ip_address)}>
                  {t('systemLogs.traceIp')}
                </button>
              )}
              {auditDetail && (
                <button
                  type="button"
                  className="syslog-btn"
                  onClick={() => copyText('audit', JSON.stringify(auditDetail, null, 2))}
                >
                  {copiedKey === 'audit' ? t('systemLogs.copied') : t('systemLogs.copyJson')}
                </button>
              )}
              <button type="button" className="syslog-btn syslog-btn-primary" onClick={() => setAuditModalId(null)}>
                {t('systemLogs.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* App Error Inspector & Resolution Modal */}
      {errorModalRow && (
        <div
          className="syslog-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="syslog-error-modal-title"
          onClick={() => setErrorModalRow(null)}
        >
          <div className="syslog-modal" onClick={(e) => e.stopPropagation()}>
            <div className="syslog-modal-header">
              <h3 id="syslog-error-modal-title" className="syslog-modal-title">
                {t('systemLogs.errorDetailTitle')} · #{errorModalRow.id}
              </h3>
              <button type="button" className="syslog-btn syslog-btn-xs" onClick={() => setErrorModalRow(null)}>
                {t('systemLogs.close')}
              </button>
            </div>

            <div className="syslog-modal-body">
              <div className="syslog-kv-grid">
                <div>
                  <div className="syslog-kv-label">{t('systemLogs.time')}</div>
                  <div className="syslog-kv-val syslog-tabular">{fmtDate(errorModalRow.created_at)}</div>
                </div>
                <div>
                  <div className="syslog-kv-label">{t('systemLogs.errorSource')}</div>
                  <div className="syslog-kv-val">
                    <span className={`syslog-tag ${errorModalRow.source === 'request' || errorModalRow.source === 'frontend' ? 'syslog-tag-warn' : 'syslog-tag-danger'}`}>
                      {errorModalRow.source || '-'}
                    </span>
                    {errorModalRow.occurrence_count > 1 ? (
                      <span className="syslog-sub syslog-tabular" style={{ marginLeft: '0.45rem' }}>
                        {errorModalRow.occurrence_count} {t('systemLogs.occurrences')}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div>
                  <div className="syslog-kv-label">{t('systemLogs.errorStatus')}</div>
                  <div className="syslog-kv-val">
                    <span className={`syslog-tag ${errorStatusTagClass(errorModalRow.status)}`}>
                      {errorModalRow.status || 'open'}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <div className="syslog-kv-label">{t('systemLogs.request')}</div>
                <div className="syslog-kv-val syslog-mono">
                  {errorModalRow.http_method || '-'} {errorModalRow.route_path || '-'} (User ID: {errorModalRow.user_id || '-'})
                </div>
              </div>

              <div>
                <div className="syslog-code-block-title">{t('systemLogs.errorMessage')}</div>
                <pre className="syslog-code-pre">{errorModalRow.message || '-'}</pre>
              </div>

              {errorModalRow.stack && (
                <div>
                  <div className="syslog-code-block-title">{t('systemLogs.stackTrace')}</div>
                  <pre className="syslog-code-pre">{errorModalRow.stack}</pre>
                </div>
              )}

              <div className="syslog-resolution-box">
                <div className="syslog-field">
                  <label className="syslog-label" htmlFor="syslog-res-note">{t('systemLogs.resolutionNote')}</label>
                  <input
                    id="syslog-res-note"
                    className="syslog-input"
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder={t('systemLogs.resolutionNote')}
                  />
                </div>
                <label className="syslog-inline-check">
                  <input
                    type="checkbox"
                    checked={resolveSimilar}
                    onChange={(e) => setResolveSimilar(e.target.checked)}
                  />
                  <span>{t('systemLogs.resolveSimilar')}</span>
                </label>
                <div className="syslog-filter-actions">
                  {(errorModalRow.status || 'open') !== 'resolved' && (
                    <button
                      type="button"
                      className="syslog-btn syslog-btn-primary syslog-btn-xs"
                      disabled={errorStatusMutation.isPending}
                      onClick={() =>
                        errorStatusMutation.mutate({
                          id: errorModalRow.id,
                          payload: { status: 'resolved', resolution_note: resolutionNote, resolve_similar: resolveSimilar },
                        })
                      }
                    >
                      {t('systemLogs.markResolved')}
                    </button>
                  )}
                  {(errorModalRow.status || 'open') !== 'ignored' && (
                    <button
                      type="button"
                      className="syslog-btn syslog-btn-xs"
                      disabled={errorStatusMutation.isPending}
                      onClick={() =>
                        errorStatusMutation.mutate({
                          id: errorModalRow.id,
                          payload: { status: 'ignored', resolution_note: resolutionNote, resolve_similar: resolveSimilar },
                        })
                      }
                    >
                      {t('systemLogs.markIgnored')}
                    </button>
                  )}
                  {(errorModalRow.status || 'open') !== 'open' && (
                    <button
                      type="button"
                      className="syslog-btn syslog-btn-xs"
                      disabled={errorStatusMutation.isPending}
                      onClick={() =>
                        errorStatusMutation.mutate({
                          id: errorModalRow.id,
                          payload: { status: 'open', resolve_similar: resolveSimilar },
                        })
                      }
                    >
                      {t('systemLogs.reopenError')}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="syslog-modal-footer">
              {errorModalRow.stack && (
                <button
                  type="button"
                  className="syslog-btn"
                  onClick={() => copyText('stack', `${errorModalRow.message || ''}\n\n${errorModalRow.stack || ''}`)}
                >
                  {copiedKey === 'stack' ? t('systemLogs.copied') : t('systemLogs.copyStack')}
                </button>
              )}
              <button type="button" className="syslog-btn syslog-btn-primary" onClick={() => setErrorModalRow(null)}>
                {t('systemLogs.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SystemLogs;
