import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { revokeOwnSession } from '../services/profileService';
import { revokeUserSession, revokeAllUserSessions } from '../services/systemLogService';

const DHAKA_TZ = 'Asia/Dhaka';

const formatDhaka = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .replace(/\b(am|pm)\b/i, (p) => p.toUpperCase());
};

const formatRel = (value) => {
  if (!value) return '—';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'এইমাত্র';
  if (ms < 30 * 1000) return 'এইমাত্র';
  const min = Math.floor(ms / 60000);
  if (min < 1) return '১ মি. এর কম';
  if (min < 60) return `${min} মি. আগে`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} ঘ. আগে`;
  return `${Math.floor(hr / 24)} দিন আগে`;
};

const STATUS_LABELS = {
  online: 'অনলাইন',
  idle: 'আইডল',
  offline: 'অফলাইন',
  logged_out: 'লগআউট',
  revoked: 'বাতিল',
};

const FLAG_LABELS = {
  multi_ip: 'ভিন্ন IP',
  multi_device: 'একাধিক ডিভাইস',
  shared_device: 'শেয়ার্ড ডিভাইস',
  shared_ip: 'শেয়ার্ড IP',
  multi_tab: 'একাধিক ট্যাব',
};

export default function ProfilePresenceCard({
  userId,
  userName,
  presence,
  isFetching,
  onRefresh,
}) {
  const queryClient = useQueryClient();
  const [confirmTarget, setConfirmTarget] = useState(null); // { mode: 'one' | 'all', session? }

  const revokeMutation = useMutation({
    mutationFn: async ({ mode, sessionId }) => {
      if (mode === 'all') {
        return revokeAllUserSessions(userId, 'Revoked from employee profile');
      }
      if (presence?.is_own_profile) {
        return revokeOwnSession(sessionId);
      }
      return revokeUserSession(sessionId, 'Revoked from employee profile');
    },
    onSuccess: (_, vars) => {
      toast.success(vars.mode === 'all' ? 'সব ডিভাইস থেকে লগআউট করা হয়েছে' : 'সেশনটি বাতিল করা হয়েছে');
      setConfirmTarget(null);
      queryClient.invalidateQueries({ queryKey: ['profilePresence'] });
      queryClient.invalidateQueries({ queryKey: ['employeePresence'] });
      queryClient.invalidateQueries({ queryKey: ['systemLogsActiveSessions'] });
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || 'সেশন বাতিল করা যায়নি');
    },
  });

  if (!presence?.detailed) return null;

  const sessions = Array.isArray(presence.sessions) ? presence.sessions : [];
  const activeCount = Number(presence.active_sessions || 0);
  const currentSid = presence.current_session_id || null;

  return (
    <section className="pf-card pf-panel pf-presence-card">
      <div className="pf-panel-head">
        <div>
          <h2 className="pf-panel-title">
            লাইভ অনলাইন ও সক্রিয় ডিভাইস
          </h2>
          <p className="pf-panel-sub">
            {presence.is_own_profile
              ? 'আপনার অ্যাকাউন্ট এখন কোন কোন ডিভাইসে লগইন করা আছে (Asia/Dhaka)'
              : `${userName || 'কর্মী'}-এর সক্রিয় সেশন ও লগইন নিরাপত্তা (Asia/Dhaka)`}
          </p>
        </div>
        <div className="pf-presence-head-actions">
          <button
            type="button"
            className="pf-btn is-sm"
            onClick={() => onRefresh?.()}
            disabled={isFetching}
          >
            <i className={`fas fa-sync-alt ${isFetching ? 'fa-spin' : ''}`} aria-hidden="true" />
            <span>রিফ্রেশ</span>
          </button>
          {presence.can_admin_revoke_all && activeCount > 0 && (
            <button
              type="button"
              className="pf-btn is-sm pf-btn-danger-soft"
              onClick={() => setConfirmTarget({ mode: 'all' })}
            >
              সব লগআউট
            </button>
          )}
        </div>
      </div>

      {presence.has_alert && (
        <div className="pf-alert is-danger" role="alert" style={{ marginBottom: '0.85rem' }}>
          <i className="fas fa-triangle-exclamation" aria-hidden="true" />
          <span>
            সতর্কতা: একই সময়ে একাধিক IP/ডিভাইস বা শেয়ার্ড ডিভাইস থেকে এই প্রোফাইল ব্যবহার হতে দেখা গেছে।
          </span>
        </div>
      )}

      {sessions.length === 0 ? (
        <div className="pf-empty-inline">
          <i className="fas fa-desktop" aria-hidden="true" />
          <p>সাম্প্রতিক কোনো সেশন পাওয়া যায়নি।</p>
        </div>
      ) : (
        <div className="pf-session-list">
          {sessions.map((s) => {
            const st = s.presence_status || 'offline';
            const isCurrent = Boolean(currentSid && s.session_id === currentSid);
            const isEnded = st === 'logged_out' || st === 'revoked';
            return (
              <div
                key={s.session_id}
                className={`pf-session-item ${s.has_alert ? 'is-alert' : ''}`}
              >
                <div className="pf-session-main">
                  <div className="pf-session-top">
                    <span className={`pf-presence-dot is-${st}`} aria-hidden="true" />
                    <strong className="pf-session-device">
                      {s.device_label || 'Unknown Device'}
                    </strong>
                    <span className={`pf-tag pf-tag-xs is-${st === 'online' ? 'success' : st === 'idle' ? 'warn' : st === 'revoked' ? 'danger' : 'muted'}`}>
                      {STATUS_LABELS[st] || st}
                    </span>
                    {isCurrent && (
                      <span className="pf-tag pf-tag-xs is-info">এই ডিভাইস</span>
                    )}
                    {Array.isArray(s.flags) &&
                      s.flags.map((f) => (
                        <span
                          key={f}
                          className={`pf-tag pf-tag-xs ${f === 'multi_ip' || f === 'shared_device' ? 'is-danger' : f === 'multi_device' ? 'is-warn' : 'is-muted'}`}
                        >
                          {FLAG_LABELS[f] || f}
                        </span>
                      ))}
                  </div>
                  <div className="pf-session-meta">
                    <span className="pf-mono">{s.ip_address || 'IP অজানা'}</span>
                    {s.device_short && <span>· ID:{s.device_short}</span>}
                    <span>· পেজ: <span className="pf-mono">{s.current_page || '/'}</span></span>
                  </div>
                  <div className="pf-session-meta">
                    <span>সক্রিয়: {formatRel(s.last_active_at || s.last_seen_at)}</span>
                    <span>· লগইন: {formatDhaka(s.logged_in_at)}</span>
                    {!s.is_tab_visible && (st === 'online' || st === 'idle') && <span>· ব্যাকগ্রাউন্ড ট্যাব</span>}
                  </div>
                </div>

                <div className="pf-session-action">
                  {isCurrent || isEnded || !presence.can_manage_sessions ? (
                    <span className="pf-session-muted">
                      {isCurrent ? 'চলমান' : isEnded ? (STATUS_LABELS[st] || 'শেষ') : ''}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="pf-btn is-sm pf-btn-danger-soft"
                      onClick={() => setConfirmTarget({ mode: 'one', session: s })}
                    >
                      লগআউট
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmTarget && (
        <div
          className="pf-confirm-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => !revokeMutation.isPending && setConfirmTarget(null)}
        >
          <div className="pf-card pf-confirm-box" onClick={(e) => e.stopPropagation()}>
            <h3 className="pf-panel-title" style={{ marginTop: 0 }}>
              {confirmTarget.mode === 'all' ? 'সব ডিভাইস থেকে লগআউট?' : 'এই সেশনটি বাতিল করবেন?'}
            </h3>
            <p className="pf-panel-sub" style={{ marginBottom: '1rem' }}>
              {confirmTarget.mode === 'all'
                ? 'এই অ্যাকাউন্টের সব সক্রিয় ডিভাইস সাথে সাথে লগআউট হয়ে যাবে।'
                : `${confirmTarget.session?.device_label || 'ডিভাইস'} (${confirmTarget.session?.ip_address || 'IP অজানা'}) সেশনটি বন্ধ করে দেওয়া হবে।`}
            </p>
            <div className="pf-confirm-actions">
              <button
                type="button"
                className="pf-btn is-sm"
                disabled={revokeMutation.isPending}
                onClick={() => setConfirmTarget(null)}
              >
                বাতিল
              </button>
              <button
                type="button"
                className="pf-btn is-sm pf-btn-danger-solid"
                disabled={revokeMutation.isPending}
                onClick={() =>
                  revokeMutation.mutate({
                    mode: confirmTarget.mode,
                    sessionId: confirmTarget.session?.session_id,
                  })
                }
              >
                {revokeMutation.isPending ? 'বাতিল হচ্ছে…' : 'নিশ্চিত করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
