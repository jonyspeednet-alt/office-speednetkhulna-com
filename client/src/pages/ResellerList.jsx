import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import apiClient from '../config/axiosConfig';
import { getResellers } from '../services/resellerService';
import { notify } from '../utils/notify';
import { t } from '../i18n';
import {
  PARTNER_TABS,
  BW_COLUMNS_NO_NTTN as BW_COLUMNS,
  STATUS_META,
  COMMISSION_STATUS_META,
  FINANCIAL_PERMISSION_KEYS,
  num,
  formatNum,
  formatMoney,
  getDhakaMonthYm,
  formatMonthLabel,
  normalizeStatus,
  normalizeCommissionStatus,
  hasPermission,
} from '../constants/partnerConstants';
import '../styles/ResellerList.css';

const CHANNEL_ONLY_SORTS = new Set([
  'users_desc',
  'profit_share_desc',
  'collection_desc',
  'commission_desc',
]);

const BW_ONLY_SORTS = new Set(['bw_desc', 'pending_desc']);

const getRowTotalBw = (row) => {
  const computed = BW_COLUMNS.reduce((acc, col) => acc + num(row?.[col.key]), 0);
  if (computed > 0) return computed;
  return num(row?.current_bw_mbps);
};

const getRowTotalNttn = (row) => num(row?.nttn_capacity);

const getRowCommission = (row) => {
  if (row?.commission_net !== null && row?.commission_net !== undefined) {
    return num(row.commission_net);
  }
  return num(row?.estimated_commission);
};

const getRowEffectiveActiveUsers = (row) => {
  if (num(row?.live_user_count) > 0) return num(row.active_user_count);
  return num(row?.channel_user_count);
};

const parseSafeHttpUrl = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return null;
  const hasProtocol = /^https?:\/\//i.test(trimmed);
  if (!hasProtocol && !/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(hasProtocol ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
};

const ResellerList = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab') || 'distribution_partner';
  const activeTab = PARTNER_TABS[rawTab] ? rawTab : 'distribution_partner';
  const viewMode = searchParams.get('view') === 'noc' ? 'noc' : 'directory';
  const isNocView = viewMode === 'noc';
  const isChannelTab = activeTab === 'channel_partner';

  const defaultMonth = useMemo(() => getDhakaMonthYm(), []);
  const initialStatusParam = searchParams.get('status');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(() =>
    ['active', 'inactive', 'suspended'].includes(String(initialStatusParam || '').toLowerCase())
      ? String(initialStatusParam).toLowerCase()
      : 'all',
  );
  const [popFilter, setPopFilter] = useState('all');
  const [commissionFilter, setCommissionFilter] = useState('all');
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [sortBy, setSortBy] = useState('default');

  // Debounce search without firing a duplicate request on mount
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === debouncedSearch) return undefined;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, debouncedSearch]);

  // Reset tab-specific sort & commission filter when switching tabs
  useEffect(() => {
    setSortBy((prev) => {
      if (isChannelTab && BW_ONLY_SORTS.has(prev)) return 'default';
      if (!isChannelTab && CHANNEL_ONLY_SORTS.has(prev)) return 'default';
      return prev;
    });
    if (!isChannelTab || isNocView) {
      setCommissionFilter('all');
    }
    setPopFilter('all');
  }, [isChannelTab, isNocView]);

  const setActiveTab = (tabKey) => {
    if (!PARTNER_TABS[tabKey] || tabKey === activeTab) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', tabKey);
        return next;
      },
      { replace: true },
    );
  };

  const setViewMode = (mode) => {
    if (mode === viewMode) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (mode === 'noc') next.set('view', 'noc');
        else next.delete('view');
        return next;
      },
      { replace: true },
    );
  };

  // Server-authoritative permission check (reuses app-wide ['me'] cache)
  const { data: meData } = useQuery({
    queryKey: ['me'],
    queryFn: async () => (await apiClient.get('/api/auth/me')).data,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const canAddPartner = useMemo(
    () => hasPermission(meData?.user, 'reseller.add'),
    [meData],
  );

  const meCanViewFinancials = useMemo(
    () => hasPermission(meData?.user, FINANCIAL_PERMISSION_KEYS),
    [meData],
  );

  const queryMonth = isChannelTab && !isNocView ? selectedMonth : '';

  // Single unified data query (eliminates double-fetch bug)
  const {
    data: listPayload,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['resellers-list', activeTab, debouncedSearch, queryMonth],
    queryFn: () =>
      getResellers(debouncedSearch, {
        status: 'all',
        partner_type: activeTab,
        include_meta: true,
        limit: 500,
        ...(queryMonth ? { month: queryMonth } : {}),
      }),
    placeholderData: (previousData) => previousData,
    staleTime: 1000 * 30,
  });

  const canViewFinancials = useMemo(() => {
    if (isNocView) return false;
    if (typeof listPayload?.canViewFinancials === 'boolean') {
      return listPayload.canViewFinancials;
    }
    return meCanViewFinancials;
  }, [listPayload, meCanViewFinancials, isNocView]);

  const rows = useMemo(() => {
    if (Array.isArray(listPayload)) return listPayload;
    if (Array.isArray(listPayload?.rows)) return listPayload.rows;
    return [];
  }, [listPayload]);

  const tabCounts = useMemo(() => {
    const raw = listPayload?.tabCounts;
    if (raw && typeof raw === 'object') {
      return {
        distribution_partner: num(raw.distribution_partner),
        channel_partner: num(raw.channel_partner),
        mac_partner: num(raw.mac_partner),
      };
    }
    return null;
  }, [listPayload]);

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let suspended = 0;
    let totalBw = 0;
    let totalNttn = 0;
    let totalUsers = 0;
    let activeUsers = 0;
    let inactiveUsers = 0;
    let liveUsers = 0;
    let partnersWithUsers = 0;
    let pendingRequests = 0;
    let partnersWithPending = 0;
    let totalCollected = 0;
    let totalCommission = 0;
    let finalizedCount = 0;
    let unfinalizedCount = 0;
    let profitShareSum = 0;
    let profitSharePartners = 0;

    for (const r of rows) {
      const st = normalizeStatus(r.status);
      if (st === 'active') active += 1;
      else if (st === 'suspended') suspended += 1;
      else inactive += 1;

      totalBw += getRowTotalBw(r);
      totalNttn += getRowTotalNttn(r);

      const rowTotalUsers = num(r.channel_user_count);
      const rowLiveUsers = num(r.live_user_count);
      const rowActiveUsers = getRowEffectiveActiveUsers(r);
      const rowInactiveUsers = num(r.inactive_user_count);

      totalUsers += rowTotalUsers;
      liveUsers += rowLiveUsers;
      activeUsers += rowActiveUsers;
      inactiveUsers += rowInactiveUsers;
      if (rowTotalUsers > 0) partnersWithUsers += 1;

      const pending = num(r.pending_requests);
      if (pending > 0) {
        pendingRequests += pending;
        partnersWithPending += 1;
      }

      if (isChannelTab && canViewFinancials) {
        totalCollected += num(r.monthly_collected);
        totalCommission += getRowCommission(r);
        const pct = num(r.profit_share_percentage);
        if (pct > 0) {
          profitShareSum += pct;
          profitSharePartners += 1;
        }
        const commStatus = normalizeCommissionStatus(r.commission_status);
        if (commStatus === 'finalized') finalizedCount += 1;
        else unfinalizedCount += 1;
      }
    }

    return {
      total: rows.length,
      active,
      inactive,
      suspended,
      totalBw,
      totalNttn,
      totalUsers,
      liveUsers,
      activeUsers,
      inactiveUsers,
      partnersWithUsers,
      avgUsersPerPartner: rows.length > 0 ? totalUsers / rows.length : 0,
      pendingRequests,
      partnersWithPending,
      totalCollected,
      totalCommission,
      finalizedCount,
      unfinalizedCount,
      avgProfitShare:
        profitSharePartners > 0 ? profitShareSum / profitSharePartners : 0,
    };
  }, [rows, isChannelTab, canViewFinancials]);

  const availablePops = useMemo(() => {
    const pops = new Set();
    for (const row of rows) {
      const pop = String(row?.pop_location || '').trim();
      if (pop) pops.add(pop);
    }
    return Array.from(pops).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const localTerm = search.trim().toLowerCase();
    const list = rows.filter((row) => {
      const st = normalizeStatus(row.status);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (popFilter !== 'all' && String(row.pop_location || '').trim() !== popFilter) return false;

      if (isChannelTab && canViewFinancials && commissionFilter !== 'all') {
        const commStatus = normalizeCommissionStatus(row.commission_status);
        if (commissionFilter === 'needs_action') {
          if (commStatus === 'finalized') return false;
        } else if (commStatus !== commissionFilter) {
          return false;
        }
      }

      if (!localTerm) return true;
      const haystack = [
        row.name,
        row.company_name,
        row.reseller_code,
        row.phone,
        row.pop_location,
        !isChannelTab ? row.nttn_link : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(localTerm);
    });

    const statusRank = (s) => {
      const st = normalizeStatus(s);
      if (st === 'active') return 0;
      if (st === 'suspended') return 1;
      return 2;
    };

    return [...list].sort((a, b) => {
      if (sortBy === 'name_asc') {
        return String(a.name || a.company_name || '').localeCompare(
          String(b.name || b.company_name || ''),
          undefined,
          { sensitivity: 'base' },
        );
      }
      if (sortBy === 'bw_desc') {
        const diff = getRowTotalBw(b) - getRowTotalBw(a);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'users_desc') {
        const activeDiff =
          getRowEffectiveActiveUsers(b) - getRowEffectiveActiveUsers(a);
        if (activeDiff !== 0) return activeDiff;
        const totalDiff = num(b.channel_user_count) - num(a.channel_user_count);
        if (totalDiff !== 0) return totalDiff;
      }
      if (sortBy === 'profit_share_desc') {
        const diff =
          num(b.profit_share_percentage) - num(a.profit_share_percentage);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'collection_desc') {
        const diff = num(b.monthly_collected) - num(a.monthly_collected);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'commission_desc') {
        const diff = getRowCommission(b) - getRowCommission(a);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'pending_desc') {
        const diff = num(b.pending_requests) - num(a.pending_requests);
        if (diff !== 0) return diff;
      }
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      return num(b.id) - num(a.id);
    });
  }, [
    rows,
    search,
    statusFilter,
    popFilter,
    commissionFilter,
    sortBy,
    isChannelTab,
    canViewFinancials,
  ]);

  const bwColumnTotals = useMemo(() => {
    const totals = {};
    BW_COLUMNS.forEach((col) => {
      totals[col.key] = 0;
    });
    let totalBw = 0;
    let totalNttn = 0;
    filteredRows.forEach((row) => {
      BW_COLUMNS.forEach((col) => {
        totals[col.key] += num(row?.[col.key]);
      });
      totalBw += getRowTotalBw(row);
      totalNttn += getRowTotalNttn(row);
    });
    return { byKey: totals, totalBw, totalNttn };
  }, [filteredRows]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      statusFilter !== 'all' ||
      popFilter !== 'all' ||
      sortBy !== 'default' ||
      (isChannelTab && canViewFinancials && commissionFilter !== 'all') ||
      (isChannelTab && canViewFinancials && selectedMonth !== defaultMonth),
  );

  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setPopFilter('all');
    setCommissionFilter('all');
    setSelectedMonth(defaultMonth);
    setSortBy('default');
  };

  const fromListUrl = `/reseller-list?tab=${activeTab}${isNocView ? '&view=noc' : ''}`;

  const openPartnerProfile = (id) => {
    navigate(`/reseller-profile/${id}`, {
      state: { from: fromListUrl },
    });
  };

  const handleRowKeyDown = (e, id) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPartnerProfile(id);
    }
  };

  const handleExportExcel = () => {
    if (!filteredRows.length) {
      notify.info('এক্সপোর্ট করার মতো কোনো পার্টনার পাওয়া যায়নি');
      return;
    }
    const exportRows = filteredRows.map((r, idx) => {
      const base = {
        '#': idx + 1,
        'Partner Code': r.reseller_code || r.id,
        'Partner Name': r.name || '',
        'Company Name': r.company_name || '',
        Phone: r.phone || '',
        'POP Location': r.pop_location || '',
      };

      if (isChannelTab && !isNocView) {
        const channelExport = {
          ...base,
          'Active Users': getRowEffectiveActiveUsers(r),
          'Inactive Users': num(r.inactive_user_count),
          'Total Users': num(r.channel_user_count),
        };
        if (canViewFinancials) {
          channelExport['Profit Share (%)'] = num(r.profit_share_percentage);
          channelExport['Summary Month'] = selectedMonth;
          channelExport['Paying Users'] = num(r.monthly_paying_users);
          channelExport['Monthly Due (BDT)'] = num(r.monthly_due);
          channelExport['Monthly Collected (BDT)'] = num(r.monthly_collected);
          channelExport['Monthly Realized (BDT)'] = num(r.monthly_realized);
          channelExport['Commission (BDT)'] = getRowCommission(r);
          channelExport['Commission Status'] = normalizeCommissionStatus(
            r.commission_status,
          ).toUpperCase();
          channelExport['Closing Balance (BDT)'] =
            r.commission_closing_balance !== null &&
            r.commission_closing_balance !== undefined
              ? num(r.commission_closing_balance)
              : '';
        }
        channelExport.Status = normalizeStatus(r.status).toUpperCase();
        return channelExport;
      }

      return {
        ...base,
        'NTTN Link': r.nttn_link || '',
        'IIG (Mbps)': num(r.iig_bw),
        'BDIX (Mbps)': num(r.bdix_bw),
        'GGC (Mbps)': num(r.ggc_bw),
        'FNA (Mbps)': num(r.fna_bw),
        'CDN (Mbps)': num(r.cdn_bw),
        'BCDN (Mbps)': num(r.bcdn_bw),
        'NCDN (Mbps)': num(r.ncdn_bw),
        'PNI (Mbps)': num(r.pni_bw),
        'NTTN (Mbps)': num(r.nttn_capacity),
        'Total BW (Mbps)': getRowTotalBw(r),
        'Pending Requests': num(r.pending_requests),
        Status: normalizeStatus(r.status).toUpperCase(),
      };
    });

    const sheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    const tabMeta = PARTNER_TABS[activeTab];
    XLSX.utils.book_append_sheet(workbook, sheet, tabMeta.shortLabel);
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
    }).format(new Date());
    const suffix = isChannelTab && canViewFinancials ? selectedMonth : today;
    XLSX.writeFile(workbook, `partners_${activeTab}${isNocView ? '_noc' : ''}_${suffix}.xlsx`);
  };

  const renderNttnCell = (rawLink) => {
    const trimmed = String(rawLink || '').trim();
    if (!trimmed) {
      return <span className="rl-empty-dash">—</span>;
    }
    const safeUrl = parseSafeHttpUrl(trimmed);
    if (safeUrl) {
      return (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rl-nttn-link"
          title={trimmed}
          onClick={(e) => e.stopPropagation()}
        >
          <i className="fas fa-external-link-alt" aria-hidden="true" />
          <span className="rl-nttn-text">{trimmed}</span>
        </a>
      );
    }
    return (
      <span className="rl-nttn-plain" title={trimmed}>
        <i className="fas fa-link" aria-hidden="true" />
        <span className="rl-nttn-text">{trimmed}</span>
      </span>
    );
  };

  const renderStatus = (rawStatus) => {
    const key = normalizeStatus(rawStatus);
    const meta = STATUS_META[key] || STATUS_META.active;
    return (
      <span className={`rl-status rl-status--${meta.tone}`}>
        <span className="rl-status-dot" aria-hidden="true" />
        {meta.label}
      </span>
    );
  };

  const renderCommissionTag = (rawStatus) => {
    const key = normalizeCommissionStatus(rawStatus);
    const meta = COMMISSION_STATUS_META[key] || COMMISSION_STATUS_META.not_generated;
    return (
      <span className={`rl-comm-tag rl-comm-tag--${meta.tone}`}>
        {meta.label}
      </span>
    );
  };

  const renderChannelQuickActions = (partnerId, compact = false) => (
    <div
      className={`rl-quick-actions ${compact ? 'rl-quick-actions--mobile' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <Link
        to={`/reseller-profile/${partnerId}?tab=cp_users`}
        state={{ from: fromListUrl }}
        className="rl-action-chip"
        title="ইউজার তালিকা দেখুন"
        aria-label="Users"
      >
        <i className="fas fa-users" aria-hidden="true" />
        <span>ইউজার</span>
      </Link>
      {canViewFinancials && (
        <>
          <Link
            to={`/reseller-profile/${partnerId}?tab=cp_collection`}
            state={{ from: fromListUrl }}
            className="rl-action-chip"
            title="মাসিক কালেকশন দেখুন"
            aria-label="Collection"
          >
            <i className="fas fa-wallet" aria-hidden="true" />
            <span>কালেকশন</span>
          </Link>
          <Link
            to={`/reseller-profile/${partnerId}?tab=cp_commission`}
            state={{ from: fromListUrl }}
            className="rl-action-chip"
            title="কমিশন ও সেটেলমেন্ট দেখুন"
            aria-label="Commission"
          >
            <i className="fas fa-percentage" aria-hidden="true" />
            <span>কমিশন</span>
          </Link>
          <Link
            to={`/reseller-profile/${partnerId}?tab=cp_statement`}
            state={{ from: fromListUrl }}
            className="rl-action-chip"
            title="আর্থিক স্টেটমেন্ট দেখুন"
            aria-label="Statement"
          >
            <i className="fas fa-file-invoice" aria-hidden="true" />
            <span>স্টেটমেন্ট</span>
          </Link>
        </>
      )}
    </div>
  );

  const monthLabel = useMemo(
    () => formatMonthLabel(selectedMonth),
    [selectedMonth],
  );
  const onboardingUrl = `/partner-onboarding-form?partner_type=${PARTNER_TABS[activeTab].onboardingType}`;
  const tableColCount = isNocView
    ? 14
    : !isChannelTab
      ? 14
      : canViewFinancials
        ? 8
        : 6;
  const errorMessage =
    error?.response?.data?.message ||
    error?.message ||
    'পার্টনারের তালিকা লোড করা যায়নি';
  const showInitialSkeleton = isLoading && rows.length === 0;
  const headerSubtitle = isNocView
    ? t('partnerHub.nocSubtitle')
    : isChannelTab
      ? canViewFinancials
        ? 'চ্যানেল পার্টনারদের সক্রিয় ইউজার, প্রফিট শেয়ার, মাসিক কালেকশন ও কমিশন পরিচালনা করুন'
        : 'চ্যানেল পার্টনারদের প্রোফাইল, সক্রিয় ইউজার এবং যোগাযোগের তথ্য পরিচালনা করুন'
      : 'সকল পার্টনারের প্রোফাইল, ব্যান্ডউইথ বরাদ্দ এবং নেটওয়ার্ক কনফিগারেশন পরিচালনা করুন';
  const searchPlaceholder = isChannelTab && !isNocView
    ? 'নাম, কোড, ফোন বা লোকেশন দিয়ে খুঁজুন...'
    : 'নাম, কোড, ফোন, লোকেশন বা NTTN দিয়ে খুঁজুন...';

  return (
    <div className="rl-shell">
      <div className="rl-container">
        {/* Header */}
        <header className="rl-header">
          <div className="rl-header-title">
            <div className="rl-header-icon" aria-hidden="true">
              <i className={isNocView ? 'fas fa-signal' : isChannelTab ? 'fas fa-handshake' : 'fas fa-building'} />
            </div>
            <div>
              <h1 className="rl-title">
                {isNocView ? `${t('partnerHub.viewNoc')} — পার্টনার ডিরেক্টরি` : 'পার্টনার ডিরেক্টরি'}
              </h1>
              <p className="rl-subtitle">{headerSubtitle}</p>
            </div>
          </div>

          <div className="rl-header-actions">
            <div className="rl-mode-switch" role="group" aria-label="View mode">
              <button
                type="button"
                className={`rl-mode-btn ${!isNocView ? 'is-active' : ''}`}
                onClick={() => setViewMode('directory')}
              >
                <i className="fas fa-table-list" aria-hidden="true" />
                <span>{t('partnerHub.viewDirectory')}</span>
              </button>
              <button
                type="button"
                className={`rl-mode-btn ${isNocView ? 'is-active' : ''}`}
                onClick={() => setViewMode('noc')}
              >
                <i className="fas fa-network-wired" aria-hidden="true" />
                <span>{t('partnerHub.viewNoc')}</span>
              </button>
            </div>

            <button
              type="button"
              className="rl-btn rl-btn-ghost"
              onClick={handleExportExcel}
              disabled={showInitialSkeleton || filteredRows.length === 0}
            >
              <i className="fas fa-file-excel" aria-hidden="true" />
              <span>এক্সেল</span>
            </button>
            {canAddPartner && !isNocView && (
              <Link className="rl-btn rl-btn-primary" to={onboardingUrl}>
                <i className="fas fa-user-plus" aria-hidden="true" />
                <span>নতুন পার্টনার</span>
              </Link>
            )}
          </div>
        </header>

        {/* Partner Type Tabs */}
        <nav className="rl-tabs-bar" aria-label="Partner types">
          {Object.entries(PARTNER_TABS).map(([key, tab]) => {
            const active = activeTab === key;
            const count = tabCounts ? tabCounts[key] : active ? rows.length : null;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`rl-tab ${active ? 'is-active' : ''}`}
                onClick={() => setActiveTab(key)}
              >
                <i className={tab.icon} aria-hidden="true" />
                <span>{tab.label}</span>
                {count !== null && (
                  <span className="rl-tab-count">{count.toLocaleString('en-US')}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* KPI Summary Strip */}
        <section className="rl-kpi-grid" aria-label="Partner summary">
          <div className="rl-kpi-card">
            <div className="rl-kpi-label">মোট পার্টনার</div>
            <div className="rl-kpi-value">{stats.total.toLocaleString('en-US')}</div>
            <div className="rl-kpi-meta">{PARTNER_TABS[activeTab].label}</div>
          </div>

          <div className="rl-kpi-card">
            <div className="rl-kpi-label">সক্রিয় / নিষ্ক্রিয়</div>
            <div className="rl-kpi-value rl-kpi-value--success">
              {stats.active.toLocaleString('en-US')}
            </div>
            <div className="rl-kpi-meta">
              নিষ্ক্রিয় {stats.inactive} · সাসপেন্ডেড {stats.suspended}
            </div>
          </div>

          {isChannelTab && !isNocView ? (
            <div className="rl-kpi-card">
              <div className="rl-kpi-label">সক্রিয় / মোট ইউজার</div>
              <div className="rl-kpi-value">
                {stats.activeUsers.toLocaleString('en-US')}
                {stats.liveUsers > 0 && (
                  <span className="rl-kpi-unit">
                    / {stats.totalUsers.toLocaleString('en-US')}
                  </span>
                )}
              </div>
              <div className="rl-kpi-meta">
                {canViewFinancials && stats.avgProfitShare > 0
                  ? `নিষ্ক্রিয় ${stats.inactiveUsers} · গড় শেয়ার ${formatNum(stats.avgProfitShare)}%`
                  : `নিষ্ক্রিয় ${stats.inactiveUsers} · ${stats.partnersWithUsers} পার্টনারে ইউজার আছে`}
              </div>
            </div>
          ) : (
            <div className="rl-kpi-card">
              <div className="rl-kpi-label">মোট ব্যান্ডউইথ</div>
              <div className="rl-kpi-value">
                {formatNum(stats.totalBw)}
                <span className="rl-kpi-unit">Mbps</span>
              </div>
              <div className="rl-kpi-meta">
                {isNocView
                  ? `${t('partnerHub.totalCapacityNttn')}: ${formatNum(stats.totalNttn)} Mbps`
                  : 'IIG · BDIX · Cache · PNI'}
              </div>
            </div>
          )}

          {isChannelTab && !isNocView ? (
            canViewFinancials ? (
              <button
                type="button"
                className={`rl-kpi-card rl-kpi-card--interactive ${
                  commissionFilter === 'needs_action' ? 'is-selected' : ''
                }`}
                onClick={() =>
                  setCommissionFilter((prev) =>
                    prev === 'needs_action' ? 'all' : 'needs_action',
                  )
                }
                disabled={stats.unfinalizedCount === 0}
                title="ফাইনালাইজ বাকি পার্টনারগুলো ফিল্টার করতে ক্লিক করুন"
              >
                <div className="rl-kpi-label">কালেকশন ({monthLabel})</div>
                <div className="rl-kpi-value">
                  ৳{formatMoney(stats.totalCollected)}
                </div>
                <div className="rl-kpi-meta">
                  কমিশন ৳{formatMoney(stats.totalCommission)} · ফাইনালাইজড{' '}
                  {stats.finalizedCount}/{stats.total}
                </div>
              </button>
            ) : (
              <div className="rl-kpi-card">
                <div className="rl-kpi-label">গড় ইউজার / পার্টনার</div>
                <div className="rl-kpi-value">
                  {formatNum(stats.avgUsersPerPartner)}
                </div>
                <div className="rl-kpi-meta">
                  {stats.partnersWithUsers} জন পার্টনারে ইউজার নিবন্ধিত
                </div>
              </div>
            )
          ) : (
            <button
              type="button"
              className={`rl-kpi-card rl-kpi-card--interactive ${
                sortBy === 'pending_desc' ? 'is-selected' : ''
              }`}
              onClick={() =>
                setSortBy((prev) =>
                  prev === 'pending_desc' ? 'default' : 'pending_desc',
                )
              }
              disabled={stats.pendingRequests === 0}
              title="পেন্ডিং রিকোয়েস্ট আগে দেখতে ক্লিক করুন"
            >
              <div className="rl-kpi-label">পেন্ডিং BW রিকোয়েস্ট</div>
              <div
                className={`rl-kpi-value ${
                  stats.pendingRequests > 0 ? 'rl-kpi-value--warn' : ''
                }`}
              >
                {stats.pendingRequests.toLocaleString('en-US')}
              </div>
              <div className="rl-kpi-meta">
                {stats.partnersWithPending > 0
                  ? `${stats.partnersWithPending} জন পার্টনারে অপেক্ষমাণ`
                  : 'কোনো পেন্ডিং রিকোয়েস্ট নেই'}
              </div>
            </button>
          )}
        </section>

        {/* Filter Toolbar */}
        <section className="rl-toolbar" aria-label="Filter partners">
          <div className="rl-search-wrap">
            <i className="fas fa-search rl-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="rl-search-input"
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search partners"
            />
            {search && (
              <button
                type="button"
                className="rl-search-clear"
                onClick={() => {
                  setSearch('');
                  setDebouncedSearch('');
                }}
                aria-label="Clear search"
              >
                <i className="fas fa-times" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="rl-toolbar-controls">
            {isChannelTab && canViewFinancials && (
              <input
                type="month"
                className="rl-select rl-month-input"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value || defaultMonth)}
                aria-label="Select billing month"
                title="মাসিক কালেকশন ও কমিশন দেখার মাস নির্বাচন করুন"
              />
            )}

            <select
              className="rl-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">সব স্ট্যাটাস</option>
              <option value="active">সক্রিয়</option>
              <option value="inactive">নিষ্ক্রিয়</option>
              <option value="suspended">সাসপেন্ডেড</option>
            </select>

            {availablePops.length > 0 && (
              <select
                className="rl-select"
                value={popFilter}
                onChange={(e) => setPopFilter(e.target.value)}
                aria-label={t('partnerHub.allPops')}
              >
                <option value="all">{t('partnerHub.allPops')}</option>
                {availablePops.map((pop) => (
                  <option key={pop} value={pop}>
                    {pop}
                  </option>
                ))}
              </select>
            )}

            {isChannelTab && canViewFinancials && (
              <select
                className="rl-select"
                value={commissionFilter}
                onChange={(e) => setCommissionFilter(e.target.value)}
                aria-label="Filter by commission status"
              >
                <option value="all">সব কমিশন স্ট্যাটাস</option>
                <option value="finalized">ফাইনালাইজড</option>
                <option value="draft">ড্রাফট</option>
                <option value="not_generated">হিসাব হয়নি</option>
                <option value="needs_action">ফাইনালাইজ বাকি</option>
              </select>
            )}

            <select
              className="rl-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort partners"
            >
              <option value="default">সাজান: ডিফল্ট (সক্রিয় আগে)</option>
              <option value="name_asc">নাম (A–Z)</option>
              {isChannelTab && !isNocView ? (
                <>
                  <option value="users_desc">সক্রিয় ইউজার বেশি আগে</option>
                  {canViewFinancials && (
                    <>
                      <option value="profit_share_desc">
                        Profit Share (%) বেশি আগে
                      </option>
                      <option value="collection_desc">কালেকশন বেশি আগে</option>
                      <option value="commission_desc">কমিশন বেশি আগে</option>
                    </>
                  )}
                </>
              ) : (
                <>
                  <option value="bw_desc">বেশি ব্যান্ডউইথ আগে</option>
                  <option value="pending_desc">পেন্ডিং রিকোয়েস্ট আগে</option>
                </>
              )}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                className="rl-btn rl-btn-subtle"
                onClick={resetFilters}
              >
                <i className="fas fa-undo" aria-hidden="true" />
                <span>রিসেট</span>
              </button>
            )}
          </div>

          <div className="rl-result-count">
            দেখানো হচ্ছে <strong>{filteredRows.length.toLocaleString('en-US')}</strong> /{' '}
            {rows.length.toLocaleString('en-US')}
          </div>
        </section>

        {/* Error Alert */}
        {isError && (
          <div className="rl-alert" role="alert">
            <i className="fas fa-exclamation-circle" aria-hidden="true" />
            <span className="rl-alert-text">{errorMessage}</span>
            <button
              type="button"
              className="rl-btn rl-btn-subtle"
              onClick={() => refetch()}
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        )}

        {/* Desktop Table */}
        <section className={`rl-table-card ${isFetching && !showInitialSkeleton ? 'is-refreshing' : ''}`}>
          <div className="rl-table-scroll">
            <table className="rl-table">
              <thead>
                {isNocView || !isChannelTab ? (
                  <>
                    <tr className="rl-thead-group-row">
                      <th rowSpan={2}>পার্টনার / কোম্পানি</th>
                      <th rowSpan={2} className="rl-group-end">
                        {isNocView ? t('partnerHub.contactCol') : 'NTTN লিংক'}
                      </th>
                      <th colSpan={BW_COLUMNS.length} className="rl-bw-group-th">
                        ব্যান্ডউইথ চ্যানেল (Mbps)
                      </th>
                      <th rowSpan={2} className="rl-num-col rl-bw-total-th rl-group-start" title="IIG থেকে PNI মোট ব্যান্ডউইথ (Mbps)">
                        মোট (M)
                      </th>
                      <th rowSpan={2} className="rl-num-col rl-bw-nttn-th" title="NTTN ক্যাপাসিটি (Mbps)">
                        NTTN (M)
                      </th>
                      <th rowSpan={2}>লোকেশন</th>
                      <th rowSpan={2}>স্ট্যাটাস</th>
                    </tr>
                    <tr className="rl-thead-sub-row">
                      {BW_COLUMNS.map((col, idx) => (
                        <th
                          key={col.key}
                          className={`rl-num-col rl-bw-col${idx === BW_COLUMNS.length - 1 ? ' rl-group-end' : ''}`}
                          title={`${col.short} (Mbps)`}
                        >
                          {col.short}
                        </th>
                      ))}
                    </tr>
                  </>
                ) : (
                  <tr>
                    <th>পার্টনার / কোম্পানি</th>
                    <th className="rl-num-col">ইউজার (সক্রিয়/মোট)</th>
                    {canViewFinancials ? (
                      <>
                        <th className="rl-num-col">শেয়ার %</th>
                        <th className="rl-num-col">কালেকশন ({monthLabel})</th>
                        <th className="rl-num-col">কমিশন</th>
                      </>
                    ) : (
                      <th>যোগাযোগ</th>
                    )}
                    <th>লোকেশন</th>
                    <th>স্ট্যাটাস</th>
                    <th className="rl-actions-col">কুইক অ্যাকশন</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {showInitialSkeleton ? (
                  [...Array(6)].map((_, rowIdx) => (
                    <tr key={`sk-${rowIdx}`} className="rl-skeleton-row">
                      {[...Array(tableColCount)].map((__, colIdx) => (
                        <td key={colIdx}>
                          <span className="rl-skeleton-bar" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={tableColCount} className="rl-empty-cell">
                      <div className="rl-empty">
                        <i className="fas fa-building rl-empty-icon" aria-hidden="true" />
                        <div className="rl-empty-title">
                          কোনো {PARTNER_TABS[activeTab].label} পাওয়া যায়নি
                        </div>
                        <div className="rl-empty-sub">
                          {hasActiveFilters
                            ? 'সার্চ বা ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।'
                            : 'এই ক্যাটাগরিতে এখনো কোনো পার্টনার যুক্ত করা হয়নি।'}
                        </div>
                        <div className="rl-empty-actions">
                          {hasActiveFilters && (
                            <button
                              type="button"
                              className="rl-btn rl-btn-ghost"
                              onClick={resetFilters}
                            >
                              <i className="fas fa-times" aria-hidden="true" />
                              <span>ফিল্টার মুছুন</span>
                            </button>
                          )}
                          {canAddPartner && (
                            <Link className="rl-btn rl-btn-primary" to={onboardingUrl}>
                              <i className="fas fa-user-plus" aria-hidden="true" />
                              <span>নতুন পার্টনার যোগ করুন</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((r) => {
                    const initial = (
                      r.name ||
                      r.company_name ||
                      r.reseller_code ||
                      'P'
                    )
                      .charAt(0)
                      .toUpperCase();
                    const totalBw = getRowTotalBw(r);
                    const pendingCount = num(r.pending_requests);
                    const showCompanySub =
                      r.company_name &&
                      r.company_name.trim().toLowerCase() !==
                        String(r.name || '').trim().toLowerCase();
                    const activeUserCount = getRowEffectiveActiveUsers(r);
                    const totalUserCount = num(r.channel_user_count);
                    const hasLiveUsers = num(r.live_user_count) > 0;
                    const profitPct = num(r.profit_share_percentage);
                    const collected = num(r.monthly_collected);
                    const monthlyDue = num(r.monthly_due);
                    const payingUsers = num(r.monthly_paying_users);
                    const commissionVal = getRowCommission(r);
                    const isEstimatedCommission =
                      r.commission_net === null || r.commission_net === undefined;

                    return (
                      <tr
                        key={r.id}
                        className="rl-data-row"
                        tabIndex={0}
                        onClick={() => openPartnerProfile(r.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, r.id)}
                      >
                        <td>
                          <div className="rl-partner-cell">
                            <div className="rl-avatar" aria-hidden="true">
                              {initial}
                            </div>
                            <div className="rl-partner-info">
                              <div className="rl-partner-name-row">
                                <span className="rl-partner-name">
                                  {r.name || r.company_name || `Partner #${r.id}`}
                                </span>
                                {!isChannelTab && pendingCount > 0 && (
                                  <span
                                    className="rl-pending-tag"
                                    title={`${pendingCount} টি পেন্ডিং ব্যান্ডউইথ রিকোয়েস্ট`}
                                  >
                                    <i className="fas fa-clock" aria-hidden="true" />
                                    {pendingCount} পেন্ডিং
                                  </span>
                                )}
                              </div>
                              <div className="rl-partner-sub">
                                <span className="rl-code">
                                  #{r.reseller_code || r.id}
                                </span>
                                {showCompanySub && (
                                  <span className="rl-company">{r.company_name}</span>
                                )}
                                {(!isChannelTab || canViewFinancials) && r.phone && (
                                  <span className="rl-phone">{r.phone}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {isNocView ? (
                          <>
                            <td className="rl-group-end">
                              {r.phone ? (
                                <span className="rl-phone-cell">{r.phone}</span>
                              ) : (
                                <span className="rl-empty-dash">—</span>
                              )}
                            </td>
                            {BW_COLUMNS.map((col, idx) => {
                              const val = num(r[col.key]);
                              return (
                                <td
                                  key={col.key}
                                  className={`rl-num-col rl-bw-col${idx === BW_COLUMNS.length - 1 ? ' rl-group-end' : ''}`}
                                  title={`${col.short}: ${formatNum(val)} Mbps`}
                                >
                                  <span className={val > 0 ? 'rl-bw-val' : 'rl-bw-zero'}>
                                    {val > 0 ? formatNum(val) : '—'}
                                  </span>
                                </td>
                              );
                            })}
                            <td
                              className="rl-num-col rl-bw-total-cell rl-group-start"
                              title={`মোট: ${formatNum(totalBw)} Mbps`}
                            >
                              <span className={totalBw > 0 ? 'rl-bw-total' : 'rl-bw-zero'}>
                                {totalBw > 0 ? formatNum(totalBw) : '—'}
                              </span>
                            </td>
                            <td
                              className="rl-num-col rl-bw-nttn-cell"
                              title={`NTTN: ${formatNum(r.nttn_capacity)} Mbps`}
                            >
                              <span className={num(r.nttn_capacity) > 0 ? 'rl-nttn-cap' : 'rl-bw-zero'}>
                                {num(r.nttn_capacity) > 0 ? formatNum(r.nttn_capacity) : '—'}
                              </span>
                            </td>
                          </>
                        ) : !isChannelTab ? (
                          <>
                            <td className="rl-group-end">{renderNttnCell(r.nttn_link)}</td>
                            {BW_COLUMNS.map((col, idx) => {
                              const val = num(r[col.key]);
                              return (
                                <td
                                  key={col.key}
                                  className={`rl-num-col rl-bw-col${idx === BW_COLUMNS.length - 1 ? ' rl-group-end' : ''}`}
                                  title={`${col.short}: ${formatNum(val)} Mbps`}
                                >
                                  <span className={val > 0 ? 'rl-bw-val' : 'rl-bw-zero'}>
                                    {val > 0 ? formatNum(val) : '—'}
                                  </span>
                                </td>
                              );
                            })}
                            <td
                              className="rl-num-col rl-bw-total-cell rl-group-start"
                              title={`মোট: ${formatNum(totalBw)} Mbps`}
                            >
                              <span className={totalBw > 0 ? 'rl-bw-total' : 'rl-bw-zero'}>
                                {totalBw > 0 ? formatNum(totalBw) : '—'}
                              </span>
                            </td>
                            <td
                              className="rl-num-col rl-bw-nttn-cell"
                              title={`NTTN: ${formatNum(r.nttn_capacity)} Mbps`}
                            >
                              <span className={num(r.nttn_capacity) > 0 ? 'rl-nttn-cap' : 'rl-bw-zero'}>
                                {num(r.nttn_capacity) > 0 ? formatNum(r.nttn_capacity) : '—'}
                              </span>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="rl-num-col">
                              <div
                                className="rl-cp-users-cell"
                                title={
                                  hasLiveUsers
                                    ? `সক্রিয় ${activeUserCount} · নিষ্ক্রিয় ${num(r.inactive_user_count)} · মোট ${totalUserCount}`
                                    : `নিবন্ধিত ইউজার ${totalUserCount}`
                                }
                              >
                                <span className="rl-users-count">
                                  <i className="fas fa-users" aria-hidden="true" />
                                  {activeUserCount.toLocaleString('en-US')}
                                  {hasLiveUsers && (
                                    <span className="rl-users-total">
                                      /{totalUserCount.toLocaleString('en-US')}
                                    </span>
                                  )}
                                </span>
                                {hasLiveUsers && num(r.inactive_user_count) > 0 && (
                                  <span className="rl-cell-sub">
                                    নিষ্ক্রিয় {num(r.inactive_user_count)}
                                  </span>
                                )}
                              </div>
                            </td>

                            {canViewFinancials ? (
                              <>
                                <td className="rl-num-col">
                                  {profitPct > 0 ? (
                                    <span className="rl-share-badge">
                                      {formatNum(profitPct)}%
                                    </span>
                                  ) : (
                                    <span className="rl-empty-dash">—</span>
                                  )}
                                </td>
                                <td className="rl-num-col">
                                  <div className="rl-money-cell">
                                    <span
                                      className={
                                        collected > 0
                                          ? 'rl-money-val'
                                          : 'rl-bw-zero'
                                      }
                                    >
                                      ৳{formatMoney(collected)}
                                    </span>
                                    <span className="rl-cell-sub">
                                      {payingUsers > 0
                                        ? `${payingUsers} জন পেইড`
                                        : monthlyDue > 0
                                          ? `ডিউ ৳${formatMoney(monthlyDue)}`
                                          : 'কোনো কালেকশন নেই'}
                                    </span>
                                  </div>
                                </td>
                                <td className="rl-num-col">
                                  <div className="rl-comm-cell">
                                    <span
                                      className={
                                        commissionVal > 0
                                          ? 'rl-money-val rl-money-val--brand'
                                          : 'rl-bw-zero'
                                      }
                                      title={
                                        isEstimatedCommission
                                          ? 'আনুমানিক গ্রস কমিশন (এখনো জেনারেট হয়নি)'
                                          : 'নেট কমিশন'
                                      }
                                    >
                                      {isEstimatedCommission && commissionVal > 0 ? '~' : ''}
                                      ৳{formatMoney(commissionVal)}
                                    </span>
                                    {renderCommissionTag(r.commission_status)}
                                  </div>
                                </td>
                              </>
                            ) : (
                              <td>
                                {r.phone ? (
                                  <span className="rl-phone-cell">{r.phone}</span>
                                ) : (
                                  <span className="rl-empty-dash">—</span>
                                )}
                              </td>
                            )}
                          </>
                        )}

                        <td>
                          {r.pop_location ? (
                            <span className="rl-location">
                              <i
                                className="fas fa-map-marker-alt"
                                aria-hidden="true"
                              />
                              <span>{r.pop_location}</span>
                            </span>
                          ) : (
                            <span className="rl-empty-dash">—</span>
                          )}
                        </td>

                        <td>{renderStatus(r.status)}</td>

                        {isChannelTab && !isNocView && (
                          <td className="rl-actions-col">
                            {renderChannelQuickActions(r.id)}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
              {(isNocView || !isChannelTab) && !showInitialSkeleton && filteredRows.length > 0 && (
                <tfoot>
                  <tr className="rl-tfoot-row">
                    <td colSpan={2} className="rl-group-end rl-tfoot-label">
                      মোট ({filteredRows.length.toLocaleString('en-US')} পার্টনার)
                    </td>
                    {BW_COLUMNS.map((col, idx) => {
                      const sumVal = bwColumnTotals.byKey[col.key] || 0;
                      return (
                        <td
                          key={col.key}
                          className={`rl-num-col rl-bw-col${idx === BW_COLUMNS.length - 1 ? ' rl-group-end' : ''}`}
                          title={`মোট ${col.short}: ${formatNum(sumVal)} Mbps`}
                        >
                          <span className={sumVal > 0 ? 'rl-bw-val' : 'rl-bw-zero'}>
                            {sumVal > 0 ? formatNum(sumVal) : '—'}
                          </span>
                        </td>
                      );
                    })}
                    <td className="rl-num-col rl-bw-total-cell rl-group-start" title={`মোট ব্যান্ডউইথ: ${formatNum(bwColumnTotals.totalBw)} Mbps`}>
                      <span className="rl-bw-total">
                        {formatNum(bwColumnTotals.totalBw)}
                      </span>
                    </td>
                    <td className="rl-num-col rl-bw-nttn-cell" title={`মোট NTTN: ${formatNum(bwColumnTotals.totalNttn)} Mbps`}>
                      <span className="rl-nttn-cap">
                        {bwColumnTotals.totalNttn > 0 ? formatNum(bwColumnTotals.totalNttn) : '—'}
                      </span>
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        {/* Mobile Card View (< 768px) */}
        <section className="rl-mobile-list" aria-label="Partner list mobile">
          {showInitialSkeleton ? (
            [...Array(4)].map((_, idx) => (
              <div key={`msk-${idx}`} className="rl-mobile-card">
                <span className="rl-skeleton-bar rl-skeleton-bar--wide" />
                <span className="rl-skeleton-bar" />
              </div>
            ))
          ) : filteredRows.length === 0 ? (
            <div className="rl-mobile-empty">
              <i className="fas fa-building rl-empty-icon" aria-hidden="true" />
              <div className="rl-empty-title">
                কোনো {PARTNER_TABS[activeTab].label} পাওয়া যায়নি
              </div>
              <div className="rl-empty-sub">
                {hasActiveFilters
                  ? 'সার্চ বা ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।'
                  : 'এই ক্যাটাগরিতে এখনো কোনো পার্টনার যুক্ত করা হয়নি।'}
              </div>
              <div className="rl-empty-actions">
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="rl-btn rl-btn-ghost"
                    onClick={resetFilters}
                  >
                    ফিল্টার মুছুন
                  </button>
                )}
                {canAddPartner && (
                  <Link className="rl-btn rl-btn-primary" to={onboardingUrl}>
                    নতুন পার্টনার
                  </Link>
                )}
              </div>
            </div>
          ) : (
            filteredRows.map((r) => {
              const initial = (
                r.name ||
                r.company_name ||
                r.reseller_code ||
                'P'
              )
                .charAt(0)
                .toUpperCase();
              const totalBw = getRowTotalBw(r);
              const pendingCount = num(r.pending_requests);
              const activeUserCount = getRowEffectiveActiveUsers(r);
              const totalUserCount = num(r.channel_user_count);
              const hasLiveUsers = num(r.live_user_count) > 0;
              const profitPct = num(r.profit_share_percentage);
              const collected = num(r.monthly_collected);
              const commissionVal = getRowCommission(r);

              return (
                <article
                  key={`m-${r.id}`}
                  className="rl-mobile-card"
                  tabIndex={0}
                  onClick={() => openPartnerProfile(r.id)}
                  onKeyDown={(e) => handleRowKeyDown(e, r.id)}
                >
                  <div className="rl-mobile-card-top">
                    <div className="rl-partner-cell">
                      <div className="rl-avatar" aria-hidden="true">
                        {initial}
                      </div>
                      <div className="rl-partner-info">
                        <div className="rl-partner-name">
                          {r.name || r.company_name || `Partner #${r.id}`}
                        </div>
                        <div className="rl-partner-sub">
                          <span className="rl-code">#{r.reseller_code || r.id}</span>
                          {r.phone && <span className="rl-phone">{r.phone}</span>}
                        </div>
                      </div>
                    </div>
                    {renderStatus(r.status)}
                  </div>

                  <div className="rl-mobile-meta">
                    {r.pop_location && (
                      <span className="rl-location">
                        <i className="fas fa-map-marker-alt" aria-hidden="true" />
                        <span>{r.pop_location}</span>
                      </span>
                    )}
                    {!isChannelTab && r.nttn_link && renderNttnCell(r.nttn_link)}
                    {!isChannelTab && pendingCount > 0 && (
                      <span className="rl-pending-tag">
                        <i className="fas fa-clock" aria-hidden="true" />
                        {pendingCount} পেন্ডিং
                      </span>
                    )}
                  </div>

                  {isChannelTab && !isNocView ? (
                    <div className="rl-mobile-cp-section">
                      <div className="rl-mobile-cp-grid">
                        <div className="rl-mobile-cp-stat">
                          <span className="rl-mobile-metric-label">সক্রিয় / মোট ইউজার</span>
                          <span className="rl-users-count">
                            <i className="fas fa-users" aria-hidden="true" />
                            {activeUserCount.toLocaleString('en-US')}
                            {hasLiveUsers && (
                              <span className="rl-users-total">
                                /{totalUserCount.toLocaleString('en-US')}
                              </span>
                            )}
                          </span>
                        </div>

                        {canViewFinancials && (
                          <>
                            <div className="rl-mobile-cp-stat">
                              <span className="rl-mobile-metric-label">Profit Share</span>
                              <span className="rl-share-badge">
                                {profitPct > 0 ? `${formatNum(profitPct)}%` : '—'}
                              </span>
                            </div>
                            <div className="rl-mobile-cp-stat">
                              <span className="rl-mobile-metric-label">
                                কালেকশন ({monthLabel})
                              </span>
                              <span className="rl-money-val">
                                ৳{formatMoney(collected)}
                              </span>
                            </div>
                            <div className="rl-mobile-cp-stat">
                              <span className="rl-mobile-metric-label">কমিশন</span>
                              <div className="rl-mobile-comm-inline">
                                <span className="rl-money-val rl-money-val--brand">
                                  ৳{formatMoney(commissionVal)}
                                </span>
                                {renderCommissionTag(r.commission_status)}
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      {renderChannelQuickActions(r.id, true)}
                    </div>
                  ) : (
                    <div className="rl-mobile-bw-section">
                      <div className="rl-mobile-bw-head">
                        <div className="rl-mobile-bw-summary-item">
                          <span className="rl-mobile-metric-label">মোট ব্যান্ডউইথ</span>
                          <span className="rl-bw-total">{formatNum(totalBw)} Mbps</span>
                        </div>
                        <div className="rl-mobile-bw-summary-item rl-mobile-bw-summary-item--end">
                          <span className="rl-mobile-metric-label">NTTN</span>
                          <span className={num(r.nttn_capacity) > 0 ? 'rl-nttn-cap' : 'rl-bw-zero'}>
                            {num(r.nttn_capacity) > 0 ? `${formatNum(r.nttn_capacity)} Mbps` : '—'}
                          </span>
                        </div>
                      </div>
                      <div className="rl-mobile-bw-grid">
                        {BW_COLUMNS.map((col) => {
                          const val = num(r[col.key]);
                          return (
                            <div key={col.key} className="rl-mobile-bw-item">
                              <span className="rl-mobile-bw-key">{col.short}</span>
                              <span
                                className={val > 0 ? 'rl-bw-val' : 'rl-bw-zero'}
                              >
                                {val > 0 ? formatNum(val) : '—'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
};

export default ResellerList;
