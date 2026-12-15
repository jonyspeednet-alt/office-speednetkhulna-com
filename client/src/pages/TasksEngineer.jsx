import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  applyBandwidthRequest,
  getBandwidthRequests,
  getResellers,
} from '../services/resellerService';
import { formatDateTime } from '../utils/formatters';
import { t } from '../i18n';
import '../styles/TasksEngineer.css';

const bwLabel = (raw) => {
  const s = String(raw || '').toLowerCase();
  if (s.includes('iig')) return 'IIG';
  if (s.includes('bdix')) return 'BDIX';
  if (s.includes('ggc')) return 'GGC';
  if (s.includes('fna')) return 'FNA';
  if (s.includes('bcdn') || s.includes('other')) return 'BCDN';
  if (s.includes('ncdn')) return 'NCDN';
  if (s.includes('pni')) return 'PNI';
  if (s.includes('cdn')) return 'CDN';
  if (s.includes('nttn')) return 'NTTN';
  return String(raw || '').toUpperCase();
};

const currentBwKey = (raw) => {
  const label = bwLabel(raw).toLowerCase();
  return `current_${label}_bw`;
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const todayYmdLocal = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

const toYmd = (v) => {
  if (!v) return '';
  const str = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 10);
};

const fmtDate = (v) => {
  const ymd = toYmd(v);
  if (!ymd) return '';
  const d = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

const fmtDateTime = (v) => formatDateTime(v) || '—';

const getDueBadge = (effectiveDate, today) => {
  const ymd = toYmd(effectiveDate);
  if (!ymd) return { key: 'immediate', className: 'te-tag-neutral', label: t('tasksEngineer.dueImmediate') };
  if (ymd < today) return { key: 'overdue', className: 'te-tag-overdue', label: `${t('tasksEngineer.dueOverdue')} · ${fmtDate(ymd)}` };
  if (ymd === today) return { key: 'today', className: 'te-tag-today', label: `${t('tasksEngineer.dueToday')} · ${fmtDate(ymd)}` };
  return { key: 'scheduled', className: 'te-tag-scheduled', label: `${t('tasksEngineer.dueScheduled')} · ${fmtDate(ymd)}` };
};

const escapeCsvCell = (raw) => {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

const PARTNER_TABS = [
  { key: 'distribution_partner', labelKey: 'tasksEngineer.tabDistribution', icon: 'fas fa-network-wired' },
  { key: 'channel_partner', labelKey: 'tasksEngineer.tabChannel', icon: 'fas fa-handshake' },
  { key: 'mac_partner', labelKey: 'tasksEngineer.tabMac', icon: 'fas fa-desktop' },
];

const TasksEngineer = () => {
  const [pendingTasks, setPendingTasks] = useState([]);
  const [completedTasks, setCompletedTasks] = useState([]);
  const [resellers, setResellers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');

  const [viewMode, setViewMode] = useState('pending'); // 'pending' | 'history'
  const [activeTab, setActiveTab] = useState('distribution_partner');
  const [taskSearch, setTaskSearch] = useState('');
  const [dueFilter, setDueFilter] = useState('all'); // 'all' | 'due_now' | 'future'

  // Bottom reseller directory filters & pagination
  const [dirSearch, setDirSearch] = useState('');
  const [popFilter, setPopFilter] = useState('all');
  const [onlyPendingResellers, setOnlyPendingResellers] = useState(false);
  const [dirPage, setDirPage] = useState(1);
  const [dirPageSize, setDirPageSize] = useState(10);

  // Confirm modal state
  const [confirmModal, setConfirmModal] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pendingRes, historyRes, resellerRes] = await Promise.allSettled([
        getBandwidthRequests('approved', { engineer_status: 'pending', limit: 500 }),
        getBandwidthRequests('approved', { engineer_status: 'implemented', limit: 150 }),
        getResellers('', { limit: 500 }),
      ]);

      const pendingRows = pendingRes.status === 'fulfilled' && Array.isArray(pendingRes.value)
        ? pendingRes.value.filter((x) => {
            const adminOk = String(x.admin_status || '').toLowerCase() === 'approved';
            const eng = String(x.engineer_status || 'pending').toLowerCase();
            return adminOk && eng !== 'implemented' && eng !== 'approved';
          })
        : [];

      const historyRows = historyRes.status === 'fulfilled' && Array.isArray(historyRes.value)
        ? historyRes.value
        : [];

      const resellerRows = resellerRes.status === 'fulfilled' && Array.isArray(resellerRes.value)
        ? resellerRes.value
        : [];

      setPendingTasks(pendingRows);
      setCompletedTasks(historyRows);
      setResellers(resellerRows);

      if (pendingRes.status === 'rejected') {
        setError('Engineer tasks load failed. Please verify your permissions.');
      } else if (resellerRes.status === 'rejected') {
        setError('Reseller status list is unavailable for your current permission.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const today = todayYmdLocal();

  const resellerPartnerMap = useMemo(() => {
    const map = new Map();
    resellers.forEach((r) => map.set(Number(r.id), r.partner_type || 'distribution_partner'));
    return map;
  }, [resellers]);

  const getTaskPartnerType = useCallback(
    (task) => task.partner_type || resellerPartnerMap.get(Number(task.reseller_id)) || 'distribution_partner',
    [resellerPartnerMap],
  );

  // Accurate per-partner pending task & reseller counts
  const tabMetrics = useMemo(() => {
    const metrics = {};
    PARTNER_TABS.forEach(({ key }) => {
      metrics[key] = { pendingCount: 0, resellerCount: 0 };
    });
    pendingTasks.forEach((task) => {
      const pt = getTaskPartnerType(task);
      if (metrics[pt]) metrics[pt].pendingCount += 1;
    });
    resellers.forEach((r) => {
      const pt = r.partner_type || 'distribution_partner';
      if (metrics[pt]) metrics[pt].resellerCount += 1;
    });
    return metrics;
  }, [pendingTasks, resellers, getTaskPartnerType]);

  // Global KPI stats
  const kpis = useMemo(() => {
    const waitingSet = new Set();
    let dueNow = 0;
    pendingTasks.forEach((task) => {
      waitingSet.add(Number(task.reseller_id));
      const ymd = toYmd(task.requested_effective_date);
      if (!ymd || ymd <= today) dueNow += 1;
    });
    return {
      pendingCount: pendingTasks.length,
      waitingResellers: waitingSet.size,
      dueNow,
      completedCount: completedTasks.length,
    };
  }, [pendingTasks, completedTasks, today]);

  const groupedPendingTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    const map = new Map();

    pendingTasks.forEach((task) => {
      if (getTaskPartnerType(task) !== activeTab) return;

      const ymd = toYmd(task.requested_effective_date);
      const isDueNow = !ymd || ymd <= today;
      if (dueFilter === 'due_now' && !isDueNow) return;
      if (dueFilter === 'future' && isDueNow) return;

      if (q) {
        const hay = [
          task.reseller_name,
          task.reseller_code,
          task.company_name,
          task.pop_location,
          task.bw_type,
          task.reason,
          task.admin_note,
        ]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(q)) return;
      }

      const rid = Number(task.reseller_id);
      if (!map.has(rid)) {
        map.set(rid, {
          info: {
            resellerId: rid,
            name: task.reseller_name || 'Unknown',
            code: task.reseller_code || '',
            phone: task.reseller_phone || '',
            pop: task.pop_location || '—',
            date: task.created_at || null,
          },
          tasks: [],
        });
      }
      const group = map.get(rid);
      group.tasks.push(task);
      if (task.created_at && group.info.date && new Date(task.created_at) < new Date(group.info.date)) {
        group.info.date = task.created_at;
      }
    });

    return Array.from(map.entries()).map(([rid, group]) => {
      group.tasks.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
      return [rid, group];
    });
  }, [pendingTasks, activeTab, taskSearch, dueFilter, today, getTaskPartnerType]);

  const filteredHistoryTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    return completedTasks.filter((task) => {
      if (getTaskPartnerType(task) !== activeTab) return false;
      if (!q) return true;
      const hay = [
        task.reseller_name,
        task.reseller_code,
        task.pop_location,
        task.bw_type,
        task.tech_note,
        task.implemented_by_name,
      ]
        .map((v) => String(v || '').toLowerCase())
        .join(' ');
      return hay.includes(q);
    });
  }, [completedTasks, activeTab, taskSearch, getTaskPartnerType]);

  const pendingCountByReseller = useMemo(() => {
    const map = new Map();
    pendingTasks.forEach((task) => {
      const rid = Number(task.reseller_id);
      map.set(rid, (map.get(rid) || 0) + 1);
    });
    return map;
  }, [pendingTasks]);

  const availablePops = useMemo(() => {
    const pops = new Set();
    resellers.forEach((r) => {
      if ((r.partner_type || 'distribution_partner') === activeTab && r.pop_location) {
        pops.add(String(r.pop_location).trim());
      }
    });
    return Array.from(pops).sort((a, b) => a.localeCompare(b));
  }, [resellers, activeTab]);

  const filteredResellers = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return resellers.filter((r) => {
      if ((r.partner_type || 'distribution_partner') !== activeTab) return false;
      if (popFilter !== 'all' && String(r.pop_location || '').trim() !== popFilter) return false;
      if (onlyPendingResellers && !(pendingCountByReseller.get(Number(r.id)) > 0)) return false;
      if (!q) return true;
      const hay = [r.name, r.company_name, r.reseller_code, r.phone, r.pop_location]
        .map((v) => String(v || '').toLowerCase())
        .join(' ');
      return hay.includes(q);
    });
  }, [resellers, activeTab, popFilter, onlyPendingResellers, dirSearch, pendingCountByReseller]);

  const dirTotalPages = Math.max(1, Math.ceil(filteredResellers.length / dirPageSize));
  const safeDirPage = Math.min(dirPage, dirTotalPages);
  const paginatedResellers = useMemo(() => {
    const start = (safeDirPage - 1) * dirPageSize;
    return filteredResellers.slice(start, start + dirPageSize);
  }, [filteredResellers, safeDirPage, dirPageSize]);

  const requestApplySingle = (resellerId, task) => {
    const techNote = (notes[resellerId] || '').trim();
    if (!techNote) {
      toast.error(t('tasksEngineer.noteRequired'));
      return;
    }
    setConfirmModal({
      mode: 'single',
      resellerId,
      resellerName: task.reseller_name || 'Reseller',
      tasks: [task],
      note: techNote,
    });
  };

  const requestApplyAll = (resellerId, group) => {
    const techNote = (notes[resellerId] || '').trim();
    if (!techNote) {
      toast.error(t('tasksEngineer.noteRequired'));
      return;
    }
    if (!group.tasks.length) return;
    setConfirmModal({
      mode: 'all',
      resellerId,
      resellerName: group.info.name,
      tasks: group.tasks,
      note: techNote,
    });
  };

  const executeConfirmedApply = async () => {
    if (!confirmModal) return;
    const { mode, resellerId, tasks: targetList, note } = confirmModal;
    setBusyKey(mode === 'single' ? `single-${targetList[0].id}` : `all-${resellerId}`);
    let succeeded = 0;

    try {
      for (const item of targetList) {
        await applyBandwidthRequest(item.id, { note });
        succeeded += 1;
      }
      setConfirmModal(null);
      if (mode === 'all' || succeeded === targetList.length) {
        setNotes((prev) => {
          const remaining = pendingTasks.filter(
            (pt) => Number(pt.reseller_id) === Number(resellerId) && !targetList.some((x) => x.id === pt.id),
          );
          if (remaining.length === 0) {
            const copy = { ...prev };
            delete copy[resellerId];
            return copy;
          }
          return prev;
        });
      }
      await load();
      toast.success(
        mode === 'single'
          ? t('tasksEngineer.toastAppliedSingle')
          : t('tasksEngineer.toastAppliedAll', { count: succeeded }),
      );
    } catch (e) {
      const msg = e?.response?.data?.message || e?.message || 'Execution failed';
      setConfirmModal(null);
      if (succeeded > 0) {
        toast.error(
          t('tasksEngineer.partialApplyError', {
            done: succeeded,
            failed: targetList.length - succeeded,
            message: msg,
          }),
        );
        await load();
      } else {
        toast.error(msg);
      }
    } finally {
      setBusyKey('');
    }
  };

  const handleExportCsv = () => {
    if (viewMode === 'history') {
      const headers = [
        'Task ID',
        'Reseller Code',
        'Reseller Name',
        'Partner Type',
        'POP',
        'BW Type',
        'Change',
        'Requested Mbps',
        'Implemented Date',
        'Implemented By',
        'Technical Note',
      ];
      const rows = filteredHistoryTasks.map((task) => [
        task.id,
        task.reseller_code || '',
        task.reseller_name || '',
        getTaskPartnerType(task),
        task.pop_location || '',
        bwLabel(task.bw_type),
        task.change_type || '',
        num(task.requested_bw_mbps),
        toYmd(task.applied_at || task.implemented_at),
        task.implemented_by_name || '',
        task.tech_note || '',
      ]);
      const csv = `\uFEFF${[headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `engineer-history-${activeTab}-${today}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t('tasksEngineer.exportedCsv'));
      return;
    }

    const headers = [
      'Reseller Code',
      'Reseller Name',
      'Company',
      'Phone',
      'POP',
      'IIG',
      'BDIX',
      'GGC',
      'FNA',
      'CDN',
      'BCDN',
      'NCDN',
      'PNI',
      'NTTN',
      'Channel Users',
      'Pending Tasks',
    ];
    const rows = filteredResellers.map((r) => [
      r.reseller_code || '',
      r.name || '',
      r.company_name || '',
      r.phone || '',
      r.pop_location || '',
      num(r.iig_bw),
      num(r.bdix_bw),
      num(r.ggc_bw),
      num(r.fna_bw),
      num(r.cdn_bw),
      num(r.bcdn_bw),
      num(r.ncdn_bw),
      num(r.pni_bw),
      num(r.nttn_capacity),
      num(r.channel_user_count),
      pendingCountByReseller.get(Number(r.id)) || 0,
    ]);
    const csv = `\uFEFF${[headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reseller-bandwidth-${activeTab}-${today}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(t('tasksEngineer.exportedCsv'));
  };

  return (
    <div className="tasks-engineer-page">
      <div className="te-container">
        <header className="te-header">
          <div>
            <p className="te-eyebrow">{t('tasksEngineer.eyebrow')}</p>
            <h1>{t('tasksEngineer.title')}</h1>
            <p className="te-subtitle">{t('tasksEngineer.subtitle')}</p>
          </div>
          <div className="te-header-actions">
            <button type="button" className="te-btn-secondary" onClick={load} disabled={loading}>
              <i className={`fas fa-rotate ${loading ? 'fa-spin' : ''}`} aria-hidden="true"></i>
              {t('tasksEngineer.refresh')}
            </button>
            <button type="button" className="te-btn-secondary" onClick={handleExportCsv}>
              <i className="fas fa-file-csv" aria-hidden="true"></i>
              {t('tasksEngineer.exportCsv')}
            </button>
            <Link to="/dashboard" className="te-btn-primary">
              <i className="fas fa-gauge-high" aria-hidden="true"></i>
              {t('tasksEngineer.dashboardBtn')}
            </Link>
          </div>
        </header>

        <section className="te-stats" aria-label="Engineering task metrics">
          <button
            type="button"
            className={`te-stat-card ${viewMode === 'pending' && dueFilter === 'all' ? 'is-selected' : ''}`}
            onClick={() => { setViewMode('pending'); setDueFilter('all'); }}
          >
            <span>{t('tasksEngineer.statPendingTasks')}</span>
            <strong>{kpis.pendingCount}</strong>
          </button>
          <button
            type="button"
            className="te-stat-card"
            onClick={() => { setViewMode('pending'); setDueFilter('all'); }}
          >
            <span>{t('tasksEngineer.statWaitingResellers')}</span>
            <strong>{kpis.waitingResellers}</strong>
          </button>
          <button
            type="button"
            className={`te-stat-card is-warn ${viewMode === 'pending' && dueFilter === 'due_now' ? 'is-selected' : ''}`}
            onClick={() => { setViewMode('pending'); setDueFilter('due_now'); }}
          >
            <span>{t('tasksEngineer.statDueNow')}</span>
            <strong>{kpis.dueNow}</strong>
          </button>
          <button
            type="button"
            className={`te-stat-card is-done ${viewMode === 'history' ? 'is-selected' : ''}`}
            onClick={() => setViewMode('history')}
          >
            <span>{t('tasksEngineer.statCompleted')}</span>
            <strong>{kpis.completedCount}</strong>
          </button>
        </section>

        <div className="te-controls-bar">
          <div className="te-segmented" role="tablist" aria-label="Partner types">
            {PARTNER_TABS.map((tab) => {
              const m = tabMetrics[tab.key] || { pendingCount: 0, resellerCount: 0 };
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.key}
                  className={`te-tab ${activeTab === tab.key ? 'is-active' : ''}`}
                  onClick={() => {
                    setActiveTab(tab.key);
                    setPopFilter('all');
                    setDirPage(1);
                  }}
                >
                  <i className={tab.icon} aria-hidden="true"></i>
                  <span>{t(tab.labelKey)}</span>
                  <span className="te-tab-meta">
                    ({m.pendingCount} {t('tasksEngineer.pendingSuffix')} · {m.resellerCount})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="te-segmented" role="tablist" aria-label="Task view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'pending'}
              className={`te-tab ${viewMode === 'pending' ? 'is-active' : ''}`}
              onClick={() => setViewMode('pending')}
            >
              <i className="fas fa-list-check" aria-hidden="true"></i>
              {t('tasksEngineer.viewPending')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'history'}
              className={`te-tab ${viewMode === 'history' ? 'is-active' : ''}`}
              onClick={() => setViewMode('history')}
            >
              <i className="fas fa-clock-rotate-left" aria-hidden="true"></i>
              {t('tasksEngineer.viewHistory')}
            </button>
          </div>
        </div>

        <div className="te-filter-bar">
          <label className="te-search-box">
            <i className="fas fa-search" aria-hidden="true"></i>
            <input
              type="search"
              value={taskSearch}
              onChange={(e) => setTaskSearch(e.target.value)}
              placeholder={t('tasksEngineer.searchTasksPlaceholder')}
            />
          </label>

          {viewMode === 'pending' && (
            <select
              className="te-select"
              value={dueFilter}
              onChange={(e) => setDueFilter(e.target.value)}
              aria-label={t('tasksEngineer.allDueFilters')}
            >
              <option value="all">{t('tasksEngineer.allDueFilters')}</option>
              <option value="due_now">{t('tasksEngineer.dueNowOnly')}</option>
              <option value="future">{t('tasksEngineer.scheduledLaterOnly')}</option>
            </select>
          )}
        </div>

        {error && <div className="te-alert" role="alert">{error}</div>}

        {loading ? (
          <div className="te-skeleton-grid" aria-label={t('tasksEngineer.loading')}>
            <div className="te-skeleton-card"></div>
            <div className="te-skeleton-card"></div>
          </div>
        ) : viewMode === 'pending' ? (
          groupedPendingTasks.length === 0 ? (
            <div className="te-empty-state">
              <i className="fas fa-circle-check" aria-hidden="true"></i>
              <strong>{t('tasksEngineer.emptyPendingTitle')}</strong>
              <span>
                {taskSearch || dueFilter !== 'all'
                  ? t('tasksEngineer.emptyFilteredHint')
                  : t('tasksEngineer.emptyPendingHint')}
              </span>
            </div>
          ) : (
            <div className="te-cards-grid">
              {groupedPendingTasks.map(([rid, group]) => {
                const isGroupBusy = busyKey === `all-${rid}`;
                const requestNotes = group.tasks
                  .map((item) => item.admin_note || item.reason)
                  .filter(Boolean);
                const uniqueNotes = [...new Set(requestNotes)];

                return (
                  <article className="te-task-card" key={rid}>
                    <div className="te-task-card-head">
                      <div>
                        <h3>{group.info.name}</h3>
                        <div className="te-meta-line">
                          {group.info.code && (
                            <>
                              <span className="te-mono">{group.info.code}</span>
                              <span className="te-meta-sep" aria-hidden="true">·</span>
                            </>
                          )}
                          <span>{group.info.pop}</span>
                          {group.info.phone && (
                            <>
                              <span className="te-meta-sep" aria-hidden="true">·</span>
                              <span className="te-tabular">{group.info.phone}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="te-meta-line te-tabular">
                        {fmtDateTime(group.info.date)}
                      </span>
                    </div>

                    <div className="te-table-wrap">
                      <table className="te-table">
                        <thead>
                          <tr>
                            <th>{t('tasksEngineer.colType')}</th>
                            <th>{t('tasksEngineer.colAction')}</th>
                            <th>{t('tasksEngineer.colBandwidth')}</th>
                            <th>{t('tasksEngineer.colEffective')}</th>
                            <th>{t('tasksEngineer.colRowAction')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.tasks.map((task) => {
                            const isInc = String(task.change_type || '').toLowerCase() !== 'decrease';
                            const delta = num(task.requested_bw_mbps);
                            const currentVal = num(task[currentBwKey(task.bw_type)]);
                            const nextVal = Math.max(0, isInc ? currentVal + delta : currentVal - delta);
                            const due = getDueBadge(task.requested_effective_date, today);
                            const isRowBusy = busyKey === `single-${task.id}` || isGroupBusy;

                            return (
                              <tr key={task.id}>
                                <td>
                                  <span className="te-tag te-tag-bw">{bwLabel(task.bw_type)}</span>
                                </td>
                                <td>
                                  <span className={`te-tag ${isInc ? 'te-tag-up' : 'te-tag-down'}`}>
                                    {isInc ? t('tasksEngineer.upgradeLabel') : t('tasksEngineer.downgradeLabel')}
                                  </span>
                                </td>
                                <td>
                                  <div className="te-bw-calc">
                                    <strong>{isInc ? '+' : '-'}{delta} Mbps</strong>
                                    <small>{currentVal} → {nextVal} Mbps</small>
                                  </div>
                                </td>
                                <td>
                                  <span className={`te-tag ${due.className}`}>{due.label}</span>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="te-btn-sm"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => requestApplySingle(rid, task)}
                                  >
                                    {isRowBusy ? t('tasksEngineer.processing') : t('tasksEngineer.applySingleBtn')}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {uniqueNotes.length > 0 && (
                      <div className="te-notes-box">
                        <div>
                          <strong>{t('tasksEngineer.requestNoteLabel')} </strong>
                          <span>{uniqueNotes.join(' · ')}</span>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="te-field-label" htmlFor={`te-note-${rid}`}>
                        {t('tasksEngineer.techNoteLabel')}
                      </label>
                      <textarea
                        id={`te-note-${rid}`}
                        className="te-textarea"
                        rows={2}
                        placeholder={t('tasksEngineer.techNotePlaceholder')}
                        value={notes[rid] || ''}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [rid]: e.target.value }))}
                      />
                    </div>

                    <button
                      type="button"
                      className="te-btn-primary"
                      disabled={Boolean(busyKey)}
                      onClick={() => requestApplyAll(rid, group)}
                    >
                      <i className={`fas fa-${isGroupBusy ? 'spinner fa-spin' : 'check-double'}`} aria-hidden="true"></i>
                      {isGroupBusy
                        ? t('tasksEngineer.processing')
                        : t('tasksEngineer.applyAllBtn', { count: group.tasks.length })}
                    </button>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <section className="te-section-card">
            <div className="te-section-head">
              <h2>{t('tasksEngineer.historyTitle')}</h2>
              <span className="te-meta-line te-tabular">
                {filteredHistoryTasks.length}
              </span>
            </div>
            {filteredHistoryTasks.length === 0 ? (
              <div className="te-empty-state">
                <i className="fas fa-history" aria-hidden="true"></i>
                <strong>{t('tasksEngineer.historyEmpty')}</strong>
              </div>
            ) : (
              <div className="te-table-wrap">
                <table className="te-table">
                  <thead>
                    <tr>
                      <th>{t('tasksEngineer.colReseller')}</th>
                      <th>{t('tasksEngineer.colType')}</th>
                      <th>{t('tasksEngineer.colAction')}</th>
                      <th>{t('tasksEngineer.colBandwidth')}</th>
                      <th>{t('tasksEngineer.colImplementedAt')}</th>
                      <th>{t('tasksEngineer.colImplementedBy')}</th>
                      <th>{t('tasksEngineer.colTechNote')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistoryTasks.map((task) => {
                      const isInc = String(task.change_type || '').toLowerCase() !== 'decrease';
                      return (
                        <tr key={task.id}>
                          <td>
                            <strong>{task.reseller_name || '—'}</strong>
                            <div className="te-meta-line">
                              <span className="te-mono">{task.reseller_code || `#${task.reseller_id}`}</span>
                              <span className="te-meta-sep" aria-hidden="true">·</span>
                              <span>{task.pop_location || '—'}</span>
                            </div>
                          </td>
                          <td><span className="te-tag te-tag-bw">{bwLabel(task.bw_type)}</span></td>
                          <td>
                            <span className={`te-tag ${isInc ? 'te-tag-up' : 'te-tag-down'}`}>
                              {isInc ? t('tasksEngineer.upgradeLabel') : t('tasksEngineer.downgradeLabel')}
                            </span>
                          </td>
                          <td className="te-tabular"><strong>{num(task.requested_bw_mbps)} Mbps</strong></td>
                          <td className="te-tabular">{fmtDateTime(task.implemented_at || task.applied_at)}</td>
                          <td>{task.implemented_by_name || '—'}</td>
                          <td>{task.tech_note || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* Bottom Reseller Bandwidth Directory */}
        <section className="te-section-card">
          <div className="te-section-head">
            <div>
              <h2>{t('tasksEngineer.directoryTitle')}</h2>
              <span className="te-meta-line">
                {t(PARTNER_TABS.find((p) => p.key === activeTab)?.labelKey || 'tasksEngineer.tabDistribution')}
                <span className="te-meta-sep" aria-hidden="true">·</span>
                <span className="te-tabular">{filteredResellers.length} {t('tasksEngineer.resellersSuffix')}</span>
              </span>
            </div>
          </div>

          <div className="te-filter-bar">
            <label className="te-search-box">
              <i className="fas fa-search" aria-hidden="true"></i>
              <input
                type="search"
                value={dirSearch}
                onChange={(e) => { setDirSearch(e.target.value); setDirPage(1); }}
                placeholder={t('tasksEngineer.directorySearchPlaceholder')}
              />
            </label>
            <select
              className="te-select"
              value={popFilter}
              onChange={(e) => { setPopFilter(e.target.value); setDirPage(1); }}
              aria-label={t('tasksEngineer.allPops')}
            >
              <option value="all">{t('tasksEngineer.allPops')}</option>
              {availablePops.map((pop) => (
                <option key={pop} value={pop}>{pop}</option>
              ))}
            </select>
            <label className="te-checkbox-filter">
              <input
                type="checkbox"
                checked={onlyPendingResellers}
                onChange={(e) => { setOnlyPendingResellers(e.target.checked); setDirPage(1); }}
              />
              <span>{t('tasksEngineer.onlyWithPending')}</span>
            </label>
          </div>

          <div className="te-table-wrap">
            <table className="te-table">
              <thead>
                <tr>
                  <th>{t('tasksEngineer.colReseller')}</th>
                  <th>{t('tasksEngineer.colContact')}</th>
                  {activeTab === 'distribution_partner' ? (
                    <>
                      <th>IIG</th>
                      <th>BDIX</th>
                      <th>GGC</th>
                      <th>FNA</th>
                      <th>CDN</th>
                      <th>BCDN</th>
                      <th>NCDN</th>
                      <th>PNI</th>
                      <th>NTTN</th>
                    </>
                  ) : activeTab === 'channel_partner' ? (
                    <th>{t('tasksEngineer.colUsers')}</th>
                  ) : (
                    <th>{t('tasksEngineer.colTypeCol')}</th>
                  )}
                  <th>{t('tasksEngineer.colLocation')}</th>
                  <th>{t('tasksEngineer.colProfile')}</th>
                </tr>
              </thead>
              <tbody>
                {paginatedResellers.map((res) => {
                  const pCount = pendingCountByReseller.get(Number(res.id)) || 0;
                  return (
                    <tr key={res.id}>
                      <td>
                        <strong>{res.name || '—'}</strong>
                        <div className="te-meta-line">
                          {res.reseller_code && <span className="te-mono">{res.reseller_code}</span>}
                          {res.company_name && (
                            <>
                              {res.reseller_code && <span className="te-meta-sep" aria-hidden="true">·</span>}
                              <span>{res.company_name}</span>
                            </>
                          )}
                          {pCount > 0 && (
                            <>
                              <span className="te-meta-sep" aria-hidden="true">·</span>
                              <span className="te-tag te-tag-today">{pCount} {t('tasksEngineer.pendingSuffix')}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="te-tabular">{res.phone || '—'}</td>
                      {activeTab === 'distribution_partner' ? (
                        <>
                          {['iig_bw', 'bdix_bw', 'ggc_bw', 'fna_bw', 'cdn_bw', 'bcdn_bw', 'ncdn_bw', 'pni_bw', 'nttn_capacity'].map((col) => {
                            const val = num(res[col]);
                            return (
                              <td key={col} className={`te-bw-grid-cell ${val === 0 ? 'is-zero' : ''}`}>
                                {val} Mbps
                              </td>
                            );
                          })}
                        </>
                      ) : activeTab === 'channel_partner' ? (
                        <td className="te-bw-grid-cell">{num(res.channel_user_count)}</td>
                      ) : (
                        <td><span className="te-tag te-tag-bw">{t('tasksEngineer.tabMac')}</span></td>
                      )}
                      <td>{res.pop_location || '—'}</td>
                      <td>
                        <Link
                          to={`/reseller-profile/${res.id}`}
                          className="te-btn-sm"
                          title={t('tasksEngineer.viewProfile')}
                        >
                          <i className="fas fa-eye" aria-hidden="true"></i>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredResellers.length > 0 && (
            <div className="te-footer">
              <span>
                {t('tasksEngineer.showingRange', {
                  from: (safeDirPage - 1) * dirPageSize + 1,
                  to: Math.min(safeDirPage * dirPageSize, filteredResellers.length),
                  total: filteredResellers.length,
                })}
              </span>
              <div className="te-pagination">
                <span>{t('tasksEngineer.perPage')}</span>
                <select
                  value={dirPageSize}
                  onChange={(e) => { setDirPageSize(Number(e.target.value)); setDirPage(1); }}
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
                <button
                  type="button"
                  className="te-btn-secondary"
                  disabled={safeDirPage <= 1}
                  onClick={() => setDirPage((p) => Math.max(1, p - 1))}
                >
                  {t('tasksEngineer.prevPage')}
                </button>
                <span>{safeDirPage} / {dirTotalPages}</span>
                <button
                  type="button"
                  className="te-btn-secondary"
                  disabled={safeDirPage >= dirTotalPages}
                  onClick={() => setDirPage((p) => Math.min(dirTotalPages, p + 1))}
                >
                  {t('tasksEngineer.nextPage')}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Inline Themed Confirm Modal */}
      {confirmModal && (
        <div className="te-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="te-confirm-title">
          <div className="te-modal">
            <h3 id="te-confirm-title">
              {confirmModal.mode === 'single'
                ? t('tasksEngineer.confirmTitleSingle')
                : t('tasksEngineer.confirmTitleAll', {
                    name: confirmModal.resellerName,
                    count: confirmModal.tasks.length,
                  })}
            </h3>
            <p>{t('tasksEngineer.confirmBody')}</p>
            <div className="te-modal-actions">
              <button
                type="button"
                className="te-btn-secondary"
                disabled={Boolean(busyKey)}
                onClick={() => setConfirmModal(null)}
              >
                {t('tasksEngineer.confirmCancel')}
              </button>
              <button
                type="button"
                className="te-btn-primary"
                disabled={Boolean(busyKey)}
                onClick={executeConfirmedApply}
              >
                <i className={`fas fa-${busyKey ? 'spinner fa-spin' : 'check'}`} aria-hidden="true"></i>
                {busyKey ? t('tasksEngineer.processing') : t('tasksEngineer.confirmSubmit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TasksEngineer;
