import React, { useMemo, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getSupportTickets } from '../services/supportService';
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

const SupportHistory = () => {
  const { filter = 'all' } = useParams();
  const navigate = useNavigate();
  const cfg = FILTERS[filter] || FILTERS.all;
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  // Solve-date filter (solved tab only): which day(s) the ticket was solved
  const [solvedFrom, setSolvedFrom] = useState('');
  const [solvedTo, setSolvedTo] = useState('');
  const limit = 15;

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

  const params = useMemo(() => {
    // All view: solved-before-today leaves at midnight (Dhaka) — same rule as main page
    const p = { status: cfg.status, page, limit, hideOldSolved: filter === 'all' ? true : undefined };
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
  }, [filter, cfg.status, page, solvedFrom, solvedTo]);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['supportHistory', filter, page, solvedFrom, solvedTo],
    queryFn: () => getSupportTickets(params),
    keepPreviousData: true,
  });

  const rows = Array.isArray(data?.rows) ? data.rows : (Array.isArray(data) ? data : []);
  const total = Number(data?.total ?? rows.length) || 0;
  const totalPages = Number(data?.totalPages ?? 1) || 1;

  const needle = q.trim().toLowerCase();
  const visible = needle
    ? rows.filter((t) => [t.ticket_no, t.complaint_no, t.pppoe_username, t.customer_snapshot?.pppoe_username, t.phone, t.category_name, t.subject, t.assigned_to_name, t.created_by_name]
      .some((v) => String(v || '').toLowerCase().includes(needle)))
    : rows;

  return (
    <div className="history-page">
      <div className="history-topbar">
        <Link to="/support" className="history-back">
          <i className="fas fa-arrow-left" /> Back to Support
        </Link>
        <button type="button" className="history-print" onClick={() => window.print()} title="Print this history">
          <i className="fas fa-print" /> Print
        </button>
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

      <div className="history-search">
        <i className="fas fa-search" />
        <input
          type="text"
          placeholder="Search this history by ticket, customer, phone..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search history"
        />
        {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search">×</button>}
      </div>

      {filter === 'solved' && (
        <div className="history-dates">
          <span className="history-dates-label"><i className="fas fa-calendar-alt" /> Solved date:</span>
          <div className="history-presets">
            <button type="button" className={!dateActive ? 'on' : ''} onClick={() => applyPreset('all')}>All</button>
            <button type="button" className={solvedFrom && solvedFrom === solvedTo && solvedFrom === dayStr(new Date()) ? 'on' : ''} onClick={() => applyPreset('today')}>Today</button>
            <button type="button" onClick={() => applyPreset('yesterday')}>Yesterday</button>
            <button type="button" onClick={() => applyPreset('week')}>Last 7 days</button>
            <button type="button" onClick={() => applyPreset('month')}>Last 30 days</button>
          </div>
          <div className="history-range">
            <input type="date" value={solvedFrom} max={solvedTo || undefined} onChange={(e) => { setSolvedFrom(e.target.value); setPage(1); }} aria-label="Solved from date" />
            <span>to</span>
            <input type="date" value={solvedTo} min={solvedFrom || undefined} onChange={(e) => { setSolvedTo(e.target.value); setPage(1); }} aria-label="Solved to date" />
            {dateActive && <button type="button" className="history-clear" onClick={() => applyPreset('all')} aria-label="Clear date filter">×</button>}
          </div>
          {solvedFrom && solvedTo && solvedFrom > solvedTo && (
            <small className="history-date-warn">From date must be on or before To date.</small>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="history-state">Loading history...</div>
      ) : isError ? (
        <div className="history-state error">
          Failed to load history: {error?.response?.data?.message || error?.message || 'Unknown error.'}
        </div>
      ) : visible.length === 0 ? (
        <div className="history-state">No records found{needle ? ` for "${q}"` : ''}.</div>
      ) : (
        <div className="history-list">
          {visible.map((t) => {
            const pill = statusPill(t.status);
            const end = t.closed_at || t.resolved_at;
            return (
              <article key={t.id} className="history-card" onClick={() => navigate(`/support?ticket=${t.id}&return=${encodeURIComponent(`/support/history/${filter}`)}`)} style={{ cursor: 'pointer' }} title="Click to view ticket details">
                <div className="history-card-head">
                  <span className="history-ticket">{t.ticket_no || `#${t.id}`}</span>
                  {t.complaint_no && <span className="history-complaint">Complaint: {t.complaint_no}</span>}
                  {(t.is_on_call || t.resolution_type === 'on_call' || t.category_id === 918) && (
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
                    <strong>{t.category_name || t.subject || '—'}</strong>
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
