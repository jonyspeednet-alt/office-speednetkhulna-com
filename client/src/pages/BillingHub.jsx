import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import apiClient from '../config/axiosConfig';
import { hasPermission } from '../constants/partnerConstants';
import MonthlySummary from './MonthlySummary';
import Invoice from './Invoice';
import BillingLogs from './BillingLogs';
import PartnerReport from './PartnerReport';
import '../styles/BandwidthHub.css';

const TAB_META = [
  {
    key: 'summary',
    label: 'Monthly Summary',
    icon: 'fas fa-calendar-check',
  },
  {
    key: 'invoices',
    label: 'Invoices',
    icon: 'fas fa-file-invoice-dollar',
  },
  {
    key: 'logs',
    label: 'Billing Logs',
    icon: 'fas fa-receipt',
  },
  {
    key: 'analytics',
    label: 'Analytics',
    icon: 'fas fa-chart-line',
  },
];

const BillingHub = ({ defaultTab = 'summary' }) => {
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: meData } = useQuery({
    queryKey: ['me'],
    queryFn: async () => (await apiClient.get('/api/auth/me')).data,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const user = meData?.user || null;

  const canSummary = useMemo(
    () => hasPermission(user, ['billing.monthly_summary.view', 'billing.generate_bill']),
    [user],
  );
  const canInvoice = useMemo(
    () => hasPermission(user, ['billing.invoice.view', 'billing.invoice.static_view']),
    [user],
  );
  const canLogs = useMemo(() => hasPermission(user, 'billing.logs.view'), [user]);
  const canAnalytics = useMemo(() => hasPermission(user, 'billing.monthly_summary.view'), [user]);

  const availableTabs = useMemo(() => {
    const allowed = {
      summary: canSummary,
      invoices: canInvoice,
      logs: canLogs,
      analytics: canAnalytics,
    };
    return TAB_META.filter((tab) => allowed[tab.key]);
  }, [canSummary, canInvoice, canLogs, canAnalytics]);

  const urlTab = searchParams.get('tab') || '';

  const activeTab = useMemo(() => {
    if (urlTab && availableTabs.some((t) => t.key === urlTab)) return urlTab;
    if (defaultTab && availableTabs.some((t) => t.key === defaultTab)) return defaultTab;
    return availableTabs[0]?.key || defaultTab || 'summary';
  }, [urlTab, defaultTab, availableTabs]);

  const switchTab = (nextKey, extraParams = {}) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', nextKey);
        Object.entries(extraParams).forEach(([k, v]) => {
          if (v === null || v === undefined || v === '') next.delete(k);
          else next.set(k, String(v));
        });
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="bw-shell">
      <div className="bw-container">
        <header className="bw-header no-print">
          <div className="bw-header-title">
            <div className="bw-header-icon" aria-hidden="true">
              <i className="fas fa-file-invoice-dollar" />
            </div>
            <div>
              <p className="bw-eyebrow">Reseller &amp; Partner Billing</p>
              <h1 className="bw-title">Billing Hub</h1>
              <p className="bw-subtitle">
                Monthly billing summary, partner invoices, payment logs, and revenue analytics in one place.
              </p>
            </div>
          </div>
        </header>

        {availableTabs.length > 0 && (
          <nav className="bw-tabs-bar no-print" role="tablist" aria-label="Billing hub sections">
            {availableTabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`bw-tab ${isActive ? 'is-active' : ''}`}
                  onClick={() => switchTab(tab.key)}
                >
                  <i className={tab.icon} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        <div className="billing-hub-body">
          {activeTab === 'summary' && canSummary && (
            <MonthlySummary
              embedded
              onOpenLogs={(targetMonth) => switchTab('logs', { month: targetMonth || undefined })}
              onOpenInvoice={(resellerId, targetMonth) =>
                switchTab('invoices', { resellerId, month: targetMonth || undefined })
              }
            />
          )}
          {activeTab === 'invoices' && canInvoice && <Invoice embedded />}
          {activeTab === 'logs' && canLogs && <BillingLogs embedded />}
          {activeTab === 'analytics' && canAnalytics && <PartnerReport embedded />}
        </div>
      </div>
    </div>
  );
};

export default BillingHub;
