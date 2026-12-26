import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import {
  getOperationsClosingDashboard,
  exportOperationsClosingExcel,
  createOperationTeam,
  updateOperationTeam,
  deleteOperationTeam,
  saveDailyTeamRoster,
  copyPreviousDailyRoster,
  saveDailyClosingLog,
  downloadBlobFile,
} from '../services/supportService';
import { notify } from '../utils/notify';
import { confirmAction } from '../utils/confirm';
import '../styles/SupportAnalytics.css';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const getDhakaToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
};

const pad2 = (n) => String(Number(n || 0)).padStart(2, '0');
const formatCount = (v) => Number(v || 0).toLocaleString('en-US');

const shiftDateStr = (dateStr, deltaDays) => {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return getDhakaToday();
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

const formatTime12h = (timeStr) => {
  const raw = String(timeStr || '').trim();
  if (!raw) return '—';
  if (/\b(am|pm)\b/i.test(raw)) return raw;
  const m = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return raw;
  const hour24 = Number(m[1]);
  const mins = m[2];
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;
  return `${String(hour12).padStart(2, '0')}:${mins} ${period}`;
};

const GROUP_LABELS = {
  fiber_deployment: 'Fiber Deployment (FD)',
  single_support: 'Single Support (S)',
  fiber_maintenance: 'Fiber Maintenance (FM)',
};

const LedgerRow = ({ label, value }) => {
  const num = Number(value || 0);
  return (
    <div className={`ops-ledger-row${num === 0 ? ' is-zero' : ''}`}>
      <span>{label}</span>
      <strong>{pad2(num)}</strong>
    </div>
  );
};

const OperationsClosingDashboard = () => {
  const [date, setDate] = useState(getDhakaToday);
  const [office, setOffice] = useState('');
  const [techFilterMode, setTechFilterMode] = useState('date');
  const [techDate, setTechDate] = useState(getDhakaToday);
  const [techMonth, setTechMonth] = useState(() => getDhakaToday().slice(0, 7));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Management modal state
  const [manageOpen, setManageOpen] = useState(false);
  const [manageTab, setManageTab] = useState('closing');
  const [saving, setSaving] = useState(false);

  // Copy fallback modal (iframe-safe) & copied button feedback
  const [copyFallbackText, setCopyFallbackText] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  // Team create/edit form
  const [newTeam, setNewTeam] = useState({ team_code: '', team_group: 'fiber_deployment', display_name: '', sort_order: 100 });
  const [editingTeamId, setEditingTeamId] = useState(null);

  // Roster drafts: { [teamId]: { technician_ids: number[], lead_technician_id: number|null, notes: string } }
  const [rosterDrafts, setRosterDrafts] = useState({});
  const [showAllBranchTechs, setShowAllBranchTechs] = useState(false);

  // Closing log draft
  const [closingDraft, setClosingDraft] = useState({
    opening_time: '09:30',
    closing_time: '19:30',
    onu_open_count: 0,
    maintenance_count: 0,
    slotting_breakdown: { fiber_to_fiber: 0, cat_to_fiber: 0, console_to_fiber: 0, room_shifting: 0 },
    extra_metrics: { wall_fees: 0, area_maintenance: 0, vlan_maintenance: 0, tj_box_repair: 0 },
    custom_notes: '',
  });

  const reqSeq = useRef(0);

  useEffect(() => {
    const seq = ++reqSeq.current;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await getOperationsClosingDashboard({
          date,
          ...(office ? { office } : {}),
          techFilterMode,
          techDate,
          techMonth,
        });
        if (seq !== reqSeq.current) return;
        setData(res);
        if (!office && res?.officeName) setOffice(res.officeName);
        if (res?.closingLog) {
          setClosingDraft({
            opening_time: res.closingLog.opening_time || '09:30',
            closing_time: res.closingLog.closing_time || '19:30',
            onu_open_count: Number(res.closingLog.onu_open_count || 0),
            maintenance_count: Number(res.closingLog.maintenance_count || 0),
            slotting_breakdown: {
              fiber_to_fiber: Number(res.closingLog.slotting_breakdown?.fiber_to_fiber || 0),
              cat_to_fiber: Number(res.closingLog.slotting_breakdown?.cat_to_fiber || 0),
              console_to_fiber: Number(res.closingLog.slotting_breakdown?.console_to_fiber || 0),
              room_shifting: Number(res.closingLog.slotting_breakdown?.room_shifting || 0),
            },
            extra_metrics: {
              wall_fees: Number(res.closingLog.extra_metrics?.wall_fees || 0),
              area_maintenance: Number(res.closingLog.extra_metrics?.area_maintenance || 0),
              vlan_maintenance: Number(res.closingLog.extra_metrics?.vlan_maintenance || 0),
              tj_box_repair: Number(res.closingLog.extra_metrics?.tj_box_repair || 0),
            },
            custom_notes: res.closingLog.custom_notes || '',
          });
        }
        const drafts = {};
        for (const t of res?.teams || []) {
          drafts[t.id] = {
            technician_ids: (t.members || []).map((m) => Number(m.id)),
            lead_technician_id: t.lead_technician_id ? Number(t.lead_technician_id) : null,
            notes: t.rosterNotes || '',
          };
        }
        setRosterDrafts(drafts);
      } catch (err) {
        if (seq === reqSeq.current) {
          setData(null);
          setError(err?.response?.data?.message || err?.message || 'Failed to load operations closing dashboard.');
        }
      } finally {
        if (seq === reqSeq.current) setLoading(false);
      }
    };
    load();
  }, [date, office, reloadKey, techFilterMode, techDate, techMonth]);

  const handleCopyWhatsApp = async () => {
    const text = data?.whatsappPreview || '';
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
        notify.success('WhatsApp closing report copied to clipboard!');
        return;
      }
      throw new Error('Clipboard API unavailable');
    } catch {
      setCopyFallbackText(text);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const response = await exportOperationsClosingExcel({ date, office: data?.officeName || office });
      downloadBlobFile(response, `daily-closing-${date}.xlsx`);
      notify.success('Operations & Daily Closing report downloaded (.xlsx).');
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not export Excel report.');
    } finally {
      setExporting(false);
    }
  };

  const handleSaveClosingLog = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveDailyClosingLog({
        log_date: date,
        office_name: data?.officeName || office,
        ...closingDraft,
      });
      notify.success('Daily closing details saved.');
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not save daily closing details.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTeam = async (e) => {
    e.preventDefault();
    if (!newTeam.team_code.trim() || !newTeam.display_name.trim()) {
      notify.error('Team code and display name are required.');
      return;
    }
    setSaving(true);
    try {
      if (editingTeamId) {
        await updateOperationTeam(editingTeamId, newTeam);
        notify.success('Team updated.');
      } else {
        await createOperationTeam({ ...newTeam, office_name: data?.officeName || office });
        notify.success('Team created.');
      }
      setNewTeam({ team_code: '', team_group: 'fiber_deployment', display_name: '', sort_order: 100 });
      setEditingTeamId(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not save team.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveTeam = async (team) => {
    const ok = await confirmAction({
      title: `Remove team ${team.team_code}?`,
      text: 'This archives the team from active daily schedules without deleting historical logs.',
      confirmText: 'Archive team',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteOperationTeam(team.id);
      notify.success(`Team ${team.team_code} archived.`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not archive team.');
    }
  };

  const toggleRosterMember = (teamId, techId) => {
    setRosterDrafts((prev) => {
      const cur = prev[teamId] || { technician_ids: [], lead_technician_id: null, notes: '' };
      const exists = cur.technician_ids.includes(techId);
      const nextIds = exists
        ? cur.technician_ids.filter((id) => id !== techId)
        : [...cur.technician_ids, techId];
      const nextLead = nextIds.includes(cur.lead_technician_id) ? cur.lead_technician_id : (nextIds[0] || null);
      return { ...prev, [teamId]: { ...cur, technician_ids: nextIds, lead_technician_id: nextLead } };
    });
  };

  const handleSaveRoster = async (teamId) => {
    const draft = rosterDrafts[teamId] || { technician_ids: [], lead_technician_id: null, notes: '' };
    setSaving(true);
    try {
      await saveDailyTeamRoster({
        roster_date: date,
        team_id: teamId,
        technician_ids: draft.technician_ids,
        lead_technician_id: draft.lead_technician_id,
        notes: draft.notes,
      });
      notify.success('Team roster saved.');
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not save roster.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAsDefault = async (team) => {
    const draft = rosterDrafts[team.id] || { technician_ids: [], lead_technician_id: null };
    setSaving(true);
    try {
      await updateOperationTeam(team.id, {
        default_technician_ids: draft.technician_ids,
        default_lead_technician_id: draft.lead_technician_id,
      });
      notify.success(`${team.team_code} default members updated.`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not update default members.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAllRosters = async () => {
    if (!teams.length) return;
    setSaving(true);
    try {
      await Promise.all(
        teams.map((team) => {
          const draft = rosterDrafts[team.id] || { technician_ids: [], lead_technician_id: null, notes: '' };
          return saveDailyTeamRoster({
            roster_date: date,
            team_id: team.id,
            technician_ids: draft.technician_ids,
            lead_technician_id: draft.lead_technician_id,
            notes: draft.notes,
          });
        })
      );
      notify.success(`Saved rosters for all ${teams.length} team(s).`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not save all team rosters.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPreviousDay = async () => {
    setSaving(true);
    try {
      const res = await copyPreviousDailyRoster({
        roster_date: date,
        office_name: data?.officeName || office,
      });
      notify.success(res?.copiedCount ? `Copied ${res.copiedCount} roster(s) from ${res.sourceDate}.` : `No rosters found on ${res?.sourceDate || 'previous day'} to copy.`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Could not copy previous day roster.');
    } finally {
      setSaving(false);
    }
  };

  const summary = data?.summary || {};
  const nc = summary.newConnection || {};
  const cs = summary.customerService || {};
  const closingLog = data?.closingLog || {};
  const slotting = closingLog.slotting_breakdown || {};
  const extra = closingLog.extra_metrics || {};
  const teams = data?.teams || [];
  const monthlyRanking = data?.monthlyRanking || [];
  const workPerTeam = data?.workPerTeam || [];
  const singleSupport = data?.singleSupport || [];
  const technicians = data?.technicians || [];
  const canEdit = Boolean(data?.canEdit);

  const todaysCount = Number(summary.todaysTasks || 0);
  const completedCount = Number(summary.completed || 0);
  const completionRate = todaysCount > 0 ? Math.min(100, Math.round((completedCount / todaysCount) * 100)) : 0;

  const extraTotal =
    Number(extra.wall_fees || 0) +
    Number(extra.area_maintenance || 0) +
    Number(extra.vlan_maintenance || 0) +
    Number(extra.tj_box_repair || 0);

  const fdTeams = teams.filter((t) => t.team_group === 'fiber_deployment');
  const sTeams = teams.filter((t) => t.team_group === 'single_support');
  const fmTeams = teams.filter((t) => t.team_group === 'fiber_maintenance');

  const chartData = useMemo(() => ({
    labels: monthlyRanking.map((r) => r.team_code),
    datasets: [
      {
        label: 'Completed Tasks',
        data: monthlyRanking.map((r) => r.total),
        backgroundColor: monthlyRanking.map((r, idx) => (idx === 0 ? '#0f172a' : '#2563eb')),
        borderRadius: 6,
        barThickness: 22,
      },
    ],
  }), [monthlyRanking]);

  const chartOptions = useMemo(() => ({
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { mode: 'index', intersect: false },
    },
    scales: {
      x: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 }, color: '#64748b' }, grid: { color: '#e2e8f0' } },
      y: { ticks: { font: { size: 12, weight: 'bold' }, color: '#0f172a' }, grid: { display: false } },
    },
  }), []);

  const wptTotals = useMemo(() => workPerTeam.reduce((acc, r) => ({
    total: acc.total + r.total,
    newConnection: acc.newConnection + r.newConnection,
    shifting: acc.shifting + r.shifting,
    noConnection: acc.noConnection + r.noConnection,
    onuPon: acc.onuPon + r.onuPon,
    others: acc.others + r.others,
  }), { total: 0, newConnection: 0, shifting: 0, noConnection: 0, onuPon: 0, others: 0 }), [workPerTeam]);

  const ssTotals = useMemo(() => singleSupport.reduce((acc, r) => ({
    noConnection: acc.noConnection + r.noConnection,
    routerConfigure: acc.routerConfigure + r.routerConfigure,
    frequentlyDisconnect: acc.frequentlyDisconnect + r.frequentlyDisconnect,
    dhcp: acc.dhcp + r.dhcp,
    passwordChange: acc.passwordChange + r.passwordChange,
    reConnect: acc.reConnect + r.reConnect,
    others: acc.others + r.others,
    total: acc.total + r.total,
  }), { noConnection: 0, routerConfigure: 0, frequentlyDisconnect: 0, dhcp: 0, passwordChange: 0, reConnect: 0, others: 0, total: 0 }), [singleSupport]);

  const renderTeamGroup = (title, groupTeams) => {
    if (!groupTeams.length) return null;
    return (
      <div>
        <h3 className="ops-group-title">{title} · {groupTeams.map((t) => t.team_code).join(', ')}</h3>
        <div className="ops-team-grid">
          {groupTeams.map((t) => {
            const pct = t.taskTotal > 0 ? Math.min(100, Math.round((t.completedCount / t.taskTotal) * 100)) : 0;
            return (
              <article key={t.id} className="ops-team-card">
                <div className="ops-team-card-top">
                  <span className="ops-team-code">{t.team_code} — {t.display_name}</span>
                  <span className="ops-team-count">{t.completedCount}/{t.taskTotal} done</span>
                </div>
                <div className="sa-progress" aria-label={`${pct}% completed`}>
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="ops-team-members">
                  {t.members.length ? t.members.map((m) => m.name).join(', ') : 'No roster assigned yet'}
                </div>
                {t.categoryBreakdown.length > 0 && (
                  <div className="ops-team-cats">
                    {t.categoryBreakdown.slice(0, 5).map((cb) => `${cb.label}: ${cb.count}`).join(' · ')}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <main className="sa-page">
      <nav className="sa-breadcrumb no-print" aria-label="Breadcrumb">
        <Link to="/support-reports">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Support Reports
        </Link>
        <span aria-hidden="true">/</span>
        <span>Operations &amp; Daily Closing</span>
      </nav>

      <header className="sa-header">
        <div className="sa-header-copy">
          <div className="sa-header-meta">
            <span>{data?.officeName || office || 'Corporate Office'}</span>
            <span aria-hidden="true">·</span>
            <span>{date}</span>
            <span aria-hidden="true">·</span>
            <span>Asia/Dhaka</span>
          </div>
          <h1>Operations &amp; Daily Closing Dashboard</h1>
          <p className="sa-header-sub">
            লাইভ টিম শিডিউল, ডেইলি ক্লোজিং সামারি, ১-ক্লিক হোয়াটসঅ্যাপ রিপোর্ট এবং মাসিক টিম পারফরম্যান্স।
          </p>
        </div>
        <div className="sa-header-right no-print">
          <div className="sa-action-bar">
            <button type="button" className="sa-btn sa-btn--whatsapp" onClick={handleCopyWhatsApp} disabled={!data}>
              <i className={copied ? 'fa-solid fa-check' : 'fa-brands fa-whatsapp'} aria-hidden="true" />
              {copied ? 'Copied!' : 'Copy WhatsApp Report'}
            </button>
            {canEdit && (
              <button type="button" className="sa-btn sa-btn--primary" onClick={() => setManageOpen(true)}>
                <i className="fa-solid fa-sliders" aria-hidden="true" /> Manage Teams &amp; Closing
              </button>
            )}
            <button type="button" className="sa-btn sa-btn--excel" onClick={handleExportExcel} disabled={exporting || loading}>
              <i className={`fa-solid ${exporting ? 'fa-spinner fa-spin' : 'fa-file-excel'}`} aria-hidden="true" />
              {exporting ? 'Exporting…' : 'Excel'}
            </button>
            <button type="button" className="sa-btn" onClick={() => window.print()}>
              <i className="fa-solid fa-print" aria-hidden="true" /> Print
            </button>
          </div>
        </div>
      </header>

      <section className="sa-filter-card no-print" aria-label="Operations filters">
        <div className="sa-filter-grid--ops">
          <div className="sa-field">
            <span>Closing Date</span>
            <div className="sa-stepper">
              <button
                type="button"
                className="sa-btn sa-btn--icon"
                onClick={() => setDate((d) => shiftDateStr(d, -1))}
                aria-label="Previous day"
                title="Previous day"
              >
                <i className="fa-solid fa-chevron-left" aria-hidden="true" />
              </button>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-label="Closing date"
                style={{ minWidth: 155 }}
              />
              <button
                type="button"
                className="sa-btn sa-btn--icon"
                onClick={() => setDate((d) => shiftDateStr(d, 1))}
                aria-label="Next day"
                title="Next day"
              >
                <i className="fa-solid fa-chevron-right" aria-hidden="true" />
              </button>
              {date !== getDhakaToday() && (
                <button type="button" className="sa-btn" onClick={() => setDate(getDhakaToday())}>
                  Today
                </button>
              )}
            </div>
          </div>

          <label className="sa-field" style={{ minWidth: 220 }}>
            <span>Office / Branch</span>
            <select value={office || data?.officeName || ''} onChange={(e) => setOffice(e.target.value)}>
              {(data?.branches || []).map((b) => (
                <option key={b.name} value={b.name}>{b.displayName}</option>
              ))}
            </select>
          </label>

          <button type="button" className="sa-btn" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
            <i className={`fa-solid ${loading ? 'fa-spinner fa-spin' : 'fa-rotate-right'}`} aria-hidden="true" /> Refresh
          </button>
        </div>
      </section>

      {error && (
        <div className="sa-error-banner" role="alert">
          <span><strong>Unable to load closing dashboard:</strong> {error}</span>
          <button type="button" className="sa-btn sa-btn--sm" onClick={() => setReloadKey((k) => k + 1)}>Try again</button>
        </div>
      )}

      <section className="sa-kpi-grid" aria-label="Daily task counters">
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Active Tasks</span>
          <strong className="sa-kpi-value is-accent">{loading && !data ? '—' : formatCount(summary.active)}</strong>
          <span className="sa-kpi-sub">Assigned or in progress</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Today&apos;s Tasks</span>
          <strong className="sa-kpi-value">{loading && !data ? '—' : formatCount(summary.todaysTasks)}</strong>
          <span className="sa-kpi-sub">Created on {date}</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Completed</span>
          <strong className="sa-kpi-value is-emerald">{loading && !data ? '—' : formatCount(summary.completed)}</strong>
          <div className="sa-progress" aria-label={`${completionRate}% completion rate`}>
            <span style={{ width: `${completionRate}%` }} />
          </div>
          <span className="sa-kpi-sub">{completionRate}% completion rate</span>
        </article>
        <article className="sa-kpi-card">
          <span className="sa-kpi-label">Pending</span>
          <strong className="sa-kpi-value is-amber">{loading && !data ? '—' : formatCount(summary.pending)}</strong>
          <span className="sa-kpi-sub">Awaiting assignment or action</span>
        </article>
      </section>

      {loading && !data ? (
        <section className="sa-card">
          <div className="sa-state" role="status">
            <strong>Loading operations &amp; closing data…</strong>
            <span>Gathering team schedules, daily closing counters, and monthly performance.</span>
          </div>
        </section>
      ) : data && (
        <>
          {/* Spacious 2-Column Executive Closing Summary + WhatsApp Preview */}
          <div className="ops-two-col">
            <section className="sa-card">
              <header className="sa-card-head">
                <div>
                  <h2>Daily Closing Summary</h2>
                  <p>Structured count breakdown across connections, service, and maintenance</p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="sa-btn sa-btn--sm no-print"
                    onClick={() => { setManageTab('closing'); setManageOpen(true); }}
                  >
                    Edit Closing Log
                  </button>
                )}
              </header>

              <div className="ops-hours-line">
                <span>Opening: <strong>{formatTime12h(closingLog.opening_time || '09:30')}</strong></span>
                <span>Closed: <strong>{formatTime12h(closingLog.closing_time || '19:30')}</strong></span>
                <span>ONU Open: <strong>{pad2(closingLog.onu_open_count)}</strong></span>
                <span>Maintenance: <strong>{pad2(closingLog.maintenance_count)}</strong></span>
              </div>

              <div className="sa-card-body">
                <div className="ops-ledger-grid">
                  <div className="ops-ledger-group">
                    <h4><span>1. New Connection</span><span>{pad2(nc.total)}</span></h4>
                    <LedgerRow label="Fiber Optic" value={nc.fiber} />
                    <LedgerRow label="Re-Connection" value={nc.reConnection} />
                    <LedgerRow label="Conseal" value={nc.conseal} />
                  </div>

                  <div className="ops-ledger-group">
                    <h4><span>2. Slotting Connection</span><span>{pad2(summary.slottingTotal)}</span></h4>
                    <LedgerRow label="Fiber to Fiber" value={slotting.fiber_to_fiber} />
                    <LedgerRow label="Cat to Fiber" value={slotting.cat_to_fiber} />
                    <LedgerRow label="Conseal to Fiber" value={slotting.console_to_fiber} />
                    <LedgerRow label="Room Shifting" value={slotting.room_shifting} />
                  </div>

                  <div className="ops-ledger-group">
                    <h4><span>3. Customer Service</span><span>{pad2(cs.total)}</span></h4>
                    <LedgerRow label="No Connection" value={cs.noConnection} />
                    <LedgerRow label="DB / PON Issue" value={cs.dbIssue} />
                    <LedgerRow label="Freq. Disconnect" value={cs.frequentlyDisconnect} />
                    <LedgerRow label="DHCP" value={cs.dhcp} />
                    <LedgerRow label="Router Config" value={cs.routerConfigure} />
                    <LedgerRow label="Password Change" value={cs.passwordChange} />
                    <LedgerRow label="ONU LOSS" value={cs.onuLoss} />
                    <LedgerRow label="Others" value={cs.others} />
                  </div>

                  <div className="ops-ledger-group">
                    <h4><span>4. Maintenance &amp; Extra</span><span>{pad2(extraTotal)}</span></h4>
                    <LedgerRow label="Wall Fees" value={extra.wall_fees} />
                    <LedgerRow label="Area Maintenance" value={extra.area_maintenance} />
                    <LedgerRow label="VLAN Maintenance" value={extra.vlan_maintenance} />
                    <LedgerRow label="TJ Box Repair" value={extra.tj_box_repair} />
                  </div>
                </div>
              </div>
            </section>

            <section className="sa-card">
              <header className="sa-card-head">
                <div>
                  <h2>Live WhatsApp Preview</h2>
                  <p>Ready-to-share formatted closing report</p>
                </div>
              </header>
              <div className="ops-wa-surface">
                <pre className="ops-wa-bubble">{data.whatsappPreview}</pre>
                <button type="button" className="sa-btn sa-btn--whatsapp no-print" onClick={handleCopyWhatsApp}>
                  <i className={copied ? 'fa-solid fa-check' : 'fa-brands fa-whatsapp'} aria-hidden="true" />
                  {copied ? 'Copied!' : 'Copy WhatsApp Closing Report'}
                </button>
              </div>
            </section>
          </div>

          {/* Full-Width Daily Team Schedule */}
          <section className="sa-card">
            <header className="sa-card-head">
              <div>
                <h2>Daily Team Schedule</h2>
                <p>{teams.length} team(s) scheduled for {date}</p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="sa-btn sa-btn--sm no-print"
                  onClick={() => { setManageTab('rosters'); setManageOpen(true); }}
                >
                  Edit Rosters
                </button>
              )}
            </header>
            <div className="sa-card-body">
              {teams.length === 0 ? (
                <div className="sa-state" style={{ minHeight: 120 }}>
                  <strong>No teams configured for this office yet</strong>
                  <span>{canEdit ? 'Use "Manage Teams & Closing" to add teams and assign daily rosters.' : 'Ask a manager to configure daily teams.'}</span>
                </div>
              ) : (
                <div className="ops-teams-section">
                  {renderTeamGroup('Fiber Deployment', fdTeams)}
                  {renderTeamGroup('Single Support', sTeams)}
                  {renderTeamGroup('Fiber Maintenance', fmTeams)}
                </div>
              )}
            </div>
          </section>

          {/* Full-Width Monthly Team Performance */}
          <section className="sa-card">
            <header className="sa-card-head">
              <div>
                <h2>Monthly Performance ({data.month})</h2>
                <p>Completed tasks ranked by team across the selected month</p>
              </div>
            </header>
            <div className="sa-card-body">
              {monthlyRanking.length > 0 ? (
                <div className="ops-chart-split">
                  <div className="ops-chart-box">
                    <Bar data={chartData} options={chartOptions} />
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="ops-mini-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th style={{ textAlign: 'left' }}>Team</th>
                          <th style={{ textAlign: 'left' }}>Group</th>
                          <th>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthlyRanking.map((r, idx) => (
                          <tr key={r.team_code}>
                            <td>{idx + 1}</td>
                            <td style={{ textAlign: 'left', fontWeight: 700, color: '#0f172a' }}>{r.team_code}</td>
                            <td style={{ textAlign: 'left', color: '#64748b' }}>{GROUP_LABELS[r.team_group] || r.team_group}</td>
                            <td style={{ fontWeight: 700, color: '#0f172a' }}>{formatCount(r.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="sa-state" style={{ minHeight: 120 }}>
                  <strong>No monthly ranking data yet</strong>
                  <span>Configure teams and assign daily rosters to populate monthly team rankings.</span>
                </div>
              )}
            </div>
          </section>

          {/* Full-Width Technician Tables (Never Squeezed) */}
          <section className="sa-card">
            <header className="sa-card-head" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <h3>Total Work Per Fiber &amp; Maintenance Team</h3>
                <p>
                  {formatCount(wptTotals.total)} total team assignments{' '}
                  {techFilterMode === 'month' ? `in ${techMonth}` : `on ${techDate}`}
                </p>
              </div>
              <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', borderRadius: 8, border: '1px solid #cbd5e1', overflow: 'hidden', background: '#f8fafc' }}>
                  <button
                    type="button"
                    onClick={() => setTechFilterMode('date')}
                    style={{
                      padding: '6px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      border: 'none',
                      cursor: 'pointer',
                      background: techFilterMode === 'date' ? '#0f172a' : 'transparent',
                      color: techFilterMode === 'date' ? '#ffffff' : '#475569',
                    }}
                  >
                    Date
                  </button>
                  <button
                    type="button"
                    onClick={() => setTechFilterMode('month')}
                    style={{
                      padding: '6px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      border: 'none',
                      cursor: 'pointer',
                      background: techFilterMode === 'month' ? '#0f172a' : 'transparent',
                      color: techFilterMode === 'month' ? '#ffffff' : '#475569',
                    }}
                  >
                    Month
                  </button>
                </div>
                {techFilterMode === 'date' ? (
                  <input
                    type="date"
                    className="sa-input"
                    value={techDate}
                    onChange={(e) => e.target.value && setTechDate(e.target.value)}
                    aria-label="Filter technician work by date"
                    style={{ width: 'auto', minWidth: 145 }}
                  />
                ) : (
                  <input
                    type="month"
                    className="sa-input"
                    value={techMonth}
                    onChange={(e) => e.target.value && setTechMonth(e.target.value)}
                    aria-label="Filter technician work by month"
                    style={{ width: 'auto', minWidth: 145 }}
                  />
                )}
              </div>
            </header>
            <div style={{ overflowX: 'auto' }}>
              <table className="ops-mini-table">
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Total</th>
                    <th>New Conn.</th>
                    <th>Shifting</th>
                    <th>No Conn.</th>
                    <th>ONU/PON</th>
                    <th>Others</th>
                  </tr>
                </thead>
                <tbody>
                  {workPerTeam.length ? workPerTeam.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 600, color: '#0f172a' }}>{t.name}</td>
                      <td style={{ fontWeight: 700, color: '#0f172a' }}>{t.total}</td>
                      <td className={t.newConnection === 0 ? 'is-zero' : ''}>{t.newConnection}</td>
                      <td className={t.shifting === 0 ? 'is-zero' : ''}>{t.shifting}</td>
                      <td className={t.noConnection === 0 ? 'is-zero' : ''}>{t.noConnection}</td>
                      <td className={t.onuPon === 0 ? 'is-zero' : ''}>{t.onuPon}</td>
                      <td className={t.others === 0 ? 'is-zero' : ''}>{t.others}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No team assignments for {techFilterMode === 'month' ? techMonth : techDate}.</td></tr>
                  )}
                </tbody>
                {workPerTeam.length > 0 && (
                  <tfoot>
                    <tr>
                      <td>In Total</td>
                      <td>{wptTotals.total}</td>
                      <td>{wptTotals.newConnection}</td>
                      <td>{wptTotals.shifting}</td>
                      <td>{wptTotals.noConnection}</td>
                      <td>{wptTotals.onuPon}</td>
                      <td>{wptTotals.others}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>

          <section className="sa-card">
            <header className="sa-card-head">
              <div>
                <h3>Total Single Support</h3>
                <p>
                  {formatCount(ssTotals.total)} single support ticket(s){' '}
                  {techFilterMode === 'month' ? `in ${techMonth}` : `on ${techDate}`}
                </p>
              </div>
            </header>
            <div style={{ overflowX: 'auto' }}>
              <table className="ops-mini-table">
                <thead>
                  <tr>
                    <th>Technician</th>
                    <th>No Conn</th>
                    <th>Router</th>
                    <th>Freq. Disc</th>
                    <th>DHCP</th>
                    <th>Pass Chg</th>
                    <th>Re-Conn</th>
                    <th>Others</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {singleSupport.length ? singleSupport.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 600, color: '#0f172a' }}>{s.name}</td>
                      <td className={s.noConnection === 0 ? 'is-zero' : ''}>{s.noConnection}</td>
                      <td className={s.routerConfigure === 0 ? 'is-zero' : ''}>{s.routerConfigure}</td>
                      <td className={s.frequentlyDisconnect === 0 ? 'is-zero' : ''}>{s.frequentlyDisconnect}</td>
                      <td className={s.dhcp === 0 ? 'is-zero' : ''}>{s.dhcp}</td>
                      <td className={s.passwordChange === 0 ? 'is-zero' : ''}>{s.passwordChange}</td>
                      <td className={s.reConnect === 0 ? 'is-zero' : ''}>{s.reConnect}</td>
                      <td className={s.others === 0 ? 'is-zero' : ''}>{s.others}</td>
                      <td style={{ fontWeight: 700, color: '#0f172a' }}>{s.total}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={9} style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No support work recorded for {techFilterMode === 'month' ? techMonth : techDate}.</td></tr>
                  )}
                </tbody>
                {singleSupport.length > 0 && (
                  <tfoot>
                    <tr>
                      <td>In Total</td>
                      <td>{ssTotals.noConnection}</td>
                      <td>{ssTotals.routerConfigure}</td>
                      <td>{ssTotals.frequentlyDisconnect}</td>
                      <td>{ssTotals.dhcp}</td>
                      <td>{ssTotals.passwordChange}</td>
                      <td>{ssTotals.reConnect}</td>
                      <td>{ssTotals.others}</td>
                      <td>{ssTotals.total}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        </>
      )}

      {/* Management Modal (Teams CRUD, Daily Rosters, Daily Closing Log) */}
      {manageOpen && canEdit && (
        <div className="sa-modal-backdrop no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) setManageOpen(false); }}>
          <div className="sa-modal" role="dialog" aria-modal="true" aria-label="Manage Teams and Daily Closing">
            <div className="sa-modal-head">
              <h3>Manage Operations — {data?.officeName || office} ({date})</h3>
              <button type="button" className="sa-modal-close" aria-label="Close modal" onClick={() => setManageOpen(false)}>×</button>
            </div>
            <div className="sa-modal-tabs">
              <button type="button" className={`sa-modal-tab${manageTab === 'closing' ? ' is-active' : ''}`} onClick={() => setManageTab('closing')}>
                <i className="fa-solid fa-clipboard-list me-1" aria-hidden="true" /> Daily Closing Log
              </button>
              <button type="button" className={`sa-modal-tab${manageTab === 'rosters' ? ' is-active' : ''}`} onClick={() => setManageTab('rosters')}>
                <i className="fa-solid fa-users me-1" aria-hidden="true" /> Daily Team Rosters
              </button>
              <button type="button" className={`sa-modal-tab${manageTab === 'teams' ? ' is-active' : ''}`} onClick={() => setManageTab('teams')}>
                <i className="fa-solid fa-sitemap me-1" aria-hidden="true" /> Teams Setup
              </button>
            </div>

            <div className="sa-modal-body">
              {manageTab === 'closing' && (
                <form onSubmit={handleSaveClosingLog} style={{ display: 'grid', gap: 16 }}>
                  <div className="sa-form-grid--4">
                    <label className="sa-field">
                      <span>Opening Time</span>
                      <input type="time" value={closingDraft.opening_time} onChange={(e) => setClosingDraft((d) => ({ ...d, opening_time: e.target.value }))} />
                    </label>
                    <label className="sa-field">
                      <span>Closing Time</span>
                      <input type="time" value={closingDraft.closing_time} onChange={(e) => setClosingDraft((d) => ({ ...d, closing_time: e.target.value }))} />
                    </label>
                    <label className="sa-field">
                      <span>ONU Open</span>
                      <input type="number" min="0" value={closingDraft.onu_open_count} onChange={(e) => setClosingDraft((d) => ({ ...d, onu_open_count: Number(e.target.value) || 0 }))} />
                    </label>
                    <label className="sa-field">
                      <span>Maintenance Count</span>
                      <input type="number" min="0" value={closingDraft.maintenance_count} onChange={(e) => setClosingDraft((d) => ({ ...d, maintenance_count: Number(e.target.value) || 0 }))} />
                    </label>
                  </div>

                  <div>
                    <h4 className="ops-group-title">Slotting Connection Breakdown</h4>
                    <div className="sa-form-grid--4">
                      {[
                        ['fiber_to_fiber', 'Fiber to Fiber'],
                        ['cat_to_fiber', 'Cat to Fiber'],
                        ['console_to_fiber', 'Conseal to Fiber'],
                        ['room_shifting', 'Room Shifting'],
                      ].map(([key, label]) => (
                        <label key={key} className="sa-field">
                          <span>{label}</span>
                          <input
                            type="number"
                            min="0"
                            value={closingDraft.slotting_breakdown[key]}
                            onChange={(e) => setClosingDraft((d) => ({
                              ...d,
                              slotting_breakdown: { ...d.slotting_breakdown, [key]: Number(e.target.value) || 0 },
                            }))}
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h4 className="ops-group-title">Extra Metrics</h4>
                    <div className="sa-form-grid--4">
                      {[
                        ['wall_fees', 'Wall Fees'],
                        ['area_maintenance', 'Area Maintenance'],
                        ['vlan_maintenance', 'VLAN Maintenance'],
                        ['tj_box_repair', 'TJ Box Repair'],
                      ].map(([key, label]) => (
                        <label key={key} className="sa-field">
                          <span>{label}</span>
                          <input
                            type="number"
                            min="0"
                            value={closingDraft.extra_metrics[key]}
                            onChange={(e) => setClosingDraft((d) => ({
                              ...d,
                              extra_metrics: { ...d.extra_metrics, [key]: Number(e.target.value) || 0 },
                            }))}
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className="sa-field">
                    <span>Custom Closing Notes</span>
                    <textarea
                      rows="3"
                      value={closingDraft.custom_notes}
                      onChange={(e) => setClosingDraft((d) => ({ ...d, custom_notes: e.target.value }))}
                      placeholder="Optional note appended to WhatsApp closing report…"
                    />
                  </label>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="submit" className="sa-btn sa-btn--primary" disabled={saving}>
                      <i className="fa-solid fa-floppy-disk" aria-hidden="true" /> {saving ? 'Saving…' : 'Save Daily Closing'}
                    </button>
                  </div>
                </form>
              )}

              {manageTab === 'rosters' && (
                <div style={{ display: 'grid', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13, color: '#475569' }}>Assign technicians to each team for <strong>{date}</strong>.</span>
                      <label className="sa-check-label">
                        <input
                          type="checkbox"
                          checked={showAllBranchTechs}
                          onChange={(e) => setShowAllBranchTechs(e.target.checked)}
                        />
                        Show technicians from all branches
                      </label>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="sa-btn sa-btn--sm" onClick={handleCopyPreviousDay} disabled={saving}>
                        <i className="fa-solid fa-copy" aria-hidden="true" /> Copy Previous Day Roster
                      </button>
                      {teams.length > 0 && (
                        <button type="button" className="sa-btn sa-btn--sm sa-btn--primary" onClick={handleSaveAllRosters} disabled={saving}>
                          <i className="fa-solid fa-floppy-disk" aria-hidden="true" /> {saving ? 'Saving…' : 'Save All Rosters'}
                        </button>
                      )}
                    </div>
                  </div>
                  {teams.length === 0 ? (
                    <div style={{ color: '#64748b', fontSize: 13 }}>Create teams first in the &quot;Teams Setup&quot; tab.</div>
                  ) : teams.map((team) => {
                    const draft = rosterDrafts[team.id] || { technician_ids: [], lead_technician_id: null, notes: '' };
                    const activeOffice = String(data?.officeName || office || '').trim().toLowerCase();
                    const visibleTechs = showAllBranchTechs
                      ? technicians
                      : technicians.filter((tech) =>
                          String(tech.work_location || '').trim().toLowerCase() === activeOffice ||
                          draft.technician_ids.includes(Number(tech.id))
                        );
                    const selectedTechs = draft.technician_ids
                      .map((id) => technicians.find((t) => Number(t.id) === Number(id)))
                      .filter(Boolean);
                    return (
                      <div key={team.id} className="sa-roster-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <strong style={{ color: '#0f172a' }}>{team.team_code} — {team.display_name}</strong>
                            <span style={{ fontSize: 12, color: '#64748b' }}>({GROUP_LABELS[team.team_group] || team.team_group})</span>
                            {team.isUsingDefault ? (
                              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
                                Default
                              </span>
                            ) : team.hasCustomRoster ? (
                              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#dcfce7', color: '#15803d' }}>
                                Saved for {date}
                              </span>
                            ) : null}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            {selectedTechs.length > 0 && (
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475569' }}>
                                <span>Lead:</span>
                                <select
                                  value={draft.lead_technician_id || selectedTechs[0]?.id || ''}
                                  onChange={(e) => {
                                    const nextLead = Number(e.target.value) || null;
                                    setRosterDrafts((prev) => ({
                                      ...prev,
                                      [team.id]: { ...draft, lead_technician_id: nextLead },
                                    }));
                                  }}
                                  style={{ padding: '4px 8px', fontSize: 12, border: '1px solid #cbd5e1', borderRadius: 6 }}
                                >
                                  {selectedTechs.map((st) => (
                                    <option key={st.id} value={st.id}>{st.full_name}</option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <button
                              type="button"
                              className="sa-btn sa-btn--sm"
                              onClick={() => handleSaveAsDefault(team)}
                              disabled={saving}
                              title="Save current members as this team's permanent default for future days"
                            >
                              Set as Default
                            </button>
                            <button type="button" className="sa-btn sa-btn--sm sa-btn--primary" onClick={() => handleSaveRoster(team.id)} disabled={saving}>
                              Save {team.team_code}
                            </button>
                          </div>
                        </div>
                        <div className="sa-tech-checkbox-grid">
                          {visibleTechs.length ? visibleTechs.map((tech) => {
                            const checked = draft.technician_ids.includes(Number(tech.id));
                            return (
                              <label key={tech.id} className={`sa-tech-check${checked ? ' is-checked' : ''}`} title={tech.work_location || ''}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRosterMember(team.id, Number(tech.id))}
                                />
                                <span>{tech.full_name}{showAllBranchTechs && tech.work_location && String(tech.work_location).toLowerCase() !== activeOffice ? ` (${tech.work_location.replace(' Office', '')})` : ''}</span>
                              </label>
                            );
                          }) : (
                            <span style={{ fontSize: 12, color: '#64748b' }}>No active technicians assigned to this branch. Enable &quot;Show technicians from all branches&quot; to pick others.</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {manageTab === 'teams' && (
                <div style={{ display: 'grid', gap: 14 }}>
                  <form onSubmit={handleSaveTeam} className="sa-roster-card">
                    <h4 className="ops-group-title" style={{ margin: 0 }}>{editingTeamId ? 'Edit Team' : 'Add New Team'}</h4>
                    <div className="sa-form-grid--4">
                      <label className="sa-field">
                        <span>Team Code *</span>
                        <input
                          type="text"
                          value={newTeam.team_code}
                          onChange={(e) => setNewTeam((t) => ({ ...t, team_code: e.target.value }))}
                          placeholder="e.g. FD5"
                          maxLength={30}
                          required
                        />
                      </label>
                      <label className="sa-field">
                        <span>Group *</span>
                        <select value={newTeam.team_group} onChange={(e) => setNewTeam((t) => ({ ...t, team_group: e.target.value }))}>
                          <option value="fiber_deployment">Fiber Deployment (FD)</option>
                          <option value="single_support">Single Support (S)</option>
                          <option value="fiber_maintenance">Fiber Maintenance (FM)</option>
                        </select>
                      </label>
                      <label className="sa-field">
                        <span>Display Name *</span>
                        <input
                          type="text"
                          value={newTeam.display_name}
                          onChange={(e) => setNewTeam((t) => ({ ...t, display_name: e.target.value }))}
                          placeholder="e.g. Fiber Deployment 5"
                          maxLength={120}
                          required
                        />
                      </label>
                      <label className="sa-field">
                        <span>Sort Order</span>
                        <input
                          type="number"
                          min="0"
                          value={newTeam.sort_order}
                          onChange={(e) => setNewTeam((t) => ({ ...t, sort_order: Number(e.target.value) || 0 }))}
                        />
                      </label>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      {editingTeamId && (
                        <button type="button" className="sa-btn sa-btn--sm" onClick={() => { setEditingTeamId(null); setNewTeam({ team_code: '', team_group: 'fiber_deployment', display_name: '', sort_order: 100 }); }}>
                          Cancel Edit
                        </button>
                      )}
                      <button type="submit" className="sa-btn sa-btn--sm sa-btn--primary" disabled={saving}>
                        {editingTeamId ? 'Update Team' : 'Add Team'}
                      </button>
                    </div>
                  </form>

                  <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
                    <table className="ops-mini-table">
                      <thead>
                        <tr>
                          <th>Code</th>
                          <th style={{ textAlign: 'left' }}>Display Name</th>
                          <th style={{ textAlign: 'left' }}>Group</th>
                          <th>Order</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teams.map((t) => (
                          <tr key={t.id}>
                            <td style={{ fontWeight: 700, color: '#0f172a' }}>{t.team_code}</td>
                            <td style={{ textAlign: 'left' }}>{t.display_name}</td>
                            <td style={{ textAlign: 'left', color: '#64748b' }}>{GROUP_LABELS[t.team_group] || t.team_group}</td>
                            <td>{t.sort_order}</td>
                            <td>
                              <div style={{ display: 'inline-flex', gap: 6 }}>
                                <button
                                  type="button"
                                  className="sa-btn sa-btn--sm"
                                  onClick={() => {
                                    setEditingTeamId(t.id);
                                    setNewTeam({ team_code: t.team_code, team_group: t.team_group, display_name: t.display_name, sort_order: t.sort_order });
                                  }}
                                >
                                  Edit
                                </button>
                                <button type="button" className="sa-btn sa-btn--sm sa-btn--danger" onClick={() => handleArchiveTeam(t)}>
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Iframe-safe manual copy fallback modal */}
      {copyFallbackText && (
        <div className="sa-modal-backdrop no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) setCopyFallbackText(''); }}>
          <div className="sa-modal" style={{ width: 'min(520px, 100%)' }} role="dialog" aria-modal="true" aria-label="Copy WhatsApp Closing Report">
            <div className="sa-modal-head">
              <h3>Copy WhatsApp Closing Report</h3>
              <button type="button" className="sa-modal-close" aria-label="Close modal" onClick={() => setCopyFallbackText('')}>×</button>
            </div>
            <div className="sa-modal-body">
              <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>Clipboard permission is restricted in this frame. Select the text below and press Ctrl+C / Cmd+C.</p>
              <textarea
                readOnly
                rows="14"
                value={copyFallbackText}
                onFocus={(e) => e.target.select()}
                style={{ width: '100%', padding: 12, fontFamily: 'ui-monospace, monospace', fontSize: 12, border: '1px solid #cbd5e1', borderRadius: 8 }}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export default OperationsClosingDashboard;
