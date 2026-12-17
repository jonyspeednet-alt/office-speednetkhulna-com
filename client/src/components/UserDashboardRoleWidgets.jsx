import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import toast from 'react-hot-toast';
import { toggleWorkEntry } from '../services/officeWorkService';

const getToneClass = (status) => {
  const s = String(status || '').trim().toLowerCase();
  if (['completed', 'applied', 'approved', 'verified', 'received'].includes(s)) return 'ud-tone-success';
  if (['pending', 'ordered', 'in_progress', 'high'].includes(s)) return 'ud-tone-warn';
  if (['rejected', 'cancelled', 'urgent', 'overdue'].includes(s)) return 'ud-tone-danger';
  return 'ud-tone-brand';
};

/**
 * Unified "Action Needed" priority strip shown near the top of the dashboard
 * whenever the user has real pending tasks across their permitted modules.
 */
export const ActionCenterStrip = ({ items }) => {
  if (!Array.isArray(items) || items.length === 0) return null;

  return (
    <section className="ud-action-center" aria-label="Items needing your attention">
      <div className="ud-action-center-head">
        <span className="ud-action-center-title">
          <i className="fas fa-bolt" aria-hidden="true"></i>
          Needs Your Attention
        </span>
        <span className="ud-action-center-count ud-tabular">
          {items.length} {items.length === 1 ? 'priority item' : 'priority items'}
        </span>
      </div>
      <div className="ud-action-center-list">
        {items.map((item) => (
          <Link key={item.id} to={item.to} className={`ud-priority-row is-${item.tone || 'warn'}`}>
            <div className="ud-priority-main">
              <span className="ud-priority-icon" aria-hidden="true">
                <i className={`fas ${item.icon}`}></i>
              </span>
              <div className="ud-priority-copy">
                <span className="ud-priority-label">{item.label}</span>
                {item.sub && <span className="ud-priority-sub">{item.sub}</span>}
              </div>
            </div>
            <span className="ud-priority-cta">
              {item.cta || 'Open'}
              <i className="fas fa-arrow-right" aria-hidden="true"></i>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
};

/**
 * Universal Personal Office Work Tracker Widget (all authenticated staff).
 * Supports interactive completion toggle directly from the dashboard.
 */
export const OfficeWorkWidget = ({ entries, isLoading, todayYmd }) => {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('open');
  const [togglingId, setTogglingId] = useState(null);

  const toggleMutation = useMutation({
    mutationFn: (id) => toggleWorkEntry(id),
    onMutate: (id) => setTogglingId(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['userDashboardOfficeWork'] });
    },
    onError: () => {
      toast.error('Could not update task status');
    },
    onSettled: () => setTogglingId(null),
  });

  const stats = useMemo(() => {
    const list = Array.isArray(entries) ? entries : [];
    const open = list.filter((e) => !e.completed);
    const doneToday = list.filter(
      (e) => e.completed && (String(e.work_date || '').slice(0, 10) === todayYmd || String(e.completed_at || '').slice(0, 10) === todayYmd),
    );
    const dueToday = open.filter((e) => String(e.work_date || '').slice(0, 10) === todayYmd);
    const highPriority = open.filter((e) => String(e.priority || '').toLowerCase() === 'high');
    return {
      total: list.length,
      openCount: open.length,
      dueTodayCount: dueToday.length,
      doneTodayCount: doneToday.length,
      highPriorityCount: highPriority.length,
    };
  }, [entries, todayYmd]);

  const visibleEntries = useMemo(() => {
    const list = Array.isArray(entries) ? entries : [];
    const filtered = list.filter((item) => {
      if (filter === 'open') return !item.completed;
      if (filter === 'completed') return Boolean(item.completed);
      return true;
    });
    return filtered.slice(0, 5);
  }, [entries, filter]);

  return (
    <section className="ud-panel" aria-label="My daily office work">
      <div className="ud-panel-head">
        <div className="ud-panel-title-wrap">
          <h2 className="ud-panel-title">My Office Work</h2>
          <p className="ud-panel-sub">Your daily tasks and quick completion check-off</p>
        </div>

        <div className="ud-segmented" role="tablist" aria-label="Filter office work tasks">
          {[
            { key: 'open', label: `Open (${stats.openCount})` },
            { key: 'completed', label: 'Done' },
            { key: 'all', label: 'All' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              className={`ud-seg-btn ${filter === tab.key ? 'is-active' : ''}`}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="ud-stat-strip">
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Open tasks</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-brand">
            {isLoading ? '--' : stats.openCount}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Scheduled today</span>
          <span className={`ud-stat-cell-val ud-tabular ${stats.dueTodayCount > 0 ? 'ud-tone-warn' : 'ud-tone-muted'}`}>
            {isLoading ? '--' : stats.dueTodayCount}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">High priority</span>
          <span className={`ud-stat-cell-val ud-tabular ${stats.highPriorityCount > 0 ? 'ud-tone-danger' : 'ud-tone-muted'}`}>
            {isLoading ? '--' : stats.highPriorityCount}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Done today</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-success">
            {isLoading ? '--' : stats.doneTodayCount}
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="d-grid gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ud-sk-block" style={{ height: 42, width: '100%' }} />
          ))}
        </div>
      ) : visibleEntries.length === 0 ? (
        <div className="ud-empty">
          <i className="fas fa-list-check ud-empty-icon" aria-hidden="true"></i>
          <span className="ud-empty-title">
            {filter === 'open' ? 'No open office tasks' : 'No matching tasks found'}
          </span>
          <span className="ud-empty-sub">
            Log your daily deliverables in Office Work Tracker to track progress and hours.
          </span>
          <Link to="/office-work-tracker" className="ud-btn ud-btn-secondary mt-2">
            <i className="fas fa-plus" aria-hidden="true"></i>
            Log Work Task
          </Link>
        </div>
      ) : (
        <>
          <div className="ud-list">
            {visibleEntries.map((entry) => {
              const isBusy = togglingId === entry.id;
              const dateLabel = entry.work_date ? moment(entry.work_date).format('DD MMM') : '';
              return (
                <div key={entry.id} className="ud-row ud-work-row">
                  <button
                    type="button"
                    className={`ud-check-btn ${entry.completed ? 'is-checked' : ''}`}
                    onClick={() => toggleMutation.mutate(entry.id)}
                    disabled={isBusy}
                    aria-label={entry.completed ? `Mark "${entry.task}" incomplete` : `Mark "${entry.task}" complete`}
                  >
                    <i className={`fas ${entry.completed ? 'fa-check' : 'fa-circle'}`} aria-hidden="true"></i>
                  </button>
                  <div className="ud-row-main">
                    <div className="ud-row-title">
                      <span className={`ud-row-title-text ${entry.completed ? 'ud-line-through ud-tone-muted' : ''}`}>
                        {entry.task}
                      </span>
                    </div>
                    <div className="ud-row-meta ud-tabular">
                      {entry.category && <span>{entry.category}</span>}
                      {entry.category && dateLabel && <span className="ud-sep" aria-hidden="true">·</span>}
                      {dateLabel && <span>{dateLabel}</span>}
                      {entry.start_time && entry.end_time && (
                        <>
                          <span className="ud-sep" aria-hidden="true">·</span>
                          <span>{String(entry.start_time).slice(0, 5)}–{String(entry.end_time).slice(0, 5)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="ud-row-end">
                    <span className={`ud-status-text ${entry.completed ? 'ud-tone-success' : getToneClass(entry.priority)}`}>
                      {entry.completed ? 'Done' : (entry.priority || 'Normal')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="ud-panel-actions">
            <Link to="/office-work-tracker" className="ud-panel-link">
              Open Office Work Tracker
              <i className="fas fa-arrow-right" aria-hidden="true"></i>
            </Link>
          </div>
        </>
      )}
    </section>
  );
};

/**
 * NOC & Bandwidth Engineering Queue Widget
 * Shown for users with reseller.tasks.manage or reseller.requests.review
 */
export const EngineerBwWidget = ({ requests, isLoading, canTechTask, canReviewBw, canNocView }) => {
  const summary = useMemo(() => {
    const list = Array.isArray(requests) ? requests : [];
    const pendingReview = list.filter((r) => (r.admin_status || 'pending').toLowerCase() === 'pending');
    const readyForEng = list.filter(
      (r) =>
        (r.admin_status || '').toLowerCase() === 'approved' &&
        !['applied', 'completed'].includes((r.engineer_status || '').toLowerCase()),
    );
    const applied = list.filter((r) => ['applied', 'completed'].includes((r.engineer_status || '').toLowerCase()));

    const actionable = canTechTask && !canReviewBw
      ? readyForEng
      : [...readyForEng, ...pendingReview];

    return {
      total: list.length,
      pendingReviewCount: pendingReview.length,
      readyForEngCount: readyForEng.length,
      appliedCount: applied.length,
      recentActionable: actionable.slice(0, 4),
    };
  }, [requests, canTechTask, canReviewBw]);

  return (
    <section className="ud-panel" aria-label="Bandwidth requests and engineer tasks">
      <div className="ud-panel-head">
        <div className="ud-panel-title-wrap">
          <h2 className="ud-panel-title">NOC &amp; Bandwidth Operations</h2>
          <p className="ud-panel-sub">Partner bandwidth upgrades, downgrades, and engineering queue</p>
        </div>
        <Link to={canTechTask ? '/requests-admin?tab=engineer' : '/requests-admin'} className="ud-panel-link">
          {canTechTask ? 'Engineer queue' : 'Review requests'}
          <i className="fas fa-arrow-right" aria-hidden="true"></i>
        </Link>
      </div>

      <div className="ud-stat-strip">
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Pending review</span>
          <span className={`ud-stat-cell-val ud-tabular ${summary.pendingReviewCount > 0 ? 'ud-tone-warn' : 'ud-tone-muted'}`}>
            {isLoading ? '--' : summary.pendingReviewCount}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Ready to apply</span>
          <span className={`ud-stat-cell-val ud-tabular ${summary.readyForEngCount > 0 ? 'ud-tone-brand' : 'ud-tone-muted'}`}>
            {isLoading ? '--' : summary.readyForEngCount}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Applied</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-success">
            {isLoading ? '--' : summary.appliedCount}
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="d-grid gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ud-sk-block" style={{ height: 42, width: '100%' }} />
          ))}
        </div>
      ) : summary.recentActionable.length === 0 ? (
        <div className="ud-empty">
          <i className="fas fa-network-wired ud-empty-icon" aria-hidden="true"></i>
          <span className="ud-empty-title">All bandwidth tasks are up to date</span>
          <span className="ud-empty-sub">No pending bandwidth reviews or unapplied engineering changes right now.</span>
        </div>
      ) : (
        <div className="ud-list">
          {summary.recentActionable.map((req) => {
            const isReady = (req.admin_status || '').toLowerCase() === 'approved';
            return (
              <Link
                key={req.id}
                to={isReady && canTechTask ? '/requests-admin?tab=engineer' : '/requests-admin'}
                className="ud-row"
              >
                <div className="ud-row-main">
                  <div className="ud-row-title">
                    <span className="ud-row-title-text">{req.reseller_name || req.company_name || `Reseller #${req.reseller_id}`}</span>
                  </div>
                  <div className="ud-row-meta ud-tabular">
                    <span>{String(req.change_type || 'Change').toUpperCase()}</span>
                    <span className="ud-sep" aria-hidden="true">·</span>
                    <span>{req.bw_type || 'BW'} {req.requested_bw_mbps ? `${req.requested_bw_mbps} Mbps` : ''}</span>
                    {req.requested_effective_date && (
                      <>
                        <span className="ud-sep" aria-hidden="true">·</span>
                        <span>Eff. {moment(req.requested_effective_date).format('DD MMM')}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="ud-row-end">
                  <span className={`ud-status-text ${isReady ? 'ud-tone-brand' : 'ud-tone-warn'}`}>
                    {isReady ? 'Ready to apply' : 'Pending review'}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <div className="ud-panel-actions">
        {canTechTask && (
          <Link to="/requests-admin?tab=engineer" className="ud-btn ud-btn-primary">
            Engineer Tasks
          </Link>
        )}
        {canReviewBw && (
          <Link to="/requests-admin" className="ud-btn ud-btn-secondary">
            Admin Requests
          </Link>
        )}
        {canNocView && (
          <Link to="/reseller-list?view=noc" className="ud-btn ud-btn-secondary">
            NOC Status
          </Link>
        )}
      </div>
    </section>
  );
};

/**
 * Sales & Field Route Visits Widget
 * Shown for users with route_visit.manage or route_visit.verify
 */
export const SalesVisitsWidget = ({ visits, isLoading, todayYmd, canVerify }) => {
  const summary = useMemo(() => {
    const list = Array.isArray(visits) ? visits : [];
    const todayCount = list.filter((v) => String(v.visit_date || '').slice(0, 10) === todayYmd).length;
    const pendingVerify = list.filter((v) => String(v.status || 'pending').toLowerCase() === 'pending').length;
    const verified = list.filter((v) => String(v.status || '').toLowerCase() === 'verified').length;
    const totalCollection = list.reduce((sum, v) => sum + Number(v.collection_amount || 0), 0);
    return {
      total: list.length,
      todayCount,
      pendingVerify,
      verified,
      totalCollection,
      recent: list.slice(0, 4),
    };
  }, [visits, todayYmd]);

  return (
    <section className="ud-panel" aria-label="Sales and marketing route visits">
      <div className="ud-panel-head">
        <div className="ud-panel-title-wrap">
          <h2 className="ud-panel-title">Sales &amp; Field Visits</h2>
          <p className="ud-panel-sub">
            {moment().format('MMMM YYYY')} · {canVerify ? 'Team field visits and verification queue' : 'Your logged visits and collections'}
          </p>
        </div>
        <Link to="/sales-marketing" className="ud-panel-link">
          Open tracker
          <i className="fas fa-arrow-right" aria-hidden="true"></i>
        </Link>
      </div>

      <div className="ud-stat-strip">
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">This month</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-brand">{isLoading ? '--' : summary.total}</span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Today</span>
          <span className="ud-stat-cell-val ud-tabular">{isLoading ? '--' : summary.todayCount}</span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Pending verify</span>
          <span className={`ud-stat-cell-val ud-tabular ${summary.pendingVerify > 0 ? 'ud-tone-warn' : 'ud-tone-muted'}`}>
            {isLoading ? '--' : summary.pendingVerify}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Verified</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-success">{isLoading ? '--' : summary.verified}</span>
        </div>
      </div>

      {isLoading ? (
        <div className="d-grid gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ud-sk-block" style={{ height: 42, width: '100%' }} />
          ))}
        </div>
      ) : summary.recent.length === 0 ? (
        <div className="ud-empty">
          <i className="fas fa-route ud-empty-icon" aria-hidden="true"></i>
          <span className="ud-empty-title">No route visits logged this month</span>
          <span className="ud-empty-sub">Record your shop visits, collections, and follow-ups from Sales &amp; Marketing.</span>
        </div>
      ) : (
        <div className="ud-list">
          {summary.recent.map((v) => (
            <Link key={v.id} to="/sales-marketing" className="ud-row">
              <div className="ud-row-main">
                <div className="ud-row-title">
                  <span className="ud-row-title-text">{v.shop_name || v.area || 'Field Visit'}</span>
                </div>
                <div className="ud-row-meta ud-tabular">
                  <span>{v.area || 'Area'}</span>
                  <span className="ud-sep" aria-hidden="true">·</span>
                  <span>{String(v.visit_type || '').replace(/_/g, ' ')}</span>
                  {canVerify && v.staff_name && (
                    <>
                      <span className="ud-sep" aria-hidden="true">·</span>
                      <span>{v.staff_name}</span>
                    </>
                  )}
                  <span className="ud-sep" aria-hidden="true">·</span>
                  <span>{moment(v.visit_date).format('DD MMM')}</span>
                </div>
              </div>
              <div className="ud-row-end">
                <span className={`ud-status-text ${getToneClass(v.status || 'pending')}`}>
                  {v.status || 'Pending'}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="ud-panel-actions">
        <Link to="/sales-marketing" className="ud-btn ud-btn-primary">
          <i className="fas fa-plus" aria-hidden="true"></i>
          Log Field Visit
        </Link>
        <Link to="/internet-registration" className="ud-btn ud-btn-secondary">
          Internet Registrations
        </Link>
      </div>
    </section>
  );
};

/**
 * Procurement & Purchase Orders Widget
 * Shown for users with procurement.manage
 */
export const ProcurementWidget = ({ poData, isLoading }) => {
  const summary = useMemo(() => {
    const rows = Array.isArray(poData?.rows) ? poData.rows : [];
    const pending = rows.filter((p) => p.status === 'pending').length;
    const approved = rows.filter((p) => p.status === 'approved').length;
    const ordered = rows.filter((p) => p.status === 'ordered').length;
    const active = rows.filter((p) => !['received', 'cancelled', 'rejected'].includes(p.status)).slice(0, 4);
    return {
      total: Number(poData?.total || rows.length),
      pending,
      approved,
      ordered,
      active,
    };
  }, [poData]);

  return (
    <section className="ud-panel" aria-label="Procurement and purchase orders">
      <div className="ud-panel-head">
        <div className="ud-panel-title-wrap">
          <h2 className="ud-panel-title">Procurement &amp; Purchase Orders</h2>
          <p className="ud-panel-sub">Active orders awaiting approval, dispatch, or delivery</p>
        </div>
        <Link to="/view-pos" className="ud-panel-link">
          All POs
          <i className="fas fa-arrow-right" aria-hidden="true"></i>
        </Link>
      </div>

      <div className="ud-stat-strip">
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Pending</span>
          <span className={`ud-stat-cell-val ud-tabular ${summary.pending > 0 ? 'ud-tone-warn' : 'ud-tone-muted'}`}>
            {isLoading ? '--' : summary.pending}
          </span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Approved</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-brand">{isLoading ? '--' : summary.approved}</span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Ordered</span>
          <span className="ud-stat-cell-val ud-tabular ud-tone-success">{isLoading ? '--' : summary.ordered}</span>
        </div>
        <div className="ud-stat-cell">
          <span className="ud-stat-cell-label">Total POs</span>
          <span className="ud-stat-cell-val ud-tabular">{isLoading ? '--' : summary.total}</span>
        </div>
      </div>

      {isLoading ? (
        <div className="d-grid gap-2">
          {[0, 1].map((i) => (
            <div key={i} className="ud-sk-block" style={{ height: 42, width: '100%' }} />
          ))}
        </div>
      ) : summary.active.length === 0 ? (
        <div className="ud-empty">
          <i className="fas fa-file-invoice ud-empty-icon" aria-hidden="true"></i>
          <span className="ud-empty-title">No open purchase orders</span>
          <span className="ud-empty-sub">All recent orders have been received or closed.</span>
        </div>
      ) : (
        <div className="ud-list">
          {summary.active.map((po) => (
            <Link key={po.id} to="/view-pos" className="ud-row">
              <div className="ud-row-main">
                <div className="ud-row-title">
                  <span className="ud-tone-brand ud-tabular">{po.po_number || `PO #${po.id}`}</span>
                  <span className="ud-row-title-text">{po.vendor_name || 'Vendor'}</span>
                </div>
                <div className="ud-row-meta ud-tabular">
                  <span>{po.item_count || 0} {Number(po.item_count) === 1 ? 'item' : 'items'}</span>
                  {po.order_date && (
                    <>
                      <span className="ud-sep" aria-hidden="true">·</span>
                      <span>{moment(po.order_date).format('DD MMM YYYY')}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="ud-row-end">
                <span className={`ud-status-text ${getToneClass(po.status)}`}>
                  {po.status}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="ud-panel-actions">
        <Link to="/create-po" className="ud-btn ud-btn-primary">
          <i className="fas fa-plus" aria-hidden="true"></i>
          Create PO
        </Link>
        <Link to="/view-pos" className="ud-btn ud-btn-secondary">
          Manage POs
        </Link>
      </div>
    </section>
  );
};
