import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  applyBandwidthRequest,
  getBandwidthRequests,
  getResellers,
} from '../../services/resellerService';
import { formatDateTime } from '../../utils/formatters';
import { t } from '../../i18n';
import {
  PARTNER_TAB_LIST,
  bwCurrentKey,
  normalizeBwLabel,
  num,
  toYmd,
  todayYmdLocal,
} from '../../constants/partnerConstants';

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
  if (!ymd) return { key: 'immediate', className: 'bw-tag-neutral', label: t('tasksEngineer.dueImmediate') };
  if (ymd < today) return { key: 'overdue', className: 'bw-tag-down', label: `${t('tasksEngineer.dueOverdue')} · ${fmtDate(ymd)}` };
  if (ymd === today) return { key: 'today', className: 'bw-tag-warn', label: `${t('tasksEngineer.dueToday')} · ${fmtDate(ymd)}` };
  return { key: 'scheduled', className: 'bw-tag-channel', label: `${t('tasksEngineer.dueScheduled')} · ${fmtDate(ymd)}` };
};

const escapeCsvCell = (raw) => {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

const BandwidthEngineerPanel = ({ refreshToken = 0, onApplied }) => {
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
  const [confirmModal, setConfirmModal] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pendingRes, historyRes, resellerRes] = await Promise.allSettled([
        getBandwidthRequests('approved', { engineer_status: 'pending', limit: 500 }),
        getBandwidthRequests('approved', { engineer_status: 'implemented', limit: 150 }),
        getResellers('', { status: 'all', limit: 500 }),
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

      const resellerVal = resellerRes.status === 'fulfilled' ? resellerRes.value : [];
      const resellerRows = Array.isArray(resellerVal)
        ? resellerVal
        : Array.isArray(resellerVal?.rows)
          ? resellerVal.rows
          : [];

      setPendingTasks(pendingRows);
      setCompletedTasks(historyRows);
      setResellers(resellerRows);

      if (pendingRes.status === 'rejected') {
        setError('Engineer tasks load failed. Please verify your permissions.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshToken]);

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

  const tabMetrics = useMemo(() => {
    const metrics = {};
    PARTNER_TAB_LIST.forEach(({ key }) => {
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
      if (onApplied) onApplied();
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
    const headers = viewMode === 'history'
      ? ['Task ID', 'Code', 'Reseller', 'Partner Type', 'POP', 'BW Type', 'Change', 'Mbps', 'Implemented Date', 'Implemented By', 'Technical Note']
      : ['Task ID', 'Code', 'Reseller', 'Partner Type', 'POP', 'BW Type', 'Change', 'Mbps', 'Effective Date', 'Request Note'];

    const sourceList = viewMode === 'history'
      ? filteredHistoryTasks
      : groupedPendingTasks.flatMap(([, g]) => g.tasks);

    const rows = sourceList.map((task) => viewMode === 'history'
      ? [
          task.id,
          task.reseller_code || '',
          task.reseller_name || '',
          getTaskPartnerType(task),
          task.pop_location || '',
          normalizeBwLabel(task.bw_type),
          task.change_type || '',
          num(task.requested_bw_mbps),
          toYmd(task.applied_at || task.implemented_at),
          task.implemented_by_name || '',
          task.tech_note || '',
        ]
      : [
          task.id,
          task.reseller_code || '',
          task.reseller_name || '',
          getTaskPartnerType(task),
          task.pop_location || '',
          normalizeBwLabel(task.bw_type),
          task.change_type || '',
          num(task.requested_bw_mbps),
          toYmd(task.requested_effective_date) || 'Immediate',
          task.admin_note || task.reason || '',
        ]);

    const csv = `\uFEFF${[headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `engineer-${viewMode}-${activeTab}-${today}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(t('tasksEngineer.exportedCsv'));
  };

  return (
    <div className="d-flex flex-column gap-3">
      {/* KPI Strip */}
      <section className="bw-kpi-grid" aria-label="Engineering task metrics">
        <button
          type="button"
          className={`bw-kpi-card ${viewMode === 'pending' && dueFilter === 'all' ? 'is-selected' : ''}`}
          onClick={() => { setViewMode('pending'); setDueFilter('all'); }}
        >
          <div className="bw-kpi-label">{t('tasksEngineer.statPendingTasks')}</div>
          <div className="bw-kpi-value">{kpis.pendingCount}</div>
        </button>
        <button
          type="button"
          className="bw-kpi-card"
          onClick={() => { setViewMode('pending'); setDueFilter('all'); }}
        >
          <div className="bw-kpi-label">{t('tasksEngineer.statWaitingResellers')}</div>
          <div className="bw-kpi-value">{kpis.waitingResellers}</div>
        </button>
        <button
          type="button"
          className={`bw-kpi-card ${viewMode === 'pending' && dueFilter === 'due_now' ? 'is-selected' : ''}`}
          onClick={() => { setViewMode('pending'); setDueFilter('due_now'); }}
        >
          <div className="bw-kpi-label">{t('tasksEngineer.statDueNow')}</div>
          <div className={`bw-kpi-value ${kpis.dueNow > 0 ? 'is-warn' : ''}`}>{kpis.dueNow}</div>
        </button>
        <button
          type="button"
          className={`bw-kpi-card ${viewMode === 'history' ? 'is-selected' : ''}`}
          onClick={() => setViewMode('history')}
        >
          <div className="bw-kpi-label">{t('tasksEngineer.statCompleted')}</div>
          <div className="bw-kpi-value is-positive">{kpis.completedCount}</div>
        </button>
      </section>

      {/* Sub Controls */}
      <div className="bw-controls-row">
        <div className="bw-segmented" role="tablist" aria-label="Partner types">
          {PARTNER_TAB_LIST.map((tab) => {
            const m = tabMetrics[tab.key] || { pendingCount: 0, resellerCount: 0 };
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`bw-seg-btn ${activeTab === tab.key ? 'is-active' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <i className={tab.icon} aria-hidden="true" />
                <span>{tab.label}</span>
                <span className="bw-tabular" style={{ opacity: 0.8, fontSize: '0.75rem' }}>
                  ({m.pendingCount})
                </span>
              </button>
            );
          })}
        </div>

        <div className="d-flex flex-wrap gap-2">
          <div className="bw-segmented" role="tablist" aria-label="Queue view">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'pending'}
              className={`bw-seg-btn ${viewMode === 'pending' ? 'is-active' : ''}`}
              onClick={() => setViewMode('pending')}
            >
              <i className="fas fa-list-check" aria-hidden="true" />
              <span>{t('tasksEngineer.viewPending')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'history'}
              className={`bw-seg-btn ${viewMode === 'history' ? 'is-active' : ''}`}
              onClick={() => setViewMode('history')}
            >
              <i className="fas fa-clock-rotate-left" aria-hidden="true" />
              <span>{t('tasksEngineer.viewHistory')}</span>
            </button>
          </div>
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={handleExportCsv}>
            <i className="fas fa-file-csv" aria-hidden="true" />
            <span>{t('tasksEngineer.exportCsv')}</span>
          </button>
          <Link to="/reseller-list?view=noc" className="bw-btn bw-btn-ghost bw-btn-sm">
            <i className="fas fa-network-wired" aria-hidden="true" />
            <span>{t('partnerHub.viewNoc')}</span>
          </Link>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bw-toolbar">
        <div className="bw-field bw-field--grow">
          <input
            type="search"
            className="bw-input"
            value={taskSearch}
            onChange={(e) => setTaskSearch(e.target.value)}
            placeholder={t('tasksEngineer.searchTasksPlaceholder')}
          />
        </div>
        {viewMode === 'pending' && (
          <div className="bw-field">
            <select
              className="bw-select"
              value={dueFilter}
              onChange={(e) => setDueFilter(e.target.value)}
              aria-label={t('tasksEngineer.allDueFilters')}
            >
              <option value="all">{t('tasksEngineer.allDueFilters')}</option>
              <option value="due_now">{t('tasksEngineer.dueNowOnly')}</option>
              <option value="future">{t('tasksEngineer.scheduledLaterOnly')}</option>
            </select>
          </div>
        )}
      </div>

      {error && <div className="bw-alert" role="alert">{error}</div>}

      {loading ? (
        <div className="bw-empty">
          <i className="fas fa-spinner fa-spin" aria-hidden="true" />
          <strong>{t('tasksEngineer.loading')}</strong>
        </div>
      ) : viewMode === 'pending' ? (
        groupedPendingTasks.length === 0 ? (
          <div className="bw-empty">
            <i className="fas fa-circle-check" aria-hidden="true" />
            <strong>{t('tasksEngineer.emptyPendingTitle')}</strong>
            <span>
              {taskSearch || dueFilter !== 'all'
                ? t('tasksEngineer.emptyFilteredHint')
                : t('tasksEngineer.emptyPendingHint')}
            </span>
          </div>
        ) : (
          <div className="bw-cards-grid">
            {groupedPendingTasks.map(([rid, group]) => {
              const isGroupBusy = busyKey === `all-${rid}`;
              const requestNotes = group.tasks
                .map((item) => item.admin_note || item.reason)
                .filter(Boolean);
              const uniqueNotes = [...new Set(requestNotes)];

              return (
                <article className="bw-batch-card" key={rid}>
                  <div className="bw-batch-head">
                    <div>
                      <Link to={`/reseller-profile/${rid}`} className="bw-batch-title">
                        {group.info.name}
                      </Link>
                      <div className="bw-batch-meta">
                        {group.info.code && <span className="bw-mono">{group.info.code}</span>}
                        <span>{group.info.pop}</span>
                        {group.info.phone && <span className="bw-tabular">{group.info.phone}</span>}
                      </div>
                    </div>
                    <span className="bw-tabular" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {fmtDateTime(group.info.date)}
                    </span>
                  </div>

                  <div className="bw-table-wrap">
                    <table className="bw-table">
                      <thead>
                        <tr>
                          <th>{t('tasksEngineer.colType')}</th>
                          <th>{t('tasksEngineer.colAction')}</th>
                          <th>{t('tasksEngineer.colBandwidth')}</th>
                          <th>{t('tasksEngineer.colEffective')}</th>
                          <th className="bw-num-col">{t('tasksEngineer.colRowAction')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.tasks.map((task) => {
                          const isInc = String(task.change_type || '').toLowerCase() !== 'decrease';
                          const delta = num(task.requested_bw_mbps);
                          const curKey = bwCurrentKey(task.bw_type);
                          const currentVal = num(task[curKey]);
                          const nextVal = Math.max(0, isInc ? currentVal + delta : currentVal - delta);
                          const due = getDueBadge(task.requested_effective_date, today);
                          const isRowBusy = busyKey === `single-${task.id}` || isGroupBusy;

                          return (
                            <tr key={task.id}>
                              <td><span className="bw-tag bw-tag-channel">{normalizeBwLabel(task.bw_type)}</span></td>
                              <td>
                                <span className={`bw-tag ${isInc ? 'bw-tag-up' : 'bw-tag-down'}`}>
                                  {isInc ? t('tasksEngineer.upgradeLabel') : t('tasksEngineer.downgradeLabel')}
                                </span>
                              </td>
                              <td className="bw-tabular">
                                <strong>{isInc ? '+' : '-'}{delta} Mbps</strong>
                                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                  {currentVal} → {nextVal} Mbps
                                </div>
                              </td>
                              <td><span className={`bw-tag ${due.className}`}>{due.label}</span></td>
                              <td className="bw-num-col">
                                <button
                                  type="button"
                                  className="bw-btn bw-btn-ghost bw-btn-sm"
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

                  <div className="bw-batch-body">
                    {uniqueNotes.length > 0 && (
                      <div className="bw-note-box">
                        <strong>{t('tasksEngineer.requestNoteLabel')} </strong>
                        <span>{uniqueNotes.join(' · ')}</span>
                      </div>
                    )}

                    <div className="bw-field">
                      <label className="bw-field-label" htmlFor={`te-note-${rid}`}>
                        {t('tasksEngineer.techNoteLabel')}
                      </label>
                      <textarea
                        id={`te-note-${rid}`}
                        className="bw-textarea"
                        rows={2}
                        placeholder={t('tasksEngineer.techNotePlaceholder')}
                        value={notes[rid] || ''}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [rid]: e.target.value }))}
                      />
                    </div>

                    <button
                      type="button"
                      className="bw-btn bw-btn-primary"
                      disabled={Boolean(busyKey)}
                      onClick={() => requestApplyAll(rid, group)}
                    >
                      <i className={`fas fa-${isGroupBusy ? 'spinner fa-spin' : 'check-double'}`} aria-hidden="true" />
                      <span>
                        {isGroupBusy
                          ? t('tasksEngineer.processing')
                          : t('tasksEngineer.applyAllBtn', { count: group.tasks.length })}
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <section className="bw-card">
          <div className="bw-card-head">
            <h2>{t('tasksEngineer.historyTitle')}</h2>
            <span className="bw-tag bw-tag-neutral">{filteredHistoryTasks.length}</span>
          </div>
          {filteredHistoryTasks.length === 0 ? (
            <div className="bw-empty">
              <i className="fas fa-history" aria-hidden="true" />
              <strong>{t('tasksEngineer.historyEmpty')}</strong>
            </div>
          ) : (
            <div className="bw-table-wrap">
              <table className="bw-table">
                <thead>
                  <tr>
                    <th>{t('tasksEngineer.colReseller')}</th>
                    <th>{t('tasksEngineer.colType')}</th>
                    <th>{t('tasksEngineer.colAction')}</th>
                    <th className="bw-num-col">{t('tasksEngineer.colBandwidth')}</th>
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
                          <div className="bw-batch-meta">
                            <span className="bw-mono">{task.reseller_code || `#${task.reseller_id}`}</span>
                            <span>{task.pop_location || '—'}</span>
                          </div>
                        </td>
                        <td><span className="bw-tag bw-tag-channel">{normalizeBwLabel(task.bw_type)}</span></td>
                        <td>
                          <span className={`bw-tag ${isInc ? 'bw-tag-up' : 'bw-tag-down'}`}>
                            {isInc ? t('tasksEngineer.upgradeLabel') : t('tasksEngineer.downgradeLabel')}
                          </span>
                        </td>
                        <td className="bw-num-col bw-tabular"><strong>{num(task.requested_bw_mbps)} Mbps</strong></td>
                        <td className="bw-tabular">{fmtDateTime(task.implemented_at || task.applied_at)}</td>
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

      {/* Confirm Apply Modal */}
      {confirmModal && (
        <div className="bw-modal-backdrop no-print" role="dialog" aria-modal="true" aria-labelledby="te-confirm-title">
          <div className="bw-modal bw-modal--sm">
            <div className="bw-modal-head">
              <div>
                <h3 id="te-confirm-title">
                  {confirmModal.mode === 'single'
                    ? t('tasksEngineer.confirmTitleSingle')
                    : t('tasksEngineer.confirmTitleAll', {
                        name: confirmModal.resellerName,
                        count: confirmModal.tasks.length,
                      })}
                </h3>
                <p>{t('tasksEngineer.confirmBody')}</p>
              </div>
            </div>
            <div className="bw-modal-foot">
              <button
                type="button"
                className="bw-btn bw-btn-ghost"
                disabled={Boolean(busyKey)}
                onClick={() => setConfirmModal(null)}
              >
                {t('tasksEngineer.confirmCancel')}
              </button>
              <button
                type="button"
                className="bw-btn bw-btn-primary"
                disabled={Boolean(busyKey)}
                onClick={executeConfirmedApply}
              >
                <i className={`fas fa-${busyKey ? 'spinner fa-spin' : 'check'}`} aria-hidden="true" />
                <span>{busyKey ? t('tasksEngineer.processing') : t('tasksEngineer.confirmSubmit')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BandwidthEngineerPanel;
