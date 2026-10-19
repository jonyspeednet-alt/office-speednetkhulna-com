import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useNavigate, useLocation } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getSupportDashboard, getSupportTickets } from '../services/supportService';
import { BRANCHES } from '../constants/branches';
import { getLoggedInSupportOffice } from '../utils/supportOffice';
import SupportOfficeShortcuts from '../components/SupportOfficeShortcuts';
import '../styles/SupportHistory.css';

const FILTERS = {
  all: { title: 'All Tickets History', sub: 'Every ticket record', icon: 'fa-file-lines', cls: 'blue', status: '' },
  pending: { title: 'Pending Tickets History', sub: 'Awaiting response', icon: 'fa-hourglass-start', cls: 'orange', status: 'new,waiting_customer,reopened' },
  processing: { title: 'Processing Tickets History', sub: 'Work in progress', icon: 'fa-gear', cls: 'amber', status: 'assigned,in_progress,waiting_vendor,verification_pending' },
  solved: { title: 'Solved Tickets History', sub: 'Closed + resolved', icon: 'fa-circle-check', cls: 'green', status: 'closed,resolved' },
  my: { title: 'My Tickets History', sub: 'Assigned to me', icon: 'fa-user-check', cls: 'indigo', status: '' },
};

const fmtDT = (v) => (v ? new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtDur = (start, end) => {
  if (!start) return '—';
  const s = new Date(start).getTime();
  const e = end ? new Date(end).getTime() : Date.now();
  if (Number.isNaN(s) || Number.isNaN(e)) return '—';
  const diff = Math.max(0, e - s);
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m`;
};

const statusPill = (status) => {
  if (['closed', 'resolved'].includes(status)) return { label: 'Solved', cls: 'hst solved' };
  if (['new', 'waiting_customer', 'reopened'].includes(status)) return { label: 'Pending', cls: 'hst pending' };
  if (status === 'cancelled') return { label: 'Cancelled', cls: 'hst cancelled' };
  return { label: 'Processing', cls: 'hst processing' };
};

const dayStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (base, n) => { const d = new Date(base); d.setDate(d.getDate() + n); return dayStr(d); };
const SUPPORT_OFFICES = BRANCHES.map((b) => ({
  ...b,
  displayName: b.code === 'CO' ? 'Head Office (Corporate Office)' : b.name,
}));
const REMOVED_PROBLEM_CATEGORY_IDS = new Set([909, 912, 918]);
const hasQcSupport = (ticket) => Boolean(ticket?.is_qc_support || Number(ticket?.category_id) === 912);
const hasOnCallSupport = (ticket) => Boolean(ticket?.is_on_call || ticket?.resolution_type === 'on_call' || Number(ticket?.category_id) === 918);
const getProblemCategoryLabel = (ticket) => (
  [912, 918].includes(Number(ticket?.category_id))
    ? ticket?.subject || '—'
    : ticket?.category_name || ticket?.subject || '—'
);

const SupportHistory = () => {
  const { filter = 'all' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const restoredLocationKey = useRef('');
  const returnState = location.state?.restoreSupportHistoryState || {};
  const assignedSupportOffice = getLoggedInSupportOffice();
  const isHeadOfficeUser = assignedSupportOffice === 'Corporate Office';
  const isBranchOfficeUser = Boolean(assignedSupportOffice && !isHeadOfficeUser);
  const historyUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
  const historyPerms = historyUser.permissions || {};
  const canVerifyTickets = Boolean(
    historyUser.is_super_admin ||
    historyUser.all_access ||
    historyPerms.all_access ||
    historyPerms['system.all_access'] ||
    historyPerms['support.ticket.assign'] ||
    historyUser['support.ticket.assign'] ||
    historyPerms.p_support_assign ||
    historyUser.p_support_assign ||
    historyPerms['support.ticket.update'] ||
    historyUser['support.ticket.update']
  );
  const cfg = FILTERS[filter] || FILTERS.all;
  const [page, setPage] = useState(() => returnState.page || 1);
  const [q, setQ] = useState(() => returnState.q || '');
  const [debouncedQ, setDebouncedQ] = useState(() => String(returnState.q || '').trim());
  const [filtersOpen, setFiltersOpen] = useState(() => returnState.filtersOpen ?? false);
  const [selectedCategory, setSelectedCategory] = useState(() =>
    REMOVED_PROBLEM_CATEGORY_IDS.has(Number(returnState.selectedCategory)) ? '' : (returnState.selectedCategory || '')
  );
  const [selectedZone, setSelectedZone] = useState(() => isBranchOfficeUser ? assignedSupportOffice : (returnState.selectedZone || ''));
  const [selectedAssignee, setSelectedAssignee] = useState(() => returnState.selectedAssignee || '');
  const [selectedCreator, setSelectedCreator] = useState(() => returnState.selectedCreator || '');
  const [selectedStatus, setSelectedStatus] = useState(() => returnState.selectedStatus || '');
  const [selectedPriority, setSelectedPriority] = useState(() => returnState.selectedPriority || '');
  const [complaintNo, setComplaintNo] = useState(() => returnState.complaintNo || '');
  const [fromDate, setFromDate] = useState(() => returnState.fromDate || '');
  const [toDate, setToDate] = useState(() => returnState.toDate || '');
  // Solve-date filter (solved tab only): which day(s) the ticket was solved
  const [solvedFrom, setSolvedFrom] = useState(() => returnState.solvedFrom || '');
  const [solvedTo, setSolvedTo] = useState(() => returnState.solvedTo || '');
  const limit = 15;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  const { data: dashboardData } = useQuery({
    queryKey: ['supportHistoryDashboard'],
    queryFn: getSupportDashboard,
  });

  const categories = (dashboardData?.categories || []).filter((category) =>
    !REMOVED_PROBLEM_CATEGORY_IDS.has(Number(category.id)) &&
    !['others', 'qc_support', 'on_call_support'].includes(String(category.name || '').trim().toLowerCase().replace(/\s+/g, '_'))
  );
  const technicians = dashboardData?.technicians || [];

  const activeFilterCount = [selectedCategory, selectedZone, selectedAssignee, selectedCreator, selectedStatus, selectedPriority, complaintNo, fromDate, toDate, solvedFrom, solvedTo].filter((v) => String(v || '').trim() !== '').length;

  const applyPreset = (preset) => {
    const today = dayStr(new Date());
    setPage(1);
    if (preset === 'today') { setSolvedFrom(today); setSolvedTo(today); }
    else if (preset === 'yesterday') { const y = addDays(new Date(), -1); setSolvedFrom(y); setSolvedTo(y); }
    else if (preset === 'week') { setSolvedFrom(addDays(new Date(), -6)); setSolvedTo(today); }
    else if (preset === 'month') { setSolvedFrom(addDays(new Date(), -29)); setSolvedTo(today); }
    else { setSolvedFrom(''); setSolvedTo(''); }
  };
  const dateActive = solvedFrom || solvedTo;

  const resetFilters = () => {
    setSelectedCategory('');
    setSelectedZone(isBranchOfficeUser ? assignedSupportOffice : '');
    setSelectedAssignee('');
    setSelectedCreator('');
    setSelectedStatus('');
    setSelectedPriority('');
    setComplaintNo('');
    setFromDate('');
    setToDate('');
    setSolvedFrom('');
    setSolvedTo('');
    setPage(1);
  };

  const params = useMemo(() => {
    const effectiveStatus = selectedStatus || cfg.status;
    const p = { status: effectiveStatus, page, limit, q: debouncedQ || undefined, hideOldSolved: filter === 'all' ? true : undefined };
    if (selectedCategory) p.category_id = selectedCategory;
    if (selectedZone) p.office = selectedZone;
    if (selectedAssignee) p.assignee = selectedAssignee;
    if (selectedCreator) p.creator = selectedCreator;
    if (selectedPriority) p.priority = selectedPriority;
    if (complaintNo) p.complaintNo = complaintNo;
    if (fromDate) p.fromDate = fromDate;
    if (toDate) p.toDate = toDate;
    if (filter === 'solved') {
      if (solvedFrom) p.solvedFrom = solvedFrom;
      if (solvedTo) p.solvedTo = solvedTo;
    }
    if (filter === 'my') {
      try {
        const u = JSON.parse(localStorage.getItem('user') || 'null');
        const uid = String(u?.id || u?.userId || u?.user_id || '').trim();
        if (uid && /^\d+$/.test(uid)) p.myUserId = uid;
        else p.assignee = String(u?.full_name || u?.name || '').trim();
      } catch { /* ignore */ }
    }
    return p;
  }, [filter, cfg.status, page, limit, debouncedQ, selectedCategory, selectedZone, selectedAssignee, selectedCreator, selectedStatus, selectedPriority, complaintNo, fromDate, toDate, solvedFrom, solvedTo]);

  const { data, isLoading, isPlaceholderData, isError, error } = useQuery({
    queryKey: ['supportHistory', filter, page, debouncedQ, selectedCategory, selectedZone, selectedAssignee, selectedCreator, selectedStatus, selectedPriority, complaintNo, fromDate, toDate, solvedFrom, solvedTo],
    queryFn: () => getSupportTickets(params),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    const scrollY = returnState.scrollY;
    if (scrollY == null || restoredLocationKey.current === location.key || isLoading) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, Number(scrollY) || 0);
      restoredLocationKey.current = location.key;
    });
    return () => cancelAnimationFrame(frame);
  }, [location.key, returnState.scrollY, isLoading, data]);

  const openTicket = (ticketId, { verification = false } = {}) => {
    const params = new URLSearchParams({
      ticket: String(ticketId),
      return: `/support/history/${filter}`,
    });
    if (verification) params.set('verify', '1');
    navigate(`/support?${params.toString()}`, {
      state: {
        supportHistoryReturnState: {
          scrollY: window.scrollY,
          page,
          q,
          filtersOpen,
          selectedCategory,
          selectedZone,
          selectedAssignee,
          selectedCreator,
          selectedStatus,
          selectedPriority,
          complaintNo,
          fromDate,
          toDate,
          solvedFrom,
          solvedTo,
        },
      },
    });
  };

  const rows = Array.isArray(data?.rows) ? data.rows : (Array.isArray(data) ? data : []);
  const total = Number(data?.total ?? rows.length) || 0;
  const totalPages = Number(data?.totalPages ?? 1) || 1;
  const isSearching = q.trim() !== debouncedQ;

  return (
    <div className="history-page">
      <div className="history-topbar">
        <Link to="/support" className="history-back">
          <i className="fas fa-arrow-left" /> Back to Support
        </Link>
        <div className="history-actions">
          <Link to="/support-reports" className="history-report-link">
            <i className="fas fa-chart-column" /> Support Reports
          </Link>
          <button type="button" className="history-print" onClick={() => window.print()} title="Print this history">
            <i className="fas fa-print" /> Print
          </button>
        </div>
      </div>

      <div className="history-hero">
        <div className={`history-hero-icon ${cfg.cls}`}>
          <i className={`fas ${cfg.icon}`} />
        </div>
        <div>
          <h2>{cfg.title}</h2>
          <p>{cfg.sub} • {total} record{total === 1 ? '' : 's'}</p>
        </div>
      </div>

      {isHeadOfficeUser && (
        <SupportOfficeShortcuts
          selectedOffice={selectedZone}
          onSelect={(office) => { setSelectedZone(office); setPage(1); }}
        />
      )}

      <div className="history-toolbar">
        <div className="history-search">
          <i className="fas fa-search" />
          <input
            type="text"
            placeholder="Search tickets, customers, phones, notes..."
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            aria-label="Search history"
          />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search">×</button>}
        </div>

        <div className="history-filter-tools">
          <button type="button" className="history-filter-toggle" onClick={() => setFiltersOpen((open) => !open)}>
            <i className={`fas ${filtersOpen ? 'fa-chevron-up' : 'fa-sliders'}`} />
            <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
          <button type="button" className="history-filter-reset" onClick={resetFilters}>
            <i className="fas fa-rotate-left" />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {filtersOpen && (
        <div className="history-filter-grid">
          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-category">
              <i className="fas fa-layer-group text-primary me-1" /> Problem Category
            </label>
            <select id="hist-category" className="history-filter-control" value={selectedCategory} onChange={(e) => { setSelectedCategory(e.target.value); setPage(1); }}>
              <option value="">All Categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name_bn || c.name}</option>)}
            </select>
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-office">
              <i className="fas fa-building text-primary me-1" /> Office / Branch
            </label>
            <select id="hist-office" className="history-filter-control" value={selectedZone} onChange={(e) => { setSelectedZone(e.target.value); setPage(1); }} disabled={isBranchOfficeUser} title={isBranchOfficeUser ? 'Your view is limited to your assigned office.' : undefined}>
              <option value="">All Offices</option>
              {SUPPORT_OFFICES.map((b) => (
                <option key={b.code} value={b.name}>{b.displayName}</option>
              ))}
            </select>
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-assignee">
              <i className="fas fa-user-check text-primary me-1" /> Solved By (Assign To)
            </label>
            <select id="hist-assignee" className="history-filter-control" value={selectedAssignee} onChange={(e) => { setSelectedAssignee(e.target.value); setPage(1); }}>
              <option value="">All Assignees</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>{t.full_name || t.name}</option>
              ))}
            </select>
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-status">
              <i className="fas fa-traffic-light text-primary me-1" /> Status
            </label>
            <select id="hist-status" className="history-filter-control" value={selectedStatus} onChange={(e) => { setSelectedStatus(e.target.value); setPage(1); }}>
              <option value="">All Statuses</option>
              <option value="new,waiting_customer,reopened">Pending (new / waiting_customer / reopened)</option>
              <option value="assigned,in_progress,waiting_vendor,verification_pending">Processing (assigned / in_progress / waiting_vendor)</option>
              <option value="closed,resolved">Solved (closed / resolved)</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-priority">
              <i className="fas fa-flag text-primary me-1" /> Priority
            </label>
            <select id="hist-priority" className="history-filter-control" value={selectedPriority} onChange={(e) => { setSelectedPriority(e.target.value); setPage(1); }}>
              <option value="">All Priorities</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-complaint">
              <i className="fas fa-hashtag text-primary me-1" /> Complaint Number
            </label>
            <input id="hist-complaint" type="text" className="history-filter-control history-filter-input" placeholder="e.g. 01700000000" value={complaintNo} onChange={(e) => { setComplaintNo(e.target.value); setPage(1); }} />
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-creator">
              <i className="fas fa-user-edit text-primary me-1" /> Created By
            </label>
            <input id="hist-creator" className="history-filter-control history-filter-input" placeholder="Creator name/ID" value={selectedCreator} onChange={(e) => { setSelectedCreator(e.target.value); setPage(1); }} />
          </div>

          <div className="history-filter-group">
            <label className="history-filter-label" htmlFor="hist-from">
              <i className="fas fa-calendar-alt text-primary me-1" /> Complaint Date Range
            </label>
            <div className="history-range-inline">
              <input id="hist-from" type="date" className="history-filter-control history-date-input" value={fromDate} max={toDate || undefined} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} />
              <span>to</span>
              <input id="hist-to" type="date" className="history-filter-control history-date-input" value={toDate} min={fromDate || undefined} onChange={(e) => { setToDate(e.target.value); setPage(1); }} />
            </div>
            {fromDate && toDate && fromDate > toDate && (
              <small className="history-date-warn">From date must be on or before To date.</small>
            )}
          </div>

          {filter === 'solved' && (
            <div className="history-filter-group history-solved-dates-group">
              <label className="history-filter-label" htmlFor="hist-solved-from">
                <i className="fas fa-calendar-check text-primary me-1" /> Solved Date
              </label>
              <div className="history-date-presets">
                <button type="button" className={!dateActive ? 'on' : ''} onClick={() => applyPreset('all')}>All</button>
                <button type="button" className={solvedFrom && solvedFrom === solvedTo && solvedFrom === dayStr(new Date()) ? 'on' : ''} onClick={() => applyPreset('today')}>Today</button>
                <button type="button" onClick={() => applyPreset('yesterday')}>Yesterday</button>
                <button type="button" onClick={() => applyPreset('week')}>7d</button>
                <button type="button" onClick={() => applyPreset('month')}>30d</button>
              </div>
              <div className="history-range-inline">
                <input id="hist-solved-from" type="date" className="history-filter-control history-date-input" value={solvedFrom} max={solvedTo || undefined} onChange={(e) => { setSolvedFrom(e.target.value); setPage(1); }} />
                <span>to</span>
                <input id="hist-solved-to" type="date" className="history-filter-control history-date-input" value={solvedTo} min={solvedFrom || undefined} onChange={(e) => { setSolvedTo(e.target.value); setPage(1); }} />
              </div>
              {solvedFrom && solvedTo && solvedFrom > solvedTo && (
                <small className="history-date-warn">From date must be on or before To date.</small>
              )}
            </div>
          )}
        </div>
      )}

      {isSearching || isLoading || isPlaceholderData ? (
        <div className="history-state">Loading history...</div>
      ) : isError ? (
        <div className="history-state error">
          Failed to load history: {error?.response?.data?.message || error?.message || 'Unknown error.'}
        </div>
      ) : rows.length === 0 ? (
        <div className="history-state">No records found{debouncedQ ? ` for "${debouncedQ}"` : ''}.</div>
      ) : (
        <div className="history-list">
          {rows.map((t) => {
            const pill = statusPill(t.status);
            const end = t.closed_at || t.resolved_at;
            return (
              <article key={t.id} className="history-card" onClick={() => openTicket(t.id)} style={{ cursor: 'pointer' }} title="Click to view ticket details">
                <div className="history-card-head">
                  <span className="history-ticket">{t.ticket_no || `#${t.id}`}</span>
                  {t.complaint_no && <span className="history-complaint">Complaint: {t.complaint_no}</span>}
                  {hasQcSupport(t) && (
                    <span className="support-flag-badge qc" title="QC Support">
                      <i className="fas fa-clipboard-check me-1" aria-hidden="true" />QC Support
                    </span>
                  )}
                  {hasOnCallSupport(t) && (
                    <span className="badge bg-info text-dark" style={{ fontSize: '10.5px', padding: '2px 6px', fontWeight: 600 }} title="On-Call Support (Phone call / NOC)">
                      <i className="fas fa-headset me-1" />On-Call Support
                    </span>
                  )}
                  <span className="history-spacer" />
                  <span className={pill.cls}>{pill.label}</span>
                  <span className={`hst-prio ${(t.priority || 'low').toLowerCase()}`}>{t.priority || 'Low'}</span>
                </div>
                <div className="history-card-grid">
                  <div>
                    <small>Customer</small>
                    <strong>{t.pppoe_username || t.customer_snapshot?.pppoe_username || '—'}</strong>
                    {t.phone && <span className="history-muted"><i className="fas fa-phone-alt" /> {t.phone}</span>}
                  </div>
                  <div>
                    <small>Problem</small>
                    <strong>{getProblemCategoryLabel(t)}</strong>
                    <span className="history-muted"><i className="fas fa-building" /> {t.office_name || t.zone || 'Corporate Office'}</span>
                  </div>
                  <div>
                    <small>Created</small>
                    <strong>{fmtDT(t.created_at)}</strong>
                    <span className="history-muted">by {t.created_by_name || t.created_by_username || '—'}</span>
                  </div>
                  <div>
                    <small>{end ? 'Solved' : 'Open for'}</small>
                    <strong>{end ? fmtDT(end) : fmtDur(t.created_at, null)}</strong>
                    {end && <span className="history-muted">took {fmtDur(t.created_at, end)}</span>}
                  </div>
                  <div>
                    <small>Handled by</small>
                    <strong>{t.assigned_to_name || (t.assigned_to ? `ID:${t.assigned_to}` : 'Unassigned')}</strong>
                  </div>
                </div>
                {(t.resolution_note || t.description) && (
                  <div className="history-note">
                    <small>{t.resolution_note ? 'Resolution' : 'Remarks'}</small>
                    <p>{t.resolution_note || t.description}</p>
                  </div>
                )}
                {filter === 'solved' && canVerifyTickets && ['closed', 'resolved'].includes(t.status) && (
                  <div className="history-card-actions">
                    <button
                      type="button"
                      className="history-verify-button"
                      aria-label={`Verification call for ticket ${t.ticket_no || t.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openTicket(t.id, { verification: true });
                      }}
                    >
                      <i className="fas fa-phone-volume" aria-hidden="true" />
                      Verification Call
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="history-pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            ← Prev
          </button>
          <span>Page {page} of {totalPages} ({total} records)</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next →
          </button>
        </div>
      )}
    </div>
  );
};

export default SupportHistory;
