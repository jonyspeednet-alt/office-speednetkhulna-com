import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  getWeekendDutyRoster,
  saveWeekendDutyRoster,
  copyWeekendDutyRoster,
} from '../services/attendanceService';
import { BRANCHES, normalizeOfficeName } from '../constants/branches';
import { canManageRoster, currentUserFromStorage } from '../utils/pageAccess';
import '../styles/WeekendDutyRoster.css';

const resolveUploadUrl = (pic) => {
  if (!pic || pic === 'default.png') return null;
  if (/^https?:\/\//i.test(pic)) return pic;
  if (String(pic).startsWith('/api/')) return pic;
  const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  const path = String(pic).startsWith('/') ? pic : `/uploads/${pic}`;
  return `${base}${path}`;
};

const getDhakaMonth = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);

const formatMonthTitle = (ym) => {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat('bn-BD', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  }).format(d);
};

const formatFridayShort = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('bn-BD', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

const formatFridayFull = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('bn-BD', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

const subtractDaysIso = (iso, days) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d - days, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
};

const formatClockDhaka = (ts) => {
  if (!ts) return '--:--';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return '--:--';
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

const formatDuration = (minutes) => {
  const m = Number(minutes || 0);
  if (m <= 0) return '';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}ঘ ${rem}মি`;
};

const normalizeHHMM = (timeStr) => {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return '';
  return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
};

const getStatusDisplay = (status, isRostered) => {
  switch (status) {
    case 'Weekend Duty':
    case 'Overtime':
      return { label: 'উইকেন্ড ডিউটি সম্পন্ন', cls: 'is-duty', icon: 'fa-bolt' };
    case 'Present':
    case 'Late':
      return { label: status === 'Late' ? 'উপস্থিত (লেট)' : 'উপস্থিত', cls: 'is-present', icon: 'fa-circle-check' };
    case 'Absent':
      return {
        label: isRostered ? 'ডিউটিতে অনুপস্থিত' : 'অনুপস্থিত',
        cls: 'is-absent',
        icon: 'fa-circle-xmark',
      };
    case 'Leave':
    case 'Half-Day':
      return { label: 'অনুমোদিত ছুটি', cls: 'is-leave', icon: 'fa-calendar-check' };
    case 'Scheduled':
      return { label: 'নির্ধারিত ডিউটি', cls: 'is-scheduled', icon: 'fa-calendar-day' };
    case 'Weekend':
    default:
      return { label: 'সাপ্তাহিক ছুটি', cls: 'is-weekend', icon: 'fa-mug-hot' };
  }
};

const buildDraftFromEmployees = (employees) => {
  const map = {};
  for (const emp of employees || []) {
    if (emp.is_rostered) {
      map[emp.user_id] = {
        shiftStart: normalizeHHMM(emp.roster_shift_start),
        shiftEnd: normalizeHHMM(emp.roster_shift_end),
        notes: emp.roster_notes || '',
      };
    }
  }
  return map;
};

const serializeDraft = (draftMap) => {
  const keys = Object.keys(draftMap)
    .map(Number)
    .sort((a, b) => a - b);
  return JSON.stringify(
    keys.map((id) => ({
      id,
      s: draftMap[id]?.shiftStart || '',
      e: draftMap[id]?.shiftEnd || '',
      n: (draftMap[id]?.notes || '').trim(),
    }))
  );
};

const WeekendDutyRoster = ({ embedded = false }) => {
  const currentUser = useMemo(() => currentUserFromStorage(), []);
  const canEditRoster = useMemo(() => canManageRoster(currentUser), [currentUser]);
  const queryClient = useQueryClient();
  const currentMonth = useMemo(() => getDhakaMonth(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [viewFilter, setViewFilter] = useState('all'); // all | assigned | worked | missed | off

  // Local draft of assigned employees for the active Friday: { [userId]: { shiftStart, shiftEnd, notes } }
  const [draftRoster, setDraftRoster] = useState({});
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['weekendDutyRoster', selectedMonth, selectedDate],
    queryFn: () =>
      getWeekendDutyRoster({
        month: selectedMonth,
        ...(selectedDate ? { date: selectedDate } : {}),
      }),
    keepPreviousData: true,
  });

  const activeDate = data?.selectedDate || selectedDate;
  const fridays = useMemo(() => data?.fridays || [], [data?.fridays]);
  const employees = useMemo(() => data?.employees || [], [data?.employees]);
  const departments = useMemo(() => data?.departments || [], [data?.departments]);
  const today = data?.today || '';

  // Sync draft when server data loads for activeDate
  const serverDraft = useMemo(() => buildDraftFromEmployees(employees), [employees]);
  const serverSerialized = useMemo(() => serializeDraft(serverDraft), [serverDraft]);

  useEffect(() => {
    if (data?.selectedDate) {
      setDraftRoster(buildDraftFromEmployees(data.employees || []));
    }
  }, [data?.selectedDate, data?.employees]);

  const isDirty = useMemo(
    () => serializeDraft(draftRoster) !== serverSerialized,
    [draftRoster, serverSerialized]
  );

  const draftAssignedCount = useMemo(() => Object.keys(draftRoster).length, [draftRoster]);

  const shiftMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + delta, 15, 12, 0, 0));
    const ym = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(ym);
    setSelectedDate('');
    setViewFilter('all');
  };

  const handleSelectFriday = async (dateStr) => {
    if (dateStr === activeDate) return;
    if (isDirty) {
      const res = await Swal.fire({
        title: 'অসংরক্ষিত পরিবর্তন রয়েছে',
        text: 'সেভ না করেই অন্য শুক্রবারে যেতে চান?',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'হ্যাঁ, পরিবর্তন বাদ দিন',
        cancelButtonText: 'ফিরে যান',
      });
      if (!res.isConfirmed) return;
    }
    setSelectedDate(dateStr);
    setViewFilter('all');
  };

  const toggleEmployee = useCallback((emp) => {
    if (!canEditRoster) return;
    setDraftRoster((prev) => {
      const next = { ...prev };
      if (next[emp.user_id]) {
        delete next[emp.user_id];
      } else {
        next[emp.user_id] = {
          shiftStart: normalizeHHMM(emp.roster_shift_start) || '',
          shiftEnd: normalizeHHMM(emp.roster_shift_end) || '',
          notes: emp.roster_notes || '',
        };
      }
      return next;
    });
  }, [canEditRoster]);

  const updateEmployeeField = useCallback((userId, field, value) => {
    if (!canEditRoster) return;
    setDraftRoster((prev) => {
      if (!prev[userId]) return prev;
      return {
        ...prev,
        [userId]: {
          ...prev[userId],
          [field]: value,
        },
      };
    });
  }, [canEditRoster]);

  const filteredEmployees = useMemo(() => {
    const term = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (department && String(emp.department || '').trim() !== department) return false;
      if (
        workLocation &&
        normalizeOfficeName(emp.work_location).toLowerCase() !== workLocation.toLowerCase()
      ) {
        return false;
      }
      if (term) {
        const nameMatch = String(emp.full_name || '').toLowerCase().includes(term);
        const idMatch = String(emp.employee_id || '').toLowerCase().includes(term);
        const desigMatch = String(emp.designation || '').toLowerCase().includes(term);
        if (!nameMatch && !idMatch && !desigMatch) return false;
      }

      const isDraftAssigned = Boolean(draftRoster[emp.user_id]);
      if (viewFilter === 'assigned') return isDraftAssigned;
      if (viewFilter === 'off') return !isDraftAssigned;
      if (viewFilter === 'worked') {
        return ['Weekend Duty', 'Overtime', 'Present', 'Late'].includes(emp.effective_status);
      }
      if (viewFilter === 'missed') {
        return isDraftAssigned && activeDate <= today && emp.effective_status === 'Absent';
      }
      return true;
    });
  }, [employees, department, workLocation, search, viewFilter, draftRoster, activeDate, today]);

  const handleAssignFiltered = () => {
    if (!canEditRoster || filteredEmployees.length === 0) return;
    setDraftRoster((prev) => {
      const next = { ...prev };
      for (const emp of filteredEmployees) {
        if (!next[emp.user_id]) {
          next[emp.user_id] = {
            shiftStart: normalizeHHMM(emp.roster_shift_start) || '',
            shiftEnd: normalizeHHMM(emp.roster_shift_end) || '',
            notes: emp.roster_notes || '',
          };
        }
      }
      return next;
    });
  };

  const handleRemoveFiltered = () => {
    if (!canEditRoster || filteredEmployees.length === 0) return;
    setDraftRoster((prev) => {
      const next = { ...prev };
      for (const emp of filteredEmployees) {
        delete next[emp.user_id];
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!canEditRoster || !activeDate || saving) return;
    setSaving(true);
    try {
      const entries = Object.entries(draftRoster).map(([userId, meta]) => ({
        userId: Number(userId),
        shiftStart: meta.shiftStart || null,
        shiftEnd: meta.shiftEnd || null,
        notes: meta.notes ? meta.notes.trim() : null,
      }));
      const res = await saveWeekendDutyRoster({ dutyDate: activeDate, entries });
      await queryClient.invalidateQueries({ queryKey: ['weekendDutyRoster'] });
      await queryClient.invalidateQueries({ queryKey: ['dailyAttendance'] });
      await queryClient.invalidateQueries({ queryKey: ['monthlyAttendance'] });
      Swal.fire({
        icon: 'success',
        title: 'সংরক্ষিত হয়েছে',
        text: res?.message || 'শুক্রবারের ডিউটি রস্টার আপডেট হয়েছে।',
        timer: 1800,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire(
        'ত্রুটি',
        err?.response?.data?.message || 'শুক্রবারের ডিউটি রস্টার সেভ করতে সমস্যা হয়েছে।',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPreviousFriday = async () => {
    if (!canEditRoster || !activeDate || copying) return;
    const prevFriday = subtractDaysIso(activeDate, 7);
    const confirm = await Swal.fire({
      title: 'আগের শুক্রবার থেকে রস্টার কপি করবেন?',
      text: `${formatFridayShort(prevFriday)} (${prevFriday}) তারিখের ডিউটি তালিকা ${formatFridayShort(activeDate)} তারিখে কপি হবে।`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'হ্যাঁ, কপি করুন',
      cancelButtonText: 'বাতিল',
    });
    if (!confirm.isConfirmed) return;

    setCopying(true);
    try {
      const res = await copyWeekendDutyRoster(prevFriday, activeDate);
      await queryClient.invalidateQueries({ queryKey: ['weekendDutyRoster'] });
      await queryClient.invalidateQueries({ queryKey: ['dailyAttendance'] });
      await queryClient.invalidateQueries({ queryKey: ['monthlyAttendance'] });
      Swal.fire({
        icon: 'success',
        title: 'কপি সম্পন্ন',
        text: res?.message || 'আগের শুক্রবারের রস্টার কপি হয়েছে।',
        timer: 1800,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire(
        'পাওয়া যায়নি',
        err?.response?.data?.message || 'আগের শুক্রবারে কোনো ডিউটি রস্টার ছিল না।',
        'info'
      );
    } finally {
      setCopying(false);
    }
  };

  const kpiCounts = useMemo(() => {
    const total = employees.length;
    const assigned = draftAssignedCount;
    const worked = employees.filter(
      (e) => draftRoster[e.user_id] && ['Weekend Duty', 'Overtime', 'Present', 'Late'].includes(e.effective_status)
    ).length;
    const missed =
      activeDate && activeDate <= today
        ? employees.filter((e) => draftRoster[e.user_id] && e.effective_status === 'Absent').length
        : 0;
    return {
      total,
      assigned,
      worked,
      missed,
      regularOff: Math.max(0, total - assigned),
    };
  }, [employees, draftRoster, draftAssignedCount, activeDate, today]);

  return (
    <div className={`wdr-page ${embedded ? 'is-embedded' : ''}`}>
      {!embedded && (
        <header className="wdr-standalone-header">
          <div>
            <h1 className="wdr-title">শুক্রবারের ডিউটি রস্টার</h1>
            <p className="wdr-subtitle">
              সবার সাপ্তাহিক ছুটি শুক্রবার — এখান থেকে প্রতিটি শুক্রবারে কার কার ডিউটি থাকবে তা নির্ধারণ করুন
            </p>
          </div>
        </header>
      )}

      {/* Month & Fridays selector */}
      <section className="wdr-panel" aria-label="শুক্রবার নির্বাচন">
        <div className="wdr-top-row">
          <div className="wdr-policy-copy">
            <h2 className="wdr-panel-title">মাসিক শুক্রবারের তালিকা</h2>
            <p className="wdr-policy-note">
              সাপ্তাহিক ছুটি সবার জন্য শুক্রবার। এখানে যুক্ত কর্মীরা শুক্রবারে ডিউটি করলে তা <strong>Weekend Duty</strong> হিসেবে গণ্য হবে — এতে বেতনের সাথে <strong>মোট ২ দিনের অতিরিক্ত বেতন</strong> (ওই দিন + আরও ১ দিন) অটো যোগ হবে এবং অন্য যেকোনো দিনে <strong>১ দিন paid Weekend Leave</strong> নেওয়ার সুযোগ তৈরি হবে।
            </p>
          </div>

          <div className="wdr-month-nav">
            <button
              type="button"
              className="wdr-icon-btn"
              onClick={() => shiftMonth(-1)}
              aria-label="আগের মাস"
              title="আগের মাস"
            >
              <i className="fas fa-chevron-left" aria-hidden="true" />
            </button>
            <span className="wdr-month-label">{formatMonthTitle(selectedMonth)}</span>
            <button
              type="button"
              className="wdr-icon-btn"
              onClick={() => shiftMonth(1)}
              aria-label="পরের মাস"
              title="পরের মাস"
            >
              <i className="fas fa-chevron-right" aria-hidden="true" />
            </button>
            {selectedMonth !== currentMonth && (
              <button
                type="button"
                className="wdr-btn"
                onClick={() => {
                  setSelectedMonth(currentMonth);
                  setSelectedDate('');
                }}
              >
                চলতি মাস
              </button>
            )}
          </div>
        </div>

        <div className="wdr-fridays-grid" role="tablist" aria-label="শুক্রবার বাছাই">
          {fridays.map((fri) => {
            const isActive = fri.date === activeDate;
            const timeTag = fri.isToday ? 'আজ' : fri.isFuture ? 'আসন্ন' : 'সম্পন্ন';
            return (
              <button
                key={fri.date}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`wdr-friday-btn ${isActive ? 'is-active' : ''}`}
                onClick={() => handleSelectFriday(fri.date)}
              >
                <div className="wdr-friday-head">
                  <span className="wdr-friday-date">{formatFridayShort(fri.date)}</span>
                  <span className="wdr-friday-tag">{timeTag}</span>
                </div>
                <div className="wdr-friday-meta">
                  <span className="wdr-friday-count">{fri.assignedCount} জন ডিউটি</span>
                  {!fri.isFuture && fri.assignedCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{fri.workedCount} উপস্থিত</span>
                      {fri.missedCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="wdr-friday-missed">{fri.missedCount} অনুপস্থিত</span>
                        </>
                      )}
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="wdr-error-banner" role="alert">
          <span>
            <i className="fas fa-triangle-exclamation me-2" aria-hidden="true" />
            {error?.response?.data?.message || 'শুক্রবারের ডিউটি রস্টার লোড করতে সমস্যা হয়েছে।'}
          </span>
          <button type="button" className="wdr-btn" onClick={() => refetch()}>
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {/* 4-cell KPI strip */}
      <section className="wdr-kpi-strip" aria-label="নির্বাচিত শুক্রবারের সারসংক্ষেপ">
        <button
          type="button"
          className={`wdr-kpi-btn ${viewFilter === 'assigned' ? 'is-active' : ''}`}
          onClick={() => setViewFilter((prev) => (prev === 'assigned' ? 'all' : 'assigned'))}
        >
          <span className="wdr-kpi-label">নির্ধারিত ডিউটি</span>
          <span className="wdr-kpi-value is-duty">{kpiCounts.assigned}</span>
          <span className="wdr-kpi-sub">মোট {kpiCounts.total} জন কর্মীর মধ্যে</span>
        </button>

        <button
          type="button"
          className={`wdr-kpi-btn ${viewFilter === 'worked' ? 'is-active' : ''}`}
          onClick={() => setViewFilter((prev) => (prev === 'worked' ? 'all' : 'worked'))}
        >
          <span className="wdr-kpi-label">উপস্থিত (WD)</span>
          <span className="wdr-kpi-value is-present">{kpiCounts.worked}</span>
          <span className="wdr-kpi-sub">শুক্রবার পাঞ্চ সম্পন্ন</span>
        </button>

        <button
          type="button"
          className={`wdr-kpi-btn ${viewFilter === 'missed' ? 'is-active' : ''}`}
          onClick={() => setViewFilter((prev) => (prev === 'missed' ? 'all' : 'missed'))}
        >
          <span className="wdr-kpi-label">ডিউটিতে অনুপস্থিত</span>
          <span className="wdr-kpi-value is-absent">{kpiCounts.missed}</span>
          <span className="wdr-kpi-sub">
            {activeDate && activeDate > today ? 'আসন্ন তারিখ' : 'নির্ধারিত হয়েও অনুপস্থিত'}
          </span>
        </button>

        <button
          type="button"
          className={`wdr-kpi-btn ${viewFilter === 'off' ? 'is-active' : ''}`}
          onClick={() => setViewFilter((prev) => (prev === 'off' ? 'all' : 'off'))}
        >
          <span className="wdr-kpi-label">সাপ্তাহিক ছুটি</span>
          <span className="wdr-kpi-value">{kpiCounts.regularOff}</span>
          <span className="wdr-kpi-sub">সাধারণ শুক্রবার ছুটি</span>
        </button>
      </section>

      {/* Unsaved changes bar */}
      {canEditRoster && isDirty && (
        <div className="wdr-dirty-bar" role="status">
          <div className="wdr-dirty-text">
            <i className="fas fa-circle-info" aria-hidden="true" />
            <span>
              {formatFridayFull(activeDate)} — বর্তমানে <strong>{draftAssignedCount} জন</strong> কর্মী সিলেক্টেড (সেভ করা বাকি)
            </span>
          </div>
          <div className="wdr-dirty-actions">
            <button
              type="button"
              className="wdr-btn"
              onClick={() => setDraftRoster(serverDraft)}
              disabled={saving}
            >
              বাতিল করুন
            </button>
            <button
              type="button"
              className="wdr-btn is-primary"
              onClick={handleSave}
              disabled={saving}
            >
              <i className={`fas ${saving ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}`} aria-hidden="true" />
              <span>{saving ? 'সেভ হচ্ছে...' : 'ডিউটি রস্টার সেভ করুন'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Filter & Actions toolbar */}
      <section className="wdr-toolbar" aria-label="ফিল্টার ও রস্টার অ্যাকশন">
        <div className="wdr-filters">
          <div className="wdr-search-wrap">
            <i className="fas fa-magnifying-glass wdr-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="wdr-input"
              placeholder="নাম, আইডি বা পদবি খুঁজুন..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="wdr-search-clear"
                onClick={() => setSearch('')}
                aria-label="খোঁজ মুছুন"
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            className="wdr-select"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            aria-label="ডিপার্টমেন্ট ফিল্টার"
          >
            <option value="">সব ডিপার্টমেন্ট</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            className="wdr-select"
            value={workLocation}
            onChange={(e) => setWorkLocation(e.target.value)}
            aria-label="ব্রাঞ্চ ফিল্টার"
          >
            <option value="">সব ব্রাঞ্চ</option>
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>

          {viewFilter !== 'all' && (
            <button type="button" className="wdr-btn" onClick={() => setViewFilter('all')}>
              <i className="fas fa-filter-circle-xmark" aria-hidden="true" />
              <span>সব দেখুন</span>
            </button>
          )}
        </div>

        {canEditRoster && (
          <div className="wdr-actions">
            <button
              type="button"
              className="wdr-btn"
              onClick={handleCopyPreviousFriday}
              disabled={!activeDate || copying || saving}
              title="আগের শুক্রবারের রস্টার এই শুক্রবারে কপি করুন"
            >
              <i className={`fas ${copying ? 'fa-spinner fa-spin' : 'fa-copy'}`} aria-hidden="true" />
              <span>আগের শুক্রবার কপি</span>
            </button>

            <button
              type="button"
              className="wdr-btn is-primary"
              onClick={handleSave}
              disabled={!isDirty || saving}
            >
              <i className={`fas ${saving ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
              <span>{saving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Roster Table / Mobile Cards */}
      <section className="wdr-table-card">
        <div className="wdr-table-headbar">
          <div className="wdr-table-meta">
            <strong>{activeDate ? formatFridayFull(activeDate) : 'শুক্রবার'}</strong>
            {' · '}
            দেখানো হচ্ছে <strong>{filteredEmployees.length}</strong> / {employees.length} জন
            {' · '}
            নির্ধারিত <strong>{draftAssignedCount}</strong> জন
          </div>

          {canEditRoster && (
            <div className="wdr-bulk-inline">
              <button
                type="button"
                className="wdr-link-btn"
                onClick={handleAssignFiltered}
                disabled={filteredEmployees.length === 0}
              >
                <i className="fas fa-check-double" aria-hidden="true" />
                <span>ফিল্টার্ড সবাইকে যুক্ত</span>
              </button>
              <button
                type="button"
                className="wdr-link-btn"
                onClick={handleRemoveFiltered}
                disabled={filteredEmployees.length === 0}
              >
                <i className="fas fa-minus" aria-hidden="true" />
                <span>ফিল্টার্ড বাদ দিন</span>
              </button>
            </div>
          )}
        </div>

        {isLoading && employees.length === 0 ? (
          <div className="wdr-empty">
            <i className="fas fa-spinner fa-spin" aria-hidden="true" />
            <h3>রস্টার লোড হচ্ছে...</h3>
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="wdr-empty">
            <i className="fas fa-users-slash" aria-hidden="true" />
            <h3>কোনো কর্মী পাওয়া যায়নি</h3>
            <p>ফিল্টার বা সার্চ পরিবর্তন করে আবার দেখুন।</p>
          </div>
        ) : (
          <>
            <div className="wdr-table-wrap">
              <table className="wdr-table">
                <thead>
                  <tr>
                    <th style={{ width: 150 }}>শুক্রবার ডিউটি</th>
                    <th>কর্মী</th>
                    <th>ডিউটি নোট ও শিফট (ঐচ্ছিক)</th>
                    <th style={{ width: 215 }}>শুক্রবারের হাজিরা</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEmployees.map((emp) => {
                    const draftItem = draftRoster[emp.user_id];
                    const isAssigned = Boolean(draftItem);
                    const statusInfo = getStatusDisplay(
                      isAssigned && !emp.summary_status && !emp.leave_type
                        ? activeDate > today
                          ? 'Scheduled'
                          : 'Absent'
                        : !isAssigned && !emp.summary_status && !emp.leave_type
                        ? 'Weekend'
                        : emp.effective_status,
                      isAssigned
                    );
                    const initials = String(emp.full_name || '?')
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase();

                    return (
                      <tr key={emp.user_id} className={isAssigned ? 'is-rostered' : ''}>
                        <td>
                          <button
                            type="button"
                            className={`wdr-toggle-btn ${isAssigned ? 'is-on' : ''}`}
                            onClick={() => toggleEmployee(emp)}
                            aria-pressed={isAssigned}
                            disabled={!canEditRoster}
                          >
                            <i
                              className={`fas ${isAssigned ? 'fa-square-check' : 'fa-square'}`}
                              aria-hidden="true"
                            />
                            <span>{isAssigned ? 'ডিউটি নির্ধারিত' : 'ছুটি (Off)'}</span>
                          </button>
                        </td>

                        <td>
                          <div className="wdr-emp-cell">
                            {(() => {
                              const avatarUrl = resolveUploadUrl(emp.profile_pic);
                              return avatarUrl ? (
                                <>
                                  <img
                                    src={avatarUrl}
                                    alt={emp.full_name}
                                    className="wdr-avatar"
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      e.currentTarget.style.display = 'none';
                                      if (e.currentTarget.nextSibling) {
                                        e.currentTarget.nextSibling.style.display = 'inline-flex';
                                      }
                                    }}
                                  />
                                  <span
                                    className="wdr-avatar-fallback"
                                    aria-hidden="true"
                                    style={{ display: 'none' }}
                                  >
                                    {initials}
                                  </span>
                                </>
                              ) : (
                                <span className="wdr-avatar-fallback" aria-hidden="true">
                                  {initials}
                                </span>
                              );
                            })()}
                            <div className="wdr-emp-info">
                              <Link
                                to={`/profile/${emp.user_id}`}
                                state={{ from: '/attendance/weekend-duty' }}
                                className="wdr-emp-name"
                              >
                                {emp.full_name}
                              </Link>
                              <span className="wdr-emp-meta">
                                {emp.employee_id || '—'}
                                {emp.department ? ` · ${emp.department}` : ''}
                                {emp.designation ? ` · ${emp.designation}` : ''}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td>
                          {isAssigned ? (
                            <div className="wdr-duty-controls">
                              <div className="wdr-time-pair">
                                <label className="wdr-time-field">
                                  <span className="wdr-time-caption">শুরু</span>
                                  <input
                                    type="time"
                                    className="wdr-time-input"
                                    value={draftItem.shiftStart}
                                    onChange={(e) =>
                                      updateEmployeeField(emp.user_id, 'shiftStart', e.target.value)
                                    }
                                    title="কাস্টম শুরুর সময় (খালি রাখলে নিয়মিত শিফট)"
                                    aria-label={`${emp.full_name} এর শুরুর সময়`}
                                    disabled={!canEditRoster}
                                  />
                                </label>
                                <span className="wdr-time-sep" aria-hidden="true">–</span>
                                <label className="wdr-time-field">
                                  <span className="wdr-time-caption">শেষ</span>
                                  <input
                                    type="time"
                                    className="wdr-time-input"
                                    value={draftItem.shiftEnd}
                                    onChange={(e) =>
                                      updateEmployeeField(emp.user_id, 'shiftEnd', e.target.value)
                                    }
                                    title="কাস্টম শেষ সময় (খালি রাখলে নিয়মিত শিফট)"
                                    aria-label={`${emp.full_name} এর শেষ সময়`}
                                    disabled={!canEditRoster}
                                  />
                                </label>
                              </div>
                              <input
                                type="text"
                                className="wdr-note-input"
                                placeholder="ডিউটি নোট (যেমন: NOC / সাপোর্ট ব্যাকআপ)"
                                maxLength={300}
                                value={draftItem.notes}
                                onChange={(e) =>
                                  updateEmployeeField(emp.user_id, 'notes', e.target.value)
                                }
                                aria-label={`${emp.full_name} এর ডিউটি নোট`}
                                disabled={!canEditRoster}
                              />
                            </div>
                          ) : (
                            <span className="wdr-off-text">সাপ্তাহিক ছুটি (শুক্রবার)</span>
                          )}
                        </td>

                        <td>
                          <div className="wdr-status-block">
                            <span className={`wdr-status-label ${statusInfo.cls}`}>
                              <i className={`fas ${statusInfo.icon}`} aria-hidden="true" />
                              <span>{statusInfo.label}</span>
                            </span>
                            {(emp.first_in || emp.last_out) ? (
                              <span className="wdr-time-meta">
                                {formatClockDhaka(emp.first_in)} – {formatClockDhaka(emp.last_out)}
                                {Number(emp.work_minutes) > 0 ? ` · ${formatDuration(emp.work_minutes)}` : ''}
                              </span>
                            ) : emp.leave_type ? (
                              <span className="wdr-time-meta">{emp.leave_type}</span>
                            ) : (
                              <span className="wdr-time-meta">
                                {activeDate > today ? 'আসন্ন শুক্রবার' : 'পাঞ্চ পাওয়া যায়নি'}
                              </span>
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
            <div className="wdr-mobile-list">
              {filteredEmployees.map((emp) => {
                const draftItem = draftRoster[emp.user_id];
                const isAssigned = Boolean(draftItem);
                const statusInfo = getStatusDisplay(
                  isAssigned && !emp.summary_status && !emp.leave_type
                    ? activeDate > today
                      ? 'Scheduled'
                      : 'Absent'
                    : !isAssigned && !emp.summary_status && !emp.leave_type
                    ? 'Weekend'
                    : emp.effective_status,
                  isAssigned
                );

                return (
                  <article
                    key={emp.user_id}
                    className={`wdr-mobile-card ${isAssigned ? 'is-rostered' : ''}`}
                  >
                    <div className="wdr-mobile-top">
                      <div className="wdr-emp-info">
                        <Link
                          to={`/profile/${emp.user_id}`}
                          state={{ from: '/attendance/weekend-duty' }}
                          className="wdr-emp-name"
                        >
                          {emp.full_name}
                        </Link>
                        <span className="wdr-emp-meta">
                          {emp.employee_id || '—'}
                          {emp.department ? ` · ${emp.department}` : ''}
                        </span>
                      </div>

                      <button
                        type="button"
                        className={`wdr-toggle-btn ${isAssigned ? 'is-on' : ''}`}
                        onClick={() => toggleEmployee(emp)}
                        aria-pressed={isAssigned}
                        disabled={!canEditRoster}
                      >
                        <i
                          className={`fas ${isAssigned ? 'fa-square-check' : 'fa-square'}`}
                          aria-hidden="true"
                        />
                        <span>{isAssigned ? 'ডিউটি' : 'ছুটি'}</span>
                      </button>
                    </div>

                    <div className="wdr-status-block">
                      <span className={`wdr-status-label ${statusInfo.cls}`}>
                        <i className={`fas ${statusInfo.icon}`} aria-hidden="true" />
                        <span>{statusInfo.label}</span>
                      </span>
                      {(emp.first_in || emp.last_out) && (
                        <span className="wdr-time-meta">
                          {formatClockDhaka(emp.first_in)} – {formatClockDhaka(emp.last_out)}
                          {Number(emp.work_minutes) > 0 ? ` · ${formatDuration(emp.work_minutes)}` : ''}
                        </span>
                      )}
                    </div>

                    {isAssigned && (
                      <div className="wdr-duty-controls">
                        <div className="wdr-time-pair is-mobile">
                          <label className="wdr-time-field">
                            <span className="wdr-time-caption">শুরু</span>
                            <input
                              type="time"
                              className="wdr-time-input"
                              value={draftItem.shiftStart}
                              onChange={(e) =>
                                updateEmployeeField(emp.user_id, 'shiftStart', e.target.value)
                              }
                              aria-label={`${emp.full_name} এর শুরুর সময়`}
                              disabled={!canEditRoster}
                            />
                          </label>
                          <label className="wdr-time-field">
                            <span className="wdr-time-caption">শেষ</span>
                            <input
                              type="time"
                              className="wdr-time-input"
                              value={draftItem.shiftEnd}
                              onChange={(e) =>
                                updateEmployeeField(emp.user_id, 'shiftEnd', e.target.value)
                              }
                              aria-label={`${emp.full_name} এর শেষ সময়`}
                              disabled={!canEditRoster}
                            />
                          </label>
                        </div>
                        <input
                          type="text"
                          className="wdr-note-input"
                          placeholder="ডিউটি নোট (ঐচ্ছিক)"
                          maxLength={300}
                          value={draftItem.notes}
                          onChange={(e) =>
                            updateEmployeeField(emp.user_id, 'notes', e.target.value)
                          }
                          aria-label={`${emp.full_name} এর ডিউটি নোট`}
                          disabled={!canEditRoster}
                        />
                      </div>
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

export default WeekendDutyRoster;
