import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  getTechnicianHeatmap,
  exportTechnicianHeatmapExcel,
  downloadBlobFile,
} from '../services/supportService';
import { notify } from '../utils/notify';
import '../styles/SupportAnalytics.css';

const getDhakaMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}`;
};

const shiftMonthStr = (monthStr, deltaMonths) => {
  const m = String(monthStr || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return getDhakaMonth();
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
};

const formatCount = (value) => Number(value || 0).toLocaleString('en-US');

const monthLabel = (month) => {
  if (!month) return '';
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' })
    .format(new Date(Date.UTC(y, m - 1, 1)));
};

const getHeatLevel = (count, maxCount) => {
  const c = Number(count || 0);
  if (c <= 0 || !maxCount) return 0;
  const ratio = c / maxCount;
  if (ratio <= 0.2) return 1;
  if (ratio <= 0.4) return 2;
  if (ratio <= 0.6) return 3;
  if (ratio <= 0.8) return 4;
  return 5;
};

const TechnicianHeatmapReport = () => {
  const navigate = useNavigate();
  const [month, setMonth] = useState(getDhakaMonth);
  const [office, setOffice] = useState('All');
  const [activeOnly, setActiveOnly] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const reqSeq = useRef(0);

  useEffect(() => {
    const seq = ++reqSeq.current;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await getTechnicianHeatmap({ month, office });
        if (seq === reqSeq.current) setData(res);
      } catch (err) {
        if (seq === reqSeq.current) {
          setData(null);
          setError(err?.response?.data?.message || err?.message || 'Failed to load technician heatmap report.');
        }
      } finally {
        if (seq === reqSeq.current) setLoading(false);
      }
    };
    load();
  }, [month, office, reloadKey]);

  const branches = data?.branches || [];
  const totalBranchTechs = useMemo(
    () => branches.reduce((acc, b) => acc + Number(b.technicianCount || 0), 0),
    [branches]
  );

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const response = await exportTechnicianHeatmapExcel({ month, office });
      downloadBlobFile(response, `technician-heatmap-${month}.xlsx`);
      notify.success('Heatmap report downloaded as Excel (.xlsx).');
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not export heatmap report.');
    } finally {
      setExporting(false);
    }
  };

  const drillDownToRegister = (techId, catId) => {
    const qs = new URLSearchParams({ month });
    if (techId) qs.set('technician', String(techId));
    if (catId && String(catId) !== 'uncategorized') qs.set('category', String(catId));
    navigate(`/support-reports/technician-register?${qs.toString()}`);
  };

  const summary = data?.summary || {};
  const categories = data?.categories || [];
  const allRows = data?.rows || [];
  const rows = activeOnly ? allRows.filter((r) => Number(r.total || 0) > 0) : allRows;
  const maxCell = Number(summary.maxCellCount || 0);
  const maxTechTotal = useMemo(
    () => rows.reduce((max, r) => Math.max(max, Number(r.total || 0)), 0),
    [rows]
  );

  return (
    <main className="sa-page">
      <nav className="sa-breadcrumb no-print" aria-label="Breadcrumb">
        <Link to="/support-reports">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Support Reports
        </Link>
        <span aria-hidden="true">/</span>
        <span>Technician Work Performance</span>
      </nav>

      <header className="sa-header">
        <div className="sa-header-copy">
          <div className="sa-header-meta">
            <span>{office === 'All' ? 'All Branches' : office}</span>
            <span aria-hidden="true">·</span>
            <span>{monthLabel(month)}</span>
            <span aria-hidden="true">·</span>
            <span>Asia/Dhaka</span>
          </div>
          <h1>Technician Work Performance</h1>
          <p className="sa-header-sub">
            ব্রাঞ্চ ও ক্যাটাগরি ভিত্তিক টেকনিশিয়ান মাসিক পারফরম্যান্স হিটম্যাপ (Primary এবং Co-assigned উভয়ই গণনা করা হয়)।
          </p>
        </div>
        <div className="sa-header-right no-print">
          <div className="sa-action-bar">
            <button type="button" className="sa-btn sa-btn--excel" onClick={handleExportExcel} disabled={exporting || loading}>
              <i className={`fa-solid ${exporting ? 'fa-spinner fa-spin' : 'fa-file-excel'}`} aria-hidden="true" />
              {exporting ? 'Exporting…' : 'Excel Download'}
            </button>
            <button type="button" className="sa-btn" onClick={() => window.print()}>
              <i className="fa-solid fa-print" aria-hidden="true" /> Print
            </button>
          </div>
        </div>
      </header>

      <section className="sa-filter-card no-print" aria-label="Heatmap filters">
        <div className="sa-filter-grid">
          <div className="sa-field">
            <span>Month / Year</span>
            <div className="sa-stepper">
              <button
                type="button"
                className="sa-btn sa-btn--icon"
                onClick={() => setMonth((m) => shiftMonthStr(m, -1))}
                aria-label="Previous month"
                title="Previous month"
              >
                <i className="fa-solid fa-chevron-left" aria-hidden="true" />
              </button>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                aria-label="Select month"
              />
              <button
                type="button"
                className="sa-btn sa-btn--icon"
                onClick={() => setMonth((m) => shiftMonthStr(m, 1))}
                aria-label="Next month"
                title="Next month"
              >
                <i className="fa-solid fa-chevron-right" aria-hidden="true" />
              </button>
            </div>
          </div>

          <label className="sa-field">
            <span>Office / Branch</span>
            <select value={office} onChange={(e) => setOffice(e.target.value)} aria-label="Select branch">
              {data?.canViewAllBranches !== false && (
                <option value="All">All Branches ({totalBranchTechs})</option>
              )}
              {branches.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.displayName} ({b.technicianCount})
                </option>
              ))}
            </select>
          </label>

          <div className="sa-field" style={{ justifyContent: 'center' }}>
            <span style={{ visibility: 'hidden' }} aria-hidden="true">Option</span>
            <label className="sa-check-label" style={{ minHeight: 38 }}>
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={(e) => setActiveOnly(e.target.checked)}
              />
              Active technicians only (hide 0)
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="sa-btn" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
              <i className={`fa-solid ${loading ? 'fa-spinner fa-spin' : 'fa-rotate-right'}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {branches.length > 0 && (
        <div className="sa-branch-tabs no-print" role="tablist" aria-label="Branch selector">
          {data?.canViewAllBranches && (
            <button
              type="button"
              role="tab"
              aria-selected={office === 'All'}
              className={`sa-branch-tab${office === 'All' ? ' is-active' : ''}`}
              onClick={() => setOffice('All')}
            >
              All Branches <span className="sa-branch-count">{totalBranchTechs}</span>
            </button>
          )}
          {branches.map((b) => (
            <button
              key={b.name}
              type="button"
              role="tab"
              aria-selected={office === b.name}
              className={`sa-branch-tab${office === b.name ? ' is-active' : ''}`}
              onClick={() => setOffice(b.name)}
            >
              {b.code === 'CO' ? 'Head Office' : b.name.replace(' Office', '')}
              <span className="sa-branch-count">{b.technicianCount}</span>
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="sa-error-banner" role="alert">
          <span><strong>Unable to load heatmap report:</strong> {error}</span>
          <button type="button" className="sa-btn sa-btn--sm" onClick={() => setReloadKey((k) => k + 1)}>Try again</button>
        </div>
      )}

      <section className="sa-kpi-grid" aria-label="Performance KPIs">
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Tickets Solved</span>
          <strong className="sa-kpi-value is-accent">{loading && !data ? '—' : formatCount(summary.totalTicketsSolved)}</strong>
          <span className="sa-kpi-sub">{formatCount(summary.totalCreditedAssignments)} tech assignments credited</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Top Performer</span>
          <strong className="sa-kpi-value" title={summary.topPerformer?.name || '—'}>
            {loading && !data ? '—' : (summary.topPerformer ? summary.topPerformer.name : '—')}
          </strong>
          <span className="sa-kpi-sub">
            {summary.topPerformer ? `${formatCount(summary.topPerformer.count)} tickets solved` : 'No solved tickets'}
          </span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Top Category</span>
          <strong className="sa-kpi-value is-emerald" title={summary.topCategory?.label || '—'}>
            {loading && !data ? '—' : (summary.topCategory ? summary.topCategory.label : '—')}
          </strong>
          <span className="sa-kpi-sub">
            {summary.topCategory ? `${formatCount(summary.topCategory.count)} solved tickets` : 'No category activity'}
          </span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Avg Resolution</span>
          <strong className="sa-kpi-value is-amber">{loading && !data ? '—' : (summary.avgResolutionLabel || '—')}</strong>
          <span className="sa-kpi-sub">{formatCount(summary.activeTechnicians)} active technicians</span>
        </article>
      </section>

      <section className="sa-card" aria-labelledby="hm-title">
        <header className="sa-card-head">
          <div>
            <h2 id="hm-title">{office === 'All' ? 'All Branches' : office} — {monthLabel(month)}</h2>
            <p>Click any highlighted number to open matching solved tickets in the Technician Support Register.</p>
          </div>
          <div className="hm-legend" aria-label="Color intensity legend">
            <span>Low</span>
            <span className="hm-legend-swatch hm-lvl-0" style={{ background: '#f8fafc' }} title="0" />
            <span className="hm-legend-swatch hm-lvl-1" title="Low" />
            <span className="hm-legend-swatch hm-lvl-2" title="Moderate" />
            <span className="hm-legend-swatch hm-lvl-3" title="Active" />
            <span className="hm-legend-swatch hm-lvl-4" title="High" />
            <span className="hm-legend-swatch hm-lvl-5" title="Highest" />
            <span>High</span>
          </div>
        </header>

        {loading && !data ? (
          <div className="sa-state" role="status">
            <strong>Building heatmap matrix…</strong>
            <span>Aggregating solved tickets across technicians and categories.</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="sa-state">
            <strong>No technicians or solved tickets found</strong>
            <span>Select another branch or month to inspect performance.</span>
          </div>
        ) : (
          <div className="hm-scroll">
            <table className="hm-table">
              <thead>
                <tr>
                  <th className="hm-col-tech" scope="col"># · Technician</th>
                  {categories.map((cat) => (
                    <th key={cat.key} className="hm-col-cat" scope="col" title={cat.label}>
                      <span className="hm-rot-label">{cat.label}</span>
                    </th>
                  ))}
                  <th className="hm-col-total" scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((tech, idx) => {
                  const totalNum = Number(tech.total || 0);
                  const barPct = maxTechTotal > 0 ? Math.min(100, Math.round((totalNum / maxTechTotal) * 100)) : 0;
                  return (
                    <tr key={tech.id}>
                      <td className="hm-tech-cell">
                        <div className="hm-tech-identity" title={`${tech.name}${tech.office_name ? ` · ${tech.office_name}` : ''}`}>
                          <span className={`hm-rank${idx < 3 && totalNum > 0 ? ' is-top' : ''}`}>{idx + 1}</span>
                          <span className="hm-avatar" aria-hidden="true">{tech.initials}</span>
                          <div className="hm-tech-meta">
                            <span className="hm-tech-name">{tech.name}</span>
                          </div>
                        </div>
                      </td>
                      {categories.map((cat) => {
                        const val = Number(tech.counts?.[cat.key] || 0);
                        const lvl = getHeatLevel(val, maxCell);
                        return (
                          <td key={cat.key}>
                            <div className={`hm-cell-box hm-lvl-${lvl}`}>
                              {val > 0 ? (
                                <button
                                  type="button"
                                  className="hm-cell-btn"
                                  onClick={() => drillDownToRegister(tech.id, cat.key)}
                                  title={`${tech.name} · ${cat.label}: ${val} solved`}
                                >
                                  {val}
                                </button>
                              ) : (
                                <span className="hm-cell-zero" aria-label="0">·</span>
                              )}
                            </div>
                          </td>
                        );
                      })}
                      <td className="hm-total-cell">
                        <div className="hm-total-wrap">
                          <span className="hm-total-num">{formatCount(totalNum)}</span>
                          <span className="hm-total-bar" aria-hidden="true">
                            <span style={{ width: `${barPct}%` }} />
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="hm-foot-label">Total ({rows.length} Techs)</td>
                  {categories.map((cat) => {
                    const colTotal = Number(data?.columnTotals?.[cat.key] || 0);
                    return <td key={cat.key}>{colTotal > 0 ? formatCount(colTotal) : '·'}</td>;
                  })}
                  <td>{formatCount(data?.grandTotal || 0)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </main>
  );
};

export default TechnicianHeatmapReport;
