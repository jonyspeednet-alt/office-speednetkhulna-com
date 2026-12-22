import React, { Suspense, lazy, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  canViewAttendance,
  canViewLeaveReport,
  canViewRoster,
  currentUserFromStorage,
} from '../utils/pageAccess';
import '../styles/AttendanceHub.css';

const HubLoading = () => (
  <div className="d-flex justify-content-center align-items-center py-5">
    <div className="spinner-border text-primary" role="status">
      <span className="visually-hidden">Loading...</span>
    </div>
  </div>
);

const AttendanceDashboard = lazy(() => import('./AttendanceDashboard'));
const MonthlyAttendanceSheet = lazy(() => import('./MonthlyAttendanceSheet'));
const WeekendDutyRoster = lazy(() => import('./WeekendDutyRoster'));
const LeaveReport = lazy(() => import('./LeaveReport'));

const HUB_TABS = [
  {
    key: 'daily',
    path: '/attendance',
    label: 'দৈনিক হাজিরা',
    icon: 'fa-clock',
  },
  {
    key: 'monthly',
    path: '/attendance/monthly',
    label: 'মাসিক হাজিরা শিট',
    icon: 'fa-calendar-days',
  },
  {
    key: 'weekend-duty',
    path: '/attendance/weekend-duty',
    label: 'শুক্রবারের ডিউটি',
    icon: 'fa-calendar-check',
  },
  {
    key: 'leave-report',
    path: '/leave-report',
    label: 'হাজিরা ও ছুটি রিপোর্ট',
    icon: 'fa-chart-column',
  },
];

const resolveActiveTab = (pathname) => {
  const clean = String(pathname || '').replace(/\/+$/, '');
  if (clean === '/attendance/monthly') return 'monthly';
  if (clean === '/attendance/weekend-duty') return 'weekend-duty';
  if (clean === '/leave-report' || clean === '/reports') return 'leave-report';
  return 'daily';
};

const AttendanceHub = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const currentUser = useMemo(() => currentUserFromStorage(), []);
  const allowAttendance = useMemo(() => canViewAttendance(currentUser), [currentUser]);
  const allowRoster = useMemo(() => canViewRoster(currentUser), [currentUser]);
  const allowLeaveReport = useMemo(() => canViewLeaveReport(currentUser), [currentUser]);

  const visibleTabs = useMemo(
    () =>
      HUB_TABS.filter((tab) => {
        if (tab.key === 'weekend-duty') return allowRoster;
        if (tab.key === 'leave-report') return allowLeaveReport;
        return allowAttendance;
      }),
    [allowAttendance, allowRoster, allowLeaveReport]
  );

  const requestedTab = resolveActiveTab(location.pathname);
  const activeTab = visibleTabs.some((t) => t.key === requestedTab)
    ? requestedTab
    : visibleTabs[0]?.key || 'daily';

  return (
    <div className="ahub-shell">
      <header className="ahub-header">
        <div className="ahub-header-copy">
          <h1 className="ahub-title">হাজিরা ও ছুটি রিপোর্ট হাব</h1>
          <p className="ahub-subtitle">
            দৈনিক উপস্থিতি, মাসিক হাজিরা শিট, শুক্রবারের ডিউটি এবং ছুটির রিপোর্ট এক জায়গায়
          </p>
        </div>

        <div className="ahub-quick-links">
          <Link to="/manage-leaves" className="ahub-quick-btn">
            <i className="fas fa-clipboard-check" aria-hidden="true" />
            <span>ছুটি ও লেট অনুমোদন</span>
          </Link>
          <Link to="/leave-calendar" className="ahub-quick-btn">
            <i className="fas fa-calendar-week" aria-hidden="true" />
            <span>লিভ ক্যালেন্ডার</span>
          </Link>
        </div>
      </header>

      <nav className="ahub-tabbar" role="tablist" aria-label="Attendance and leave report views">
        {visibleTabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`ahub-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => {
                if (location.pathname !== tab.path) {
                  navigate(tab.path);
                }
              }}
            >
              <i className={`fas ${tab.icon}`} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="ahub-body">
        <Suspense fallback={<HubLoading />}>
          {activeTab === 'daily' && allowAttendance && <AttendanceDashboard embedded />}
          {activeTab === 'monthly' && allowAttendance && <MonthlyAttendanceSheet embedded />}
          {activeTab === 'weekend-duty' && allowRoster && <WeekendDutyRoster embedded />}
          {activeTab === 'leave-report' && allowLeaveReport && <LeaveReport embedded />}
        </Suspense>
      </div>
    </div>
  );
};

export default AttendanceHub;
