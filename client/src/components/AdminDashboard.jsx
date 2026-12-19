import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import ImageWithFallback from './ImageWithFallback';
import NoticeTicker from './NoticeTicker';
import { getAdminDashboardData } from '../services/adminDashboardService';
import { t } from '../i18n';
import {
  canAccessAdminDashboard,
  canViewAssets,
  currentUserFromStorage,
  hasAnyGrant,
} from '../utils/pageAccess';
import '../styles/AdminDashboard.css';

const fallbackData = {
  asOfDate: null,
  weekday: null,
  stats: {
    pending: 0,
    onLeave: 0,
    offDay: 0,
    totalStaff: 0,
    available: 0,
    oldestPendingAt: null,
  },
  attendanceToday: null,
  trend7d: [],
  onLeaveList: [],
  recentLeaves: [],
};

const getDhakaHour = () => {
  try {
    const raw = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      hour12: false,
    }).format(new Date());
    const h = Number(raw);
    return Number.isFinite(h) ? h % 24 : new Date().getHours();
  } catch {
    return new Date().getHours();
  }
};

const toAvatarSrc = (pic) => {
  if (!pic) return null;
  const raw = String(pic).trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw) || raw.startsWith('/')) return raw;
  return `/uploads/${raw.replace(/^\/+/, '')}`;
};

const getStatusMeta = (statusRaw) => {
  const norm = String(statusRaw || '').trim().toLowerCase();
  if (norm === 'approved') {
    return { cls: 'approved', label: t('adminDashboard.statusApproved'), filter: 'Approved' };
  }
  if (norm === 'rejected') {
    return { cls: 'rejected', label: t('adminDashboard.statusRejected'), filter: 'Rejected' };
  }
  if (norm === 'cancelled' || norm === 'canceled') {
    return { cls: 'cancelled', label: t('adminDashboard.statusCancelled'), filter: 'All' };
  }
  if (norm === 'primary approved') {
    return {
      cls: 'pending',
      label: t('adminDashboard.statusPrimaryApproved'),
      filter: 'Primary Approved',
    };
  }
  return { cls: 'pending', label: statusRaw ? t('adminDashboard.statusPending') : '-', filter: 'Pending' };
};

const formatDate = (value, fmt = 'DD MMM YYYY') => {
  if (!value) return '-';
  const parsed = moment(value);
  return parsed.isValid() ? parsed.format(fmt) : '-';
};

const QuickLink = ({ icon, label, to, tone }) => (
  <Link className={`ad-quick-link tone-${tone}`} to={to}>
    <span className="ad-quick-icon" aria-hidden="true">
      <i className={`fas ${icon}`} />
    </span>
    <span className="ad-quick-text">
      <strong>{label}</strong>
      <span>{t('adminDashboard.openNow')}</span>
    </span>
    <i className="fas fa-chevron-right ad-quick-arrow" aria-hidden="true" />
  </Link>
);

const AdminDashboard = () => {
  const currentUser = currentUserFromStorage();
  const canView = canAccessAdminDashboard(currentUser);

  const canManageLeaves = hasAnyGrant(currentUser, ['leave.manage', 'p_manage_leaves']);
  const canViewReports = hasAnyGrant(currentUser, [
    'reports.view',
    'p_reports',
    'attendance.view',
    'p_attendance_view',
    'leave.manage',
    'p_manage_leaves',
  ]);
  const canViewAttendance = hasAnyGrant(currentUser, [
    'attendance.view',
    'p_attendance_view',
    'leave.manage',
    'p_manage_leaves',
  ]);
  const canViewEmployees = hasAnyGrant(currentUser, [
    'users.manage',
    'p_manage_users',
    'employees.view',
    'p_employees',
  ]);
  const canViewMonthlySummary = hasAnyGrant(currentUser, [
    'billing.monthly_summary.view',
    'p_monthly_summary',
  ]);
  const canAccessAssets = canViewAssets(currentUser);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['adminDashboard'],
    queryFn: getAdminDashboardData,
    enabled: canView,
    select: (result) => ({
      asOfDate: result?.asOfDate || null,
      weekday: result?.weekday || null,
      stats: { ...fallbackData.stats, ...(result?.stats || {}) },
      attendanceToday: result?.attendanceToday || null,
      trend7d: Array.isArray(result?.trend7d) ? result.trend7d : [],
      onLeaveList: Array.isArray(result?.onLeaveList) ? result.onLeaveList : [],
      recentLeaves: Array.isArray(result?.recentLeaves) ? result.recentLeaves : [],
    }),
  });

  const dashboard = data || fallbackData;

  const quickLinks = useMemo(() => {
    const items = [];
    if (canManageLeaves) {
      items.push({
        icon: 'fa-list-check',
        label: t('adminDashboard.reviewRequests'),
        to: '/manage-leaves',
        tone: 'blue',
      });
    }
    if (canViewEmployees) {
      items.push({
        icon: 'fa-users',
        label: t('adminDashboard.employeeManagement'),
        to: '/employees',
        tone: 'violet',
      });
    }
    if (canViewReports) {
      items.push({
        icon: 'fa-file-lines',
        label: t('adminDashboard.reports'),
        to: '/leave-report',
        tone: 'green',
      });
    }
    if (canViewMonthlySummary) {
      items.push({
        icon: 'fa-signal',
        label: t('adminDashboard.monthlySummary'),
        to: '/monthly-summary',
        tone: 'amber',
      });
    }
    if (canAccessAssets) {
      items.push({
        icon: 'fa-boxes-stacked',
        label: t('adminDashboard.assetManagement'),
        to: '/asset-management',
        tone: 'indigo',
      });
    }
    return items;
  }, [canManageLeaves, canViewEmployees, canViewReports, canViewMonthlySummary, canAccessAssets]);

  const summary = useMemo(() => {
    const total = Number(dashboard.stats.totalStaff || 0);
    const onLeave = Number(dashboard.stats.onLeave || 0);
    const offDay = Number(dashboard.stats.offDay || 0);
    const pending = Number(dashboard.stats.pending || 0);
    const available =
      typeof dashboard.stats.available === 'number'
        ? Math.max(dashboard.stats.available, 0)
        : Math.max(total - onLeave - offDay, 0);

    const workReadyPct = total > 0 ? Math.round((available / total) * 100) : 0;
    const onLeavePct = total > 0 ? Math.round((onLeave / total) * 100) : 0;
    const offDayPct = total > 0 ? Math.max(0, 100 - workReadyPct - onLeavePct) : 0;
    const pendingRate = total > 0 ? Math.round((pending / total) * 100) : 0;

    let oldestPendingHours = null;
    if (pending > 0 && dashboard.stats.oldestPendingAt) {
      const dt = new Date(dashboard.stats.oldestPendingAt);
      if (!Number.isNaN(dt.getTime())) {
        oldestPendingHours = Math.max(0, Math.round((Date.now() - dt.getTime()) / 36e5));
      }
    }

    return {
      total,
      onLeave,
      offDay,
      pending,
      available,
      workReadyPct,
      onLeavePct,
      offDayPct,
      pendingRate,
      oldestPendingHours,
    };
  }, [dashboard.stats]);

  const trendSummary = useMemo(() => {
    const list = Array.isArray(dashboard.trend7d) ? dashboard.trend7d : [];
    const total = list.reduce((sum, item) => sum + Number(item?.count || 0), 0);
    const max = list.reduce((m, item) => Math.max(m, Number(item?.count || 0)), 0);
    return { list, total, max };
  }, [dashboard.trend7d]);

  const greeting = useMemo(() => {
    const hour = getDhakaHour();
    if (hour < 12) return t('adminDashboard.morning');
    if (hour < 17) return t('adminDashboard.afternoon');
    return t('adminDashboard.evening');
  }, []);

  const displayName = useMemo(() => {
    const name = String(currentUser?.full_name || '').trim();
    if (!name) return t('adminDashboard.adminTitle');
    return name.split(/\s+/)[0];
  }, [currentUser?.full_name]);

  const remainingOnLeave = Math.max(summary.onLeave - dashboard.onLeaveList.length, 0);

  const alerts = useMemo(() => {
    const list = [];
    if (summary.oldestPendingHours !== null && summary.oldestPendingHours >= 12) {
      list.push({
        tone: 'warn',
        icon: 'fa-clock',
        text: t('adminDashboard.oldestPendingWarning').replace(
          '{hours}',
          String(summary.oldestPendingHours),
        ),
      });
    }
    if (summary.pending > 0) {
      list.push({
        tone: 'info',
        icon: 'fa-inbox',
        text: t('adminDashboard.pendingQueueSummary').replace('{count}', String(summary.pending)),
      });
    }
    return list;
  }, [summary.oldestPendingHours, summary.pending]);

  if (!canView) {
    return (
      <div className="admin-dash-shell">
        <div className="ad-error" role="alert">
          <i className="fas fa-lock" aria-hidden="true" />
          <span>{t('adminDashboard.accessDenied')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-dash-shell">
      <NoticeTicker />

      {isLoading ? (
        <div className="admin-skeleton-v2" role="status" aria-label={t('adminDashboard.loadingLabel')}>
          <div className="sk-hero" />
          <div className="sk-grid" />
          <div className="sk-split">
            <div className="sk-main" />
            <div className="sk-side" />
          </div>
        </div>
      ) : error ? (
        <div className="ad-error" role="alert">
          <i className="fas fa-triangle-exclamation" aria-hidden="true" />
          <span>{error.message || t('adminDashboard.dashboardLoadError')}</span>
          <button type="button" className="ad-btn secondary" onClick={() => refetch()}>
            <i className="fas fa-rotate-right" aria-hidden="true" />
            <span>{t('adminDashboard.retryAction')}</span>
          </button>
        </div>
      ) : (
        <>
          <section className="ad-hero" aria-label={t('adminDashboard.adminControl')}>
            <div className="ad-hero-top">
              <div className="ad-hero-heading">
                <h1>
                  {greeting}, <span>{displayName}</span>
                </h1>
                <p className="ad-hero-sub">
                  {dashboard.asOfDate
                    ? `${t('adminDashboard.asOfLabel')}: ${formatDate(dashboard.asOfDate)}${dashboard.weekday ? ` · ${dashboard.weekday}` : ''}`
                    : t('adminDashboard.adminControl')}
                </p>
              </div>

              <div className="ad-hero-right">
                {summary.pending > 0 && canManageLeaves && (
                  <Link className="ad-pending-badge" to="/manage-leaves?status=Pending">
                    <i className="fas fa-clock" aria-hidden="true" />
                    <span>{t('adminDashboard.pendingCount').replace('{count}', String(summary.pending))}</span>
                  </Link>
                )}
                <button
                  type="button"
                  className="ad-btn secondary"
                  onClick={() => refetch()}
                  disabled={isFetching}
                >
                  <i className={`fas fa-rotate-right ${isFetching ? 'fa-spin' : ''}`} aria-hidden="true" />
                  <span>{t('adminDashboard.refreshAction')}</span>
                </button>
              </div>
            </div>

            <div className="ad-metrics-grid">
              <div className="ad-metric">
                <span className="ad-metric-label">{t('adminDashboard.totalEmployees')}</span>
                <strong className="ad-metric-value">{summary.total}</strong>
                <span className="ad-metric-meta">{t('adminDashboard.teamCount').replace('{count}', String(summary.total))}</span>
              </div>
              <div className="ad-metric is-success">
                <span className="ad-metric-label">{t('adminDashboard.available')}</span>
                <strong className="ad-metric-value">{summary.available}</strong>
                <span className="ad-metric-meta">{t('adminDashboard.workReady')}: {summary.workReadyPct}%</span>
              </div>
              <div className="ad-metric">
                <span className="ad-metric-label">{t('adminDashboard.onLeave')}</span>
                <strong className="ad-metric-value">{summary.onLeave}</strong>
                <span className="ad-metric-meta">{t('adminDashboard.todayOnLeave')}</span>
              </div>
              <div className="ad-metric">
                <span className="ad-metric-label">{t('adminDashboard.offDay')}</span>
                <strong className="ad-metric-value">{summary.offDay}</strong>
                <span className="ad-metric-meta">{t('adminDashboard.todayOffDay')}</span>
              </div>
              <div className="ad-metric is-accent">
                <span className="ad-metric-label">{t('adminDashboard.pendingLeaves')}</span>
                <strong className="ad-metric-value">{summary.pending}</strong>
                <span className="ad-metric-meta">{t('adminDashboard.pendingRate')}: {summary.pendingRate}%</span>
              </div>
            </div>

            {(canManageLeaves || canViewReports || canViewMonthlySummary) && (
              <div className="ad-hero-actions">
                {canManageLeaves && (
                  <Link to="/manage-leaves?status=Pending" className="ad-btn primary">
                    <i className="fas fa-bolt" aria-hidden="true" />
                    <span>{t('adminDashboard.reviewQueue')}</span>
                  </Link>
                )}
                {canViewReports && (
                  <Link to="/leave-report" className="ad-btn secondary">
                    <i className="fas fa-chart-column" aria-hidden="true" />
                    <span>{t('adminDashboard.reports')}</span>
                  </Link>
                )}
                {canViewMonthlySummary && (
                  <Link to="/monthly-summary" className="ad-btn secondary">
                    <i className="fas fa-calendar-days" aria-hidden="true" />
                    <span>{t('adminDashboard.monthlySummary')}</span>
                  </Link>
                )}
              </div>
            )}
          </section>

          {quickLinks.length > 0 && (
            <section
              className="ad-quick-rail"
              style={{ '--ad-quick-cols': Math.min(quickLinks.length, 5) }}
              aria-label={t('adminDashboard.quickActions')}
            >
              {quickLinks.map((item) => (
                <QuickLink
                  key={item.to}
                  icon={item.icon}
                  label={item.label}
                  to={item.to}
                  tone={item.tone}
                />
              ))}
            </section>
          )}

          <section className="ad-layout">
            <div className="ad-main">
              <article className="ad-panel">
                <div className="ad-panel-head">
                  <div>
                    <p className="ad-kicker">{t('adminDashboard.recentActivityKicker')}</p>
                    <h2>{t('adminDashboard.latestLeaveRequests')}</h2>
                  </div>
                  {canManageLeaves && (
                    <Link to="/manage-leaves" className="ad-panel-link">
                      {t('adminDashboard.viewAll')}
                    </Link>
                  )}
                </div>

                <div className="ad-feed">
                  {dashboard.recentLeaves.length === 0 ? (
                    <div className="ad-empty">{t('adminDashboard.noRecentActivityText')}</div>
                  ) : (
                    dashboard.recentLeaves.map((leave, index) => {
                      const statusMeta = getStatusMeta(leave.status);
                      const rowContent = (
                        <>
                          <ImageWithFallback
                            src={toAvatarSrc(leave.profile_pic)}
                            fallbackName={leave.full_name}
                            className="ad-avatar"
                            alt=""
                            width="44px"
                            height="44px"
                          />
                          <div className="ad-feed-body">
                            <div className="ad-feed-title">
                              <strong>{leave.full_name}</strong>
                              <span className={`ad-status-tag is-${statusMeta.cls}`}>
                                {statusMeta.label}
                              </span>
                            </div>
                            <div className="ad-feed-meta">
                              <span>{leave.type_name || t('adminDashboard.leaveGeneric')}</span>
                              <span className="ad-tabular">
                                {formatDate(leave.start_date, 'DD MMM')} – {formatDate(leave.end_date, 'DD MMM YYYY')}
                              </span>
                              {leave.employee_id && (
                                <span className="ad-mono">{leave.employee_id}</span>
                              )}
                            </div>
                          </div>
                          {canManageLeaves && (
                            <i className="fas fa-chevron-right ad-row-arrow" aria-hidden="true" />
                          )}
                        </>
                      );

                      if (canManageLeaves) {
                        const target =
                          statusMeta.filter && statusMeta.filter !== 'All'
                            ? `/manage-leaves?status=${encodeURIComponent(statusMeta.filter)}`
                            : '/manage-leaves';
                        return (
                          <Link
                            className="ad-feed-row is-link"
                            key={leave.id || index}
                            to={target}
                            aria-label={t('adminDashboard.openLeaveQueue').replace('{name}', leave.full_name || '')}
                          >
                            {rowContent}
                          </Link>
                        );
                      }

                      return (
                        <div className="ad-feed-row" key={leave.id || index}>
                          {rowContent}
                        </div>
                      );
                    })
                  )}
                </div>
              </article>

              {trendSummary.list.length > 0 && (
                <article className="ad-panel">
                  <div className="ad-panel-head">
                    <div>
                      <p className="ad-kicker">{t('adminDashboard.trendKicker')}</p>
                      <h2>{t('adminDashboard.trendTitle')}</h2>
                    </div>
                    <span className="ad-panel-count">
                      {t('adminDashboard.trendTotal').replace('{count}', String(trendSummary.total))}
                    </span>
                  </div>

                  {trendSummary.total === 0 ? (
                    <div className="ad-empty">{t('adminDashboard.trendEmpty')}</div>
                  ) : (
                    <div className="ad-trend-chart" role="img" aria-label={t('adminDashboard.trendTitle')}>
                      {trendSummary.list.map((day) => {
                        const val = Number(day.count || 0);
                        const heightPct = trendSummary.max > 0 ? Math.max((val / trendSummary.max) * 100, val > 0 ? 10 : 4) : 4;
                        const label = formatDate(day.date, 'ddd');
                        return (
                          <div className="ad-trend-col" key={day.date} title={`${formatDate(day.date, 'DD MMM')}: ${val}`}>
                            <span className="ad-trend-val ad-tabular">{val}</span>
                            <div className="ad-trend-track">
                              <span
                                className={`ad-trend-bar ${val === 0 ? 'is-zero' : ''}`}
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            <span className="ad-trend-label">{label}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              )}
            </div>

            <aside className="ad-side">
              <article className="ad-panel">
                <div className="ad-panel-head">
                  <div>
                    <p className="ad-kicker">{t('adminDashboard.alertsKicker')}</p>
                    <h2>{t('adminDashboard.whatNeedsAttention')}</h2>
                  </div>
                </div>
                <div className="ad-alerts">
                  {alerts.length === 0 ? (
                    <div className="ad-empty is-clear">
                      <i className="fas fa-circle-check" aria-hidden="true" />
                      <span>{t('adminDashboard.noUrgentAlerts')}</span>
                    </div>
                  ) : (
                    alerts.map((alert, idx) => (
                      <div className={`ad-alert-row is-${alert.tone}`} key={idx}>
                        <i className={`fas ${alert.icon}`} aria-hidden="true" />
                        <span>{alert.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </article>

              {dashboard.attendanceToday && (
                <article className="ad-panel">
                  <div className="ad-panel-head">
                    <div>
                      <p className="ad-kicker">{t('adminDashboard.attendanceTodayKicker')}</p>
                      <h2>{t('adminDashboard.attendanceTodayTitle')}</h2>
                    </div>
                    {canViewAttendance && (
                      <Link to="/attendance" className="ad-panel-link">
                        {t('adminDashboard.openAttendance')}
                      </Link>
                    )}
                  </div>

                  <div className="ad-att-grid">
                    <div className="ad-att-cell is-present">
                      <span className="ad-att-label">{t('adminDashboard.checkedIn')}</span>
                      <strong className="ad-att-val ad-tabular">{dashboard.attendanceToday.punched}</strong>
                    </div>
                    <div className="ad-att-cell is-late">
                      <span className="ad-att-label">{t('adminDashboard.lateArrivals')}</span>
                      <strong className="ad-att-val ad-tabular">{dashboard.attendanceToday.late}</strong>
                    </div>
                    <div className="ad-att-cell is-absent">
                      <span className="ad-att-label">{t('adminDashboard.absentToday')}</span>
                      <strong className="ad-att-val ad-tabular">{dashboard.attendanceToday.absent}</strong>
                    </div>
                  </div>
                  <p className="ad-att-foot ad-tabular">
                    {t('adminDashboard.trackedStaff').replace('{count}', String(dashboard.attendanceToday.tracked))}
                  </p>
                </article>
              )}

              <article className="ad-panel">
                <div className="ad-panel-head">
                  <div>
                    <p className="ad-kicker">{t('adminDashboard.teamStatus')}</p>
                    <h2>{t('adminDashboard.whoIsOutToday')}</h2>
                  </div>
                  <span className="ad-panel-count">
                    {t('adminDashboard.onLeaveBadge').replace('{count}', String(summary.onLeave))}
                  </span>
                </div>

                <div className="ad-out-list">
                  {dashboard.onLeaveList.length === 0 ? (
                    <div className="ad-empty">{t('adminDashboard.everyonePresent')}</div>
                  ) : (
                    dashboard.onLeaveList.map((staff, index) => {
                      const inner = (
                        <>
                          <ImageWithFallback
                            src={toAvatarSrc(staff.profile_pic)}
                            fallbackName={staff.full_name}
                            className="ad-avatar is-sm"
                            alt=""
                            width="38px"
                            height="38px"
                          />
                          <div className="ad-out-copy">
                            <strong>{staff.full_name}</strong>
                            <span>
                              {staff.leave_type || t('adminDashboard.leaveGeneric')}
                              {staff.end_date
                                ? ` · ${t('adminDashboard.untilDate').replace('{date}', formatDate(staff.end_date, 'DD MMM'))}`
                                : ''}
                            </span>
                          </div>
                          {staff.user_id && (
                            <i className="fas fa-chevron-right ad-row-arrow" aria-hidden="true" />
                          )}
                        </>
                      );

                      if (staff.user_id) {
                        return (
                          <Link
                            className="ad-out-row is-link"
                            key={staff.id || `${staff.user_id}-${index}`}
                            to={`/profile/${staff.user_id}`}
                            aria-label={t('adminDashboard.viewProfile').replace('{name}', staff.full_name || '')}
                          >
                            {inner}
                          </Link>
                        );
                      }

                      return (
                        <div className="ad-out-row" key={staff.id || `${staff.user_id}-${index}`}>
                          {inner}
                        </div>
                      );
                    })
                  )}
                  {remainingOnLeave > 0 && (
                    <Link className="ad-panel-link ad-more-link" to="/leave-calendar">
                      {t('adminDashboard.moreOnLeave').replace('{count}', String(remainingOnLeave))}
                    </Link>
                  )}
                </div>
              </article>

              <article className="ad-panel">
                <div className="ad-panel-head">
                  <div>
                    <p className="ad-kicker">{t('adminDashboard.liveStatsKicker')}</p>
                    <h2>{t('adminDashboard.workforceSnapshot')}</h2>
                  </div>
                </div>

                <div className="ad-snapshot">
                  <div className="ad-progress-bar" role="img" aria-label={t('adminDashboard.workforceSnapshot')}>
                    <span className="ad-seg is-available" style={{ width: `${summary.workReadyPct}%` }} />
                    <span className="ad-seg is-leave" style={{ width: `${summary.onLeavePct}%` }} />
                    <span className="ad-seg is-off" style={{ width: `${summary.offDayPct}%` }} />
                  </div>
                  <div className="ad-snapshot-legend">
                    <span>
                      <i className="ad-dot is-available" aria-hidden="true" />
                      {t('adminDashboard.available')}: <strong>{summary.available}</strong>
                    </span>
                    <span>
                      <i className="ad-dot is-leave" aria-hidden="true" />
                      {t('adminDashboard.onLeave')}: <strong>{summary.onLeave}</strong>
                    </span>
                    <span>
                      <i className="ad-dot is-off" aria-hidden="true" />
                      {t('adminDashboard.offDay')}: <strong>{summary.offDay}</strong>
                    </span>
                  </div>
                </div>
              </article>
            </aside>
          </section>
        </>
      )}
    </div>
  );
};

export default AdminDashboard;
