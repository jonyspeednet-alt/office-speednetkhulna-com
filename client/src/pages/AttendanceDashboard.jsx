import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import {
  getDailyAttendanceSummary,
  adjustAttendance,
  approveLateArrival
} from '../services/attendanceService';
import { BRANCHES } from '../constants/branches';
import { canManageAttendance, canViewDoorLogs, currentUserFromStorage } from '../utils/pageAccess';
import '../styles/AttendanceDashboard.css';

const DHAKA_TZ = 'Asia/Dhaka';

const escapeHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getDhakaTodayStr = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(new Date());

const formatTimeDhaka = (isoString) => {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('en-US', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};

const extractDhakaHHMM = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value;
  const mm = parts.find((p) => p.type === 'minute')?.value;
  if (!hh || !mm) return '';
  return `${hh === '24' ? '00' : hh}:${mm}`;
};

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

const formatWorkDuration = (minutes) => {
  if (!minutes || minutes <= 0) return '--';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}ঘ ${m}মি`;
};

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
      return { label: 'Weekend Duty', cls: 'is-duty', icon: 'fa-bolt' };
    case 'Weekend':
    case 'Weekly Off':
      return { label: 'Weekly Off', cls: 'is-weekend', icon: 'fa-mug-hot' };
    case 'Absent':
    default:
      return { label: status || 'Absent', cls: 'is-absent', icon: 'fa-circle-xmark' };
  }
};

const AttendanceDashboard = ({ embedded = false }) => {
  const currentUser = useMemo(() => currentUserFromStorage(), []);
  const canEditAttendance = useMemo(() => canManageAttendance(currentUser), [currentUser]);
  const canOpenDoorLogs = useMemo(() => canViewDoorLogs(currentUser), [currentUser]);
  const todayStr = useMemo(() => getDhakaTodayStr(), []);
  const yesterdayStr = useMemo(() => {
    const parts = todayStr.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1, 12, 0, 0));
    return new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(d);
  }, [todayStr]);

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [allRows, setAllRows] = useState([]);
  const [departments, setDepartments] = useState([]);

  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustTargetRow, setAdjustTargetRow] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    mode: 'time',
    specialStatus: 'Absent',
    firstInTime: '',
    lastOutTime: '',
    notes: ''
  });
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  const handleShiftDay = (delta) => {
    const parts = (selectedDate || todayStr).split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta, 12, 0, 0));
    setSelectedDate(new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(d));
  };

  // Fetch Daily Attendance (date + department + branch); status & search filter instantaneously on client
  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getDailyAttendanceSummary({
        date: selectedDate,
        department: department || undefined,
        workLocation: workLocation || undefined
      });
      if (res?.success) {
        const rows = Array.isArray(res.data) ? res.data : [];
        setAllRows(rows);
        if (Array.isArray(res.departments) && res.departments.length > 0) {
          setDepartments(res.departments);
        } else {
          const derived = Array.from(
            new Set(rows.map((r) => String(r.department || '').trim()).filter(Boolean))
          ).sort();
          setDepartments((prev) => (prev.length > 0 ? prev : derived));
        }
      } else {
        setErrorMsg(res?.message || 'হাজিরার তথ্য লোড করা যায়নি।');
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || 'হাজিরার তথ্য লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, department, workLocation]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Search-filtered pool (used to compute live KPI stats so KPI cards never zero out on status clicks!)
  const searchedRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((row) =>
      `${row.full_name || ''} ${row.employee_id || ''} ${row.department || ''} ${row.designation || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [allRows, searchTerm]);

  const stats = useMemo(() => {
    return {
      totalEmployees: searchedRows.length,
      present: searchedRows.filter((r) => r.status === 'Present').length,
      late: searchedRows.filter((r) => r.status === 'Late').length,
      halfDay: searchedRows.filter((r) => r.status === 'Half-Day').length,
      leave: searchedRows.filter((r) => r.status === 'Leave').length,
      weekendDuty: searchedRows.filter((r) => r.status === 'Weekend Duty' || r.status === 'Overtime').length,
      weekend: searchedRows.filter((r) => r.status === 'Weekend').length,
      absent: searchedRows.filter((r) => r.status === 'Absent').length,
      pendingLate: searchedRows.filter((r) => r.late_approval_status === 'Pending').length
    };
  }, [searchedRows]);

  const visibleRows = useMemo(() => {
    if (!statusFilter) return searchedRows;
    if (statusFilter === 'PendingLate') {
      return searchedRows.filter((r) => r.late_approval_status === 'Pending');
    }
    if (statusFilter === 'Weekend Duty') {
      return searchedRows.filter((r) => r.status === 'Weekend Duty' || r.status === 'Overtime');
    }
    return searchedRows.filter((r) => r.status === statusFilter);
  }, [searchedRows, statusFilter]);

  const hasActiveFilters = Boolean(department || workLocation || statusFilter || searchTerm.trim());

  const handleResetFilters = () => {
    setDepartment('');
    setWorkLocation('');
    setStatusFilter('');
    setSearchTerm('');
  };

  const handleExportExcel = () => {
    if (visibleRows.length === 0) {
      Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো হাজিরা রেকর্ড নেই।', 'info');
      return;
    }

    const rows = visibleRows.map((r, idx) => ({
      SL: idx + 1,
      Date: selectedDate,
      'Employee ID': r.employee_id || '',
      Name: r.full_name || '',
      Department: r.department || '',
      Designation: r.designation || '',
      Branch: r.work_location || 'Main Office',
      Shift: `${formatTiming(r.office_start_time || '09:30:00')} - ${formatTiming(r.office_end_time || '19:30:00')}`,
      'First In': formatTimeDhaka(r.first_in),
      'Last Out': formatTimeDhaka(r.last_out),
      'Late (Min)': r.late_minutes > 0 ? r.late_minutes : 0,
      'Worked Time': formatWorkDuration(r.work_minutes),
      Status: r.status || '',
      'Late Approval': r.late_approval_status || '',
      Notes: r.notes || r.late_reason || ''
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Daily_Attendance');
    XLSX.writeFile(wb, `Daily_Attendance_${selectedDate}.xlsx`);
  };

  const handleOpenAdjustModal = (row) => {
    if (!canEditAttendance) return;
    setAdjustTargetRow(row);
    const inTime = extractDhakaHHMM(row.first_in);
    const outTime = extractDhakaHHMM(row.last_out);
    const hasTimes = Boolean(inTime || outTime);
    const isSpecialStatus = ['Absent', 'Weekend', 'Weekend Duty'].includes(row.status) && !hasTimes;

    setAdjustForm({
      mode: isSpecialStatus ? 'special' : 'time',
      specialStatus: isSpecialStatus ? row.status : 'Absent',
      firstInTime: inTime,
      lastOutTime: outTime,
      notes: row.notes || ''
    });
    setShowAdjustModal(true);
  };

  const handleSubmitAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustTargetRow) return;

    setSubmittingAdjust(true);
    try {
      const payload = {
        userId: adjustTargetRow.user_id,
        date: selectedDate,
        status: adjustForm.mode === 'special' ? adjustForm.specialStatus : null,
        firstInTime: adjustForm.mode === 'time' ? adjustForm.firstInTime : '',
        lastOutTime: adjustForm.mode === 'time' ? adjustForm.lastOutTime : '',
        notes: adjustForm.notes
      };

      const res = await adjustAttendance(payload);
      if (res.success) {
        Swal.fire({
          icon: 'success',
          title: 'সফল!',
          text: `${adjustTargetRow.full_name}-এর হাজিরা সফলভাবে সংশোধন করা হয়েছে।`,
          timer: 1500,
          showConfirmButton: false
        });
        setShowAdjustModal(false);
        setAdjustTargetRow(null);
        fetchData();
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'হাজিরা সংশোধন করা যায়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const handleApproveLate = async (row) => {
    const summaryId = row.summary_id || row.id;
    if (!summaryId) return;
    const reasonHtml = row.late_reason
      ? `<div class="mt-2 p-2 rounded border" style="background:rgba(148,163,184,0.12)"><strong>এমপ্লয়ির কারণ:</strong> ${escapeHtml(row.late_reason)}</div>`
      : '';
    const res = await Swal.fire({
      title: 'দেরিতে উপস্থিতি অনুমোদন',
      html: `<div class="text-start small mb-2">
        <div><strong>এমপ্লয়ি:</strong> ${escapeHtml(row.full_name)} (${escapeHtml(row.employee_id)})</div>
        <div><strong>তারিখ:</strong> ${escapeHtml(selectedDate)}</div>
        <div><strong>ইন-টাইম:</strong> ${escapeHtml(formatTimeDhaka(row.first_in))} <span class="text-danger fw-bold">(-${Number(row.late_minutes || 0)}মি. লেট)</span></div>
        ${reasonHtml}
      </div>`,
      input: 'textarea',
      inputLabel: 'কারণ / রিমার্ক (বাধ্যতামূলক)',
      inputPlaceholder: 'যেমন: ট্রাফিক জ্যাম / ফিল্ড ভিজিট / ব্যক্তিগত জরুরি কাজ...',
      inputValidator: (val) => (!String(val || '').trim() ? 'কারণ বা রিমার্ক লেখা বাধ্যতামূলক!' : null),
      showCancelButton: true,
      confirmButtonText: 'Accept (Present করুন)',
      cancelButtonText: 'বাতিল',
      confirmButtonColor: '#059669'
    });
    if (!res.isConfirmed) return;
    try {
      await approveLateArrival(summaryId, res.value.trim());
      await fetchData();
      Swal.fire({
        icon: 'success',
        title: 'অনুমোদিত!',
        text: `${row.full_name} এর উপস্থিতি Present হিসেবে আপডেট হয়েছে।`,
        timer: 1600,
        showConfirmButton: false
      });
    } catch (err) {
      Swal.fire('ত্রুটি', err?.response?.data?.message || 'অনুমোদন করতে সমস্যা হয়েছে।', 'error');
    }
  };

  const renderStatusBlock = (row) => {
    const meta = getStatusMeta(row.status);
    return (
      <div>
        <span className={`ad-status ${meta.cls}`}>
          <i className={`fas ${meta.icon}`} aria-hidden="true" />
          <span>{meta.label}</span>
        </span>
        {row.late_approval_status === 'Pending' && (
          <div
            className="ad-status-note is-danger"
            title={row.late_reason ? `এমপ্লয়ির কারণ: ${row.late_reason}` : 'দেরিতে উপস্থিতি অনুমোদনের অপেক্ষায়'}
          >
            দেরি · অনুমোদন বাকি{row.late_reason ? ` (${row.late_reason})` : ''}
          </div>
        )}
        {row.late_approval_status === 'Approved' && (
          <div
            className="ad-status-note is-success"
            title={`অনুমোদিত (${row.late_approved_by_name || 'Approver'}): ${row.late_approval_remark || ''}`}
          >
            অনুমোদিত (Late)
          </div>
        )}
        {row.status === 'Half-Day' && row.leave_half_day_period && (
          <div className="ad-status-note">
            {row.leave_half_day_period === 'Morning' ? '1st Half Leave' : '2nd Half Leave'}
          </div>
        )}
        {row.status === 'Half-Day' && row.half_day_no_punch && (
          <div className="ad-status-note is-danger">
            অন্য হাফে পাঞ্চ নেই (0.5 অনুপস্থিত)
          </div>
        )}
        {row.is_manually_adjusted && (
          <div
            className="ad-status-note"
            title={
              row.notes
                ? `সংশোধন নোট: ${row.notes} (${row.adjusted_by_name || 'Admin'})`
                : 'ম্যানুয়ালি অ্যাডজাস্ট করা হয়েছে'
            }
          >
            ম্যানুয়াল{row.notes ? ` · ${row.notes}` : ''}
          </div>
        )}
      </div>
    );
  };

  const renderOutTime = (row) => {
    if (row.last_out) {
      return <span className="ad-time is-out">{formatTimeDhaka(row.last_out)}</span>;
    }
    if (row.first_in) {
      if (selectedDate === todayStr) {
        return <span className="ad-sub-meta">অফিসে আছেন</span>;
      }
      return (
        <span className="ad-late-text" title="বের হওয়ার সময় পাঞ্চ করা হয়নি">
          আউট পাঞ্চ নেই
        </span>
      );
    }
    return <span className="ad-time is-empty">--:--</span>;
  };

  return (
    <div className={`ad-shell ${embedded ? '' : 'is-standalone'}`}>
      {/* Top Bar: Clean HR Daily Attendance Header & Utility Actions */}
      <div className="ad-topbar">
        {!embedded ? (
          <div>
            <h1 className="ad-title">দৈনিক হাজিরা</h1>
            <p className="ad-subtitle">দৈনিক উপস্থিতি, ইন-আউট টাইম, দেরি অনুমোদন ও ম্যানুয়াল অ্যাডজাস্টমেন্ট</p>
          </div>
        ) : (
          <p className="ad-subtitle" style={{ margin: 0 }}>
            দৈনিক উপস্থিতি, ইন-আউট টাইম, দেরি অনুমোদন ও ম্যানুয়াল অ্যাডজাস্টমেন্ট
          </p>
        )}

        <div className="ad-top-actions">
          {!embedded && (
            <>
              {canOpenDoorLogs && (
                <Link to="/attendance/door-logs" className="ad-btn">
                  <i className="fas fa-door-open" aria-hidden="true" />
                  <span>ডোর লগ ও ডিভাইস</span>
                </Link>
              )}
              <Link to="/attendance/monthly" className="ad-btn">
                <i className="fas fa-calendar-days" aria-hidden="true" />
                <span>মাসিক শিট</span>
              </Link>
            </>
          )}

          <button
            type="button"
            className="ad-btn"
            onClick={fetchData}
            disabled={loading}
            title="হাজিরার তালিকা রিফ্রেশ করুন"
          >
            <i className={`fas ${loading ? 'fa-spinner fa-spin' : 'fa-rotate-right'}`} aria-hidden="true" />
            <span>রিফ্রেশ</span>
          </button>

          <button
            type="button"
            className="ad-btn is-success"
            onClick={handleExportExcel}
            disabled={loading || visibleRows.length === 0}
          >
            <i className="fas fa-file-excel" aria-hidden="true" />
            <span>এক্সপোর্ট</span>
          </button>
        </div>
      </div>

      {/* Single-Elevation 7-Cell Interactive KPI Strip */}
      <section className="ad-kpi-strip" aria-label="Daily attendance summary">
        <button
          type="button"
          className={`ad-kpi-btn ${!statusFilter ? 'is-active' : ''}`}
          onClick={() => setStatusFilter('')}
        >
          <span className="ad-kpi-label">মোট কর্মী</span>
          <strong className="ad-kpi-value">{stats.totalEmployees}</strong>
        </button>

        <button
          type="button"
          className={`ad-kpi-btn ${statusFilter === 'Present' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Present' ? '' : 'Present')}
        >
          <span className="ad-kpi-label">উপস্থিত</span>
          <strong className="ad-kpi-value tone-success">{stats.present}</strong>
        </button>

        <button
          type="button"
          className={`ad-kpi-btn ${statusFilter === 'Late' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Late' ? '' : 'Late')}
        >
          <span className="ad-kpi-label">দেরি (Late)</span>
          <strong className="ad-kpi-value tone-warn">{stats.late}</strong>
        </button>

        <button
          type="button"
          className={`ad-kpi-btn ${statusFilter === 'Half-Day' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Half-Day' ? '' : 'Half-Day')}
        >
          <span className="ad-kpi-label">হাফ-ডে</span>
          <strong className="ad-kpi-value tone-brand">{stats.halfDay}</strong>
        </button>

        <button
          type="button"
          className={`ad-kpi-btn ${statusFilter === 'Leave' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Leave' ? '' : 'Leave')}
        >
          <span className="ad-kpi-label">ছুটিতে</span>
          <strong className="ad-kpi-value tone-brand">{stats.leave}</strong>
        </button>

        <button
          type="button"
          className={`ad-kpi-btn ${statusFilter === 'Weekend Duty' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Weekend Duty' ? '' : 'Weekend Duty')}
        >
          <span className="ad-kpi-label">উইকেন্ড ডিউটি</span>
          <strong className="ad-kpi-value tone-purple">{stats.weekendDuty}</strong>
        </button>

        <button
          type="button"
          className={`ad-kpi-btn ${statusFilter === 'Absent' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Absent' ? '' : 'Absent')}
        >
          <span className="ad-kpi-label">অনুপস্থিত</span>
          <strong className="ad-kpi-value tone-danger">{stats.absent}</strong>
        </button>
      </section>

      {/* Pending Late Approval Banner */}
      {stats.pendingLate > 0 && (
        <section className="ad-banner" role="status">
          <div className="ad-banner-copy">
            <i className="fas fa-user-clock" aria-hidden="true" />
            <span>
              এই তারিখে <strong>{stats.pendingLate} জন</strong> কর্মীর দেরিতে উপস্থিতি অনুমোদনের অপেক্ষায় আছে।
              তালিকা থেকে সরাসরি <strong>Accept</strong> করে Present করতে পারবেন।
            </span>
          </div>
          <button
            type="button"
            className="ad-btn is-compact is-warn-outline"
            onClick={() => setStatusFilter(statusFilter === 'PendingLate' ? '' : 'PendingLate')}
          >
            {statusFilter === 'PendingLate' ? 'সব কর্মী দেখুন' : `অপেক্ষমান লেট (${stats.pendingLate})`}
          </button>
        </section>
      )}

      {/* Error State Banner */}
      {errorMsg && (
        <section className="ad-banner is-error" role="alert">
          <div className="ad-banner-copy">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" className="ad-btn is-compact" onClick={fetchData}>
            <i className="fas fa-rotate-right" aria-hidden="true" />
            <span>আবার চেষ্টা করুন</span>
          </button>
        </section>
      )}

      {/* Single-Elevation Workspace Panel */}
      <section className="ad-panel" aria-label="Employee attendance list">
        <div className="ad-filters">
          <div className="ad-date-group" role="group" aria-label="Select attendance date">
            <button
              type="button"
              className="ad-date-btn"
              title="পূর্ববর্তী দিন"
              aria-label="Previous day"
              onClick={() => handleShiftDay(-1)}
            >
              <i className="fas fa-chevron-left" aria-hidden="true" />
            </button>
            <input
              type="date"
              className="ad-date-input"
              aria-label="Attendance date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || todayStr)}
            />
            <button
              type="button"
              className="ad-date-btn"
              title="পরবর্তী দিন"
              aria-label="Next day"
              onClick={() => handleShiftDay(1)}
            >
              <i className="fas fa-chevron-right" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`ad-date-btn ${selectedDate === todayStr ? 'is-active' : ''}`}
              onClick={() => setSelectedDate(todayStr)}
            >
              আজ
            </button>
            <button
              type="button"
              className={`ad-date-btn ${selectedDate === yesterdayStr ? 'is-active' : ''}`}
              onClick={() => setSelectedDate(yesterdayStr)}
            >
              গতকাল
            </button>
          </div>

          <select
            className="ad-select"
            aria-label="Filter by department"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <option value="">সকল বিভাগ</option>
            {departments.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <select
            className="ad-select"
            aria-label="Filter by office branch"
            value={workLocation}
            onChange={(e) => setWorkLocation(e.target.value)}
          >
            <option value="">সকল ব্রাঞ্চ</option>
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            className="ad-select"
            aria-label="Filter by attendance status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">সব স্ট্যাটাস</option>
            <option value="Present">Present</option>
            <option value="Late">Late</option>
            <option value="PendingLate">দেরি অনুমোদন বাকি ({stats.pendingLate})</option>
            <option value="Half-Day">Half-Day</option>
            <option value="Leave">On Leave</option>
            <option value="Weekend Duty">Weekend Duty (OT)</option>
            <option value="Weekend">Weekly Off</option>
            <option value="Absent">Absent</option>
          </select>

          <div className="ad-search-box">
            <i className="fas fa-search" aria-hidden="true" />
            <input
              type="text"
              className="ad-search-input"
              placeholder="নাম বা আইডি খুঁজুন..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="ad-search-clear"
                aria-label="Clear search"
                onClick={() => setSearchTerm('')}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="ad-result-meta">
          <span>
            {loading
              ? 'তথ্য লোড হচ্ছে...'
              : `${visibleRows.length} জন কর্মী দেখানো হচ্ছে (মোট ${stats.totalEmployees} জন)`}
          </span>
          {hasActiveFilters && (
            <button type="button" className="ad-reset-link" onClick={handleResetFilters}>
              ফিল্টার রিসেট করুন
            </button>
          )}
        </div>

        {loading ? (
          <div style={{ padding: '0.5rem 0' }} aria-busy="true">
            {[1, 2, 3, 4, 5, 6].map((k) => (
              <div key={k} className="ad-skeleton" />
            ))}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="ad-empty">
            <i className="far fa-calendar-check" aria-hidden="true" />
            <p>নির্বাচিত ফিল্টারে কোনো হাজিরার রেকর্ড পাওয়া যায়নি।</p>
            {hasActiveFilters && (
              <button type="button" className="ad-btn" onClick={handleResetFilters}>
                সব কর্মী দেখুন
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th>এমপ্লয়ি</th>
                    <th>বিভাগ ও ব্রাঞ্চ</th>
                    <th>শিফট</th>
                    <th>ইন-টাইম</th>
                    <th>আউট-টাইম</th>
                    <th>কাজের সময়</th>
                    <th>স্ট্যাটাস</th>
                    <th className="is-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const isPendingLate = row.late_approval_status === 'Pending';
                    return (
                      <tr key={row.user_id} className={isPendingLate ? 'is-pending-late' : ''}>
                        <td>
                          <Link
                            to={`/profile/${row.user_id}`}
                            state={{ from: '/attendance' }}
                            className="ad-emp-link"
                          >
                            {row.full_name}
                          </Link>
                          <div className="ad-sub-meta">
                            <span>{row.employee_id}</span>
                            <span className="ad-sep" aria-hidden="true">·</span>
                            <span className={row.has_biometric_pin ? 'ad-pin-ok' : 'ad-pin-miss'}>
                              {row.has_biometric_pin ? 'PIN Saved' : 'No PIN'}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{row.department || '--'}</div>
                          <div className="ad-sub-meta">
                            <span>{row.designation || '--'}</span>
                            <span className="ad-sep" aria-hidden="true">·</span>
                            <span>{row.work_location || 'Main Office'}</span>
                          </div>
                        </td>
                        <td>
                          <div
                            className="ad-time"
                            style={{ fontSize: '0.82rem' }}
                            title={`গ্রেস পিরিয়ড: ${row.grace_period_minutes ?? 10} মিনিট`}
                          >
                            {formatTiming(row.office_start_time || '09:30:00')} – {formatTiming(row.office_end_time || '19:30:00')}
                          </div>
                          {row.is_night_shift && (
                            <div className="ad-night-text">নাইট শিফট</div>
                          )}
                        </td>
                        <td>
                          <div className={`ad-time ${row.first_in ? 'is-in' : 'is-empty'}`}>
                            {formatTimeDhaka(row.first_in)}
                          </div>
                          {Number(row.late_minutes) > 0 && row.status !== 'Weekend Duty' && (
                            <div className="ad-late-text">-{row.late_minutes}মি. লেট</div>
                          )}
                        </td>
                        <td>{renderOutTime(row)}</td>
                        <td>
                          {row.work_minutes > 0 ? (
                            <div>
                              <span className="ad-time">{formatWorkDuration(row.work_minutes)}</span>
                              {(row.status === 'Weekend Duty' || row.status === 'Overtime') && (
                                <div className="ad-night-text">ওভারটাইম</div>
                              )}
                            </div>
                          ) : row.status === 'Weekend Duty' || row.status === 'Overtime' ? (
                            <span className="ad-sub-meta">অফিসে আছেন</span>
                          ) : row.first_in && selectedDate < todayStr ? (
                            <span className="ad-late-text">পাঞ্চ অসম্পূর্ণ</span>
                          ) : (
                            <span className="ad-time is-empty">--</span>
                          )}
                        </td>
                        <td>{renderStatusBlock(row)}</td>
                        <td className="is-right">
                          <div className="ad-row-actions">
                            {isPendingLate && (row.summary_id || row.id) && (
                              <button
                                type="button"
                                className="ad-btn is-compact is-success"
                                onClick={() => handleApproveLate(row)}
                                title="দেরিতে উপস্থিতি অনুমোদন করে Present করুন"
                              >
                                <i className="fas fa-check" aria-hidden="true" />
                                <span>Accept</span>
                              </button>
                            )}
                            {canEditAttendance && (
                              <button
                                type="button"
                                className="ad-btn is-compact"
                                onClick={() => handleOpenAdjustModal(row)}
                                title="হাজিরা সংশোধন / অ্যাডজাস্ট করুন"
                              >
                                <i className="fas fa-pen" aria-hidden="true" />
                                <span>এডিট</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="ad-mobile-list">
              {visibleRows.map((row) => {
                const isPendingLate = row.late_approval_status === 'Pending';
                return (
                  <article
                    key={row.user_id}
                    className={`ad-card ${isPendingLate ? 'is-pending-late' : ''}`}
                  >
                    <div className="ad-card-head">
                      <div style={{ minWidth: 0 }}>
                        <Link
                          to={`/profile/${row.user_id}`}
                          state={{ from: '/attendance' }}
                          className="ad-emp-link"
                        >
                          {row.full_name}
                        </Link>
                        <div className="ad-sub-meta">
                          <span>{row.employee_id}</span>
                          <span className="ad-sep" aria-hidden="true">·</span>
                          <span>{row.department || '--'}</span>
                          <span className="ad-sep" aria-hidden="true">·</span>
                          <span>{row.work_location || 'Main Office'}</span>
                        </div>
                      </div>
                      {renderStatusBlock(row)}
                    </div>

                    <div className="ad-card-grid">
                      <div className="ad-card-cell">
                        <span className="ad-card-cell-label">ইন-টাইম</span>
                        <span className={`ad-time ${row.first_in ? 'is-in' : 'is-empty'}`}>
                          {formatTimeDhaka(row.first_in)}
                        </span>
                        {Number(row.late_minutes) > 0 && row.status !== 'Weekend Duty' && (
                          <span className="ad-late-text">-{row.late_minutes}মি. লেট</span>
                        )}
                      </div>
                      <div className="ad-card-cell">
                        <span className="ad-card-cell-label">আউট-টাইম</span>
                        {renderOutTime(row)}
                      </div>
                      <div className="ad-card-cell">
                        <span className="ad-card-cell-label">কাজের সময়</span>
                        <span className={`ad-time ${row.work_minutes > 0 ? '' : 'is-empty'}`}>
                          {formatWorkDuration(row.work_minutes)}
                        </span>
                      </div>
                    </div>

                    <div className="ad-card-actions">
                      {isPendingLate && (row.summary_id || row.id) && (
                        <button
                          type="button"
                          className="ad-btn is-success"
                          onClick={() => handleApproveLate(row)}
                        >
                          <i className="fas fa-check" aria-hidden="true" />
                          <span>Accept (Present)</span>
                        </button>
                      )}
                      {canEditAttendance && (
                        <button
                          type="button"
                          className="ad-btn"
                          onClick={() => handleOpenAdjustModal(row)}
                        >
                          <i className="fas fa-pen" aria-hidden="true" />
                          <span>হাজিরা এডিট</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Manual Attendance Adjustment Modal */}
      {canEditAttendance && showAdjustModal && adjustTargetRow && (
        <div
          className="ad-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingAdjust) setShowAdjustModal(false);
          }}
        >
          <div className="ad-modal" role="dialog" aria-modal="true" aria-label="Manual attendance adjustment">
            <div className="ad-modal-head">
              <div>
                <h2 className="ad-modal-title">
                  <i className="fas fa-user-clock" style={{ color: 'var(--brand)' }} aria-hidden="true" />
                  <span>হাজিরা ম্যানুয়াল অ্যাডজাস্টমেন্ট</span>
                </h2>
                <p className="ad-modal-sub">
                  {adjustTargetRow.full_name} ({adjustTargetRow.employee_id}) · তারিখ: {selectedDate}
                </p>
              </div>
              <button
                type="button"
                className="ad-modal-close"
                aria-label="Close"
                onClick={() => setShowAdjustModal(false)}
                disabled={submittingAdjust}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmitAdjustment}>
              <div className="ad-modal-body">
                <div className="ad-seg-group" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adjustForm.mode === 'time'}
                    className={`ad-seg-btn ${adjustForm.mode === 'time' ? 'is-active' : ''}`}
                    onClick={() => setAdjustForm((prev) => ({ ...prev, mode: 'time' }))}
                  >
                    <i className="fas fa-clock" aria-hidden="true" />
                    <span>অফিসে উপস্থিত / পাঞ্চ সময়</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adjustForm.mode === 'special'}
                    className={`ad-seg-btn ${adjustForm.mode === 'special' ? 'is-active' : ''}`}
                    onClick={() =>
                      setAdjustForm((prev) => ({
                        ...prev,
                        mode: 'special',
                        specialStatus:
                          prev.specialStatus === 'Absent' ||
                          prev.specialStatus === 'Weekend' ||
                          prev.specialStatus === 'Weekend Duty'
                            ? prev.specialStatus
                            : 'Absent'
                      }))
                    }
                  >
                    <i className="fas fa-calendar-xmark" aria-hidden="true" />
                    <span>স্ট্যাটাস নির্ধারণ</span>
                  </button>
                </div>

                {adjustForm.mode === 'time' ? (
                  <>
                    <div className="ad-grid-2">
                      <div className="ad-field">
                        <label className="ad-label">ইন-টাইম (First In · Dhaka)</label>
                        <input
                          type="time"
                          className="ad-input"
                          value={adjustForm.firstInTime}
                          onChange={(e) => setAdjustForm((prev) => ({ ...prev, firstInTime: e.target.value }))}
                        />
                      </div>
                      <div className="ad-field">
                        <label className="ad-label">আউট-টাইম (Last Out · Dhaka)</label>
                        <input
                          type="time"
                          className="ad-input"
                          value={adjustForm.lastOutTime}
                          onChange={(e) => setAdjustForm((prev) => ({ ...prev, lastOutTime: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="ad-info-note">
                      <strong>স্বয়ংক্রিয় স্ট্যাটাস:</strong> শনি–বৃহঃ ইন-টাইম ও শিফট অনুযায়ী{' '}
                      <strong>Present</strong> / <strong>Late</strong> এবং শুক্রবারে রস্টার অনুযায়ী{' '}
                      <strong>Weekend Duty</strong> নির্ধারণ হবে।
                    </div>
                  </>
                ) : (
                  <div className="ad-field">
                    <label className="ad-label">অবস্থা / স্ট্যাটাস</label>
                    <select
                      className="ad-input"
                      value={adjustForm.specialStatus}
                      onChange={(e) => setAdjustForm((prev) => ({ ...prev, specialStatus: e.target.value }))}
                      required
                    >
                      <option value="Absent">Absent (অনুপস্থিত)</option>
                      <option value="Weekend">Weekly Off (সাপ্তাহিক ছুটি)</option>
                      <option value="Weekend Duty">Weekend Duty (শুক্রবারের ডিউটি)</option>
                    </select>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      এই মোডে পাঞ্চ টাইম খালি গণ্য করা হবে। অনুমোদিত ছুটির জন্য Leave মডিউল ব্যবহার করুন।
                    </span>
                  </div>
                )}

                <div className="ad-field">
                  <label className="ad-label">সংশোধনের কারণ ও রিমার্কস (ঐচ্ছিক)</label>
                  <textarea
                    className="ad-textarea"
                    rows="3"
                    placeholder="উদাঃ ফিল্ড ভিজিটে ছিলেন / বায়োমেট্রিক মিসিং / অনুমোদিত বিলম্ব..."
                    value={adjustForm.notes}
                    onChange={(e) => setAdjustForm((prev) => ({ ...prev, notes: e.target.value }))}
                  />
                </div>
              </div>

              <div className="ad-modal-foot">
                <button
                  type="button"
                  className="ad-btn"
                  onClick={() => setShowAdjustModal(false)}
                  disabled={submittingAdjust}
                >
                  বাতিল
                </button>
                <button type="submit" className="ad-btn is-primary" disabled={submittingAdjust}>
                  <i className={`fas ${submittingAdjust ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                  <span>{submittingAdjust ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AttendanceDashboard;
