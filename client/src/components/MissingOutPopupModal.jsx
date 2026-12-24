import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getMyMissingOut, submitMissingOutRequest } from '../services/attendanceService';
import '../styles/MissingOutPopup.css';

const DHAKA_TZ = 'Asia/Dhaka';

const getDhakaTodayStr = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(new Date());

const formatTimeDhaka = (isoString) => {
  if (!isoString) return '--:--';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('en-US', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};

const formatShiftTime = (timeStr) => {
  if (!timeStr) return '--:--';
  const [h, m] = String(timeStr).split(':');
  const hour = parseInt(h, 10);
  if (Number.isNaN(hour) || !m) return String(timeStr);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const hh = hour % 12 || 12;
  return `${String(hh).padStart(2, '0')}:${m} ${ampm}`;
};

const toHHMM = (timeStr) => {
  if (!timeStr) return '';
  const match = /^(\d{2}):(\d{2})/.exec(String(timeStr).trim());
  return match ? `${match[1]}:${match[2]}` : '';
};

const extractDhakaHHMM = (isoString) => {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === 'hour')?.value;
  const mm = parts.find((p) => p.type === 'minute')?.value;
  if (!hh || !mm) return '';
  return `${hh === '24' ? '00' : hh}:${mm}`;
};

const snoozeKeyFor = (userId) => `missing_out_snooze_${userId || 'guest'}`;

const isSnoozedToday = (userId, todayStr) => {
  try {
    return localStorage.getItem(snoozeKeyFor(userId)) === todayStr;
  } catch {
    return false;
  }
};

const saveSnoozeToday = (userId, todayStr) => {
  try {
    localStorage.setItem(snoozeKeyFor(userId), todayStr);
  } catch {
    /* ignore storage errors */
  }
};

const MissingOutPopupModal = ({ userId }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [forms, setForms] = useState({});
  const [errors, setErrors] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [submittedNotice, setSubmittedNotice] = useState('');

  const enabled = Boolean(userId && userId !== 'guest');

  const { data } = useQuery({
    queryKey: ['myMissingOut', userId],
    queryFn: getMyMissingOut,
    enabled,
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1
  });

  const todayStr = data?.today || getDhakaTodayStr();

  const actionableItems = useMemo(() => {
    const list = Array.isArray(data?.items) ? data.items : [];
    return list.filter((i) => !i.request_status || i.request_status === 'Rejected');
  }, [data?.items]);

  // Seed default form values for each actionable item (shift end or previously requested time)
  useEffect(() => {
    if (actionableItems.length === 0) return;
    setForms((prev) => {
      const next = { ...prev };
      for (const item of actionableItems) {
        if (!next[item.summary_id]) {
          const defaultOut =
            extractDhakaHHMM(item.requested_out_time) ||
            toHHMM(item.shift_end) ||
            '19:30';
          next[item.summary_id] = {
            outTime: defaultOut,
            nextDay: Boolean(item.is_night_shift),
            reason: item.request_reason || ''
          };
        }
      }
      return next;
    });
  }, [actionableItems]);

  // Auto-open once per day when actionable missing-out records exist
  useEffect(() => {
    if (!enabled || actionableItems.length === 0) {
      if (!forceOpen) setOpen(false);
      return;
    }
    if (forceOpen || !isSnoozedToday(userId, todayStr)) {
      setOpen(true);
    }
  }, [enabled, actionableItems.length, userId, todayStr, forceOpen]);

  // Allow MyAttendance banner or other UI to reopen manually
  useEffect(() => {
    const onOpenEvent = () => {
      if (enabled && actionableItems.length > 0) {
        setForceOpen(true);
        setOpen(true);
      }
    };
    window.addEventListener('open-missing-out-popup', onOpenEvent);
    return () => window.removeEventListener('open-missing-out-popup', onOpenEvent);
  }, [enabled, actionableItems.length]);

  const handleSnooze = useCallback(() => {
    saveSnoozeToday(userId, todayStr);
    setForceOpen(false);
    setOpen(false);
    setSubmittedNotice('');
  }, [userId, todayStr]);

  const updateForm = (summaryId, patch) => {
    setForms((prev) => ({
      ...prev,
      [summaryId]: { ...(prev[summaryId] || {}), ...patch }
    }));
    setErrors((prev) => ({ ...prev, [summaryId]: '' }));
  };

  const handleSubmit = async (e, item) => {
    e.preventDefault();
    const form = forms[item.summary_id] || {};
    const outTime = String(form.outTime || '').trim();
    const reason = String(form.reason || '').trim();

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(outTime)) {
      setErrors((prev) => ({ ...prev, [item.summary_id]: 'সঠিক আউট-টাইম নির্বাচন করুন।' }));
      return;
    }
    if (reason.length < 3) {
      setErrors((prev) => ({ ...prev, [item.summary_id]: 'কমপক্ষে ৩ অক্ষরে কারণ লিখুন।' }));
      return;
    }

    setBusyId(item.summary_id);
    setSubmittedNotice('');
    try {
      await submitMissingOutRequest(item.summary_id, {
        outTime,
        nextDay: Boolean(form.nextDay),
        reason
      });
      setSubmittedNotice(`${item.attendance_date} তারিখের আউট-পাঞ্চ অনুরোধ পাঠানো হয়েছে।`);
      queryClient.invalidateQueries({ queryKey: ['myMissingOut'] });
      queryClient.invalidateQueries({ queryKey: ['missingOutRequests'] });
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [item.summary_id]: err?.response?.data?.message || 'অনুরোধ পাঠানো যায়নি।'
      }));
    } finally {
      setBusyId(null);
    }
  };

  if (!open || actionableItems.length === 0) return null;

  return (
    <div
      className="mop-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Missing out-punch notification"
    >
      <div className="mop-dialog">
        <div className="mop-head">
          <div className="mop-head-copy">
            <span className="mop-head-icon" aria-hidden="true">
              <i className="fas fa-clock-rotate-left" />
            </span>
            <div>
              <h2 className="mop-title">
                আউট-পাঞ্চ মিসিং ({actionableItems.length} দিন)
              </h2>
              <p className="mop-sub">
                নিচের প্রকৃত কর্মদিবসগুলোতে আপনার আউট-পাঞ্চ পাওয়া যায়নি। সঠিক আউট-টাইম ও কারণ জমা দিলে HR অনুমোদন করে কর্মঘণ্টা আপডেট করবেন।
              </p>
            </div>
          </div>
          <button
            type="button"
            className="mop-close"
            onClick={handleSnooze}
            aria-label="Close"
            title="আজকের মতো বন্ধ রাখুন"
          >
            ×
          </button>
        </div>

        <div className="mop-body">
          {submittedNotice && (
            <div
              style={{
                fontSize: '0.8rem',
                padding: '0.55rem 0.75rem',
                borderRadius: '8px',
                background: 'var(--success-soft, rgba(16, 185, 129, 0.14))',
                color: 'var(--success)'
              }}
            >
              {submittedNotice}
            </div>
          )}

          {actionableItems.map((item) => {
            const form = forms[item.summary_id] || { outTime: '', nextDay: false, reason: '' };
            const isRejected = item.request_status === 'Rejected';
            const isBusy = busyId === item.summary_id;

            return (
              <form
                key={item.summary_id}
                className={`mop-card ${isRejected ? 'is-rejected' : ''}`}
                onSubmit={(e) => handleSubmit(e, item)}
              >
                <div className="mop-card-top">
                  <span className="mop-date">{item.attendance_date}</span>
                  <span className={`mop-badge ${isRejected ? 'is-rejected' : ''}`}>
                    {isRejected
                      ? 'পূর্বে বাতিল — পুনরায় আবেদন করুন'
                      : item.leave_half_day_period
                        ? `হাফ-ডে (${item.leave_half_day_period})`
                        : item.is_rostered
                          ? 'শুক্রবারের ডিউটি'
                          : item.status}
                  </span>
                </div>

                <div className="mop-meta">
                  <span>
                    ইন-টাইম: <strong>{formatTimeDhaka(item.first_in)}</strong>
                  </span>
                  <span>
                    শিফট: <strong>{formatShiftTime(item.shift_start)} – {formatShiftTime(item.shift_end)}</strong>
                  </span>
                </div>

                {isRejected && item.review_remark && (
                  <div className="mop-reject-note">
                    <strong>HR রিমার্ক:</strong> {item.review_remark}
                  </div>
                )}

                <div className="mop-form-row">
                  <div className="mop-field">
                    <label className="mop-label" htmlFor={`mop-out-${item.summary_id}`}>
                      আউট-টাইম (Dhaka)
                    </label>
                    <input
                      id={`mop-out-${item.summary_id}`}
                      type="time"
                      className="mop-input"
                      value={form.outTime || ''}
                      onChange={(e) => updateForm(item.summary_id, { outTime: e.target.value })}
                      required
                    />
                  </div>
                  <label className="mop-check">
                    <input
                      type="checkbox"
                      checked={Boolean(form.nextDay)}
                      onChange={(e) => updateForm(item.summary_id, { nextDay: e.target.checked })}
                    />
                    <span>পরদিন আউট হয়েছে (নাইট শিফট)</span>
                  </label>
                </div>

                <div className="mop-field">
                  <label className="mop-label" htmlFor={`mop-reason-${item.summary_id}`}>
                    কারণ (বাধ্যতামূলক)
                  </label>
                  <textarea
                    id={`mop-reason-${item.summary_id}`}
                    className="mop-textarea"
                    placeholder="যেমন: পাঞ্চ দিতে ভুলে গিয়েছিলাম / ডিভাইস কাজ করেনি / ফিল্ড থেকে সরাসরি বাসায় ফিরেছি..."
                    maxLength={500}
                    value={form.reason || ''}
                    onChange={(e) => updateForm(item.summary_id, { reason: e.target.value })}
                    required
                  />
                </div>

                {errors[item.summary_id] && (
                  <div className="mop-error">{errors[item.summary_id]}</div>
                )}

                <div className="mop-card-actions">
                  <button type="submit" className="mop-btn is-primary" disabled={isBusy}>
                    <i className={`fas ${isBusy ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} aria-hidden="true" />
                    <span>{isBusy ? 'পাঠানো হচ্ছে...' : 'অনুরোধ পাঠান'}</span>
                  </button>
                </div>
              </form>
            );
          })}
        </div>

        <div className="mop-foot">
          <Link to="/my-attendance" className="mop-link" onClick={handleSnooze}>
            <i className="fas fa-fingerprint" aria-hidden="true" />
            <span>আমার হাজিরা দেখুন</span>
          </Link>
          <button type="button" className="mop-btn" onClick={handleSnooze}>
            পরে করব (আজকের জন্য বন্ধ)
          </button>
        </div>
      </div>
    </div>
  );
};

export default MissingOutPopupModal;
