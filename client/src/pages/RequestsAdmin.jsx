import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import apiClient from '../config/axiosConfig';
import {
  cancelBandwidthRequest,
  getBandwidthRequests,
  reviewBandwidthRequest,
} from '../services/resellerService';
import BandwidthEngineerPanel from '../components/Reseller/BandwidthEngineerPanel';
import BandwidthReportPanel from '../components/Reseller/BandwidthReportPanel';
import BandwidthRequestModal from '../components/Reseller/BandwidthRequestModal';
import EditBandwidthRequestModal from '../components/Reseller/EditBandwidthRequestModal';
import { confirmAction } from '../utils/confirm';
import { notify } from '../utils/notify';
import { t } from '../i18n';
import {
  BW_CHANNELS,
  PARTNER_TAB_LIST,
  bwCurrentKey,
  bwRateKey,
  formatMoney,
  hasPermission,
  normalizeBwLabel,
  num,
} from '../constants/partnerConstants';
import '../styles/BandwidthHub.css';

const datePart = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const timePart = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
};

const RequestsAdmin = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [queueSearch, setQueueSearch] = useState('');
  const [partnerFilter, setPartnerFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [changeFilter, setChangeFilter] = useState('');
  const [editingRequest, setEditingRequest] = useState(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const { data: meData } = useQuery({
    queryKey: ['me'],
    queryFn: async () => (await apiClient.get('/api/auth/me')).data,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const user = meData?.user || null;
  const canReview = useMemo(() => hasPermission(user, 'reseller.requests.review'), [user]);
  const canEngineer = useMemo(() => hasPermission(user, 'reseller.tasks.manage'), [user]);
  const canReport = useMemo(() => hasPermission(user, 'reseller.bandwidth_report.view'), [user]);
  const canCreate = useMemo(() => hasPermission(user, 'reseller.requests.create'), [user]);

  const availableTabs = useMemo(() => {
    const tabs = [];
    if (canReview) tabs.push({ key: 'pending', labelKey: 'bwHub.tabPending', icon: 'fas fa-hourglass-half' });
    if (canEngineer) tabs.push({ key: 'engineer', labelKey: 'bwHub.tabEngineer', icon: 'fas fa-wrench' });
    if (canReport) tabs.push({ key: 'report', labelKey: 'bwHub.tabReport', icon: 'fas fa-chart-bar' });
    if (canCreate) tabs.push({ key: 'new', labelKey: 'bwHub.tabNewRequest', icon: 'fas fa-plus-circle' });
    return tabs;
  }, [canReview, canEngineer, canReport, canCreate]);

  const urlTab = searchParams.get('tab') || '';
  const urlResellerId = searchParams.get('reseller_id') || '';

  const activeTab = useMemo(() => {
    if (urlTab && availableTabs.some((tb) => tb.key === urlTab)) return urlTab;
    return availableTabs[0]?.key || 'pending';
  }, [urlTab, availableTabs]);

  const switchTab = (nextKey) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', nextKey);
        return next;
      },
      { replace: true },
    );
  };

  const loadApprovals = useCallback(async () => {
    if (!canReview) return;
    setLoading(true);
    try {
      const data = await getBandwidthRequests(statusFilter);
      const list = Array.isArray(data) ? data : [];
      setRows(list);
      if (statusFilter === 'pending') {
        setPendingCount(list.length);
      }
    } catch (err) {
      if (err?.response?.status !== 403) {
        notify.error(err?.response?.data?.message || err?.message || 'Failed to load bandwidth requests');
      }
    } finally {
      setLoading(false);
    }
  }, [canReview, statusFilter]);

  useEffect(() => {
    if (activeTab === 'pending' && canReview) {
      loadApprovals();
    } else if (canReview) {
      getBandwidthRequests('pending', { limit: 500 })
        .then((data) => setPendingCount(Array.isArray(data) ? data.length : 0))
        .catch(() => {});
    }
  }, [activeTab, canReview, loadApprovals, refreshToken]);

  const filteredRows = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (partnerFilter && String(row.partner_type || '').toLowerCase() !== partnerFilter) {
        return false;
      }
      if (channelFilter && normalizeBwLabel(row.bw_type) !== channelFilter) {
        return false;
      }
      if (changeFilter && String(row.change_type || '').toLowerCase() !== changeFilter) {
        return false;
      }
      if (q) {
        const hay = [
          row.reseller_name,
          row.company_name,
          row.pop_location,
          row.reseller_code,
          row.reason,
          row.admin_note,
          row.requested_by_name,
          row.approved_by_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, queueSearch, partnerFilter, channelFilter, changeFilter]);

  const hasActiveQueueFilters = Boolean(
    queueSearch.trim() || partnerFilter || channelFilter || changeFilter,
  );

  const resetQueueFilters = () => {
    setQueueSearch('');
    setPartnerFilter('');
    setChannelFilter('');
    setChangeFilter('');
  };

  const groups = useMemo(() => {
    const map = new Map();
    filteredRows.forEach((row) => {
      const key = String(row.reseller_id);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    });
    return Array.from(map.entries());
  }, [filteredRows]);

  const summary = useMemo(() => {
    const totalImpact = groups.reduce((acc, [, list]) => {
      const first = list[0] || {};
      return acc + list.reduce((sum, req) => {
        const rate = num(first[bwRateKey(req.bw_type)]);
        const delta = num(req.requested_bw_mbps) * rate;
        return sum + (String(req.change_type || '').toLowerCase() === 'decrease' ? -delta : delta);
      }, 0);
    }, 0);
    return { requestCount: filteredRows.length, resellerCount: groups.length, totalImpact };
  }, [filteredRows, groups]);

  const singleAction = async (id, status) => {
    const titleMap = {
      approved: 'Approve this request?',
      rejected: 'Reject this request?',
      pending: 'Move this request back to pending?',
    };
    if (!(await confirmAction({ title: titleMap[status] || 'Please confirm', danger: status === 'rejected' }))) return;
    setBusyKey(`${id}-${status}`);
    try {
      await reviewBandwidthRequest(id, status);
      notify.success(status === 'approved' ? 'Approved successfully' : status === 'rejected' ? 'Rejected successfully' : 'Moved to pending');
      await loadApprovals();
      setRefreshToken((n) => n + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || err?.message || 'Action failed');
    } finally {
      setBusyKey('');
    }
  };

  const handleCancelPending = async (req) => {
    const channelLabel = normalizeBwLabel(req.bw_type);
    const sign = String(req.change_type || '').toLowerCase() === 'decrease' ? '-' : '+';
    if (
      !(await confirmAction({
        title: t('bwHub.confirmCancelTitle'),
        text: `${req.reseller_name || ''} · ${channelLabel} ${sign}${num(req.requested_bw_mbps)} Mbps`,
        danger: true,
      }))
    ) {
      return;
    }
    setBusyKey(`${req.id}-cancel`);
    try {
      await cancelBandwidthRequest(req.id);
      notify.success(t('bwHub.cancelSuccess'));
      await loadApprovals();
      setRefreshToken((n) => n + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || err?.message || 'Failed to cancel request');
    } finally {
      setBusyKey('');
    }
  };

  const batchAction = async (resellerId, status) => {
    const confirmText = status === 'approved'
      ? 'Approve all pending requests for this partner?'
      : status === 'rejected'
        ? 'Reject all requests for this partner?'
        : 'Move these rejected requests back to pending?';
    if (!(await confirmAction({ title: confirmText, danger: status === 'rejected' }))) return;
    const list = filteredRows.filter((r) => String(r.reseller_id) === String(resellerId));
    if (!list.length) return;
    setBusyKey(`batch-${resellerId}-${status}`);
    try {
      const results = await Promise.allSettled(
        list.map((item) => reviewBandwidthRequest(item.id, status)),
      );
      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failResult = results.find((r) => r.status === 'rejected');
      if (okCount > 0) {
        notify.success(`${okCount} request(s) updated successfully`);
      }
      if (failResult) {
        notify.error(
          failResult.reason?.response?.data?.message ||
            failResult.reason?.message ||
            'Some requests could not be updated',
        );
      }
      await loadApprovals();
      setRefreshToken((n) => n + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || err?.message || 'Batch action failed');
    } finally {
      setBusyKey('');
    }
  };

  const lanes = [
    { key: 'pending', label: t('bwHub.lanePending'), desc: t('bwHub.lanePendingDesc'), icon: 'fa-hourglass-half' },
    { key: 'approved', label: t('bwHub.laneApproved'), desc: t('bwHub.laneApprovedDesc'), icon: 'fa-circle-check' },
    { key: 'rejected', label: t('bwHub.laneRejected'), desc: t('bwHub.laneRejectedDesc'), icon: 'fa-rotate-left' },
  ];

  return (
    <div className="bw-shell">
      <div className="bw-container">
        {/* Header */}
        <header className="bw-header">
          <div className="bw-header-title">
            <div className="bw-header-icon" aria-hidden="true">
              <i className="fas fa-sliders" />
            </div>
            <div>
              <p className="bw-eyebrow">{t('bwHub.eyebrow')}</p>
              <h1 className="bw-title">{t('bwHub.title')}</h1>
              <p className="bw-subtitle">{t('bwHub.subtitle')}</p>
            </div>
          </div>
        </header>

        {/* Unified Hub Tabs */}
        {availableTabs.length > 0 && (
          <nav className="bw-tabs-bar no-print" role="tablist" aria-label="Bandwidth hub sections">
            {availableTabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`bw-tab ${isActive ? 'is-active' : ''}`}
                  onClick={() => switchTab(tab.key)}
                >
                  <i className={tab.icon} aria-hidden="true" />
                  <span>{t(tab.labelKey)}</span>
                  {tab.key === 'pending' && pendingCount > 0 && (
                    <span className="bw-tab-badge">({pendingCount})</span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Tab 1: Admin Approval Queue */}
        {activeTab === 'pending' && canReview && (
          <div className="d-flex flex-column gap-3">
            {/* Flat Hairline 4-column Metric Strip */}
            <section className="bw-kpi-grid">
              <div className="bw-kpi-card">
                <div className="bw-kpi-label">{t('bwHub.statRequests')}</div>
                <div className="bw-kpi-value">{summary.requestCount}</div>
                <div className="bw-kpi-meta">{lanes.find((l) => l.key === statusFilter)?.label}</div>
              </div>
              <div className="bw-kpi-card">
                <div className="bw-kpi-label">{t('bwHub.statResellers')}</div>
                <div className="bw-kpi-value">{summary.resellerCount}</div>
                <div className="bw-kpi-meta">{lanes.find((l) => l.key === statusFilter)?.desc}</div>
              </div>
              <div className="bw-kpi-card">
                <div className="bw-kpi-label">{t('bwHub.statBillImpact')}</div>
                <div className={`bw-kpi-value ${summary.totalImpact >= 0 ? 'is-positive' : 'is-negative'}`}>
                  {summary.totalImpact >= 0 ? '+' : ''}
                  {summary.totalImpact.toLocaleString('en-US', { maximumFractionDigits: 0 })} ৳
                </div>
                <div className="bw-kpi-meta">Monthly delta</div>
              </div>
              <div className="bw-kpi-card">
                <div className="bw-kpi-label">Queue Lane</div>
                <div className="bw-segmented mt-1">
                  {lanes.map((lane) => (
                    <button
                      key={lane.key}
                      type="button"
                      className={`bw-seg-btn ${statusFilter === lane.key ? 'is-active' : ''}`}
                      onClick={() => setStatusFilter(lane.key)}
                    >
                      {lane.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Queue Search & Filter Toolbar */}
            <section className="bw-toolbar no-print">
              <div className="bw-field bw-field--grow">
                <label className="bw-field-label" htmlFor="bwQueueSearch">
                  {t('bwHub.reportSearch')}
                </label>
                <input
                  id="bwQueueSearch"
                  type="text"
                  className="bw-input"
                  placeholder={t('bwHub.queueSearchPlaceholder')}
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                />
              </div>
              <div className="bw-field">
                <label className="bw-field-label" htmlFor="bwQueuePartnerType">
                  {t('bwHub.reportPartnerType')}
                </label>
                <select
                  id="bwQueuePartnerType"
                  className="bw-select"
                  value={partnerFilter}
                  onChange={(e) => setPartnerFilter(e.target.value)}
                >
                  <option value="">{t('bwHub.allPartnersFilter')}</option>
                  {PARTNER_TAB_LIST.map((pt) => (
                    <option key={pt.key} value={pt.key}>
                      {pt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="bw-field">
                <label className="bw-field-label" htmlFor="bwQueueChannel">
                  {t('bwHub.reportBwType')}
                </label>
                <select
                  id="bwQueueChannel"
                  className="bw-select"
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                >
                  <option value="">{t('bwHub.allChannelsFilter')}</option>
                  {BW_CHANNELS.map((ch) => (
                    <option key={ch.short} value={ch.short}>
                      {ch.short}
                    </option>
                  ))}
                </select>
              </div>
              <div className="bw-field">
                <label className="bw-field-label" htmlFor="bwQueueChange">
                  {t('bwHub.reportChangeType')}
                </label>
                <select
                  id="bwQueueChange"
                  className="bw-select"
                  value={changeFilter}
                  onChange={(e) => setChangeFilter(e.target.value)}
                >
                  <option value="">{t('bwHub.allActionsFilter')}</option>
                  <option value="increase">{t('bwHub.actionIncrease')}</option>
                  <option value="decrease">{t('bwHub.actionDecrease')}</option>
                </select>
              </div>
              {hasActiveQueueFilters && (
                <div className="bw-toolbar-actions">
                  <button
                    type="button"
                    className="bw-btn bw-btn-ghost bw-btn-sm"
                    onClick={resetQueueFilters}
                  >
                    <i className="fas fa-rotate-left" aria-hidden="true" />
                    <span>{t('bwHub.resetFilters')}</span>
                  </button>
                </div>
              )}
            </section>

            {loading ? (
              <div className="bw-empty">
                <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                <strong>{t('app.loading')}</strong>
              </div>
            ) : groups.length === 0 ? (
              <div className="bw-empty">
                <i className={`fas ${lanes.find((l) => l.key === statusFilter)?.icon || 'fa-check'}`} aria-hidden="true" />
                <strong>{t('bwHub.emptyLaneTitle')}</strong>
                <span>{t('bwHub.emptyLaneHint')}</span>
              </div>
            ) : (
              <div className="bw-cards-grid">
                {groups.map(([resellerId, list]) => {
                  const first = list[0] || {};
                  const totalImpact = list.reduce((acc, req) => {
                    const rate = num(first[bwRateKey(req.bw_type)]);
                    const cost = num(req.requested_bw_mbps) * rate;
                    return acc + (String(req.change_type || '').toLowerCase() === 'decrease' ? -cost : cost);
                  }, 0);

                  return (
                    <article className="bw-batch-card" key={resellerId}>
                      <div className="bw-batch-head">
                        <div>
                          <Link to={`/reseller-profile/${resellerId}`} className="bw-batch-title">
                            {first.reseller_name || `Partner #${resellerId}`}
                          </Link>
                          <div className="bw-batch-meta">
                            {first.reseller_code && <span className="bw-mono">{first.reseller_code}</span>}
                            {first.company_name && <span>{first.company_name}</span>}
                            {first.pop_location && (
                              <>
                                <span>·</span>
                                <span>{first.pop_location}</span>
                              </>
                            )}
                            <span>·</span>
                            <span className="bw-tabular">
                              {datePart(first.created_at)} {timePart(first.created_at)}
                            </span>
                            <span>·</span>
                            <span>{list.length} item(s)</span>
                          </div>
                        </div>

                        <div className="bw-batch-actions">
                          {statusFilter === 'rejected' ? (
                            <button
                              type="button"
                              className="bw-btn bw-btn-warn bw-btn-sm"
                              disabled={busyKey.startsWith(`batch-${resellerId}`)}
                              onClick={() => batchAction(resellerId, 'pending')}
                            >
                              <i className="fas fa-rotate-left" aria-hidden="true" />
                              <span>{t('bwHub.undoRejectAll')}</span>
                            </button>
                          ) : (
                            <>
                              {statusFilter !== 'approved' && (
                                <button
                                  type="button"
                                  className="bw-btn bw-btn-success bw-btn-sm"
                                  disabled={busyKey.startsWith(`batch-${resellerId}`)}
                                  onClick={() => batchAction(resellerId, 'approved')}
                                >
                                  <i className="fas fa-check-double" aria-hidden="true" />
                                  <span>{t('bwHub.approveAll')}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="bw-btn bw-btn-danger bw-btn-sm"
                                disabled={busyKey.startsWith(`batch-${resellerId}`)}
                                onClick={() => batchAction(resellerId, 'rejected')}
                              >
                                <i className="fas fa-ban" aria-hidden="true" />
                                <span>{t('bwHub.rejectAll')}</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="bw-table-wrap">
                        <table className="bw-table">
                          <thead>
                            <tr>
                              <th>{t('bwHub.queueColChannel')}</th>
                              <th>{t('bwHub.queueColChange')}</th>
                              <th className="bw-num-col">{t('bwHub.queueColImpact')}</th>
                              <th>{t('bwHub.queueColSchedule')}</th>
                              <th className="bw-num-col">{t('bwHub.queueColActions')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {list.map((req) => {
                              const up = String(req.change_type || '').toLowerCase() !== 'decrease';
                              const eff = req.requested_effective_date ? datePart(req.requested_effective_date) : 'Immediate';
                              const engSt = String(req.engineer_status || 'pending').toLowerCase();
                              const isApplied = engSt === 'implemented' || engSt === 'approved';

                              const delta = num(req.requested_bw_mbps);
                              const curVal = num(req[bwCurrentKey(req.bw_type)]);
                              const nextVal = Math.max(0, up ? curVal + delta : curVal - delta);
                              const lineRate = num(first[bwRateKey(req.bw_type)]);
                              const lineImpact = (up ? delta : -delta) * lineRate;

                              return (
                                <tr key={req.id}>
                                  <td>
                                    <div className="d-flex flex-column gap-1 align-items-start">
                                      <span className="bw-tag bw-tag-channel">{normalizeBwLabel(req.bw_type)}</span>
                                      {statusFilter === 'approved' && (
                                        <span className={`bw-tag ${isApplied ? 'bw-tag-up' : 'bw-tag-warn'}`}>
                                          {isApplied ? t('bwHub.appliedTag') : t('bwHub.queuedTag')}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="bw-tabular">
                                    <div className={`bw-tag ${up ? 'bw-tag-up' : 'bw-tag-down'}`}>
                                      {`${up ? '+' : '-'}${delta} Mbps`}
                                    </div>
                                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                                      {curVal} → {nextVal} M
                                    </div>
                                  </td>
                                  <td
                                    className="bw-num-col bw-tabular"
                                    style={{
                                      fontWeight: 600,
                                      color: lineImpact >= 0 ? 'var(--bw-success-fg)' : 'var(--bw-danger-fg)',
                                    }}
                                  >
                                    {lineRate > 0 ? `${lineImpact >= 0 ? '+' : ''}${formatMoney(lineImpact)} ৳` : '—'}
                                  </td>
                                  <td>
                                    <div className="bw-tabular" style={{ fontSize: '0.8rem' }}>{eff}</div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                      {req.reason || req.admin_note || t('bwHub.noNote')}
                                    </div>
                                    {(req.requested_by_name || req.approved_by_name) && (
                                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                                        {req.requested_by_name && (
                                          <span>
                                            {t('bwHub.requestedBy')}: <strong>{req.requested_by_name}</strong>
                                          </span>
                                        )}
                                        {req.requested_by_name && req.approved_by_name && ' · '}
                                        {req.approved_by_name && (
                                          <span>
                                            {t('bwHub.approvedBy')}: <strong>{req.approved_by_name}</strong>
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="bw-num-col">
                                    <div className="d-inline-flex gap-1">
                                      {statusFilter === 'rejected' ? (
                                        <button
                                          type="button"
                                          className="bw-btn bw-btn-warn bw-btn-sm"
                                          title={t('bwHub.undoReject')}
                                          disabled={busyKey === `${req.id}-pending` || busyKey.startsWith(`batch-${resellerId}`)}
                                          onClick={() => singleAction(req.id, 'pending')}
                                        >
                                          <i className="fas fa-rotate-left" aria-hidden="true" />
                                        </button>
                                      ) : (
                                        <>
                                          {statusFilter === 'pending' && (
                                            <>
                                              <button
                                                type="button"
                                                className="bw-btn bw-btn-success bw-btn-sm"
                                                title={t('bwHub.approveSingle')}
                                                disabled={busyKey === `${req.id}-approved` || busyKey.startsWith(`batch-${resellerId}`)}
                                                onClick={() => singleAction(req.id, 'approved')}
                                              >
                                                <i className="fas fa-check" aria-hidden="true" />
                                              </button>
                                              <button
                                                type="button"
                                                className="bw-btn bw-btn-ghost bw-btn-sm"
                                                title={t('bwHub.editRequest')}
                                                disabled={busyKey.startsWith(`batch-${resellerId}`)}
                                                onClick={() => setEditingRequest(req)}
                                              >
                                                <i className="fas fa-pen" aria-hidden="true" />
                                              </button>
                                            </>
                                          )}
                                          <button
                                            type="button"
                                            className="bw-btn bw-btn-danger bw-btn-sm"
                                            title={t('bwHub.rejectSingle')}
                                            disabled={busyKey === `${req.id}-rejected` || busyKey.startsWith(`batch-${resellerId}`)}
                                            onClick={() => singleAction(req.id, 'rejected')}
                                          >
                                            <i className="fas fa-xmark" aria-hidden="true" />
                                          </button>
                                          {statusFilter === 'pending' && (
                                            <button
                                              type="button"
                                              className="bw-btn bw-btn-ghost bw-btn-sm"
                                              title={t('bwHub.cancelRequest')}
                                              disabled={busyKey === `${req.id}-cancel` || busyKey.startsWith(`batch-${resellerId}`)}
                                              onClick={() => handleCancelPending(req)}
                                            >
                                              <i className="fas fa-trash" aria-hidden="true" />
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="bw-batch-foot">
                        <span style={{ color: 'var(--text-muted)' }}>{t('bwHub.billMovementLabel')}</span>
                        <strong
                          className="bw-tabular"
                          style={{ color: totalImpact >= 0 ? 'var(--bw-success-fg)' : 'var(--bw-danger-fg)' }}
                        >
                          {`${totalImpact >= 0 ? '+' : ''}${totalImpact.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ৳`}
                        </strong>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Engineer Implementation Queue */}
        {activeTab === 'engineer' && canEngineer && (
          <BandwidthEngineerPanel
            refreshToken={refreshToken}
            onApplied={() => setRefreshToken((n) => n + 1)}
          />
        )}

        {/* Tab 3: Bandwidth Audit Report */}
        {activeTab === 'report' && canReport && (
          <BandwidthReportPanel refreshToken={refreshToken} />
        )}

        {/* Tab 4: Request Bandwidth (Split-pane Capacity Workbench; direct target for /request-bw) */}
        {activeTab === 'new' && canCreate && (
          <BandwidthRequestModal
            inline
            isOpen
            initialResellerId={urlResellerId}
            canReview={canReview}
            currentUserId={user?.id}
            refreshToken={refreshToken}
            onSubmitted={() => setRefreshToken((n) => n + 1)}
            onChanged={() => setRefreshToken((n) => n + 1)}
          />
        )}

        {/* Modal for Editing Pending Bandwidth Request */}
        <EditBandwidthRequestModal
          request={editingRequest}
          onClose={() => setEditingRequest(null)}
          onSaved={() => {
            loadApprovals();
            setRefreshToken((n) => n + 1);
          }}
        />
      </div>
    </div>
  );
};

export default RequestsAdmin;
