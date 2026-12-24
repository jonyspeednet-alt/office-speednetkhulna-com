import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getRepeatSupportReport,
  exportRepeatSupportExcel,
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

const visitBadgeClass = (count) => {
  if (count >= 5) return 'rs-visit-count is-high';
  if (count >= 3) return 'rs-visit-count is-med';
  return 'rs-visit-count is-low';
};

const RepeatSupportReport = () => {
  const [month, setMonth] = useState(getDhakaMonth);
  const [office, setOffice] = useState('All');
  const [category, setCategory] = useState('');
  const [technician, setTechnician] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [alertOnly, setAlertOnly] = useState(false);
  const [expandedUserIds, setExpandedUserIds] = useState(() => new Set());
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
        const res = await getRepeatSupportReport({
          month,
          office,
          ...(category ? { category } : {}),
          ...(technician ? { technician } : {}),
        });
        if (seq === reqSeq.current) {
          setData(res);
          setExpandedUserIds(new Set());
        }
      } catch (err) {
        if (seq === reqSeq.current) {
          setData(null);
          setError(err?.response?.data?.message || err?.message || 'Failed to load repeat support report.');
        }
      } finally {
        if (seq === reqSeq.current) setLoading(false);
      }
    };
    load();
  }, [month, office, category, technician, reloadKey]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const response = await exportRepeatSupportExcel({
        month,
        office,
        ...(category ? { category } : {}),
        ...(technician ? { technician } : {}),
      });
      downloadBlobFile(response, `repeat-support-report-${month}.xlsx`);
      notify.success('Repeat Support report downloaded as Excel (.xlsx).');
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not export repeat support report.');
    } finally {
      setExporting(false);
    }
  };

  const summary = data?.summary || {};
  const allRows = useMemo(() => data?.rows || [], [data?.rows]);
  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((r) => {
      if (alertOnly && !r.hasSameTechRevisitAlert) return false;
      if (!q) return true;
      return (
        String(r.userId || '').toLowerCase().includes(q) ||
        String(r.customerName || '').toLowerCase().includes(q) ||
        String(r.phone || '').toLowerCase().includes(q)
      );
    });
  }, [allRows, searchQuery, alertOnly]);
  const allExpanded = rows.length > 0 && rows.every((r) => expandedUserIds.has(r.userId));
  const toggleExpandRow = (userId) => {
    setExpandedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };
  const toggleExpandAll = () => {
    if (allExpanded) setExpandedUserIds(new Set());
    else setExpandedUserIds(new Set(rows.map((r) => r.userId)));
  };
  const branches = data?.branches || [];
  const categories = data?.categories || [];
  const technicians = data?.technicians || [];

  return (
    <main className="sa-page">
      <nav className="sa-breadcrumb no-print" aria-label="Breadcrumb">
        <Link to="/support-reports">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Support Reports
        </Link>
        <span aria-hidden="true">/</span>
        <span>Repeat Support &amp; Recurring Issues</span>
      </nav>

      <header className="sa-header">
        <div className="sa-header-copy">
          <div className="sa-header-meta">
            <span>{office === 'All' ? 'All Branches' : office}</span>
            <span aria-hidden="true">·</span>
            <span>{monthLabel(month)}</span>
            <span aria-hidden="true">·</span>
            <span>Trigger: 2+ Tickets / User</span>
          </div>
          <h1>Repeat Support &amp; Recurring Issues</h1>
          <p className="sa-header-sub">
            একই গ্রাহকের মাসে ২ বা ততোধিক সাপোর্ট টিকিট এবং একই টেকনিশিয়ানের পুনরায় ভিজিট (Same Tech Re-visit Alert) বিশ্লেষণ।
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

      <section className="sa-filter-card no-print" aria-label="Repeat support filters">
        <div className="sa-filter-grid">
          <label className="sa-field">
            <span>Branch</span>
            <select value={office} onChange={(e) => setOffice(e.target.value)}>
              {data?.canViewAllBranches !== false && <option value="All">All Branches</option>}
              {branches.map((b) => (
                <option key={b.name} value={b.name}>{b.displayName}</option>
              ))}
            </select>
          </label>
          <label className="sa-field">
            <span>Category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name_bn || c.name}</option>
              ))}
            </select>
          </label>
          <label className="sa-field">
            <span>Technician</span>
            <select value={technician} onChange={(e) => setTechnician(e.target.value)}>
              <option value="">All Technicians</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>{t.full_name}</option>
              ))}
            </select>
          </label>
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
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Select month" />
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
        </div>

        <div className="sa-filter-footer">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, flex: '1 1 360px' }}>
            <div className="sa-search-wrap">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PPPoE user, name or phone…"
                aria-label="Search repeat users"
              />
            </div>
            <label className="sa-check-label is-alert">
              <input
                type="checkbox"
                checked={alertOnly}
                onChange={(e) => setAlertOnly(e.target.checked)}
              />
              Same Tech Re-visit Alert Only
            </label>
          </div>
          {rows.length > 0 && (
            <button type="button" className="sa-btn sa-btn--sm" onClick={toggleExpandAll}>
              <i className={`fa-solid ${allExpanded ? 'fa-compress' : 'fa-expand'}`} aria-hidden="true" />
              {allExpanded ? 'Collapse All Timelines' : 'Expand All Timelines'}
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="sa-error-banner" role="alert">
          <span><strong>Unable to load repeat support report:</strong> {error}</span>
          <button type="button" className="sa-btn sa-btn--sm" onClick={() => setReloadKey((k) => k + 1)}>Try again</button>
        </div>
      )}

      <section className="sa-kpi-grid" aria-label="Repeat support summary KPIs">
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Total Monthly Tickets</span>
          <strong className="sa-kpi-value">{loading && !data ? '—' : formatCount(summary.totalMonthlyTickets)}</strong>
          <span className="sa-kpi-sub">Non-cancelled tickets in {month}</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Repeat Support Tickets</span>
          <strong className="sa-kpi-value is-amber">
            {loading && !data ? '—' : `${formatCount(summary.repeatSupportTickets)} (${summary.repeatSupportPercent || 0}%)`}
          </strong>
          <span className="sa-kpi-sub">From users with 2+ visits</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Affected Repeat Users</span>
          <strong className="sa-kpi-value is-rose">{loading && !data ? '—' : `${formatCount(summary.affectedRepeatUsers)} Users`}</strong>
          <span className="sa-kpi-sub">{formatCount(summary.sameTechRevisitUsers)} with Same Tech Re-visit</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Top Recurring Issue</span>
          <strong className="sa-kpi-value" title={summary.topRecurringIssue?.label || '—'}>
            {loading && !data ? '—' : (summary.topRecurringIssue ? summary.topRecurringIssue.label : '—')}
          </strong>
          <span className="sa-kpi-sub">
            {summary.topRecurringIssue ? `${formatCount(summary.topRecurringIssue.count)} repeat visits` : 'No recurring issues'}
          </span>
        </article>
      </section>

      <section className="sa-card" aria-labelledby="rs-table-title">
        <header className="sa-card-head">
          <div>
            <h2 id="rs-table-title">Top Repeat Support Users — {monthLabel(month)}</h2>
            <p>
              {rows.length !== allRows.length
                ? `Showing ${formatCount(rows.length)} of ${formatCount(allRows.length)} affected account(s)`
                : `${formatCount(rows.length)} affected customer account(s)`}{' '}
              <span aria-hidden="true">·</span> Same Tech Re-visit Alert flags technicians with 2+ visits to the same user.
            </p>
          </div>
        </header>

        {loading && !data ? (
          <div className="sa-state" role="status">
            <strong>Analyzing repeat support tickets…</strong>
            <span>Grouping visits per PPPoE user and detecting technician re-visits.</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="sa-state">
            <strong>{allRows.length > 0 ? 'No matching repeat users' : 'No repeat support users found'}</strong>
            <span>{allRows.length > 0 ? 'Clear the search or alert-only filter to view all repeat customers.' : 'Great news — no customer had 2 or more tickets for this selection.'}</span>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="sa-data-table">
              <thead>
                <tr>
                  <th scope="col">User ID &amp; Name</th>
                  <th scope="col">Branch</th>
                  <th scope="col">Total Visits</th>
                  <th scope="col">Recurring Categories</th>
                  <th scope="col">Technicians / Solved By</th>
                  <th scope="col" className="no-print" style={{ textAlign: 'right' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isExpanded = expandedUserIds.has(row.userId);
                  return (
                    <React.Fragment key={row.userId}>
                      <tr>
                        <td style={{ minWidth: 190 }}>
                          <div className="sa-user-primary">{row.userId}</div>
                          {row.customerName && row.customerName !== row.userId && (
                            <div className="sa-meta-line">{row.customerName}</div>
                          )}
                          {row.phone && <div className="sa-meta-line">{row.phone}</div>}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{row.branch}</td>
                        <td>
                          <span className={visitBadgeClass(row.totalVisits)}>
                            {row.totalVisits} Times
                          </span>
                          {row.hasActiveTicket && (
                            <div className="sa-meta-line" style={{ color: '#b45309', fontWeight: 600 }}>
                              Active ticket open
                            </div>
                          )}
                        </td>
                        <td style={{ maxWidth: 280 }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>
                            {row.categoryCount} {row.categoryCount === 1 ? 'Category' : 'Categories'}
                          </div>
                          <div className="sa-meta-line">
                            {row.categories.map((c) => `${c.label} (${c.count})`).join(', ')}
                          </div>
                        </td>
                        <td style={{ minWidth: 220 }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>
                            {row.uniqueTechCount} Unique Tech{row.uniqueTechCount === 1 ? '' : 's'}
                          </div>
                          <div className="sa-meta-line">
                            {row.technicians.map((t) => `${t.name} (${t.count}x)`).join(', ')}
                          </div>
                          {row.hasSameTechRevisitAlert && (
                            <div className="rs-revisit-flag">
                              <i className="fa-solid fa-bell" aria-hidden="true" /> Same Tech Re-visit Alert
                            </div>
                          )}
                        </td>
                        <td className="no-print" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            type="button"
                            className={`sa-btn sa-btn--sm${isExpanded ? ' sa-btn--primary' : ''}`}
                            onClick={() => toggleExpandRow(row.userId)}
                          >
                            <i className={`fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-clock-rotate-left'}`} aria-hidden="true" />
                            {isExpanded ? 'Hide Details' : 'View Details'}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="rs-row-expanded">
                          <td colSpan={6}>
                            <div className="rs-timeline-wrap">
                              <div className="rs-timeline-title">
                                <h3>Support History for {row.userId} ({row.totalVisits} Visits in {monthLabel(month)})</h3>
                                {row.hasSameTechRevisitAlert && (
                                  <span className="rs-revisit-flag" style={{ marginTop: 0 }}>
                                    <i className="fa-solid fa-bell" aria-hidden="true" /> Same Technician Handled Multiple Visits
                                  </span>
                                )}
                              </div>

                              <div className="rs-timeline-list">
                                {row.timeline.map((visit) => {
                                  const hasRevisit = (visit.technicians || []).some((t) => t.isRevisit);
                                  return (
                                    <article key={visit.id} className={`rs-timeline-item${hasRevisit ? ' is-revisit' : ''}`}>
                                      <span className="rs-timeline-dot" aria-hidden="true" />
                                      <div>
                                        <span className="rs-tl-label">Date &amp; Ticket</span>
                                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{visit.displayDate}</div>
                                        <div className="sa-meta-line">{visit.ticketNo}</div>
                                      </div>
                                      <div>
                                        <span className="rs-tl-label">Category</span>
                                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{visit.category}</div>
                                      </div>
                                      <div>
                                        <span className="rs-tl-label">Duration</span>
                                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{visit.resolutionDuration}</div>
                                      </div>
                                      <div>
                                        <span className="rs-tl-label">Action / Remarks</span>
                                        <div style={{ color: '#334155', lineHeight: 1.45 }}>{visit.action || '—'}</div>
                                      </div>
                                      <div>
                                        <span className="rs-tl-label">Technician</span>
                                        {visit.technicians.length ? (
                                          <div style={{ display: 'grid', gap: 6 }}>
                                            {visit.technicians.map((t) => (
                                              <div key={`${visit.id}-${t.id}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <span className="hm-avatar" style={{ width: 24, height: 24, fontSize: 9.5, flex: '0 0 24px' }} aria-hidden="true">{t.initials}</span>
                                                <div style={{ minWidth: 0 }}>
                                                  <div style={{ fontWeight: 600, color: '#0f172a' }}>
                                                    {t.name}{' '}
                                                    <span style={{ fontSize: 11, fontWeight: 500, color: '#64748b' }}>#{t.visitNumber}</span>
                                                  </div>
                                                  {t.isRevisit && (
                                                    <div className="rs-revisit-flag" style={{ marginTop: 1 }}>
                                                      <i className="fa-solid fa-bell" aria-hidden="true" /> Re-visit
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <span style={{ color: '#94a3b8' }}>Unassigned</span>
                                        )}
                                      </div>
                                    </article>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
};

export default RepeatSupportReport;
