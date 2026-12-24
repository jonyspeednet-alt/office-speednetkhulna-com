import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import Swal from 'sweetalert2';
import TimeLeaveNav from '../components/TimeLeaveNav';
import { getMyAttendance, submitLateReason, getMyMissingOut } from '../services/attendanceService';
import '../styles/MyAttendance.css';

const formatTiming = (timeStr) => {
  if (!timeStr) return '--:--';
  const [h, m] = String(timeStr).split(':');
  if (!h || !m) return timeStr;
  const hour = parseInt(h, 10);
  if (Number.isNaN(hour)) return timeStr;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const formattedHour = hour % 12 || 12;
  return `${String(formattedHour).padStart(2, '0')}:${m} ${ampm}`;
};

const formatClockTime = (val) => {
  if (!val) return '--:--';
  const parsed = moment(val);
  return parsed.isValid() ? parsed.format('hh:mm A') : '--:--';
};

const formatDuration = (minutes) => {
  if (!minutes || minutes <= 0) return '--';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}ঘ ${m}মি`;
};

const getDhakaMonth = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);

const getStatusMeta = (status) => {
  switch (status) {
    case 'Present':
      return { label: 'Present', cls: 'is-present', icon: 'fa-circle-check' };
    case 'Late':
      return { label: 'Late', cls: 'is-late', icon: 'fa-clock' };
    case 'Half-Day':
      return { label: 'Half-Day', cls: 'is-halfday', icon: 'fa-circle-half-stroke' };
    case 'Leave':
      return { label: 'On Leave', cls: 'is-leave', icon: 'fa-calendar-check' };
    case 'Weekend Duty':
    case 'Overtime':
      return { label: status, cls: 'is-duty', icon: 'fa-bolt' };
    case 'Weekend':
    case 'Weekly Off':
      return { label: 'Weekly Off', cls: 'is-weekend', icon: 'fa-mug-hot' };
    case 'Holiday':
      return { label: 'Holiday', cls: 'is-leave', icon: 'fa-star' };
    case 'Absent':
    default:
      return { label: status || 'Absent', cls: 'is-absent', icon: 'fa-circle-xmark' };
  }
};

const MyAttendance = () => {
  const queryClient = useQueryClient();
  const currentMonth = useMemo(() => getDhakaMonth(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [statusFilter, setStatusFilter] = useState('All');
  const [showGuide, setShowGuide] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['myAttendance', selectedMonth],
    queryFn: () => getMyAttendance({ month: selectedMonth }),
  });

  const { data: missingOutData } = useQuery({
    queryKey: ['myMissingOut', 'banner'],
    queryFn: getMyMissingOut,
    staleTime: 60 * 1000,
    retry: 1,
  });
  const missingOutActionableCount = Number(missingOutData?.unsubmittedCount || 0);
  const missingOutPendingCount = Number(missingOutData?.pendingCount || 0);

  const records = useMemo(() => data?.records || [], [data?.records]);
  const emp = useMemo(() => data?.employee || {}, [data?.employee]);
  const settings = useMemo(() => data?.settings || {}, [data?.settings]);
  const upcomingFridayDuties = useMemo(() => data?.upcomingFridayDuties || [], [data?.upcomingFridayDuties]);
  const effectiveShiftStart = emp.office_start_time || settings.office_start_time || '09:30:00';
  const effectiveShiftEnd = emp.office_end_time || settings.office_end_time || '19:30:00';
  const effectiveGraceMinutes =
    emp.grace_period_minutes !== null && emp.grace_period_minutes !== undefined
      ? Number(emp.grace_period_minutes)
      : Number(settings.grace_period_minutes ?? 10);

  const handleSubmitReason = async (r) => {
    const res = await Swal.fire({
      title: 'দেরির কারণ জানান',
      input: 'textarea',
      inputValue: r.late_reason || '',
      inputLabel: `${r.date_str} (-${r.late_minutes}মি. লেট)`,
      inputPlaceholder: 'যেমন: ট্রাফিক জ্যাম / ফিল্ড ভিজিট / জরুরি ব্যক্তিগত কাজ...',
      inputValidator: (v) => (!String(v || '').trim() ? 'কারণ লেখা বাধ্যতামূলক!' : null),
      showCancelButton: true,
      confirmButtonText: 'পাঠান',
      cancelButtonText: 'বাতিল',
    });
    if (!res.isConfirmed) return;
    try {
      await submitLateReason(r.id, res.value.trim());
      queryClient.invalidateQueries({ queryKey: ['myAttendance', selectedMonth] });
      Swal.fire({
        icon: 'success',
        title: 'সংরক্ষিত!',
        text: 'আপনার দেরির কারণ অ্যাপ্রুভারের কাছে পাঠানো হয়েছে।',
        timer: 1400,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('ত্রুটি', err?.response?.data?.message || 'কারণ পাঠাতে সমস্যা হয়েছে।', 'error');
    }
  };

  const stats = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    let pendingLate = 0;
    let leave = 0;
    let totalWorkMin = 0;
    let totalExpectedMin = 0;

    const parseMins = (tVal, fallback) => {
      if (!tVal) return fallback;
      const [h, m] = String(tVal).split(':').map(Number);
      return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
    };
    const startMins = parseMins(emp?.office_start_time, 9 * 60 + 30);
    const endMins = parseMins(emp?.office_end_time, 19 * 60 + 30);
    const dailyShiftMin = endMins > startMins ? endMins - startMins : 24 * 60 - startMins + endMins || 600;

    for (const r of records) {
      const worked = Number(r.work_minutes || 0);

      if (r.late_approval_status === 'Pending') pendingLate += 1;

      if (r.status === 'Present' || r.status === 'Late') present += 1;
      else if (r.status === 'Half-Day') {
        halfDay += 1;
        present += 0.5;
      } else if (r.status === 'Leave') leave += 1;
      else if (r.status === 'Weekend Duty') present += 1;
      else if (r.status === 'Absent') {
        absent += 1;
      }

      if (worked > 0 && r.status !== 'Weekend') {
        totalWorkMin += worked;
        if (r.status === 'Overtime' || r.status === 'Holiday') {
          // extra duty
        } else if (r.status === 'Half-Day') {
          totalExpectedMin += Math.round(dailyShiftMin / 2);
        } else {
          totalExpectedMin += dailyShiftMin;
        }
      }
    }

    const diffMin = totalWorkMin - totalExpectedMin;
    const absDiff = Math.abs(diffMin);
    const diffH = Math.floor(absDiff / 60);
    const diffM = absDiff % 60;
    let diffLabel = '0h';
    if (totalWorkMin === 0 && totalExpectedMin === 0) diffLabel = '--';
    else if (diffMin !== 0) diffLabel = `${diffMin > 0 ? '+' : '-'}${diffH}h${diffM > 0 ? ` ${diffM}m` : ''}`;

    return {
      present,
      halfDay,
      absent,
      pendingLate,
      leave,
      totalHours: (totalWorkMin / 60).toFixed(1),
      diffMin,
      diffLabel,
    };
  }, [records, emp]);

  const filteredRecords = useMemo(() => {
    if (statusFilter === 'All') return records;
    if (statusFilter === 'PendingLate') return records.filter((r) => r.late_approval_status === 'Pending');
    if (statusFilter === 'Present') {
      return records.filter((r) => r.status === 'Present' || r.status === 'Late' || r.status === 'Weekend Duty');
    }
    return records.filter((r) => r.status === statusFilter);
  }, [records, statusFilter]);

  const shiftMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const canSubmitLateReason = (r) => {
    if (!r?.id) return false;
    if (r.late_approval_status === 'Pending') return true;
    return (
      r.late_approval_status !== 'Approved' &&
      Number(r.late_minutes || 0) > 0 &&
      (r.status === 'Late' || r.status === 'Absent')
    );
  };

  const hasCardDetails = (r) =>
    Boolean(
      r.late_reason ||
        r.notes ||
        (r.late_approval_status === 'Approved' && r.late_approval_remark) ||
        canSubmitLateReason(r) ||
        r.status === 'Absent' ||
        r.status === 'Leave' ||
        (r.status === 'Weekend Duty' && Number(r.late_minutes) > 0)
    );

  const renderActions = (r) => {
    const canSubmit = canSubmitLateReason(r);
    const isAbsent = r.status === 'Absent';
    const isLeave = r.status === 'Leave';
    const isLateWeekendDuty = r.status === 'Weekend Duty' && Number(r.late_minutes) > 0;
    const isApprovedNoRemark =
      r.late_approval_status === 'Approved' && !r.late_approval_remark && !r.late_reason && !r.notes;

    return (
      <div className="ma-reason-cell">
        {r.late_reason && (
          <div className="ma-note-line">
            <strong>আপনার কারণ:</strong> {r.late_reason}
          </div>
        )}
        {r.late_approval_status === 'Approved' && r.late_approval_remark && (
          <div className="ma-note-line">
            <strong>অ্যাপ্রুভার নোট:</strong> {r.late_approval_remark}
          </div>
        )}
        {r.notes && (
          <div className="ma-note-line">
            <strong>নোট:</strong> {r.notes}
          </div>
        )}
        {isAbsent && !r.first_in && (
          <div className="ma-hint-line">
            পাঞ্চ পাওয়া যায়নি—ফেস/ফিঙ্গারপ্রিন্ট পাঞ্চ করুন অথবা ছুটির আবেদন করুন।
          </div>
        )}
        {isLateWeekendDuty && (
          <div className="ma-hint-line">
            শুক্রবারের রোস্টার ডিউটি হিসেবে গণ্য (-{r.late_minutes}মি. লেট)।
          </div>
        )}
        {isApprovedNoRemark && (
          <div className="ma-hint-line">অ্যাপ্রুভার অনুমোদন করেছেন।</div>
        )}
        {r.status === 'Weekend' && !r.notes && !r.late_reason && (
          <div className="ma-hint-line">সাপ্তাহিক ছুটি</div>
        )}

        {(canSubmit || isAbsent || isLeave) && (
          <div className="ma-action-row">
            {canSubmit && (
              <button
                type="button"
                className="ma-act-btn is-warn"
                onClick={() => handleSubmitReason(r)}
              >
                <i className="fas fa-comment-dots" aria-hidden="true" />
                <span>{r.late_reason ? 'কারণ এডিট' : 'দেরির কারণ জানান'}</span>
              </button>
            )}
            {isAbsent && r.date_str && (
              <Link
                to={`/apply-leave?date=${encodeURIComponent(r.date_str)}`}
                className="ma-act-btn is-brand"
                title="এই তারিখের জন্য ছুটির আবেদন করুন"
              >
                <i className="fas fa-calendar-plus" aria-hidden="true" />
                <span>ছুটির আবেদন</span>
              </Link>
            )}
            {isLeave && (
              <Link to="/my-leaves" className="ma-act-btn">
                <i className="fas fa-list-check" aria-hidden="true" />
                <span>ছুটির বিবরণ</span>
              </Link>
            )}
          </div>
        )}

        {!r.late_reason &&
          !r.notes &&
          !canSubmit &&
          !isAbsent &&
          !isLeave &&
          !isLateWeekendDuty &&
          !isApprovedNoRemark &&
          r.status !== 'Weekend' && (
            <span className="ma-time-val is-empty">--</span>
          )}
      </div>
    );
  };

  const renderStatusBlock = (r) => {
    const meta = getStatusMeta(r.status);
    return (
      <div>
        <span className={`ma-status ${meta.cls}`}>
          <i className={`fas ${meta.icon}`} aria-hidden="true" />
          <span>{meta.label}</span>
        </span>
        {r.late_approval_status === 'Pending' && (
          <div className="ma-status-sub is-danger">দেরি · অনুমোদন বাকি</div>
        )}
        {r.late_approval_status === 'Approved' && (
          <div className="ma-status-sub is-success">দেরি অনুমোদিত</div>
        )}
        {r.is_weekend_duty_rostered && (
          <div className="ma-status-sub">
            নির্ধারিত শুক্রবারের ডিউটি
            {(r.roster_shift_start || r.roster_shift_end) && (
              <>
                {' · '}
                {formatTiming(r.roster_shift_start || emp.office_start_time || '09:30:00')} –{' '}
                {formatTiming(r.roster_shift_end || emp.office_end_time || '19:30:00')}
              </>
            )}
            {r.roster_notes ? ` · ${r.roster_notes}` : ''}
          </div>
        )}
        {r.status === 'Half-Day' && r.leave_half_day_period && (
          <div className="ma-status-sub">
            {r.leave_half_day_period === 'Morning' ? '1st Half Leave' : '2nd Half Leave'}
          </div>
        )}
        {r.status === 'Half-Day' && r.half_day_no_punch && (
          <div className="ma-status-sub is-danger">
            অন্য হাফে পাঞ্চ নেই (0.5 অনুপস্থিত)
          </div>
        )}
      </div>
    );
  };

  const filterTabs = [
    { key: 'All', label: 'সকল' },
    { key: 'Present', label: 'উপস্থিত' },
    { key: 'Half-Day', label: 'হাফ-ডে' },
    { key: 'Absent', label: 'অনুপস্থিত' },
    { key: 'Leave', label: 'ছুটি' },
  ];

  return (
    <div className="ma-shell">
      <TimeLeaveNav active="attendance" />

      <header className="ma-header">
        <div className="ma-header-copy">
          <h1 className="ma-title">আমার হাজিরা</h1>
          <p className="ma-subtitle">
            {emp.full_name && (
              <>
                <span>{emp.full_name}</span>
                {emp.employee_id && (
                  <>
                    <span className="ma-sep" aria-hidden="true">·</span>
                    <span>{emp.employee_id}</span>
                  </>
                )}
                <span className="ma-sep" aria-hidden="true">·</span>
              </>
            )}
            <span>
              শিফট: {formatTiming(emp.office_start_time || '09:30:00')} – {formatTiming(emp.office_end_time || '19:30:00')}
            </span>
          </p>
        </div>

        <div className="ma-header-controls">
          <div className="ma-month-group" role="group" aria-label="Select month">
            <button
              type="button"
              className="ma-month-btn"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
            >
              <i className="fas fa-chevron-left" aria-hidden="true" />
            </button>
            <input
              type="month"
              className="ma-month-input"
              aria-label="Attendance month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || currentMonth)}
            />
            <button
              type="button"
              className="ma-month-btn"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
            >
              <i className="fas fa-chevron-right" aria-hidden="true" />
            </button>
            {selectedMonth !== currentMonth && (
              <button
                type="button"
                className="ma-month-btn"
                onClick={() => setSelectedMonth(currentMonth)}
              >
                চলতি মাস
              </button>
            )}
          </div>

          <button
            type="button"
            className={`ma-link-btn ${showGuide ? 'is-active' : ''}`}
            aria-expanded={showGuide}
            aria-controls="ma-guide-panel"
            onClick={() => setShowGuide((prev) => !prev)}
          >
            <i className="fas fa-circle-question" aria-hidden="true" />
            <span>হাজিরার নিয়ম</span>
          </button>

          <Link to="/apply-leave" className="ma-link-btn is-primary">
            <i className="fas fa-plus" aria-hidden="true" />
            <span>ছুটির আবেদন</span>
          </Link>
        </div>
      </header>

      <section className="ma-kpi-strip" aria-label="Monthly attendance overview">
        <button
          type="button"
          className={`ma-kpi-cell is-clickable ${statusFilter === 'Present' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Present' ? 'All' : 'Present')}
        >
          <span className="ma-kpi-label">উপস্থিত (Present)</span>
          <strong className="ma-kpi-value tone-success">{stats.present}</strong>
        </button>

        <button
          type="button"
          className={`ma-kpi-cell is-clickable ${statusFilter === 'Half-Day' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Half-Day' ? 'All' : 'Half-Day')}
        >
          <span className="ma-kpi-label">হাফ-ডে (Half-Day)</span>
          <strong className="ma-kpi-value tone-brand">{stats.halfDay}</strong>
        </button>

        <button
          type="button"
          className={`ma-kpi-cell is-clickable ${statusFilter === 'Absent' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Absent' ? 'All' : 'Absent')}
        >
          <span className="ma-kpi-label">অনুপস্থিত (Absent)</span>
          <strong className="ma-kpi-value tone-danger">{stats.absent}</strong>
        </button>

        <button
          type="button"
          className={`ma-kpi-cell is-clickable ${statusFilter === 'Leave' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Leave' ? 'All' : 'Leave')}
        >
          <span className="ma-kpi-label">ছুটি (Leave)</span>
          <strong className="ma-kpi-value tone-brand">{stats.leave}</strong>
        </button>

        <div className="ma-kpi-cell">
          <span className="ma-kpi-label">মোট কাজের সময়</span>
          <strong className="ma-kpi-value">{stats.totalHours}h</strong>
        </div>

        <div className="ma-kpi-cell">
          <span className="ma-kpi-label">ডিউটি ব্যালেন্স (+/-)</span>
          <strong
            className={`ma-kpi-value ${
              stats.diffMin > 0 ? 'tone-success' : stats.diffMin < 0 ? 'tone-danger' : ''
            }`}
          >
            {stats.diffLabel}
          </strong>
        </div>
      </section>

      {showGuide && (
        <section id="ma-guide-panel" className="ma-guide-panel" aria-label="Attendance and late reason guide">
          <div className="ma-guide-head">
            <div className="ma-guide-title">
              <i className="fas fa-book-open" aria-hidden="true" />
              <span>হাজিরা ও দেরির কারণ জানানোর নিয়ম</span>
            </div>
            <button
              type="button"
              className="ma-guide-close"
              onClick={() => setShowGuide(false)}
              aria-label="Close attendance guide"
            >
              <i className="fas fa-xmark" aria-hidden="true" />
            </button>
          </div>
          <div className="ma-guide-grid">
            <div className="ma-guide-item">
              <i className="fas fa-fingerprint ma-guide-icon" aria-hidden="true" />
              <div>
                <strong>শিফট ও পাঞ্চের নিয়ম</strong>
                <p>
                  আপনার শিফট {formatTiming(effectiveShiftStart)} – {formatTiming(effectiveShiftEnd)} (গ্রেস পিরিয়ড {effectiveGraceMinutes} মিনিট)।
                  শুধু <strong>ফেস বা ফিঙ্গারপ্রিন্ট</strong> পাঞ্চ হাজিরা হিসেবে গণ্য হয়—কার্ড বা পাসওয়ার্ড শুধু দরজা খোলার জন্য।
                </p>
              </div>
            </div>
            <div className="ma-guide-item">
              <i className="fas fa-comment-dots ma-guide-icon is-warn" aria-hidden="true" />
              <div>
                <strong>দেরিতে অফিসে এলে কী করবেন</strong>
                <p>
                  নির্ধারিত সময় ও গ্রেস পিরিয়ড পার হলে দিনটি সাময়িকভাবে <strong>Absent</strong> (<code>দেরি · অনুমোদন বাকি</code>) বা <strong>Late</strong> দেখাবে।
                  তখন ওই সারির <strong>«দেরির কারণ জানান»</strong> বাটনে ক্লিক করে কারণ পাঠান—অ্যাপ্রুভার অনুমোদন করলে দিনটি <strong>Present</strong> হয়ে যাবে।
                </p>
              </div>
            </div>
            <div className="ma-guide-item">
              <i className="fas fa-calendar-plus ma-guide-icon is-brand" aria-hidden="true" />
              <div>
                <strong>পাঞ্চ না থাকলে বা ছুটিতে</strong>
                <p>
                  যেদিন পাঞ্চ আসেনি বা পুরো দিন অফিসে আসতে পারেননি, ওই সারিতে <strong>«ছুটির আবেদন»</strong> বাটনে ক্লিক করে সরাসরি ছুটির আবেদন করতে পারবেন।
                </p>
              </div>
            </div>
            <div className="ma-guide-item">
              <i className="fas fa-mug-hot ma-guide-icon" aria-hidden="true" />
              <div>
                <strong>শুক্রবার ও রোস্টার ডিউটি</strong>
                <p>
                  শুক্রবার সাপ্তাহিক ছুটি (<code>Weekly Off</code>)। তবে আপনাকে শুক্রবারের ডিউটি রোস্টারে রাখা হলে তা উপরে দেখাবে এবং সেদিন পাঞ্চ করলে <strong>Weekend Duty</strong> হিসেবে গণ্য হবে।
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {(missingOutActionableCount > 0 || missingOutPendingCount > 0) && (
        <section className="ma-late-banner" role="status" aria-label="Missing out-punch status">
          <div className="ma-late-banner-body">
            <i className="fas fa-clock-rotate-left" aria-hidden="true" />
            <span>
              {missingOutActionableCount > 0 ? (
                <>
                  <strong>আউট-পাঞ্চ মিসিং ({missingOutActionableCount} দিন):</strong> সঠিক আউট-টাইম ও কারণ জমা দিয়ে HR-এর অনুমোদন নিন।
                </>
              ) : (
                <>
                  <strong>আউট-পাঞ্চ সংশোধনের অনুরোধ:</strong> আপনার {missingOutPendingCount}টি অনুরোধ HR অনুমোদনের অপেক্ষায় আছে।
                </>
              )}
            </span>
          </div>
          {missingOutActionableCount > 0 && (
            <button
              type="button"
              className="ma-act-btn is-warn"
              onClick={() => window.dispatchEvent(new Event('open-missing-out-popup'))}
            >
              সংশোধনের আবেদন করুন
            </button>
          )}
        </section>
      )}

      {upcomingFridayDuties.length > 0 && (
        <section className="ma-late-banner" role="status" aria-label="Upcoming Friday Duties">
          <div className="ma-late-banner-body">
            <i className="fas fa-calendar-check" aria-hidden="true" />
            <span>
              <strong>আসন্ন শুক্রবারের ডিউটি:</strong>{' '}
              {upcomingFridayDuties
                .map((d) => {
                  const timePart =
                    d.shift_start || d.shift_end
                      ? ` ${formatTiming(d.shift_start || emp.office_start_time || '09:30:00')}–${formatTiming(
                          d.shift_end || emp.office_end_time || '19:30:00'
                        )}`
                      : '';
                  const notePart = d.notes ? ` (${d.notes})` : '';
                  return `${d.duty_date}${timePart}${notePart}`;
                })
                .join(' · ')}
            </span>
          </div>
        </section>
      )}

      {stats.pendingLate > 0 && (
        <section className="ma-late-banner" role="status">
          <div className="ma-late-banner-body">
            <i className="fas fa-clock" aria-hidden="true" />
            <span>
              এই মাসে আপনার <strong>{stats.pendingLate}টি</strong> দেরিতে উপস্থিতি অনুমোদনের অপেক্ষায় আছে।
              কারণ জানালে অ্যাপ্রুভার অনুমোদন করার সাথে সাথে দিনটি Present হিসেবে গণ্য হবে।
            </span>
          </div>
          <button
            type="button"
            className="ma-act-btn is-warn"
            onClick={() => setStatusFilter(statusFilter === 'PendingLate' ? 'All' : 'PendingLate')}
          >
            {statusFilter === 'PendingLate' ? 'সব দিন দেখুন' : 'অপেক্ষমান দিন দেখুন'}
          </button>
        </section>
      )}

      <section className="ma-panel" aria-label="Daily attendance records">
        <div className="ma-toolbar">
          <div className="ma-status-bar" role="tablist" aria-label="Filter attendance by status">
            {filterTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.key}
                className={`ma-status-tab ${statusFilter === tab.key ? 'is-active' : ''}`}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
            {stats.pendingLate > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'PendingLate'}
                className={`ma-status-tab is-warn ${statusFilter === 'PendingLate' ? 'is-active' : ''}`}
                onClick={() => setStatusFilter('PendingLate')}
              >
                দেরি অনুমোদন বাকি ({stats.pendingLate})
              </button>
            )}
          </div>

          <span className="ma-count-label">
            {isLoading ? 'লোড হচ্ছে...' : `${filteredRecords.length} দিন`}
          </span>
        </div>

        {isLoading ? (
          <div style={{ padding: '0.5rem 0' }} aria-busy="true">
            {[1, 2, 3, 4, 5].map((k) => (
              <div key={k} className="ma-skeleton-row" />
            ))}
          </div>
        ) : error ? (
          <div className="ma-empty" role="alert">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <p>{error?.response?.data?.message || 'হাজিরার তথ্য লোড করা যায়নি।'}</p>
            <button type="button" className="ma-link-btn" onClick={() => refetch()}>
              <i className="fas fa-rotate-right" aria-hidden="true" />
              <span>আবার চেষ্টা করুন</span>
            </button>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="ma-empty">
            <i className="far fa-calendar-check" aria-hidden="true" />
            <p>এই ফিল্টারে কোনো হাজিরার রেকর্ড পাওয়া যায়নি।</p>
            {statusFilter !== 'All' && (
              <button type="button" className="ma-link-btn" onClick={() => setStatusFilter('All')}>
                সব দিন দেখুন
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="ma-table-wrap">
              <table className="ma-table">
                <thead>
                  <tr>
                    <th>তারিখ</th>
                    <th>ইন-টাইম</th>
                    <th>আউট-টাইম</th>
                    <th>কাজের সময়</th>
                    <th>স্ট্যাটাস</th>
                    <th>নোট / অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((r) => {
                    const isPendingLate = r.late_approval_status === 'Pending';
                    const parsedDate = moment(r.date_str, 'YYYY-MM-DD', true);
                    return (
                      <tr key={r.id || r.date_str} className={isPendingLate ? 'is-pending-late' : ''}>
                        <td>
                          <div className="ma-date-primary">
                            {parsedDate.isValid() ? parsedDate.format('DD MMM, YYYY') : r.date_str}
                          </div>
                          <div className="ma-date-sub">
                            {parsedDate.isValid() ? parsedDate.format('dddd') : ''}
                          </div>
                        </td>
                        <td>
                          <div className={`ma-time-val ${r.first_in ? 'is-in' : 'is-empty'}`}>
                            {formatClockTime(r.first_in)}
                          </div>
                          {Number(r.late_minutes) > 0 && r.status !== 'Weekend Duty' && (
                            <div className="ma-late-note">-{r.late_minutes}মি. লেট</div>
                          )}
                        </td>
                        <td>
                          <span className={`ma-time-val ${r.last_out ? 'is-out' : 'is-empty'}`}>
                            {formatClockTime(r.last_out)}
                          </span>
                        </td>
                        <td>
                          <span className={`ma-time-val ${r.work_minutes > 0 ? '' : 'is-empty'}`}>
                            {formatDuration(r.work_minutes)}
                          </span>
                        </td>
                        <td>{renderStatusBlock(r)}</td>
                        <td>{renderActions(r)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="ma-mobile-list">
              {filteredRecords.map((r) => {
                const isPendingLate = r.late_approval_status === 'Pending';
                const parsedDate = moment(r.date_str, 'YYYY-MM-DD', true);
                return (
                  <article
                    key={r.id || r.date_str}
                    className={`ma-card ${isPendingLate ? 'is-pending-late' : ''}`}
                  >
                    <div className="ma-card-top">
                      <div>
                        <div className="ma-date-primary">
                          {parsedDate.isValid() ? parsedDate.format('DD MMM, YYYY') : r.date_str}
                        </div>
                        <div className="ma-date-sub">
                          {parsedDate.isValid() ? parsedDate.format('dddd') : ''}
                        </div>
                      </div>
                      {renderStatusBlock(r)}
                    </div>

                    <div className="ma-card-grid">
                      <div className="ma-card-metric">
                        <span className="ma-card-metric-label">ইন-টাইম</span>
                        <span className={`ma-time-val ${r.first_in ? 'is-in' : 'is-empty'}`}>
                          {formatClockTime(r.first_in)}
                        </span>
                        {Number(r.late_minutes) > 0 && r.status !== 'Weekend Duty' && (
                          <span className="ma-late-note">-{r.late_minutes}মি. লেট</span>
                        )}
                      </div>
                      <div className="ma-card-metric">
                        <span className="ma-card-metric-label">আউট-টাইম</span>
                        <span className={`ma-time-val ${r.last_out ? 'is-out' : 'is-empty'}`}>
                          {formatClockTime(r.last_out)}
                        </span>
                      </div>
                      <div className="ma-card-metric">
                        <span className="ma-card-metric-label">কাজের সময়</span>
                        <span className={`ma-time-val ${r.work_minutes > 0 ? '' : 'is-empty'}`}>
                          {formatDuration(r.work_minutes)}
                        </span>
                      </div>
                    </div>

                    {hasCardDetails(r) && (
                      <div className="ma-card-actions">{renderActions(r)}</div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default MyAttendance;
