import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBandwidthReport } from '../services/resellerService';
import { exportBandwidthReportExcel } from '../utils/bandwidthReportExcel';
import { formatDateTime } from '../utils/formatters';
import { notify } from '../utils/notify';

const BW_LABELS = {
  iig: 'IIG',
  iig_bw: 'IIG',
  bdix: 'BDIX',
  bdix_bw: 'BDIX',
  ggc: 'GGC',
  ggc_bw: 'GGC',
  fna: 'FNA',
  fna_bw: 'FNA',
  cdn: 'CDN',
  cdn_bw: 'CDN',
  bcdn: 'BCDN',
  bcdn_bw: 'BCDN',
  other: 'BCDN',
  ncdn: 'NCDN',
  ncdn_bw: 'NCDN',
  pni: 'PNI',
  pni_bw: 'PNI',
  nttn: 'NTTN',
  nttn_capacity: 'NTTN',
};

const PARTNER_LABELS = {
  distribution_partner: 'Distribution Partner',
  channel_partner: 'Channel Partner',
  mac_partner: 'Mac Partner',
};

const bwLabel = (raw) => {
  const key = String(raw || '').toLowerCase().trim();
  return BW_LABELS[key] || String(raw || '-').toUpperCase();
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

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
      cls: 'text-dark',
      meta: [implActor, formatDateTime(row.implemented_at)].filter(Boolean).join(' • '),
    });
  }
  if (admin && admin !== tech) {
    items.push({
      label: 'Admin',
      text: admin,
      cls: 'text-primary',
      meta: [apprActor, formatDateTime(row.approved_at)].filter(Boolean).join(' • '),
    });
  }
  if (reqNote && reqNote !== admin && reqNote !== tech) {
    items.push({
      label: 'Req',
      text: reqNote,
      cls: 'text-muted',
      meta: [reqActor, formatDateTime(row.created_at)].filter(Boolean).join(' • '),
    });
  }
  if (!items.length) return <span className="text-muted">—</span>;
  return (
    <div className="d-flex flex-column gap-1">
      {items.map((it) => (
        <div key={it.label} className={it.cls}>
          <div>
            <span className="fw-semibold">{it.label}:</span> {it.text}
          </div>
          {it.meta && (
            <div className="text-muted" style={{ fontSize: '0.7rem' }}>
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
    <div className="d-flex flex-column gap-1">
      {(reqBy || reqAt) && (
        <div className="text-muted">
          <span className="fw-semibold text-dark">Req:</span> {reqBy || '—'}
          {reqAt && <div style={{ fontSize: '0.7rem' }}>{reqAt}</div>}
        </div>
      )}
      {(apprBy || apprAt) && (
        <div className="text-primary">
          <span className="fw-semibold">Appr:</span> {apprBy || 'Admin'}
          {apprAt && <div className="text-muted" style={{ fontSize: '0.7rem' }}>{apprAt}</div>}
        </div>
      )}
      {(implBy || implAt) && (
        <div className="text-success">
          <span className="fw-semibold">Impl:</span> {implBy || 'Engineer'}
          {implAt && <div className="text-muted" style={{ fontSize: '0.7rem' }}>{implAt}</div>}
        </div>
      )}
    </div>
  );
};

const renderStatusCell = (row, isDone) => {
  const implAt = formatDateTime(row.implemented_at);
  const apprAt = formatDateTime(row.approved_at);
  return (
    <div className="d-flex flex-column align-items-start gap-1">
      {isDone ? (
        <span className="badge bg-success bg-opacity-10 text-success border border-success-subtle">
          Implemented
        </span>
      ) : (
        <span className="badge bg-warning bg-opacity-10 text-warning border border-warning-subtle">
          Pending
        </span>
      )}
      {isDone && implAt ? (
        <span className="text-muted" style={{ fontSize: '0.7rem' }}>{implAt}</span>
      ) : !isDone && apprAt ? (
        <span className="text-muted" style={{ fontSize: '0.7rem' }}>Appr: {apprAt}</span>
      ) : null}
    </div>
  );
};

const PRINT_STYLE = `
  @media print {
    .no-print { display: none !important; }
    .reseller-page { background: #fff !important; padding: 0 !important; }
    .card { box-shadow: none !important; border: 1px solid #e2e8f0 !important; }
  }
`;

const BandwidthReport = () => {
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
      const msg = err?.response?.data?.message || err.message || 'Failed to load engineer task report';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(INITIAL_FILTERS);
  }, [fetchReport]);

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

      const bwKey = bwLabel(r.bw_type);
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
        bwLabel,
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

  return (
    <div className="container-fluid py-4 reseller-page" style={{ backgroundColor: '#f4f7fe', minHeight: '100vh' }}>
      <style>{PRINT_STYLE}</style>

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div>
          <h2 className="fw-bold m-0">
            <i className="fas fa-chart-bar text-primary me-2" />
            Bandwidth Report
          </h2>
          <p className="text-muted mt-1 mb-0">
            Bandwidth upgradation &amp; downgradation audit, implementation status, and technical notes
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2 no-print">
          <button type="button" className="btn btn-outline-success rounded-pill px-3" onClick={exportToExcel}>
            <i className="fas fa-file-excel me-1" /> Export Excel
          </button>
          <button type="button" className="btn btn-primary rounded-pill px-3" onClick={() => window.print()}>
            <i className="fas fa-print me-1" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card border-0 shadow-sm rounded-4 p-3 p-md-4 mb-4 no-print">
        <form onSubmit={handleApplyFilters}>
          <div className="row g-3 align-items-end">
            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">From Date</label>
              <input
                type="date"
                className="form-control form-control-sm"
                value={filters.from}
                onChange={(e) => handleFilterChange('from', e.target.value)}
              />
            </div>
            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">To Date</label>
              <input
                type="date"
                className="form-control form-control-sm"
                value={filters.to}
                onChange={(e) => handleFilterChange('to', e.target.value)}
              />
            </div>
            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">Date Basis</label>
              <select
                className="form-select form-select-sm"
                value={filters.date_by}
                onChange={(e) => handleFilterChange('date_by', e.target.value)}
              >
                <option value="effective">Implementation / Effective</option>
                <option value="created">Request Created</option>
              </select>
            </div>
            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">Status</label>
              <select
                className="form-select form-select-sm"
                value={filters.engineer_status}
                onChange={(e) => handleFilterChange('engineer_status', e.target.value)}
              >
                <option value="all">All Tasks</option>
                <option value="pending">Pending</option>
                <option value="implemented">Implemented</option>
              </select>
            </div>
            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">Partner Type</label>
              <select
                className="form-select form-select-sm"
                value={filters.partner_type}
                onChange={(e) => handleFilterChange('partner_type', e.target.value)}
              >
                <option value="all">All Partners</option>
                <option value="distribution_partner">Distribution Partner</option>
                <option value="channel_partner">Channel Partner</option>
                <option value="mac_partner">Mac Partner</option>
              </select>
            </div>
            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">BW Type</label>
              <select
                className="form-select form-select-sm"
                value={filters.bw_type}
                onChange={(e) => handleFilterChange('bw_type', e.target.value)}
              >
                <option value="all">All Types</option>
                <option value="iig">IIG</option>
                <option value="bdix">BDIX</option>
                <option value="ggc">GGC</option>
                <option value="fna">FNA</option>
                <option value="cdn">CDN</option>
                <option value="bcdn">BCDN</option>
                <option value="ncdn">NCDN</option>
                <option value="pni">PNI</option>
                <option value="nttn">NTTN</option>
              </select>
            </div>

            <div className="col-md-2 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">Action</label>
              <select
                className="form-select form-select-sm"
                value={filters.change_type}
                onChange={(e) => handleFilterChange('change_type', e.target.value)}
              >
                <option value="all">All Actions</option>
                <option value="increase">Upgradation</option>
                <option value="decrease">Downgradation</option>
              </select>
            </div>
            <div className="col-md-4 col-sm-6">
              <label className="form-label small fw-semibold text-muted mb-1">Search</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Reseller, company, POP, technical note..."
                value={filters.search}
                onChange={(e) => handleFilterChange('search', e.target.value)}
              />
            </div>
            <div className="col-md-6 d-flex flex-wrap justify-content-md-end gap-2">
              <button type="button" className="btn btn-sm btn-light border" onClick={() => applyPreset('this_month')}>
                This Month
              </button>
              <button type="button" className="btn btn-sm btn-light border" onClick={() => applyPreset('last_30')}>
                Last 30 Days
              </button>
              <button type="button" className="btn btn-sm btn-light border" onClick={() => applyPreset('all_time')}>
                All Time
              </button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={handleReset}>
                Reset
              </button>
              <button type="submit" className="btn btn-sm btn-primary px-3" disabled={loading}>
                <i className="fas fa-filter me-1" /> {loading ? 'Loading...' : 'Apply'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {error && (
        <div className="alert alert-warning rounded-4 mb-4">{error}</div>
      )}

      {/* KPI Summary */}
      <div className="row g-3 mb-4">
        <div className="col-md-3 col-sm-6">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <small className="text-muted text-uppercase fw-semibold">Total Tasks</small>
            <h3 className="fw-bold mt-1 mb-0 text-dark">{summary.total_tasks}</h3>
            <small className="text-muted mt-1">{summary.unique_resellers} unique resellers</small>
          </div>
        </div>
        <div className="col-md-3 col-sm-6">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <small className="text-muted text-uppercase fw-semibold">Implementation Status</small>
            <div className="d-flex align-items-baseline gap-3 mt-1">
              <h3 className="fw-bold mb-0 text-success">{summary.implemented_tasks}</h3>
              <span className="text-muted small">Implemented</span>
              <h4 className="fw-bold mb-0 text-warning">{summary.pending_tasks}</h4>
              <span className="text-muted small">Pending</span>
            </div>
          </div>
        </div>
        <div className="col-md-3 col-sm-6">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <small className="text-muted text-uppercase fw-semibold">Total Upgradation</small>
            <h3 className="fw-bold mt-1 mb-0 text-success">+{num(summary.total_increase_mbps).toLocaleString()} Mbps</h3>
            <small className="text-muted mt-1">Approved increase requests</small>
          </div>
        </div>
        <div className="col-md-3 col-sm-6">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <small className="text-muted text-uppercase fw-semibold">Total Downgradation</small>
            <h3 className="fw-bold mt-1 mb-0 text-danger">-{num(summary.total_decrease_mbps).toLocaleString()} Mbps</h3>
            <small className="text-muted mt-1">
              Net: {summary.net_change_mbps >= 0 ? '+' : ''}
              {num(summary.net_change_mbps).toLocaleString()} Mbps
            </small>
          </div>
        </div>
      </div>

      {/* Bandwidth Type Breakdown */}
      {Array.isArray(summary.by_bw_type) && summary.by_bw_type.length > 0 && (
        <div className="card border-0 shadow-sm rounded-4 p-3 mb-4">
          <h6 className="fw-bold mb-2 text-muted text-uppercase small">Breakdown by Bandwidth Type</h6>
          <div className="d-flex flex-wrap gap-2">
            {summary.by_bw_type.map((item) => {
              const net = num(item.increase_mbps) - num(item.decrease_mbps);
              return (
                <div key={item.bw_type} className="border rounded-3 px-3 py-2 bg-light">
                  <div className="fw-bold text-primary small">
                    {bwLabel(item.bw_type)} ({item.count}) &bull; Net: {net >= 0 ? '+' : ''}{net} Mbps
                  </div>
                  <div className="small">
                    <span className="text-success me-2">+{num(item.increase_mbps)} Mbps</span>
                    <span className="text-danger">-{num(item.decrease_mbps)} Mbps</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Report Table / Grouped Client View */}
      <div className="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div className="card-header bg-white border-0 py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <h5 className="fw-bold m-0">
              {viewMode === 'grouped' ? 'Client-Wise Task Report' : 'Task Details'}
            </h5>
            <small className="text-muted">
              {groupedClients.length} client{groupedClients.length === 1 ? '' : 's'} &bull; {report.rows.length} task{report.rows.length === 1 ? '' : 's'}
            </small>
          </div>
          <div className="btn-group btn-group-sm no-print" role="group">
            <button
              type="button"
              className={`btn ${viewMode === 'grouped' ? 'btn-primary' : 'btn-outline-primary'}`}
              onClick={() => setViewMode('grouped')}
            >
              <i className="fas fa-layer-group me-1" /> Grouped by Client
            </button>
            <button
              type="button"
              className={`btn ${viewMode === 'flat' ? 'btn-primary' : 'btn-outline-primary'}`}
              onClick={() => setViewMode('flat')}
            >
              <i className="fas fa-list me-1" /> Flat List
            </button>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-4 text-muted">Loading report...</div>
        ) : report.rows.length === 0 ? (
          <div className="text-center py-4 text-muted">No engineer tasks match the selected filters.</div>
        ) : viewMode === 'grouped' ? (
          <div className="p-3 d-flex flex-column gap-3">
            {groupedClients.map((client, cIdx) => (
              <div key={client.reseller_id} className="border rounded-3 overflow-hidden">
                <div className="bg-light px-3 py-2 d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom">
                  <div>
                    <span className="text-muted small me-2">#{cIdx + 1}</span>
                    <Link to={`/reseller-profile/${client.reseller_id}`} className="fw-bold text-decoration-none text-dark">
                      {client.reseller_name}
                    </Link>
                    {client.reseller_code && <span className="badge bg-white text-dark border ms-2">{client.reseller_code}</span>}
                    <div className="small text-muted mt-1">
                      {client.company_name || '-'} &bull; <i className="fas fa-map-marker-alt me-1" />{client.pop_location || '-'} &bull; {PARTNER_LABELS[client.partner_type] || client.partner_type}
                    </div>
                  </div>
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <span className="badge bg-primary bg-opacity-10 text-primary">{client.total_tasks} task{client.total_tasks === 1 ? '' : 's'}</span>
                    {client.increase_mbps > 0 && (
                      <span className="badge bg-success bg-opacity-10 text-success">+{client.increase_mbps} Mbps</span>
                    )}
                    {client.decrease_mbps > 0 && (
                      <span className="badge bg-danger bg-opacity-10 text-danger">-{client.decrease_mbps} Mbps</span>
                    )}
                    <span className="badge bg-dark bg-opacity-10 text-dark">
                      Net: {client.net_mbps >= 0 ? '+' : ''}{client.net_mbps} Mbps
                    </span>
                  </div>
                </div>
                {client.bw_breakdown.length > 0 && (
                  <div className="bg-white px-3 py-2 border-bottom d-flex flex-wrap align-items-center gap-2">
                    <span className="small text-muted fw-semibold me-1">BW Net:</span>
                    {client.bw_breakdown.map((b) => (
                      <span key={b.bw} className="badge border text-dark bg-light fw-semibold">
                        {b.bw}: <span className={b.net >= 0 ? 'text-success' : 'text-danger'}>{b.net >= 0 ? '+' : ''}{b.net} Mbps</span>
                        {b.inc > 0 && b.dec > 0 && (
                          <span className="text-muted fw-normal ms-1">(+{b.inc}/-{b.dec})</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
                <div className="table-responsive">
                  <table className="table table-sm table-hover align-middle mb-0" style={{ tableLayout: 'fixed', minWidth: 1020 }}>
                    <colgroup>
                      <col style={{ width: '80px' }} />
                      <col style={{ width: '120px' }} />
                      <col style={{ width: '100px' }} />
                      <col style={{ width: '195px' }} />
                      <col style={{ width: '140px' }} />
                      <col style={{ width: '215px' }} />
                      <col />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="small text-muted ps-3">BW Type</th>
                        <th className="small text-muted">Action</th>
                        <th className="small text-muted">Quantity</th>
                        <th className="small text-muted">Effective / Impl. Date</th>
                        <th className="small text-muted">Status</th>
                        <th className="small text-muted">Changed By</th>
                        <th className="small text-muted">Notes / Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {client.tasks.map((row) => {
                        const isDone = ['implemented', 'approved'].includes(String(row.engineer_status || '').toLowerCase());
                        const isDecrease = String(row.change_type || '').toLowerCase() === 'decrease';
                        return (
                          <tr key={row.id}>
                            <td className="ps-3">
                              <span className="badge" style={{ background: '#eef2ff', color: '#4318ff', border: '1px solid #4318ff' }}>
                                {bwLabel(row.bw_type)}
                              </span>
                            </td>
                            <td>
                              <span className={`fw-bold small ${isDecrease ? 'text-danger' : 'text-success'}`}>
                                {isDecrease ? 'Downgradation' : 'Upgradation'}
                              </span>
                            </td>
                            <td className="fw-bold">{num(row.requested_bw_mbps)} Mbps</td>
                            <td className="small">
                              {row.implementation_date ? fmtDate(row.implementation_date) : row.requested_effective_date ? fmtDate(row.requested_effective_date) : 'Immediate'}
                              <span className="text-muted ms-2">(Req: {fmtDate(row.created_at)})</span>
                            </td>
                            <td>
                              {renderStatusCell(row, isDone)}
                            </td>
                            <td className="small text-break">
                              {renderActors(row)}
                            </td>
                            <td className="small text-break">
                              {renderNotes(row)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th className="small text-muted">#</th>
                  <th className="small text-muted">Reseller</th>
                  <th className="small text-muted">Partner Type</th>
                  <th className="small text-muted">BW Type</th>
                  <th className="small text-muted">Action</th>
                  <th className="small text-muted">Quantity</th>
                  <th className="small text-muted">Effective / Impl. Date</th>
                  <th className="small text-muted">Status</th>
                  <th className="small text-muted">Changed By</th>
                  <th className="small text-muted">Notes / Remarks</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, idx) => {
                  const isDone = ['implemented', 'approved'].includes(String(row.engineer_status || '').toLowerCase());
                  const isDecrease = String(row.change_type || '').toLowerCase() === 'decrease';
                  return (
                    <tr key={row.id}>
                      <td className="text-muted small">{idx + 1}</td>
                      <td>
                        <Link to={`/reseller-profile/${row.reseller_id}`} className="fw-bold text-decoration-none text-dark">
                          {row.reseller_name || 'Unknown'}
                        </Link>
                        <div className="small text-muted">
                          {row.pop_location ? <><i className="fas fa-map-marker-alt me-1" />{row.pop_location}</> : '-'}
                        </div>
                      </td>
                      <td className="small">{PARTNER_LABELS[row.partner_type] || row.partner_type || '-'}</td>
                      <td>
                        <span className="badge" style={{ background: '#eef2ff', color: '#4318ff', border: '1px solid #4318ff' }}>
                          {bwLabel(row.bw_type)}
                        </span>
                      </td>
                      <td>
                        <span className={`fw-bold small ${isDecrease ? 'text-danger' : 'text-success'}`}>
                          {isDecrease ? 'Downgradation' : 'Upgradation'}
                        </span>
                      </td>
                      <td className="fw-bold">{num(row.requested_bw_mbps)} Mbps</td>
                      <td className="small">
                        {row.implementation_date ? (
                          <div>{fmtDate(row.implementation_date)}</div>
                        ) : row.requested_effective_date ? (
                          <div>{fmtDate(row.requested_effective_date)}</div>
                        ) : (
                          <span className="text-muted">Immediate</span>
                        )}
                        <small className="text-muted">Req: {fmtDate(row.created_at)}</small>
                      </td>
                      <td>
                        {renderStatusCell(row, isDone)}
                      </td>
                      <td className="small" style={{ minWidth: 140 }}>
                        {renderActors(row)}
                      </td>
                      <td className="small" style={{ maxWidth: 260 }}>
                        {renderNotes(row)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default BandwidthReport;
