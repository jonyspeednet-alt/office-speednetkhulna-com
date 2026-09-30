import React, { useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import '../styles/AdminDashboard.css';

const getSidebarIdentity = () => {
  const user = localStorage.getItem('user');
  if (!user) return 'default';

  try {
    const parsed = JSON.parse(user);
    const id = parsed?.id ?? 'default';
    const role = (parsed?.role || 'staff').toLowerCase();
    return `${id}:${role}`;
  } catch (error) {
    return 'default';
  }
};

const Layout = () => {
  const [sidebarKey, setSidebarKey] = useState(getSidebarIdentity);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      const stored = localStorage.getItem('sidebarCollapsed');
      if (stored === 'true') return true;
      if (stored === 'false') return false;
      if (typeof window !== 'undefined' && window.innerWidth < 1100) return true;
    } catch {
      return false;
    }
    return false;
  });

  useEffect(() => {
    const syncSidebarKey = () => {
      const nextKey = getSidebarIdentity();
      setSidebarKey((prev) => (prev === nextKey ? prev : nextKey));
    };

    const handleStorageChange = (e) => {
      if (!e || e.key === 'user' || e.key === 'token') {
        syncSidebarKey();
      }
    };

    syncSidebarKey();
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('auth-change', syncSidebarKey);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('auth-change', syncSidebarKey);
    };
  }, []);

  useEffect(() => {
    const syncCollapsed = () => {
      try {
        setSidebarCollapsed(localStorage.getItem('sidebarCollapsed') === 'true');
      } catch {
        // ignore — keep last known state
      }
    };

    const handleCollapsedEvent = (e) => {
      if (e && typeof e.detail === 'boolean') {
        setSidebarCollapsed(e.detail);
      } else {
        syncCollapsed();
      }
    };

    const handleCollapsedStorage = (e) => {
      if (!e || !e.key || e.key === 'sidebarCollapsed') {
        syncCollapsed();
      }
    };

    syncCollapsed();
    window.addEventListener('sidebar-collapsed-change', handleCollapsedEvent);
    window.addEventListener('storage', handleCollapsedStorage);

    return () => {
      window.removeEventListener('sidebar-collapsed-change', handleCollapsedEvent);
      window.removeEventListener('storage', handleCollapsedStorage);
    };
  }, []);

  return (
    <div className={`admin-wrapper ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
      <Sidebar key={sidebarKey} />
      <main id="main-content" className="main-content admin-dashboard-page">
        <Outlet />
      </main>
    </div>
  );
};

export default Layout;