import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  getEntitlementsData,
  addEntitlement,
  updateEntitlement,
  deleteEntitlement,
  bulkAddEntitlements,
  copyYearEntitlements,
} from '../services/entitlementService';
import ImageWithFallback from '../components/ImageWithFallback';
import { t } from '../i18n';
import { currentUserFromStorage, hasAnyGrant } from '../utils/pageAccess';
import '../styles/ManageEntitlements.css';

const toAvatarSrc = (pic) => {
  if (!pic) return null;
  const raw = String(pic).trim();
  if (!raw || raw === 'default.png') return null;
  if (/^https?:\/\//i.test(raw) || raw.startsWith('/')) return raw;
  return `/uploads/${raw.replace(/^\/+/, '')}`;
};

const isUserInactive = (user) =>
  String(user?.status || 'active').trim().toLowerCase() !== 'active';

const getApiError = (err, fallback) =>
  err?.response?.data?.message || err?.message || fallback;

const getDhakaCurrentYear = () => {
  try {
    const y = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
    }).format(new Date());
    const parsed = parseInt(y, 10);
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear();
  } catch {
    return new Date().getFullYear();
  }
};

const isValidDays = (raw) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return false;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 366 && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;
};

const formatJoinDate = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatNum = (val) => {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

const ManageEntitlements = ({ embedded = false } = {}) => {
  const queryClient = useQueryClient();
  const currentUser = currentUserFromStorage();
  const canManage = hasAnyGrant(currentUser, [
    'leave.entitlements.manage',
    'p_entitlements',
    'leave.manage',
    'p_manage_leaves',
  ]);

  const fallbackYear = useMemo(() => getDhakaCurrentYear(), []);

  const [formData, setFormData] = useState({
    user_id: '',
    leave_type_id: '',
    year: String(fallbackYear),
    total_days: '',
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [openIds, setOpenIds] = useState(() => new Set());

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    leave_type_id: '',
    year: String(fallbackYear),
    total_days: '',
    overwrite: false,
  });

  const [copyOpen, setCopyOpen] = useState(false);
  const [copyForm, setCopyForm] = useState({
    from_year: String(fallbackYear - 1),
    to_year: String(fallbackYear),
  });

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['entitlementsData'],
    queryFn: getEntitlementsData,
    enabled: canManage,
  });

  const users = useMemo(() => (Array.isArray(data?.users) ? data.users : []), [data?.users]);
  const leaveTypes = useMemo(
    () => (Array.isArray(data?.leaveTypes)
      ? data.leaveTypes.filter((type) => String(type?.name || '').trim().toLowerCase() !== 'marriage leave')
      : []),
    [data?.leaveTypes],
  );
  const entitlements = useMemo(() => data?.entitlements || {}, [data?.entitlements]);
  const usage = useMemo(() => data?.usage || {}, [data?.usage]);
  const activeYear = Number(data?.currentYear) || fallbackYear;

  const getUsageFor = (userId, year, leaveTypeId) => {
    const entry = usage?.[userId]?.[year]?.[leaveTypeId];
    return {
      used: Number(entry?.used || 0),
      pending: Number(entry?.pending || 0),
    };
  };

  const selectedEmployee = useMemo(
    () => (formData.user_id ? users.find((u) => String(u.id) === String(formData.user_id)) || null : null),
    [users, formData.user_id],
  );

  const formYear = Number(formData.year) || activeYear;
  const prevFormYear = formYear - 1;

  const selectedBreakdown = useMemo(() => {
    if (!selectedEmployee) return [];
    const currentRows = Array.isArray(entitlements[selectedEmployee.id]?.[formYear])
      ? entitlements[selectedEmployee.id][formYear]
      : [];
    const prevRows = Array.isArray(entitlements[selectedEmployee.id]?.[prevFormYear])
      ? entitlements[selectedEmployee.id][prevFormYear]
      : [];
    const currentByType = new Map(currentRows.map((r) => [Number(r.leave_type_id), r]));
    const prevByType = new Map(prevRows.map((r) => [Number(r.leave_type_id), r]));

    return leaveTypes.map((lt) => {
      const tid = Number(lt.id);
      const current = currentByType.get(tid) || null;
      const prev = prevByType.get(tid) || null;
      const u = usage?.[selectedEmployee.id]?.[formYear]?.[tid];
      const used = Number(u?.used || 0);
      const pending = Number(u?.pending || 0);
      const quota = current ? Number(current.total_days) : null;
      const remaining = quota !== null ? Math.round((quota - used) * 2) / 2 : null;
      return {
        leave_type_id: tid,
        leave_type_name: lt.name,
        existing: current,
        quota,
        prevQuota: prev ? Number(prev.total_days) : null,
        used,
        pending,
        remaining,
      };
    });
  }, [selectedEmployee, entitlements, formYear, prevFormYear, leaveTypes, usage]);

  const selectedTypeBreakdown = useMemo(() => {
    if (!selectedEmployee || !formData.leave_type_id) return null;
    return selectedBreakdown.find((row) => String(row.leave_type_id) === String(formData.leave_type_id)) || null;
  }, [selectedEmployee, formData.leave_type_id, selectedBreakdown]);

  const selectedTotals = useMemo(() => {
    return selectedBreakdown.reduce(
      (acc, row) => ({
        quota: acc.quota + (row.quota !== null ? row.quota : 0),
        used: acc.used + row.used,
        pending: acc.pending + row.pending,
        configuredCount: acc.configuredCount + (row.quota !== null ? 1 : 0),
      }),
      { quota: 0, used: 0, pending: 0, configuredCount: 0 },
    );
  }, [selectedBreakdown]);

  const availableYears = useMemo(() => {
    const set = new Set([activeYear]);
    if (Array.isArray(data?.years)) {
      data.years.forEach((y) => {
        const n = Number(y);
        if (Number.isFinite(n)) set.add(n);
      });
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [data?.years, activeYear]);

  useEffect(() => {
    if (!data?.currentYear) return;
    setFormData((prev) => ({ ...prev, year: prev.year || String(data.currentYear) }));
  }, [data?.currentYear]);

  const metricsYear = yearFilter === 'ALL' ? activeYear : Number(yearFilter);

  const metrics = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let configuredActive = 0;
    let totalRows = 0;

    for (const u of users) {
      const inactive = isUserInactive(u);
      if (inactive) inactiveCount += 1;
      else activeCount += 1;

      const byYear = entitlements[u.id] || {};
      Object.values(byYear).forEach((list) => {
        if (Array.isArray(list)) totalRows += list.length;
      });

      if (!inactive) {
        const yearRows = byYear[metricsYear] || [];
        if (Array.isArray(yearRows) && yearRows.length > 0) configuredActive += 1;
      }
    }

    const missingActive = Math.max(activeCount - configuredActive, 0);
    const coveragePct = activeCount > 0 ? Math.round((configuredActive / activeCount) * 100) : 0;

    return {
      activeCount,
      inactiveCount,
      configuredActive,
      missingActive,
      coveragePct,
      totalRows,
    };
  }, [users, entitlements, metricsYear]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const inactive = isUserInactive(u);
      if (statusFilter === 'ACTIVE' && inactive) return false;
      if (statusFilter === 'INACTIVE' && !inactive) return false;
      if (!q) return true;
      return (
        String(u.full_name || '').toLowerCase().includes(q) ||
        String(u.employee_id || '').toLowerCase().includes(q) ||
        String(u.department || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['entitlementsData'] });

  const addMutation = useMutation({
    mutationFn: addEntitlement,
    onSuccess: (res) => {
      Swal.fire(t('manageEntitlements.successTitle'), res?.message || t('manageEntitlements.addSuccess'), 'success');
      setFormData((prev) => ({ ...prev, total_days: '' }));
      invalidate();
    },
    onError: (err) => {
      Swal.fire(t('manageEntitlements.errorTitle'), getApiError(err, t('manageEntitlements.addError')), 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, days }) => updateEntitlement(id, days),
    onSuccess: (res) => {
      Swal.fire(t('manageEntitlements.successTitle'), res?.message || t('manageEntitlements.updateSuccess'), 'success');
      invalidate();
    },
    onError: (err) => {
      Swal.fire(t('manageEntitlements.errorTitle'), getApiError(err, t('manageEntitlements.updateError')), 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEntitlement,
    onSuccess: (res) => {
      Swal.fire(t('manageEntitlements.successTitle'), res?.message || t('manageEntitlements.deleteSuccess'), 'success');
      invalidate();
    },
    onError: (err) => {
      Swal.fire(t('manageEntitlements.errorTitle'), getApiError(err, t('manageEntitlements.deleteError')), 'error');
    },
  });

  const bulkMutation = useMutation({
    mutationFn: bulkAddEntitlements,
    onSuccess: (res) => {
      const msg = t('manageEntitlements.bulkSuccess')
        .replace('{created}', String(res?.created ?? 0))
        .replace('{updated}', String(res?.updated ?? 0))
        .replace('{skipped}', String(res?.skipped ?? 0));
      Swal.fire(t('manageEntitlements.successTitle'), msg, 'success');
      setBulkOpen(false);
      setBulkForm((prev) => ({ ...prev, total_days: '', overwrite: false }));
      invalidate();
    },
    onError: (err) => {
      Swal.fire(t('manageEntitlements.errorTitle'), getApiError(err, t('manageEntitlements.bulkError')), 'error');
    },
  });

  const copyMutation = useMutation({
    mutationFn: copyYearEntitlements,
    onSuccess: (res, vars) => {
      const msg = t('manageEntitlements.copySuccess')
        .replace('{from}', String(vars.from_year))
        .replace('{to}', String(vars.to_year))
        .replace('{copied}', String(res?.copied ?? 0))
        .replace('{skipped}', String(res?.skipped ?? 0));
      Swal.fire(t('manageEntitlements.successTitle'), msg, 'success');
      setCopyOpen(false);
      invalidate();
    },
    onError: (err) => {
      Swal.fire(t('manageEntitlements.errorTitle'), getApiError(err, t('manageEntitlements.copyError')), 'error');
    },
  });

  const handleAddSubmit = (e) => {
    e.preventDefault();
    const yr = Number(formData.year);
    if (
      !formData.user_id ||
      !formData.leave_type_id ||
      !Number.isInteger(yr) ||
      yr < 2000 ||
      yr > 2100 ||
      !isValidDays(formData.total_days)
    ) {
      Swal.fire(t('manageEntitlements.errorTitle'), t('manageEntitlements.validationError'), 'warning');
      return;
    }
    addMutation.mutate({
      user_id: Number(formData.user_id),
      leave_type_id: Number(formData.leave_type_id),
      year: yr,
      total_days: Number(formData.total_days),
    });
  };

  const handleUpdate = async (id, currentDays) => {
    const result = await Swal.fire({
      title: t('manageEntitlements.editTitle'),
      input: 'number',
      inputLabel: t('manageEntitlements.editInputLabel'),
      inputValue: String(currentDays ?? 0),
      inputAttributes: { min: '0', max: '366', step: '0.5' },
      showCancelButton: true,
      confirmButtonText: t('manageEntitlements.editLabel'),
      cancelButtonText: t('manageEntitlements.cancel'),
      inputValidator: (value) => {
        if (!isValidDays(value)) return t('manageEntitlements.editInvalid');
        return undefined;
      },
    });

    if (result.isConfirmed && isValidDays(result.value)) {
      updateMutation.mutate({ id, days: Number(result.value) });
    }
  };

  const handleDelete = async (id) => {
    const result = await Swal.fire({
      title: t('manageEntitlements.deleteTitle'),
      text: t('manageEntitlements.deleteText'),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      confirmButtonText: t('manageEntitlements.deleteConfirm'),
      cancelButtonText: t('manageEntitlements.cancel'),
    });

    if (result.isConfirmed) {
      deleteMutation.mutate(id);
    }
  };

  const handleBulkSubmit = (e) => {
    e.preventDefault();
    const yr = Number(bulkForm.year);
    if (
      !bulkForm.leave_type_id ||
      !Number.isInteger(yr) ||
      yr < 2000 ||
      yr > 2100 ||
      !isValidDays(bulkForm.total_days)
    ) {
      Swal.fire(t('manageEntitlements.errorTitle'), t('manageEntitlements.validationError'), 'warning');
      return;
    }
    bulkMutation.mutate({
      leave_type_id: Number(bulkForm.leave_type_id),
      year: yr,
      total_days: Number(bulkForm.total_days),
      overwrite: bulkForm.overwrite,
    });
  };

  const handleCopySubmit = (e) => {
    e.preventDefault();
    const fromY = Number(copyForm.from_year);
    const toY = Number(copyForm.to_year);
    if (fromY === toY) {
      Swal.fire(t('manageEntitlements.errorTitle'), t('manageEntitlements.copySameYearError'), 'warning');
      return;
    }
    copyMutation.mutate({ from_year: fromY, to_year: toY });
  };

  const toggleUserOpen = (id) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setOpenIds(new Set(filteredUsers.map((u) => u.id)));
  const collapseAll = () => setOpenIds(new Set());

  if (!canManage) {
    return (
      <div className={`me-page${embedded ? ' is-embedded' : ''}`}>
        <div className="me-error" role="alert">
          <i className="fas fa-lock" aria-hidden="true" />
          <span>{t('manageEntitlements.accessDenied')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`me-page${embedded ? ' is-embedded' : ''}`}>
      <header className={`me-header${embedded ? ' is-embedded' : ''}`}>
        <div>
          {embedded ? (
            <h2>{t('manageEntitlements.title')}</h2>
          ) : (
            <h1>{t('manageEntitlements.title')}</h1>
          )}
          <p className="me-subtitle">{t('manageEntitlements.subtitle')}</p>
        </div>

        <div className="me-header-actions">
          <button
            type="button"
            className="me-btn secondary"
            onClick={() => setBulkOpen(true)}
            disabled={isLoading || leaveTypes.length === 0}
          >
            <i className="fas fa-layer-group" aria-hidden="true" />
            <span>{t('manageEntitlements.bulkApply')}</span>
          </button>
          <button
            type="button"
            className="me-btn secondary"
            onClick={() => setCopyOpen(true)}
            disabled={isLoading}
          >
            <i className="fas fa-copy" aria-hidden="true" />
            <span>{t('manageEntitlements.copyYear')}</span>
          </button>
          <button
            type="button"
            className="me-btn secondary"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <i className={`fas fa-rotate-right ${isFetching ? 'fa-spin' : ''}`} aria-hidden="true" />
            <span>{t('manageEntitlements.refresh')}</span>
          </button>
        </div>
      </header>

      {error ? (
        <div className="me-error" role="alert">
          <i className="fas fa-triangle-exclamation" aria-hidden="true" />
          <span>{getApiError(error, t('manageEntitlements.loadError'))}</span>
          <button type="button" className="me-btn secondary" onClick={() => refetch()}>
            <i className="fas fa-rotate-right" aria-hidden="true" />
            <span>{t('manageEntitlements.retry')}</span>
          </button>
        </div>
      ) : (
        <>
          <section className="me-metrics" aria-label={t('manageEntitlements.title')}>
            <div className="me-metric">
              <span className="me-metric-label">{t('manageEntitlements.metricActiveStaff')}</span>
              <strong className="me-metric-val">{metrics.activeCount}</strong>
              <span className="me-metric-meta">
                {t('manageEntitlements.metricActiveMeta').replace('{inactive}', String(metrics.inactiveCount))}
              </span>
            </div>
            <div className="me-metric is-success">
              <span className="me-metric-label">
                {t('manageEntitlements.metricConfigured').replace('{year}', String(metricsYear))}
              </span>
              <strong className="me-metric-val">{metrics.configuredActive}</strong>
              <span className="me-metric-meta">
                {t('manageEntitlements.metricConfiguredMeta').replace('{pct}', String(metrics.coveragePct))}
              </span>
            </div>
            <div className={`me-metric ${metrics.missingActive > 0 ? 'is-warn' : ''}`}>
              <span className="me-metric-label">
                {t('manageEntitlements.metricMissing').replace('{year}', String(metricsYear))}
              </span>
              <strong className="me-metric-val">{metrics.missingActive}</strong>
              <span className="me-metric-meta">{t('manageEntitlements.metricMissingMeta')}</span>
            </div>
            <div className="me-metric">
              <span className="me-metric-label">{t('manageEntitlements.metricTotalRows')}</span>
              <strong className="me-metric-val">{metrics.totalRows}</strong>
              <span className="me-metric-meta">
                {t('manageEntitlements.metricTotalMeta').replace('{years}', String(availableYears.length))}
              </span>
            </div>
          </section>

          <section className="me-card">
            <div className="me-card-head">
              <h2>{t('manageEntitlements.addTitle')}</h2>
            </div>

            <form className="me-add-grid" onSubmit={handleAddSubmit}>
              <div className="me-field">
                <label htmlFor="me-add-user">{t('manageEntitlements.employeeLabel')}</label>
                <select
                  id="me-add-user"
                  className="me-select"
                  value={formData.user_id}
                  onChange={(e) => setFormData((prev) => ({ ...prev, user_id: e.target.value }))}
                  required
                >
                  <option value="">{t('manageEntitlements.selectEmployee')}</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.employee_id}){isUserInactive(u) ? ` · ${t('manageEntitlements.inactiveBadge')}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="me-field">
                <label htmlFor="me-add-type">{t('manageEntitlements.leaveTypeLabel')}</label>
                <select
                  id="me-add-type"
                  className="me-select"
                  value={formData.leave_type_id}
                  onChange={(e) => setFormData((prev) => ({ ...prev, leave_type_id: e.target.value }))}
                  required
                >
                  <option value="">{t('manageEntitlements.selectLeaveType')}</option>
                  {leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="me-field">
                <label htmlFor="me-add-year">{t('manageEntitlements.yearLabel')}</label>
                <input
                  id="me-add-year"
                  type="number"
                  min="2000"
                  max="2100"
                  className="me-input me-tabular"
                  value={formData.year}
                  onChange={(e) => setFormData((prev) => ({ ...prev, year: e.target.value }))}
                  required
                />
              </div>

              <div className="me-field">
                <label htmlFor="me-add-days">{t('manageEntitlements.totalDaysLabel')}</label>
                <input
                  id="me-add-days"
                  type="number"
                  min="0"
                  max="366"
                  step="0.5"
                  className="me-input me-tabular"
                  placeholder="0"
                  value={formData.total_days}
                  onChange={(e) => setFormData((prev) => ({ ...prev, total_days: e.target.value }))}
                  required
                />
              </div>

              <button type="submit" className="me-btn primary" disabled={addMutation.isPending}>
                <i
                  className={`fas ${addMutation.isPending ? 'fa-spinner fa-spin' : 'fa-plus'}`}
                  aria-hidden="true"
                />
                <span>
                  {addMutation.isPending ? t('manageEntitlements.adding') : t('manageEntitlements.addButton')}
                </span>
              </button>
            </form>

            {selectedTypeBreakdown?.existing && (
              <div className="me-inline-hint is-warn" role="status">
                <span className="me-inline-hint-text">
                  <i className="fas fa-circle-info" aria-hidden="true" />
                  <span>
                    {t('manageEntitlements.alreadyExistsWarning')
                      .replace('{year}', String(formYear))
                      .replace('{type}', selectedTypeBreakdown.leave_type_name)
                      .replace('{days}', formatNum(selectedTypeBreakdown.quota))}
                  </span>
                </span>
                <button
                  type="button"
                  className="me-chip-btn"
                  onClick={() => handleUpdate(selectedTypeBreakdown.existing.id, selectedTypeBreakdown.quota)}
                >
                  <i className="fas fa-pen" aria-hidden="true" />
                  <span>{t('manageEntitlements.editExistingBtn')}</span>
                </button>
              </div>
            )}

            {selectedTypeBreakdown && !selectedTypeBreakdown.existing && selectedTypeBreakdown.prevQuota !== null && (
              <div className="me-inline-hint is-info" role="status">
                <span className="me-inline-hint-text">
                  <i className="fas fa-clock-rotate-left" aria-hidden="true" />
                  <span>
                    {t('manageEntitlements.prevYearHint')
                      .replace('{year}', String(prevFormYear))
                      .replace('{days}', formatNum(selectedTypeBreakdown.prevQuota))}
                  </span>
                </span>
                <button
                  type="button"
                  className="me-chip-btn"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      total_days: String(selectedTypeBreakdown.prevQuota),
                    }))
                  }
                >
                  {t('manageEntitlements.usePrevYearBtn').replace(
                    '{days}',
                    formatNum(selectedTypeBreakdown.prevQuota),
                  )}
                </button>
              </div>
            )}

            {selectedEmployee && (
              <div className="me-preview" aria-live="polite">
                <div className="me-preview-head">
                  <div className="me-preview-user">
                    <ImageWithFallback
                      src={toAvatarSrc(selectedEmployee.profile_pic)}
                      fallbackName={selectedEmployee.full_name}
                      className="me-avatar"
                      alt=""
                      width="38px"
                      height="38px"
                    />
                    <div>
                      <h3>
                        {t('manageEntitlements.previewHeading')
                          .replace('{name}', selectedEmployee.full_name || '-')
                          .replace('{year}', String(formYear))}
                      </h3>
                      <div className="me-preview-meta">
                        {selectedEmployee.employee_id && (
                          <span className="me-mono">{selectedEmployee.employee_id}</span>
                        )}
                        {selectedEmployee.designation && <span>{selectedEmployee.designation}</span>}
                        {selectedEmployee.department && <span>{selectedEmployee.department}</span>}
                        {formatJoinDate(selectedEmployee.joining_date) && (
                          <span>
                            {t('manageEntitlements.joinedLabel')}:{' '}
                            <strong>{formatJoinDate(selectedEmployee.joining_date)}</strong>
                          </span>
                        )}
                        {selectedEmployee.weekly_off && (
                          <span>
                            {t('manageEntitlements.weeklyOffLabel')}:{' '}
                            <strong>{selectedEmployee.weekly_off}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="me-preview-sub">{t('manageEntitlements.previewSub')}</span>
                </div>

                {selectedBreakdown.length > 0 && (
                  <>
                    <div className="me-table-wrap">
                      <table className="me-table">
                        <thead>
                          <tr>
                            <th>{t('manageEntitlements.colLeaveType')}</th>
                            <th>{t('manageEntitlements.colTotalDays')}</th>
                            <th>{t('manageEntitlements.colUsed')}</th>
                            <th>{t('manageEntitlements.colRemaining')}</th>
                            <th>
                              {t('manageEntitlements.colPrevYear').replace('{year}', String(prevFormYear))}
                            </th>
                            <th className="is-right">{t('manageEntitlements.colAction')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedBreakdown.map((row) => {
                            const isSelectedType =
                              String(formData.leave_type_id) === String(row.leave_type_id);
                            const balClass =
                              row.remaining === null
                                ? ''
                                : row.remaining < 0
                                  ? 'me-bal-neg'
                                  : row.remaining === 0
                                    ? 'me-bal-zero'
                                    : 'me-bal-ok';
                            return (
                              <tr
                                key={row.leave_type_id}
                                className={isSelectedType ? 'is-highlighted' : undefined}
                              >
                                <td>
                                  <strong>{row.leave_type_name}</strong>
                                </td>
                                <td className="me-tabular">
                                  {row.quota !== null ? (
                                    <>
                                      <strong>{formatNum(row.quota)}</strong>{' '}
                                      {t('manageEntitlements.daysUnit')}
                                    </>
                                  ) : (
                                    <span className="me-not-set">{t('manageEntitlements.notSet')}</span>
                                  )}
                                </td>
                                <td className="me-tabular">
                                  <span>
                                    {formatNum(row.used)} {t('manageEntitlements.daysUnit')}
                                  </span>
                                  {row.pending > 0 && (
                                    <span className="me-pending-note">
                                      ({t('manageEntitlements.pendingBadge').replace('{count}', formatNum(row.pending))})
                                    </span>
                                  )}
                                </td>
                                <td className={`me-tabular ${balClass}`}>
                                  {row.remaining !== null
                                    ? `${formatNum(row.remaining)} ${t('manageEntitlements.daysUnit')}`
                                    : <span className="me-muted-dash">—</span>}
                                </td>
                                <td className="me-tabular">
                                  {row.prevQuota !== null
                                    ? `${formatNum(row.prevQuota)} ${t('manageEntitlements.daysUnit')}`
                                    : <span className="me-muted-dash">—</span>}
                                </td>
                                <td className="is-right">
                                  {row.existing ? (
                                    <button
                                      type="button"
                                      className="me-chip-btn"
                                      onClick={() => handleUpdate(row.existing.id, row.quota)}
                                    >
                                      <i className="fas fa-pen" aria-hidden="true" />
                                      <span>{t('manageEntitlements.editLabel')}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className={`me-chip-btn ${isSelectedType ? 'is-active' : ''}`}
                                      onClick={() =>
                                        setFormData((prev) => ({
                                          ...prev,
                                          leave_type_id: String(row.leave_type_id),
                                          total_days:
                                            prev.total_days || (row.prevQuota !== null ? String(row.prevQuota) : ''),
                                        }))
                                      }
                                    >
                                      {isSelectedType
                                        ? t('manageEntitlements.selectedBadge')
                                        : t('manageEntitlements.selectTypeBtn')}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="me-summary-strip me-tabular">
                      <span>
                        {t('manageEntitlements.totalSummaryLabel')}:{' '}
                        <strong>
                          {selectedTotals.configuredCount}/{selectedBreakdown.length}
                        </strong>
                      </span>
                      <span>
                        {t('manageEntitlements.colTotalDays')}:{' '}
                        <strong>
                          {formatNum(selectedTotals.quota)} {t('manageEntitlements.daysUnit')}
                        </strong>
                      </span>
                      <span>
                        {t('manageEntitlements.colUsed')}:{' '}
                        <strong>
                          {formatNum(selectedTotals.used)} {t('manageEntitlements.daysUnit')}
                        </strong>
                      </span>
                      {selectedTotals.pending > 0 && (
                        <span>
                          {t('manageEntitlements.colPending')}:{' '}
                          <strong>
                            {formatNum(selectedTotals.pending)} {t('manageEntitlements.daysUnit')}
                          </strong>
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          <section className="me-card">
            <div className="me-card-head">
              <h2>{t('manageEntitlements.existingTitle')}</h2>
              <span className="me-card-count">
                {t('manageEntitlements.showingCount')
                  .replace('{shown}', String(filteredUsers.length))
                  .replace('{total}', String(users.length))}
              </span>
            </div>

            <div className="me-toolbar">
              <div className="me-search-wrap">
                <i className="fas fa-search" aria-hidden="true" />
                <input
                  type="search"
                  className="me-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('manageEntitlements.searchPlaceholder')}
                  aria-label={t('manageEntitlements.searchPlaceholder')}
                />
              </div>

              <select
                className="me-select me-year-filter me-tabular"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                aria-label={t('manageEntitlements.yearLabel')}
              >
                <option value="ALL">{t('manageEntitlements.filterYearAll')}</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>

              <div className="me-segmented" role="tablist" aria-label={t('manageEntitlements.statusAll')}>
                {[
                  { key: 'ACTIVE', label: t('manageEntitlements.statusActive') },
                  { key: 'INACTIVE', label: t('manageEntitlements.statusInactive') },
                  { key: 'ALL', label: t('manageEntitlements.statusAll') },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === tab.key}
                    className={`me-seg-btn ${statusFilter === tab.key ? 'is-active' : ''}`}
                    onClick={() => setStatusFilter(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filteredUsers.length > 0 && (
                <div className="me-toolbar-actions">
                  <button type="button" className="me-btn ghost" onClick={expandAll}>
                    {t('manageEntitlements.expandAll')}
                  </button>
                  <button type="button" className="me-btn ghost" onClick={collapseAll}>
                    {t('manageEntitlements.collapseAll')}
                  </button>
                </div>
              )}
            </div>

            {isLoading ? (
              <div className="me-sk-list" role="status" aria-label={t('manageEntitlements.loading')}>
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div className="me-sk-row" key={idx} />
                ))}
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="me-empty">{t('manageEntitlements.noEmployees')}</div>
            ) : (
              <div className="me-accordion">
                {filteredUsers.map((user) => {
                  const inactive = isUserInactive(user);
                  const isOpen = openIds.has(user.id);
                  const byYear = entitlements[user.id] || {};
                  const yearsToShow = Object.keys(byYear)
                    .filter((y) => yearFilter === 'ALL' || String(y) === String(yearFilter))
                    .sort((a, b) => Number(b) - Number(a));
                  const rowCount = yearsToShow.reduce(
                    (sum, y) => sum + (Array.isArray(byYear[y]) ? byYear[y].length : 0),
                    0,
                  );

                  return (
                    <div
                      className={`me-acc-item ${isOpen ? 'is-open' : ''} ${inactive ? 'is-inactive' : ''}`}
                      key={user.id}
                    >
                      <button
                        type="button"
                        className="me-acc-trigger"
                        aria-expanded={isOpen}
                        aria-controls={`me-panel-${user.id}`}
                        onClick={() => toggleUserOpen(user.id)}
                      >
                        <div className="me-acc-user">
                          <ImageWithFallback
                            src={toAvatarSrc(user.profile_pic)}
                            fallbackName={user.full_name}
                            className="me-avatar"
                            alt=""
                            width="38px"
                            height="38px"
                          />
                          <div className="me-user-copy">
                            <div className="me-user-title">
                              <strong>{user.full_name}</strong>
                              {inactive && (
                                <span className="me-status-tag is-inactive">
                                  {t('manageEntitlements.inactiveBadge')}
                                </span>
                              )}
                            </div>
                            <div className="me-user-meta">
                              {user.employee_id && <span className="me-mono">{user.employee_id}</span>}
                              {user.department && <span>{user.department}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="me-acc-right">
                          <span className={`me-status-tag me-tabular ${rowCount > 0 ? 'is-active' : 'is-missing'}`}>
                            {rowCount > 0
                              ? t('manageEntitlements.quotaCount').replace('{count}', String(rowCount))
                              : t('manageEntitlements.quotaMissing')}
                          </span>
                          <i className="fas fa-chevron-down me-chevron" aria-hidden="true" />
                        </div>
                      </button>

                      {isOpen && (
                        <div id={`me-panel-${user.id}`} className="me-acc-body">
                          {yearsToShow.length === 0 ? (
                            <div className="me-empty">{t('manageEntitlements.noQuotaForEmployee')}</div>
                          ) : (
                            yearsToShow.map((year) => (
                              <div className="me-year-block" key={year}>
                                <div className="me-year-head">
                                  {t('manageEntitlements.yearHeading').replace('{year}', String(year))}
                                </div>
                                <div className="me-table-wrap">
                                  <table className="me-table">
                                    <thead>
                                      <tr>
                                        <th>{t('manageEntitlements.colLeaveType')}</th>
                                        <th>{t('manageEntitlements.colTotalDays')}</th>
                                        <th>{t('manageEntitlements.colUsed')}</th>
                                        <th>{t('manageEntitlements.colRemaining')}</th>
                                        <th className="is-right">{t('manageEntitlements.colAction')}</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {byYear[year].map((ent) => {
                                        const u = getUsageFor(user.id, year, ent.leave_type_id);
                                        const remaining = Math.round((Number(ent.total_days) - u.used) * 2) / 2;
                                        const balClass =
                                          remaining < 0
                                            ? 'me-bal-neg'
                                            : remaining === 0
                                              ? 'me-bal-zero'
                                              : 'me-bal-ok';
                                        return (
                                          <tr key={ent.id}>
                                            <td>{ent.leave_type_name || '-'}</td>
                                            <td className="me-tabular">
                                              <strong>{formatNum(ent.total_days)}</strong> {t('manageEntitlements.daysUnit')}
                                            </td>
                                            <td className="me-tabular">
                                              <span>
                                                {formatNum(u.used)} {t('manageEntitlements.daysUnit')}
                                              </span>
                                              {u.pending > 0 && (
                                                <span className="me-pending-note">
                                                  ({t('manageEntitlements.pendingBadge').replace('{count}', formatNum(u.pending))})
                                                </span>
                                              )}
                                            </td>
                                            <td className={`me-tabular ${balClass}`}>
                                              {formatNum(remaining)} {t('manageEntitlements.daysUnit')}
                                            </td>
                                            <td className="is-right">
                                              <div className="me-row-actions">
                                                <button
                                                  type="button"
                                                  className="me-btn icon-edit"
                                                  onClick={() => handleUpdate(ent.id, ent.total_days)}
                                                  disabled={updateMutation.isPending}
                                                  title={t('manageEntitlements.editLabel')}
                                                  aria-label={`${t('manageEntitlements.editLabel')} ${ent.leave_type_name || ''} ${year}`}
                                                >
                                                  <i className="fas fa-pen" aria-hidden="true" />
                                                </button>
                                                <button
                                                  type="button"
                                                  className="me-btn icon-delete"
                                                  onClick={() => handleDelete(ent.id)}
                                                  disabled={deleteMutation.isPending}
                                                  title={t('manageEntitlements.deleteLabel')}
                                                  aria-label={`${t('manageEntitlements.deleteLabel')} ${ent.leave_type_name || ''} ${year}`}
                                                >
                                                  <i className="fas fa-trash" aria-hidden="true" />
                                                </button>
                                              </div>
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {bulkOpen && (
        <div
          className="me-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="me-bulk-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bulkMutation.isPending) setBulkOpen(false);
          }}
        >
          <form className="me-modal" onSubmit={handleBulkSubmit}>
            <div className="me-modal-head">
              <h3 id="me-bulk-title">{t('manageEntitlements.bulkModalTitle')}</h3>
              <button
                type="button"
                className="me-modal-close"
                aria-label={t('manageEntitlements.close')}
                onClick={() => setBulkOpen(false)}
                disabled={bulkMutation.isPending}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            </div>
            <div className="me-modal-body">
              <p className="me-modal-hint">{t('manageEntitlements.bulkModalHint')}</p>
              <div className="me-field">
                <label htmlFor="me-bulk-type">{t('manageEntitlements.leaveTypeLabel')}</label>
                <select
                  id="me-bulk-type"
                  className="me-select"
                  value={bulkForm.leave_type_id}
                  onChange={(e) => setBulkForm((prev) => ({ ...prev, leave_type_id: e.target.value }))}
                  required
                >
                  <option value="">{t('manageEntitlements.selectLeaveType')}</option>
                  {leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="me-modal-grid">
                <div className="me-field">
                  <label htmlFor="me-bulk-year">{t('manageEntitlements.yearLabel')}</label>
                  <input
                    id="me-bulk-year"
                    type="number"
                    min="2000"
                    max="2100"
                    className="me-input me-tabular"
                    value={bulkForm.year}
                    onChange={(e) => setBulkForm((prev) => ({ ...prev, year: e.target.value }))}
                    required
                  />
                </div>
                <div className="me-field">
                  <label htmlFor="me-bulk-days">{t('manageEntitlements.totalDaysLabel')}</label>
                  <input
                    id="me-bulk-days"
                    type="number"
                    min="0"
                    max="366"
                    step="0.5"
                    className="me-input me-tabular"
                    value={bulkForm.total_days}
                    onChange={(e) => setBulkForm((prev) => ({ ...prev, total_days: e.target.value }))}
                    required
                  />
                </div>
              </div>
              <label className="me-checkbox-row">
                <input
                  type="checkbox"
                  checked={bulkForm.overwrite}
                  onChange={(e) => setBulkForm((prev) => ({ ...prev, overwrite: e.target.checked }))}
                />
                <span>{t('manageEntitlements.bulkOverwriteLabel')}</span>
              </label>
            </div>
            <div className="me-modal-foot">
              <button
                type="button"
                className="me-btn secondary"
                onClick={() => setBulkOpen(false)}
                disabled={bulkMutation.isPending}
              >
                {t('manageEntitlements.cancel')}
              </button>
              <button type="submit" className="me-btn primary" disabled={bulkMutation.isPending}>
                <i
                  className={`fas ${bulkMutation.isPending ? 'fa-spinner fa-spin' : 'fa-check'}`}
                  aria-hidden="true"
                />
                <span>
                  {bulkMutation.isPending
                    ? t('manageEntitlements.bulkSubmitting')
                    : t('manageEntitlements.bulkSubmit')}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {copyOpen && (
        <div
          className="me-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="me-copy-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !copyMutation.isPending) setCopyOpen(false);
          }}
        >
          <form className="me-modal" onSubmit={handleCopySubmit}>
            <div className="me-modal-head">
              <h3 id="me-copy-title">{t('manageEntitlements.copyModalTitle')}</h3>
              <button
                type="button"
                className="me-modal-close"
                aria-label={t('manageEntitlements.close')}
                onClick={() => setCopyOpen(false)}
                disabled={copyMutation.isPending}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            </div>
            <div className="me-modal-body">
              <p className="me-modal-hint">{t('manageEntitlements.copyModalHint')}</p>
              <div className="me-modal-grid">
                <div className="me-field">
                  <label htmlFor="me-copy-from">{t('manageEntitlements.copyFromLabel')}</label>
                  <input
                    id="me-copy-from"
                    type="number"
                    min="2000"
                    max="2100"
                    className="me-input me-tabular"
                    value={copyForm.from_year}
                    onChange={(e) => setCopyForm((prev) => ({ ...prev, from_year: e.target.value }))}
                    required
                  />
                </div>
                <div className="me-field">
                  <label htmlFor="me-copy-to">{t('manageEntitlements.copyToLabel')}</label>
                  <input
                    id="me-copy-to"
                    type="number"
                    min="2000"
                    max="2100"
                    className="me-input me-tabular"
                    value={copyForm.to_year}
                    onChange={(e) => setCopyForm((prev) => ({ ...prev, to_year: e.target.value }))}
                    required
                  />
                </div>
              </div>
            </div>
            <div className="me-modal-foot">
              <button
                type="button"
                className="me-btn secondary"
                onClick={() => setCopyOpen(false)}
                disabled={copyMutation.isPending}
              >
                {t('manageEntitlements.cancel')}
              </button>
              <button type="submit" className="me-btn primary" disabled={copyMutation.isPending}>
                <i
                  className={`fas ${copyMutation.isPending ? 'fa-spinner fa-spin' : 'fa-copy'}`}
                  aria-hidden="true"
                />
                <span>
                  {copyMutation.isPending
                    ? t('manageEntitlements.copySubmitting')
                    : t('manageEntitlements.copySubmit')}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ManageEntitlements;
