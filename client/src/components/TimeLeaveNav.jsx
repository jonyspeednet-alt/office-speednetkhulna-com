import React from 'react';
import { Link } from 'react-router-dom';
import '../styles/TimeLeaveNav.css';

const TABS = [
  { key: 'attendance', to: '/my-attendance', icon: 'fa-fingerprint', label: 'My Attendance' },
  { key: 'leaves', to: '/my-leaves', icon: 'fa-list-check', label: 'My Leaves' },
  { key: 'calendar', to: '/leave-calendar', icon: 'fa-calendar-days', label: 'Leave Calendar' },
];

const TimeLeaveNav = ({ active }) => {
  return (
    <nav className="tln-nav" aria-label="Time and leave navigation">
      <div className="tln-tabs">
        {TABS.map((tab) => {
          const isActive = active === tab.key;
          return (
            <Link
              key={tab.key}
              to={tab.to}
              aria-current={isActive ? 'page' : undefined}
              className={`tln-tab ${isActive ? 'is-active' : ''}`}
            >
              <i className={`fas ${tab.icon}`} aria-hidden="true" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default TimeLeaveNav;
