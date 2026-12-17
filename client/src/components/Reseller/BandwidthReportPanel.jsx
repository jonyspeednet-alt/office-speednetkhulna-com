import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBandwidthReport } from '../../services/resellerService';
import { exportBandwidthReportExcel } from '../../utils/bandwidthReportExcel';
import { formatDateTime } from '../../utils/formatters';
import { notify } from '../../utils/notify';
import { t } from '../../i18n';
import {
  BW_CHANNELS,
  PARTNER_TABS,
  PARTNER_TAB_LIST,
  normalizeBwLabel,
  num,
} from '../../constants/partnerConstants';

const PARTNER_LABELS = Object.fromEntries(
  Object.entries(PARTNER_TABS).map(([k, v]) => [k, v.label]),
);

const fmtDate = (v) => {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const getDefaultMonthRange = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` };
};

const INITIAL_FILTERS = {
  ...getDefaultMonthRange(),
  date_by: 'effective',
  engineer_status: 'all',
  partner_type: 'all',
  bw_type: 'all',
  change_type: 'all',
  search: '',
};

const renderNotes = (row) => {
  const tech = String(row.tech_note || '').trim();
  const admin = String(row.admin_note || '').trim();
  const reqNote = String(row.reseller_note || '').trim();
  const reqActor = String(row.requested_by_name || '').trim() || (row.requested_by == null ? 'Partner Portal' : '');
  const apprActor = String(row.approved_by_name || '').trim();
  const implActor = String(row.implemented_by_name || '').trim();

  const items = [];
  if (tech) {
    items.push({
      label: 'Tech',
      text: tech,
      meta: [implActor, formatDateTime(row.implemented_at)].filter(Boolean).join(' · '),
    });
  }
  if (admin && admin !== tech) {
    items.push({
      label: 'Admin',
      text: admin,
      meta: [apprActor, formatDateTime(row.approved_at)].filter(Boolean).join(' · '),
    });
  }
  if (reqNote && reqNote !== admin && reqNote !== tech) {
    items.push({
      label: 'Req',
      text: reqNote,
      meta: [reqActor, formatDateTime(row.created_at)].filter(Boolean).join(' · '),
    });
  }
  if (!items.length) return <span className="text-muted">—</span>;

  return (
    <div className="d-flex flex-column gap-1">
      {items.map((it) => (
        <div key={it.label} style={{ fontSize: '0.8rem' }}>
          <strong>{it.label}:</strong> {it.text}
          {it.meta && (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {it.meta}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

const renderActors = (row) => {
  const reqBy = String(row.requested_by_name || '').trim() || (row.requested_by == null ? 'Partner Portal' : '');
  const reqAt = formatDateTime(row.created_at);
  const apprBy = String(row.approved_by_name || '').trim();
  const apprAt = formatDateTime(row.approved_at);
  const implBy = String(row.implemented_by_name || '').trim();
  const implAt = formatDateTime(row.implemented_at);

  if (!reqBy && !reqAt && !apprBy && !apprAt && !implBy && !implAt) {
    return <span className="text-muted">—</span>;
  }

  return (
    <div className="d-flex flex-column gap-1" style={{ fontSize: '0.78rem' }}>
      {(reqBy || reqAt) && (
        <div>
          <strong>Req:</strong> {reqBy || '—'}
          {reqAt && <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{reqAt}</div>}
        </div>
      )}
      {(apprBy || apprAt) && (
        <div>
          <strong>Appr:</strong> {apprBy || 'Admin'}
          {apprAt && <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{apprAt}</div>}
        </div>
      )}
      {(implBy || implAt) && (
        <div>
          <strong>Impl:</strong> {implBy || 'Engineer'}
          {implAt && <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{implAt}</div>}
        </div>
      )}
    </div>
  );
};

const BandwidthReportPanel = ({ refreshToken = 0 }) => {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [report, setReport] = useState({ rows: [], summary: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState('grouped');

  const fetchReport = useCallback(async (activeFilters) => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      Object.entries(activeFilters).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) {
          params[k] = v;
        }
      });
      const data = await getBandwidthReport(params);
      setReport({
        rows: Array.isArray(data?.rows) ? data.rows : [],
        summary: data?.summary || null,
      });
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to load bandwidth report');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(INITIAL_FILTERS);
  }, [fetchReport, refreshToken]);

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleApplyFilters = (e) => {
    e.preventDefault();
    fetchReport(filters);
  };

  const handleReset = () => {
    const reset = { ...INITIAL_FILTERS };
    setFilters(reset);
    fetchReport(reset);
  };

  const applyPreset = (preset) => {
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    let next;
    if (preset === 'this_month') {
      next = { ...filters, ...getDefaultMonthRange() };
    } else if (preset === 'last_30') {
      const past = new Date(now);
      past.setDate(past.getDate() - 30);
      next = { ...filters, from: past.toISOString().slice(0, 10), to };
    } else {
      next = { ...filters, from: '', to: '' };
    }
    setFilters(next);
    fetchReport(next);
  };

  const groupedClients = useMemo(() => {
    const map = new Map();
    for (const r of report.rows) {
      const rid = Number(r.reseller_id);
      if (!map.has(rid)) {
        map.set(rid, {
          reseller_id: rid,
          reseller_code: r.reseller_code || '',
          reseller_name: r.reseller_name || 'Unknown',
          company_name: r.company_name || '',
          pop_location: r.pop_location || '',
          partner_type: r.partner_type || 'distribution_partner',
          tasks: [],
          total_tasks: 0,
          implemented_tasks: 0,
          pending_tasks: 0,
          increase_mbps: 0,
          decrease_mbps: 0,
          net_mbps: 0,
          bw_map: new Map(),
        });
      }
      const g = map.get(rid);
      g.tasks.push(r);
      g.total_tasks += 1;
      const isDone = ['implemented', 'approved'].includes(String(r.engineer_status || '').toLowerCase());
      if (isDone) g.implemented_tasks += 1;
      else g.pending_tasks += 1;

      const amt = num(r.requested_bw_mbps);
      const isDec = String(r.change_type || '').toLowerCase() === 'decrease';
      if (isDec) g.decrease_mbps += amt;
      else g.increase_mbps += amt;
      g.net_mbps = g.increase_mbps - g.decrease_mbps;

      const bwKey = normalizeBwLabel(r.bw_type);
      const bwEntry = g.bw_map.get(bwKey) || { inc: 0, dec: 0 };
      if (isDec) bwEntry.dec += amt;
      else bwEntry.inc += amt;
      g.bw_map.set(bwKey, bwEntry);
    }

    const list = Array.from(map.values()).map((g) => {
      const bwBreakdown = Array.from(g.bw_map.entries()).map(([k, v]) => ({
        bw: k,
        inc: v.inc,
        dec: v.dec,
        net: v.inc - v.dec,
      }));
      const bwNetMap = {};
      bwBreakdown.forEach((b) => {
        bwNetMap[b.bw] = b.net;
      });
      return {
        ...g,
        bw_breakdown: bwBreakdown,
        bw_net_map: bwNetMap,
        bw_summary: bwBreakdown
          .map((b) => {
            const netStr = `${b.net >= 0 ? '+' : ''}${b.net}`;
            if (b.inc > 0 && b.dec > 0) {
              return `${b.bw}: ${netStr} (+${b.inc}/-${b.dec})`;
            }
            return `${b.bw}: ${netStr}`;
          })
          .join(', '),
      };
    });

    list.sort((a, b) => a.reseller_name.localeCompare(b.reseller_name));
    return list;
  }, [report.rows]);

  const exportToExcel = async () => {
    if (!report.rows.length) {
      notify.error('No rows to export');
      return;
    }
    try {
      await exportBandwidthReportExcel({
        groupedClients,
        totalTasks: report.rows.length,
        filters,
        partnerLabels: PARTNER_LABELS,
        bwLabel: normalizeBwLabel,
      });
    } catch (err) {
      notify.error(err?.message || 'Failed to export Excel');
    }
  };

  const summary = report.summary || {
    total_tasks: 0,
    pending_tasks: 0,
    implemented_tasks: 0,
    total_increase_mbps: 0,
    total_decrease_mbps: 0,
    net_change_mbps: 0,
    unique_resellers: 0,
    by_bw_type: [],
  };

  const renderStatus = (row, isDone) => {
    const implAt = formatDateTime(row.implemented_at);
    const apprAt = formatDateTime(row.approved_at);
    return (
      <div className="d-flex flex-column align-items-start gap-1">
        <span className={`bw-tag ${isDone ? 'bw-tag-up' : 'bw-tag-warn'}`}>
          {isDone ? t('bwHub.reportImplemented') : t('bwHub.reportPending')}
        </span>
        {isDone && implAt ? (
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{implAt}</span>
        ) : !isDone && apprAt ? (
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Appr: {apprAt}</span>
        ) : null}
      </div>
    );
  };

  return (
    <div className="d-flex flex-column gap-3">
      {/* Filter Form */}
      <form className="bw-toolbar no-print" onSubmit={handleApplyFilters}>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportFrom')}</label>
          <input
            type="date"
            className="bw-input"
            value={filters.from}
            onChange={(e) => handleFilterChange('from', e.target.value)}
          />
        </div>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportTo')}</label>
          <input
            type="date"
            className="bw-input"
            value={filters.to}
            onChange={(e) => handleFilterChange('to', e.target.value)}
          />
        </div>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportDateBasis')}</label>
          <select
            className="bw-select"
            value={filters.date_by}
            onChange={(e) => handleFilterChange('date_by', e.target.value)}
          >
            <option value="effective">{t('bwHub.reportBasisEffective')}</option>
            <option value="created">{t('bwHub.reportBasisCreated')}</option>
          </select>
        </div>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportStatus')}</label>
          <select
            className="bw-select"
            value={filters.engineer_status}
            onChange={(e) => handleFilterChange('engineer_status', e.target.value)}
          >
            <option value="all">{t('bwHub.reportAllTasks')}</option>
            <option value="pending">{t('bwHub.reportPending')}</option>
            <option value="implemented">{t('bwHub.reportImplemented')}</option>
          </select>
        </div>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportPartnerType')}</label>
          <select
            className="bw-select"
            value={filters.partner_type}
            onChange={(e) => handleFilterChange('partner_type', e.target.value)}
          >
            <option value="all">{t('bwHub.reportAllPartners')}</option>
            {PARTNER_TAB_LIST.map((pt) => (
              <option key={pt.key} value={pt.key}>
                {pt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportBwType')}</label>
          <select
            className="bw-select"
            value={filters.bw_type}
            onChange={(e) => handleFilterChange('bw_type', e.target.value)}
          >
            <option value="all">{t('bwHub.reportAllTypes')}</option>
            {BW_CHANNELS.map((ch) => (
              <option key={ch.param} value={ch.param}>
                {ch.short}
              </option>
            ))}
          </select>
        </div>
        <div className="bw-field">
          <label className="bw-field-label">{t('bwHub.reportChangeType')}</label>
          <select
            className="bw-select"
            value={filters.change_type}
            onChange={(e) => handleFilterChange('change_type', e.target.value)}
          >
            <option value="all">{t('bwHub.reportAllActions')}</option>
            <option value="increase">{t('bwHub.reportIncrease')}</option>
            <option value="decrease">{t('bwHub.reportDecrease')}</option>
          </select>
        </div>
        <div className="bw-field bw-field--grow">
          <label className="bw-field-label">{t('bwHub.reportSearch')}</label>
          <input
            type="search"
            className="bw-input"
            placeholder={t('bwHub.reportSearchPlaceholder')}
            value={filters.search}
            onChange={(e) => handleFilterChange('search', e.target.value)}
          />
        </div>
        <div className="bw-toolbar-actions">
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => applyPreset('this_month')}>
            {t('bwHub.presetThisMonth')}
          </button>
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => applyPreset('last_30')}>
            {t('bwHub.presetLast30')}
          </button>
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => applyPreset('all_time')}>
            {t('bwHub.presetAllTime')}
          </button>
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={handleReset}>
            {t('bwHub.resetFilters')}
          </button>
          <button type="submit" className="bw-btn bw-btn-primary bw-btn-sm" disabled={loading}>
            <i className="fas fa-filter" aria-hidden="true" />
            <span>{loading ? '...' : t('bwHub.applyFilters')}</span>
          </button>
        </div>
      </form>

      {error && <div className="bw-alert" role="alert">{error}</div>}

      {/* KPI Strip */}
      <section className="bw-kpi-grid">
        <div className="bw-kpi-card">
          <div className="bw-kpi-label">{t('bwHub.kpiTotalTasks')}</div>
          <div className="bw-kpi-value">{summary.total_tasks}</div>
          <div className="bw-kpi-meta">{t('bwHub.kpiUniqueResellers', { count: summary.unique_resellers })}</div>
        </div>
        <div className="bw-kpi-card">
          <div className="bw-kpi-label">{t('bwHub.kpiImplStatus')}</div>
          <div className="bw-kpi-value is-positive">{summary.implemented_tasks}</div>
          <div className="bw-kpi-meta">
            {t('bwHub.reportImplemented')} · {summary.pending_tasks} {t('bwHub.reportPending')}
          </div>
        </div>
        <div className="bw-kpi-card">
          <div className="bw-kpi-label">{t('bwHub.kpiTotalUpgrade')}</div>
          <div className="bw-kpi-value is-positive">+{num(summary.total_increase_mbps).toLocaleString()} Mbps</div>
          <div className="bw-kpi-meta">{t('bwHub.reportIncrease')}</div>
        </div>
        <div className="bw-kpi-card">
          <div className="bw-kpi-label">{t('bwHub.kpiTotalDowngrade')}</div>
          <div className="bw-kpi-value is-negative">-{num(summary.total_decrease_mbps).toLocaleString()} Mbps</div>
          <div className="bw-kpi-meta">
            {t('bwHub.kpiNetChange')} {summary.net_change_mbps >= 0 ? '+' : ''}{num(summary.net_change_mbps).toLocaleString()} Mbps
          </div>
        </div>
      </section>

      {/* Breakdown by BW Type */}
      {Array.isArray(summary.by_bw_type) && summary.by_bw_type.length > 0 && (
        <div className="bw-breakdown-strip">
          {summary.by_bw_type.map((item) => {
            const net = num(item.increase_mbps) - num(item.decrease_mbps);
            return (
              <div key={item.bw_type} className="bw-breakdown-item">
                <strong>{normalizeBwLabel(item.bw_type)} ({item.count})</strong>
                {' · Net '}
                <span style={{ color: net >= 0 ? 'var(--bw-success-fg)' : 'var(--bw-danger-fg)', fontWeight: 700 }}>
                  {net >= 0 ? '+' : ''}{net} Mbps
                </span>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  +{num(item.increase_mbps)} / -{num(item.decrease_mbps)} Mbps
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Results Header + Mode Actions */}
      <div className="bw-controls-row no-print">
        <div className="bw-segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grouped'}
            className={`bw-seg-btn ${viewMode === 'grouped' ? 'is-active' : ''}`}
            onClick={() => setViewMode('grouped')}
          >
            <i className="fas fa-layer-group" aria-hidden="true" />
            <span>{t('bwHub.reportGrouped')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'flat'}
            className={`bw-seg-btn ${viewMode === 'flat' ? 'is-active' : ''}`}
            onClick={() => setViewMode('flat')}
          >
            <i className="fas fa-list" aria-hidden="true" />
            <span>{t('bwHub.reportFlat')}</span>
          </button>
        </div>

        <div className="bw-header-actions">
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={exportToExcel}>
            <i className="fas fa-file-excel" aria-hidden="true" />
            <span>{t('bwHub.reportExportExcel')}</span>
          </button>
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => window.print()}>
            <i className="fas fa-print" aria-hidden="true" />
            <span>{t('bwHub.reportPrint')}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bw-empty">
          <i className="fas fa-spinner fa-spin" aria-hidden="true" />
          <strong>{t('app.loading')}</strong>
        </div>
      ) : report.rows.length === 0 ? (
        <div className="bw-empty">
          <i className="fas fa-chart-bar" aria-hidden="true" />
          <strong>{t('bwHub.reportNoRows')}</strong>
        </div>
      ) : viewMode === 'grouped' ? (
        <div className="d-flex flex-column gap-3">
          {groupedClients.map((client, cIdx) => (
            <section key={client.reseller_id} className="bw-card">
              <div className="bw-batch-head">
                <div>
                  <div className="d-flex align-items-center flex-wrap gap-2">
                    <span className="bw-tabular text-muted" style={{ fontSize: '0.8rem' }}>#{cIdx + 1}</span>
                    <Link to={`/reseller-profile/${client.reseller_id}`} className="bw-batch-title">
                      {client.reseller_name}
                    </Link>
                    {client.reseller_code && <span className="bw-mono">{client.reseller_code}</span>}
                  </div>
                  <div className="bw-batch-meta">
                    <span>{client.company_name || '-'}</span>
                    <span>·</span>
                    <span>{client.pop_location || '-'}</span>
                    <span>·</span>
                    <span>{PARTNER_LABELS[client.partner_type] || client.partner_type}</span>
                  </div>
                </div>
                <div className="bw-batch-actions">
                  <span className="bw-tag bw-tag-neutral">{client.total_tasks} tasks</span>
                  {client.increase_mbps > 0 && (
                    <span className="bw-tag bw-tag-up">+{client.increase_mbps} Mbps</span>
                  )}
                  {client.decrease_mbps > 0 && (
                    <span className="bw-tag bw-tag-down">-{client.decrease_mbps} Mbps</span>
                  )}
                  <span className="bw-tag bw-tag-channel">
                    Net: {client.net_mbps >= 0 ? '+' : ''}{client.net_mbps} Mbps
                  </span>
                </div>
              </div>

              <div className="bw-table-wrap">
                <table className="bw-table">
                  <thead>
                    <tr>
                      <th>{t('bwHub.reportBwType')}</th>
                      <th>{t('bwHub.reportChangeType')}</th>
                      <th className="bw-num-col">{t('bwHub.colAmount')}</th>
                      <th>{t('bwHub.effectiveDate')}</th>
                      <th>{t('bwHub.reportStatus')}</th>
                      <th>Actors</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {client.tasks.map((row) => {
                      const isDone = ['implemented', 'approved'].includes(String(row.engineer_status || '').toLowerCase());
                      const isDecrease = String(row.change_type || '').toLowerCase() === 'decrease';
                      return (
                        <tr key={row.id}>
                          <td><span className="bw-tag bw-tag-channel">{normalizeBwLabel(row.bw_type)}</span></td>
                          <td>
                            <span className={`bw-tag ${isDecrease ? 'bw-tag-down' : 'bw-tag-up'}`}>
                              {isDecrease ? t('bwHub.reportDecrease') : t('bwHub.reportIncrease')}
                            </span>
                          </td>
                          <td className="bw-num-col bw-tabular"><strong>{num(row.requested_bw_mbps)} Mbps</strong></td>
                          <td className="bw-tabular" style={{ fontSize: '0.8rem' }}>
                            {row.implementation_date ? fmtDate(row.implementation_date) : row.requested_effective_date ? fmtDate(row.requested_effective_date) : 'Immediate'}
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Req: {fmtDate(row.created_at)}</div>
                          </td>
                          <td>{renderStatus(row, isDone)}</td>
                          <td>{renderActors(row)}</td>
                          <td>{renderNotes(row)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="bw-card">
          <div className="bw-table-wrap">
            <table className="bw-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Partner</th>
                  <th>{t('bwHub.reportPartnerType')}</th>
                  <th>{t('bwHub.reportBwType')}</th>
                  <th>{t('bwHub.reportChangeType')}</th>
                  <th className="bw-num-col">{t('bwHub.colAmount')}</th>
                  <th>{t('bwHub.effectiveDate')}</th>
                  <th>{t('bwHub.reportStatus')}</th>
                  <th>Actors</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, idx) => {
                  const isDone = ['implemented', 'approved'].includes(String(row.engineer_status || '').toLowerCase());
                  const isDecrease = String(row.change_type || '').toLowerCase() === 'decrease';
                  return (
                    <tr key={row.id}>
                      <td className="bw-tabular text-muted">{idx + 1}</td>
                      <td>
                        <Link to={`/reseller-profile/${row.reseller_id}`} className="bw-batch-title" style={{ fontSize: '0.88rem' }}>
                          {row.reseller_name || 'Unknown'}
                        </Link>
                        <div className="bw-batch-meta">{row.pop_location || '-'}</div>
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{PARTNER_LABELS[row.partner_type] || row.partner_type || '-'}</td>
                      <td><span className="bw-tag bw-tag-channel">{normalizeBwLabel(row.bw_type)}</span></td>
                      <td>
                        <span className={`bw-tag ${isDecrease ? 'bw-tag-down' : 'bw-tag-up'}`}>
                          {isDecrease ? t('bwHub.reportDecrease') : t('bwHub.reportIncrease')}
                        </span>
                      </td>
                      <td className="bw-num-col bw-tabular"><strong>{num(row.requested_bw_mbps)} Mbps</strong></td>
                      <td className="bw-tabular" style={{ fontSize: '0.8rem' }}>
                        {row.implementation_date ? fmtDate(row.implementation_date) : row.requested_effective_date ? fmtDate(row.requested_effective_date) : 'Immediate'}
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Req: {fmtDate(row.created_at)}</div>
                      </td>
                      <td>{renderStatus(row, isDone)}</td>
                      <td>{renderActors(row)}</td>
                      <td>{renderNotes(row)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default BandwidthReportPanel;
