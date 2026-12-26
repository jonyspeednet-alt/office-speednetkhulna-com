import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  getActiveSessions,
  revokeUserSession,
  revokeAllUserSessions,
} from '../services/systemLogService';

const formatDhakaDateTime = (value) => {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .replace(/\b(am|pm)\b/i, (p) => p.toUpperCase());
  return `${datePart}, ${timePart}`;
};

const formatRelative = (value) => {
  if (!value) return '-';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return '-';
  if (ms < 15 * 1000) return 'Just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
};

const STATUS_META = {
  online: { label: 'Online', cls: 'is-online' },
  idle: { label: 'Idle', cls: 'is-idle' },
  offline: { label: 'Offline', cls: 'is-offline' },
  logged_out: { label: 'Logged Out', cls: 'is-offline' },
  revoked: { label: 'Revoked', cls: 'is-revoked' },
};

const FLAG_META = {
  multi_ip: (s) => ({
    label: `Different IP (${s.distinct_ips || 2})`,
    cls: 'syslog-tag-danger',
    title: 'Same account is active from multiple IP addresses simultaneously',
  }),
  multi_device: (s) => ({
    label: `Multi-Device (${s.distinct_devices || s.concurrent_sessions || 2})`,
    cls: 'syslog-tag-warn',
    title: 'Same account is active on multiple devices/browsers',
  }),
  shared_device: (s) => ({
    label: `Shared Device (${s.shared_device_users || 2} users)`,
    cls: 'syslog-tag-danger',
    title: 'Same browser/device cookie is active on multiple user accounts',
  }),
  shared_ip: (s) => ({
    label: `Shared IP (${s.shared_ip_users || 2} users)`,
    cls: 'syslog-tag-info',
    title: 'Multiple users share this public/office IP address',
  }),
  multi_tab: (s) => ({
    label: `${s.concurrent_sessions || 2} tabs`,
    cls: 'syslog-tag-neutral',
    title: 'Same user has multiple active tabs on the same device',
  }),
};

export default function LiveSessionsPanel({
  currentUserId,
  autoRefreshMs = 30000,
  onTraceUser,
  onTraceIp,
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // active | online | idle | alerts | all
  const [hours, setHours] = useState(24);
  const [confirmAction, setConfirmAction] = useState(null); // { mode: 'single' | 'all', session }
  const [reason, setReason] = useState('');

  const { data, isLoading, isError, error, isFetching, refetch } = useQuery({
    queryKey: ['systemLogsActiveSessions', hours],
    queryFn: () => getActiveSessions({ hours, limit: 250 }),
    refetchInterval: autoRefreshMs > 0 && !confirmAction ? Math.max(15000, autoRefreshMs) : false,
    staleTime: 5000,
  });

  const revokeOneMutation = useMutation({
    mutationFn: ({ sessionId, note }) => revokeUserSession(sessionId, note),
    onSuccess: () => {
      toast.success('Session revoked');
      setConfirmAction(null);
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['systemLogsActiveSessions'] });
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || 'Failed to revoke session');
    },
  });

  const revokeAllMutation = useMutation({
    mutationFn: ({ userId, note }) => revokeAllUserSessions(userId, note),
    onSuccess: (res) => {
      toast.success(`All sessions revoked for ${res?.user_name || 'user'}`);
      setConfirmAction(null);
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['systemLogsActiveSessions'] });
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || 'Failed to revoke sessions');
    },
  });

  const summary = data?.summary || {
    online_users: 0,
    idle_users: 0,
    online_sessions: 0,
    idle_sessions: 0,
    active_sessions: 0,
    offline_sessions: 0,
    multi_ip_users: 0,
    multi_device_users: 0,
    shared_devices: 0,
    shared_ips: 0,
  };

  const filteredSessions = useMemo(() => {
    const list = Array.isArray(data?.sessions) ? data.sessions : [];
    const q = search.trim().toLowerCase();
    return list.filter((s) => {
      if (statusFilter === 'active' && s.presence_status !== 'online' && s.presence_status !== 'idle') {
        return false;
      }
      if (statusFilter === 'online' && s.presence_status !== 'online') return false;
      if (statusFilter === 'idle' && s.presence_status !== 'idle') return false;
      if (statusFilter === 'alerts' && !s.has_alert) return false;
      if (!q) return true;
      const hay = [
        s.full_name,
        s.employee_id,
        s.role_name,
        s.ip_address,
        s.device_label,
        s.device_short,
        s.current_page,
        s.email,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [data, search, statusFilter]);

  const flushMin = Math.max(1, Math.round(Number(data?.flush_interval_ms || 120000) / 60000));
  const alertUsersCount = Number(summary.multi_ip_users || 0) + Number(summary.multi_device_users || 0);
  const busy = revokeOneMutation.isPending || revokeAllMutation.isPending;

  const submitConfirm = () => {
    if (!confirmAction?.session) return;
    const note = reason.trim() || 'Force logged out by admin';
    if (confirmAction.mode === 'all') {
      revokeAllMutation.mutate({ userId: confirmAction.session.user_id, note });
    } else {
      revokeOneMutation.mutate({ sessionId: confirmAction.session.session_id, note });
    }
  };

  return (
    <section className="syslog-section live-sessions-section">
      <div className="syslog-section-header">
        <div className="syslog-section-title-group">
          <h2 className="syslog-section-title">Live Online &amp; Active Sessions</h2>
          <span className="syslog-section-meta syslog-tabular">
            <span>Synced: {formatDhakaDateTime(data?.generated_at)}</span>
            <span>·</span>
            <span>Batched DB write every ~{flushMin}m</span>
          </span>
        </div>
        <div className="syslog-filter-actions">
          <button
            type="button"
            className="syslog-btn syslog-btn-xs"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <i className={`fas fa-sync-alt ${isFetching ? 'fa-spin' : ''}`} aria-hidden="true" />
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Live summary strip */}
      <div className="live-kpi-row">
        <button
          type="button"
          className={`live-kpi-card ${statusFilter === 'online' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'online' ? 'active' : 'online')}
        >
          <span className="live-kpi-label">
            <span className="live-dot is-online" aria-hidden="true" />
            Online Now
          </span>
          <span className="live-kpi-value syslog-tabular">{summary.online_users}</span>
          <span className="live-kpi-meta syslog-tabular">{summary.online_sessions} active session(s)</span>
        </button>

        <button
          type="button"
          className={`live-kpi-card ${statusFilter === 'idle' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'idle' ? 'active' : 'idle')}
        >
          <span className="live-kpi-label">
            <span className="live-dot is-idle" aria-hidden="true" />
            Idle
          </span>
          <span className="live-kpi-value syslog-tabular">{summary.idle_users}</span>
          <span className="live-kpi-meta syslog-tabular">{summary.idle_sessions} background/idle</span>
        </button>

        <button
          type="button"
          className={`live-kpi-card ${statusFilter === 'alerts' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'alerts' ? 'active' : 'alerts')}
        >
          <span className="live-kpi-label">Multi-Device / Diff IP</span>
          <span className={`live-kpi-value syslog-tabular ${alertUsersCount > 0 ? 'syslog-meta-bad' : ''}`}>
            {alertUsersCount}
          </span>
          <span className="live-kpi-meta syslog-tabular">
            Diff IP: {summary.multi_ip_users} · Multi-dev: {summary.multi_device_users}
          </span>
        </button>

        <button
          type="button"
          className={`live-kpi-card ${statusFilter === 'alerts' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'alerts' ? 'active' : 'alerts')}
        >
          <span className="live-kpi-label">Shared Device</span>
          <span className={`live-kpi-value syslog-tabular ${summary.shared_devices > 0 ? 'syslog-meta-bad' : ''}`}>
            {summary.shared_devices}
          </span>
          <span className="live-kpi-meta syslog-tabular">
            Shared Office IP: {summary.shared_ips}
          </span>
        </button>
      </div>

      {/* Filters */}
      <div className="live-filter-bar">
        <input
          type="text"
          className="syslog-input"
          placeholder="Search name, ID, role, IP, device, or page…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Session status filter"
          className="syslog-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="active">Active (Online + Idle)</option>
          <option value="online">Online Only</option>
          <option value="idle">Idle Only</option>
          <option value="alerts">Alerts Only</option>
          <option value="all">All (incl. Offline / Revoked)</option>
        </select>
        <select
          aria-label="History window"
          className="syslog-select syslog-tabular"
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
        >
          <option value={1}>Last 1h</option>
          <option value={6}>Last 6h</option>
          <option value={24}>Last 24h</option>
          <option value={72}>Last 3 days</option>
        </select>
      </div>

      {data?.db_unavailable && (
        <div className="syslog-alert syslog-alert-warn" style={{ marginBottom: '0.75rem' }}>
          Showing live in-memory sessions from this server worker while database sync reconnects.
        </div>
      )}

      {isError && (
        <div className="syslog-alert syslog-alert-danger" style={{ marginBottom: '0.75rem' }}>
          {error?.response?.data?.message || 'Could not load active sessions.'}
        </div>
      )}

      <div className="syslog-table-wrap">
        <table className="syslog-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Status</th>
              <th>Detection Flags</th>
              <th>Current Page</th>
              <th>Device &amp; IP</th>
              <th>Activity (Asia/Dhaka)</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan="7">
                  <div className="syslog-empty">
                    <p>Loading live sessions…</p>
                  </div>
                </td>
              </tr>
            ) : filteredSessions.length === 0 ? (
              <tr>
                <td colSpan="7">
                  <div className="syslog-empty">
                    <p>
                      {statusFilter === 'alerts'
                        ? 'No concurrent-login or shared-device alerts right now.'
                        : 'No matching sessions found.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredSessions.map((s) => {
                const st = STATUS_META[s.presence_status] || STATUS_META.offline;
                const isSelf = Number(s.user_id) === Number(currentUserId);
                const isEnded = s.presence_status === 'revoked' || s.presence_status === 'logged_out';
                return (
                  <tr key={s.session_id} className={s.has_alert ? 'live-row-alert' : ''}>
                    <td>
                      <div className="live-user-cell">
                        <button
                          type="button"
                          className="syslog-link-btn live-user-name"
                          onClick={() => onTraceUser?.(s.user_id)}
                          title="Filter audit logs by this user"
                        >
                          {s.full_name}
                        </button>
                        <div className="syslog-sub">
                          {s.employee_id ? `${s.employee_id} · ` : ''}
                          {s.role_name || 'Staff'}
                          {isSelf ? ' · (You)' : ''}
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className="live-status-pill">
                        <span className={`live-dot ${st.cls}`} aria-hidden="true" />
                        <span>{st.label}</span>
                      </div>
                      {(s.presence_status === 'online' || s.presence_status === 'idle') && !s.is_tab_visible && (
                        <div className="syslog-sub">Background tab</div>
                      )}
                      {s.presence_status === 'offline' && s.tab_closed_at && (
                        <div className="syslog-sub">Tab closed</div>
                      )}
                      {s.presence_status === 'revoked' && s.revoke_reason && (
                        <div className="syslog-sub">{s.revoke_reason}</div>
                      )}
                    </td>

                    <td>
                      <div className="live-flags-wrap">
                        {Array.isArray(s.flags) && s.flags.length > 0 ? (
                          s.flags.map((flagKey) => {
                            const metaFn = FLAG_META[flagKey];
                            if (!metaFn) return null;
                            const meta = metaFn(s);
                            return (
                              <span key={flagKey} className={`syslog-tag ${meta.cls}`} title={meta.title}>
                                {meta.label}
                              </span>
                            );
                          })
                        ) : (
                          <span className="syslog-sub">—</span>
                        )}
                      </div>
                    </td>

                    <td>
                      <div className="syslog-mono live-page-path" title={s.current_page || '/'}>
                        {s.current_page || '/'}
                      </div>
                      {Number(s.page_viewer_count || 0) > 1 && (
                        <div className="syslog-sub">{s.page_viewer_count} users on this page</div>
                      )}
                    </td>

                    <td>
                      <div className="live-device-label">{s.device_label || 'Unknown Device'}</div>
                      <div className="syslog-sub syslog-tabular">
                        {s.ip_address ? (
                          <button
                            type="button"
                            className="syslog-link-btn syslog-mono"
                            onClick={() => onTraceIp?.(s.ip_address)}
                            title="Filter audit logs by this IP"
                          >
                            {s.ip_address}
                          </button>
                        ) : (
                          'IP unknown'
                        )}
                        {s.device_short ? ` · ID:${s.device_short}` : ''}
                      </div>
                    </td>

                    <td className="syslog-tabular" style={{ whiteSpace: 'nowrap' }}>
                      <div>
                        <strong>{formatRelative(s.last_active_at || s.last_seen_at)}</strong>
                      </div>
                      <div className="syslog-sub">In: {formatDhakaDateTime(s.logged_in_at)}</div>
                    </td>

                    <td>
                      {isSelf ? (
                        <span className="syslog-sub">Current</span>
                      ) : isEnded ? (
                        <span className="syslog-sub">Ended</span>
                      ) : (
                        <div className="live-actions">
                          <button
                            type="button"
                            className="syslog-btn syslog-btn-xs"
                            onClick={() => setConfirmAction({ mode: 'single', session: s })}
                            title="Force logout this device session only"
                          >
                            Logout
                          </button>
                          <button
                            type="button"
                            className="syslog-btn syslog-btn-xs syslog-btn-danger-outline"
                            onClick={() => setConfirmAction({ mode: 'all', session: s })}
                            title="Force logout ALL devices for this user"
                          >
                            Kick All
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* In-page confirmation modal */}
      {confirmAction && (
        <div
          className="syslog-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => !busy && setConfirmAction(null)}
        >
          <div className="syslog-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="syslog-modal-header">
              <h3 className="syslog-modal-title">
                {confirmAction.mode === 'all' ? 'Kick All Devices?' : 'Force Logout This Session?'}
              </h3>
              <button
                type="button"
                className="syslog-btn syslog-btn-xs"
                onClick={() => !busy && setConfirmAction(null)}
              >
                ×
              </button>
            </div>
            <div className="syslog-modal-body">
              <p style={{ marginTop: 0 }}>
                <strong>{confirmAction.session.full_name}</strong>
                {confirmAction.session.employee_id ? ` (${confirmAction.session.employee_id})` : ''}
              </p>
              <p className="syslog-sub" style={{ marginTop: 4 }}>
                {confirmAction.mode === 'all'
                  ? 'All active sessions on every device will be signed out immediately.'
                  : `${confirmAction.session.device_label || 'Device'} · ${confirmAction.session.ip_address || 'Unknown IP'} will be revoked without affecting other devices.`}
              </p>
              <div className="syslog-field" style={{ marginTop: '0.85rem' }}>
                <label className="syslog-label" htmlFor="revoke-reason-input">Reason (optional)</label>
                <input
                  id="revoke-reason-input"
                  className="syslog-input"
                  maxLength={120}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Suspicious login / Shared account"
                />
              </div>
            </div>
            <div className="syslog-modal-footer">
              <button
                type="button"
                className="syslog-btn"
                disabled={busy}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="syslog-btn syslog-btn-danger"
                disabled={busy}
                onClick={submitConfirm}
              >
                {busy
                  ? 'Revoking…'
                  : confirmAction.mode === 'all'
                    ? 'Revoke All Sessions'
                    : 'Force Logout'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
