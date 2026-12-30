import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import { exportMonthlyAttendanceExcel } from '../utils/monthlyAttendanceExportExcel';
import {
  getMonthlyAttendanceMatrix,
  adjustAttendance,
  approveLateArrival
} from '../services/attendanceService';
import { BRANCHES } from '../constants/branches';
import { canManageAttendance, currentUserFromStorage } from '../utils/pageAccess';
import '../styles/MonthlyAttendanceSheet.css';

const DHAKA_TZ = 'Asia/Dhaka';

const getDhakaTodayStr = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(new Date());

const getDhakaMonth = () => getDhakaTodayStr().slice(0, 7);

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

const formatLateCompact = (minutes) => {
  const mins = Math.round(Number(minutes || 0));
  if (!Number.isFinite(mins) || mins <= 0) return '';
  if (mins < 60) return `-${mins}m`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `-${h}h` : `-${h}h${rem}`;
};

const getHalfDaySplit = (status, record, isFuture) => {
  if (status !== 'Half-Day') return null;
  const period = String(record?.leave_half_day_period || '').trim().toLowerCase();
  if (period !== 'morning' && period !== 'evening') return null;

  const isNoPunch = Boolean(record?.half_day_no_punch);
  const hasPunch = Boolean(record?.first_in);
  const other = isNoPunch
    ? { code: 'A', cls: 'st-absent', text: 'অনুপস্থিত (পাঞ্চ নেই)' }
    : hasPunch
      ? { code: 'P', cls: 'st-present', text: 'উপস্থিত' }
      : isFuture || !isNoPunch
        ? { code: '·', cls: 'st-future', text: 'অপেক্ষমাণ' }
        : { code: 'A', cls: 'st-absent', text: 'অনুপস্থিত (পাঞ্চ নেই)' };

  const leaveHalf = { code: 'HD', cls: 'st-halfday', text: 'হাফ-ডে ছুটি' };
  const top = period === 'morning' ? leaveHalf : other;
  const bottom = period === 'morning' ? other : leaveHalf;
  return { top, bottom, period, isNoPunch };
};

const isUserOffDay = (weeklyOffValue, dayNameEnglish) => {
  if (!dayNameEnglish) return false;
  const target = dayNameEnglish.trim().toLowerCase();
  const raw = String(weeklyOffValue || '').trim() || 'Friday';
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean)
    .includes(target);
};

const SHORT_BN_WEEKDAYS = {
  0: 'রবি',
  1: 'সোম',
  2: 'মঙ্গ',
  3: 'বুধ',
  4: 'বৃহ',
  5: 'শুক্র',
  6: 'শনি'
};

const STATUS_META = {
  Present: { label: 'P', title: 'উপস্থিত (Present)', cls: 'st-present' },
  Late: { label: 'L', title: 'লেইট (Late)', cls: 'st-late' },
  'Half-Day': { label: 'HD', title: 'হাফ-ডে (Half-Day)', cls: 'st-halfday' },
  Absent: { label: 'A', title: 'অনুপস্থিত (Absent)', cls: 'st-absent' },
  Leave: { label: 'LV', title: 'অন্যান্য/ম্যানুয়াল ছুটি', cls: 'st-leave' },
  Weekend: { label: 'W', title: 'সাপ্তাহিক ছুটি', cls: 'st-weekend' },
  'Weekend Duty': { label: 'WD', title: 'উইকেন্ড ডিউটি', cls: 'st-duty' },
  Overtime: { label: 'OT', title: 'ওভারটাইম', cls: 'st-duty' },
  Future: { label: '-', title: 'আসন্ন দিন', cls: 'st-future' }
};

const LEAVE_TYPE_LEGEND = [
  { key: 'leave_holiday', label: 'HL', title: 'হোলিডে (Holiday)', cls: 'st-leave-holiday' },
  { key: 'leave_festival', label: 'FL', title: 'ফেস্টিভ্যাল (Festival)', cls: 'st-leave-festival' },
  { key: 'leave_unpaid', label: 'UL', title: 'আনপেইড (Unpaid)', cls: 'st-leave-unpaid' }
];

const getLeaveTypeMeta = (record) => {
  const rawName = String(record?.leave_type || '').trim();
  const lower = rawName.toLowerCase();
  const isPaid = record?.leave_is_paid;

  if (lower.includes('holiday')) {
    return {
      key: 'leave_holiday',
      code: 'HL',
      cls: 'st-leave-holiday',
      name: rawName || 'Holiday',
      bnName: 'হোলিডে (Holiday)',
      paidLabel: isPaid === false ? 'বিনা বেতন' : 'বেতনসহ'
    };
  }
  if (lower.includes('festival')) {
    return {
      key: 'leave_festival',
      code: 'FL',
      cls: 'st-leave-festival',
      name: rawName || 'Festival',
      bnName: 'ফেস্টিভ্যাল (Festival)',
      paidLabel: isPaid === false ? 'বিনা বেতন' : 'বেতনসহ'
    };
  }
  if (lower.includes('unpaid') || isPaid === false) {
    return {
      key: 'leave_unpaid',
      code: 'UL',
      cls: 'st-leave-unpaid',
      name: rawName || 'Unpaid',
      bnName: 'আনপেইড (Unpaid)',
      paidLabel: 'বিনা বেতন'
    };
  }
  if (lower.includes('half')) {
    return {
      key: 'Half-Day',
      code: 'HD',
      cls: 'st-halfday',
      name: rawName || 'Half Day',
      bnName: 'হাফ-ডে (Half Day)',
      paidLabel: 'বেতনসহ'
    };
  }
  if (rawName) {
    const words = rawName.split(/\s+/).filter(Boolean);
    const dynamicCode =
      words.length >= 2
        ? `${words[0][0]}${words[1][0]}`.toUpperCase()
        : rawName.slice(0, 2).toUpperCase();
    return {
      key: 'leave_other',
      code: dynamicCode || 'LV',
      cls: 'st-leave',
      name: rawName,
      bnName: rawName,
      paidLabel: isPaid === true ? 'বেতনসহ' : ''
    };
  }
  return {
    key: 'leave_other',
    code: 'LV',
    cls: 'st-leave',
    name: 'Manual Leave',
    bnName: 'ম্যানুয়াল ছুটি (আবেদন সংযুক্ত নেই)',
    paidLabel: ''
  };
};

const formatLeaveBreakdownTooltip = (lb) => {
  if (!lb) return '';
  const parts = [];
  if (lb.holiday > 0) parts.push(`HL (Holiday): ${lb.holiday}`);
  if (lb.festival > 0) parts.push(`FL (Festival): ${lb.festival}`);
  if (lb.unpaid > 0) parts.push(`UL (Unpaid): ${lb.unpaid}`);
  if (lb.halfDay > 0) parts.push(`HD (Half-Day): ${lb.halfDay}`);
  if (lb.other > 0) parts.push(`LV (অন্যান্য/ম্যানুয়াল): ${lb.other}`);
  return parts.join(' | ');
};

const roundHalfDays = (val) => Math.round((Number(val) || 0) * 2) / 2;

const formatSignedDays = (val) => {
  const n = roundHalfDays(val);
  if (n === 0) return '0';
  const abs = Math.abs(n);
  return n > 0 ? `+${abs}` : `-${abs}`;
};

const SORT_OPTIONS = [
  { value: 'name_asc', label: 'নাম (A → Z)' },
  { value: 'absent_desc', label: 'অনুপস্থিত (বেশি → কম)' },
  { value: 'late_desc', label: 'লেট (বেশি → কম)' },
  { value: 'pending_late_desc', label: 'অপেক্ষমান লেট আগে' },
  { value: 'weekend_duty_desc', label: 'উইকেন্ড ডিউটি (বেশি → কম)' },
  { value: 'net_desc', label: 'নেট (+/-) (বেশি → কম)' },
  { value: 'net_asc', label: 'নেট (+/-) (কম → বেশি)' },
  { value: 'diff_asc', label: 'ঘাটতি ঘণ্টা বেশি আগে' },
  { value: 'diff_desc', label: 'অতিরিক্ত ঘণ্টা বেশি আগে' }
];

const MonthlyAttendanceSheet = ({ embedded = false }) => {
  const currentUser = useMemo(() => currentUserFromStorage(), []);
  const canEditAttendance = useMemo(() => canManageAttendance(currentUser), [currentUser]);
  const todayStr = useMemo(() => getDhakaTodayStr(), []);
  const currentMonthStr = useMemo(() => getDhakaMonth(), []);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyPendingLate, setOnlyPendingLate] = useState(false);
  const [onlyWeekendDuty, setOnlyWeekendDuty] = useState(false);
  const [sortBy, setSortBy] = useState('name_asc');
  const [highlightStatus, setHighlightStatus] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [attendanceData, setAttendanceData] = useState({});
  const [fridayRoster, setFridayRoster] = useState({});
  const [daysInMonth, setDaysInMonth] = useState(30);

  const [mobileView, setMobileView] = useState('cards'); // 'cards' | 'matrix'
  const [expandedCards, setExpandedCards] = useState({});

  // Quick Cell Adjustment Modal
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustCell, setAdjustCell] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    mode: 'time',
    specialStatus: 'Absent',
    firstInTime: '',
    lastOutTime: '',
    notes: ''
  });
  const [submittingAdjust, setSubmittingAdjust] = useState(false);
  const [approvingLate, setApprovingLate] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleShiftMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1, 12, 0, 0));
    const newY = d.getUTCFullYear();
    const newM = String(d.getUTCMonth() + 1).padStart(2, '0');
    setSelectedMonth(`${newY}-${newM}`);
  };

  const fetchMatrix = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getMonthlyAttendanceMatrix({
        month: selectedMonth,
        department: department || undefined,
        workLocation: workLocation || undefined
      });
      if (res?.success) {
        const list = Array.isArray(res.employees) ? res.employees : [];
        setEmployees(list);
        setAttendanceData(res.attendance || {});
        setFridayRoster(res.fridayRoster || {});
        setDaysInMonth(res.daysInMonth || 30);
        if (Array.isArray(res.departments) && res.departments.length > 0) {
          setDepartments(res.departments);
        } else {
          const derived = Array.from(
            new Set(list.map((e) => String(e.department || '').trim()).filter(Boolean))
          ).sort();
          setDepartments((prev) => (prev.length > 0 ? prev : derived));
        }
      } else {
        setErrorMsg(res?.message || 'মাসিক হাজিরা শিট লোড করা যায়নি।');
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || 'মাসিক হাজিরা শিট লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, department, workLocation]);

  useEffect(() => {
    fetchMatrix();
  }, [fetchMatrix]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !showAdjustModal) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, showAdjustModal]);

  // Day columns constructed via UTC noon (zero browser timezone drift)
  const daysList = useMemo(() => {
    const arr = [];
    const [year, month] = selectedMonth.split('-').map(Number);
    const totalDays = daysInMonth || new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let day = 1; day <= totalDays; day += 1) {
      const dateObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
      const dayOfWeek = dateObj.getUTCDay();
      const dateStr = `${selectedMonth}-${String(day).padStart(2, '0')}`;
      arr.push({
        day,
        dateStr,
        isFriday: dayOfWeek === 5,
        isToday: dateStr === todayStr,
        dayNameEnglish: dateObj.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
        dayNameFull: dateObj.toLocaleDateString('bn-BD', { weekday: 'long', timeZone: 'UTC' }),
        dayName: SHORT_BN_WEEKDAYS[dayOfWeek] || ''
      });
    }
    return arr;
  }, [selectedMonth, daysInMonth, todayStr]);

  // Precompute stats per employee cleanly (aligned with /leave-report net_balance_days rules)
  const statsByEmpId = useMemo(() => {
    const map = {};
    const roundHalf = (val) => Math.round((Number(val) || 0) * 2) / 2;
    const isIsoDate = (val) => /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());
    const parseMins = (tVal, fallback) => {
      if (!tVal) return fallback;
      const [h, m] = String(tVal).split(':').map(Number);
      return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
    };

    const HOURS_ELIGIBLE_STATUSES = new Set(['Present', 'Late', 'Half-Day', 'Weekend Duty', 'Overtime']);
    const getShiftLenMinutes = (startStr, endStr, fallback = 600) => {
      const s = parseMins(startStr, null);
      const e = parseMins(endStr, null);
      if (s === null || e === null) return fallback;
      return e > s ? e - s : 24 * 60 - s + e || fallback;
    };
    const buildDhakaShiftStartMs = (dateStr, timeStr) => {
      if (!dateStr || !timeStr) return NaN;
      const parts = String(timeStr).trim().split(':').map(Number);
      const h = parts[0];
      const m = Number.isFinite(parts[1]) ? parts[1] : 0;
      const sec = Number.isFinite(parts[2]) ? parts[2] : 0;
      if (!Number.isFinite(h)) return NaN;
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const ss = String(sec).padStart(2, '0');
      return new Date(`${dateStr}T${hh}:${mm}:${ss}+06:00`).getTime();
    };

    for (const emp of employees) {
      const userAttendance = attendanceData[emp.user_id] || {};
      const joiningDate = isIsoDate(emp.joining_date) ? String(emp.joining_date).trim() : null;
      const empStartStr = emp.office_start_time ? String(emp.office_start_time) : '09:30:00';
      const empEndStr = emp.office_end_time ? String(emp.office_end_time) : '19:30:00';
      const dailyShiftMinutes = getShiftLenMinutes(empStartStr, empEndStr, 600);

      let present = 0;
      let late = 0;
      let halfDay = 0;
      let absent = 0;
      let leave = 0;
      let unpaidLeave = 0;
      let holiday = 0;
      const leaveBreakdown = { holiday: 0, festival: 0, unpaid: 0, halfDay: 0, other: 0 };
      let weekend = 0;
      let weekendDuty = 0;
      let pendingLate = 0;
      let approvedLate = 0;
      let totalWorkMinutes = 0;
      let totalExpectedMinutes = 0;
      let preShiftTrimmedMinutes = 0;
      let missingOutDays = 0;

      for (const d of daysList) {
        const isPast = d.dateStr < todayStr;
        const isFuture = d.dateStr > todayStr;
        const record = userAttendance[d.dateStr];
        const rosterEntry = fridayRoster[emp.user_id]?.[d.dateStr];
        const isRosteredFriday = Boolean(rosterEntry);
        const isOffDay = d.isFriday && !isRosteredFriday;
        const hasPunch = Boolean(record?.first_in);
        const hasApprovedLeave = Boolean(
          record?.leave_type ||
          record?.leave_half_day_period ||
          (record?.leave_is_paid !== null && record?.leave_is_paid !== undefined)
        );

        // Skip pre-joining dates with no leave/punch (matches /leave-report)
        if (joiningDate && d.dateStr < joiningDate && !hasApprovedLeave && !hasPunch) {
          continue;
        }

        if (record?.late_approval_status === 'Pending') {
          pendingLate += 1;
        } else if (record?.late_approval_status === 'Approved') {
          approvedLate += 1;
        }

        let status = record?.status;
        if (!status) {
          if (isFuture) continue;
          if (isOffDay) {
            weekend += 1;
            continue;
          }
          // Rostered Friday with no punch or today with no record is NOT counted as Absent
          if (d.isFriday || !isPast) continue;
          status = 'Absent';
        }

        const worked = Number(record?.work_minutes || 0);

        if (status === 'Present') {
          present = roundHalf(present + 1);
        } else if (d.isFriday) {
          if (status === 'Weekend Duty' || status === 'Overtime') {
            present += 1;
            weekendDuty += 1;
          } else if (isRosteredFriday && (status === 'Leave' || (status === 'Half-Day' && record?.leave_half_day_period))) {
            const lm = getLeaveTypeMeta(record);
            const isExplicitlyUnpaid = record?.leave_is_paid === false || lm.key === 'leave_unpaid';
            const isManualUnlinkedLeave = !record?.leave_type && record?.leave_is_paid == null;
            if (status === 'Half-Day') {
              halfDay += 1;
              leave = roundHalf(leave + 0.5);
              if (isExplicitlyUnpaid) {
                unpaidLeave = roundHalf(unpaidLeave + 0.5);
                leaveBreakdown.unpaid = roundHalf(leaveBreakdown.unpaid + 0.5);
              } else {
                leaveBreakdown.halfDay = roundHalf(leaveBreakdown.halfDay + 0.5);
              }
            } else {
              leave = roundHalf(leave + 1);
              if (lm.key === 'leave_holiday') leaveBreakdown.holiday += 1;
              else if (lm.key === 'leave_festival') leaveBreakdown.festival += 1;
              else if (isExplicitlyUnpaid || isManualUnlinkedLeave) {
                leaveBreakdown.unpaid += 1;
                unpaidLeave = roundHalf(unpaidLeave + 1);
              } else {
                leaveBreakdown.other += 1;
              }
            }
          } else {
            // Missed rostered Friday duty or regular Friday off is NOT subtracted as Absent
            weekend += 1;
          }
        } else if (status === 'Weekend' && !hasApprovedLeave) {
          weekend += 1;
        } else if (status === 'Holiday') {
          holiday += 1;
        } else if (status === 'Late') {
          late += 1;
          present = roundHalf(present + 1);
        } else if (status === 'Weekend Duty' || status === 'Overtime') {
          // Non-Friday Weekend Duty / Overtime counts as Present, NOT Friday duty bonus
          present = roundHalf(present + 1);
        } else if (status === 'Half-Day') {
          halfDay += 1;
          if (record?.leave_half_day_period) {
            const lm = getLeaveTypeMeta(record);
            const isUnpaidHalf = record?.leave_is_paid === false || lm.key === 'leave_unpaid';
            leave = roundHalf(leave + 0.5);
            if (isUnpaidHalf) {
              unpaidLeave = roundHalf(unpaidLeave + 0.5);
              leaveBreakdown.unpaid = roundHalf(leaveBreakdown.unpaid + 0.5);
            } else {
              leaveBreakdown.halfDay = roundHalf(leaveBreakdown.halfDay + 0.5);
            }
            if (hasPunch) {
              present = roundHalf(present + 0.5);
            } else if (record?.half_day_no_punch || isPast) {
              absent = roundHalf(absent + 0.5);
            }
          } else {
            // Manual Half-Day (no approved leave) counts as 0.5 present + 0.5 absent
            present = roundHalf(present + 0.5);
            absent = roundHalf(absent + 0.5);
          }
        } else if (status === 'Leave') {
          leave = roundHalf(leave + 1);
          const lm = getLeaveTypeMeta(record);
          const isExplicitlyUnpaid = record?.leave_is_paid === false || lm.key === 'leave_unpaid';
          const isManualUnlinkedLeave = !record?.leave_type && record?.leave_is_paid == null;
          if (lm.key === 'leave_holiday') {
            leaveBreakdown.holiday += 1;
            if (record?.leave_is_paid === false) unpaidLeave = roundHalf(unpaidLeave + 1);
          } else if (lm.key === 'leave_festival') {
            leaveBreakdown.festival += 1;
            if (record?.leave_is_paid === false) unpaidLeave = roundHalf(unpaidLeave + 1);
          } else if (isExplicitlyUnpaid || isManualUnlinkedLeave) {
            leaveBreakdown.unpaid += 1;
            unpaidLeave = roundHalf(unpaidLeave + 1);
          } else {
            leaveBreakdown.other += 1;
          }
        } else if (status === 'Absent') {
          absent = roundHalf(absent + 1);
        } else if (isPast) {
          absent = roundHalf(absent + 1);
        }

        // Standardized Duty (+/-) hours calculation:
        // - Eligible: Present, Late, Half-Day, Weekend Duty, Overtime
        // - Excluded: Leave, Holiday, Weekend, Absent (including Pending Late until HR accepts)
        // - Uses Friday roster shift_start/shift_end when assigned
        // - Allows up to 2h early arrival before shift start (Morning Half-Day stays clamped to 2nd-half midpoint)
        // - Evening Half-Day does NOT clamp last_out so genuine extra stay adds (+)
        if (HOURS_ELIGIBLE_STATUSES.has(status)) {
          const MAX_EARLY_ARRIVAL_MINUTES = 120;
          const shiftStartStr = d.isFriday && rosterEntry?.shift_start
            ? String(rosterEntry.shift_start)
            : empStartStr;
          const shiftEndStr = d.isFriday && rosterEntry?.shift_end
            ? String(rosterEntry.shift_end)
            : empEndStr;
          const dayShiftMin = d.isFriday && (rosterEntry?.shift_start || rosterEntry?.shift_end)
            ? getShiftLenMinutes(shiftStartStr, shiftEndStr, dailyShiftMinutes)
            : dailyShiftMinutes;
          const isHalfDay = status === 'Half-Day';
          const halfPeriod = String(record?.leave_half_day_period || '').trim().toLowerCase();
          const isMorningHalfLeave = isHalfDay && halfPeriod === 'morning';
          const halfMin = Math.floor(dayShiftMin / 2);
          const expectedForDay = isHalfDay ? halfMin : dayShiftMin;

          const firstInMs = record?.first_in ? new Date(record.first_in).getTime() : NaN;
          const lastOutMs = record?.last_out ? new Date(record.last_out).getTime() : NaN;
          const baseStartMs = buildDhakaShiftStartMs(d.dateStr, shiftStartStr);
          const earliestAllowedStartMs = Number.isFinite(baseStartMs)
            ? isMorningHalfLeave
              ? baseStartMs + halfMin * 60000
              : baseStartMs - MAX_EARLY_ARRIVAL_MINUTES * 60000
            : NaN;

          if (Number.isFinite(firstInMs) && Number.isFinite(lastOutMs) && lastOutMs > firstInMs) {
            if (Number.isFinite(earliestAllowedStartMs)) {
              const countedStartMs = Math.max(firstInMs, earliestAllowedStartMs);
              if (firstInMs < earliestAllowedStartMs) {
                const trimmedEndMs = Math.min(lastOutMs, earliestAllowedStartMs);
                preShiftTrimmedMinutes += Math.max(0, Math.floor((trimmedEndMs - firstInMs) / 60000));
              }
              const countedWorked = lastOutMs > countedStartMs
                ? Math.floor((lastOutMs - countedStartMs) / 60000)
                : 0;
              totalWorkMinutes += countedWorked;
            } else {
              totalWorkMinutes += Math.floor((lastOutMs - firstInMs) / 60000);
            }
            totalExpectedMinutes += expectedForDay;
          } else if (worked > 0) {
            // Fallback when stored work_minutes exists without parseable ISO punch pair
            totalWorkMinutes += worked;
            totalExpectedMinutes += expectedForDay;
          } else if (hasPunch && !record?.last_out) {
            // Missing out-punch: exclude from diff to avoid fake full-day shortfall, but flag it
            missingOutDays += 1;
          }
        }
      }

      const rosterBonusDays = roundHalf(weekendDuty * 2);
      const netBalanceDays = roundHalf(rosterBonusDays - absent - unpaidLeave);

      const workHours = (totalWorkMinutes / 60).toFixed(1);
      const expectedHours = (totalExpectedMinutes / 60).toFixed(1);
      const diffMinutes = totalWorkMinutes - totalExpectedMinutes;
      const absDiff = Math.abs(diffMinutes);
      const diffH = Math.floor(absDiff / 60);
      const diffM = absDiff % 60;
      let diffLabel = '0h';
      if (totalWorkMinutes === 0 && totalExpectedMinutes === 0) {
        diffLabel = '--';
      } else if (diffMinutes !== 0) {
        const sign = diffMinutes > 0 ? '+' : '-';
        diffLabel = diffM > 0 ? `${sign}${diffH}h ${diffM}m` : `${sign}${diffH}h`;
      }

      map[emp.user_id] = {
        present,
        late,
        halfDay,
        absent,
        leave,
        unpaidLeave,
        holiday,
        leaveBreakdown,
        weekend,
        weekendDuty,
        rosterBonusDays,
        netBalanceDays,
        pendingLate,
        approvedLate,
        workHours,
        expectedHours,
        diffMinutes,
        diffLabel,
        preShiftTrimmedMinutes,
        missingOutDays
      };
    }
    return map;
  }, [employees, attendanceData, fridayRoster, daysList, todayStr]);

  // Search-filtered employees
  const searchedEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((emp) =>
      `${emp.full_name || ''} ${emp.employee_id || ''} ${emp.department || ''} ${emp.work_location || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [employees, searchTerm]);

  // Aggregate KPI totals for the currently loaded month/dept/branch/search
  const monthlyOverview = useMemo(() => {
    let totalPresent = 0;
    let totalLate = 0;
    let totalAbsent = 0;
    let totalLeave = 0;
    let totalPendingLate = 0;
    let totalWeekendDuty = 0;
    let weekendDutyEmployees = 0;

    for (const emp of searchedEmployees) {
      const st = statsByEmpId[emp.user_id];
      if (!st) continue;
      totalPresent += st.present;
      totalLate += st.late;
      totalAbsent += st.absent;
      totalLeave += st.leave;
      totalPendingLate += st.pendingLate;
      totalWeekendDuty += st.weekendDuty || 0;
      if ((st.weekendDuty || 0) > 0) weekendDutyEmployees += 1;
    }

    const totalWorkDays = totalPresent + totalAbsent + totalLeave;
    const attendanceRate = totalWorkDays > 0 ? Math.round((totalPresent / totalWorkDays) * 100) : 0;

    return {
      totalEmployees: searchedEmployees.length,
      attendanceRate,
      totalLate,
      totalAbsent,
      totalPendingLate,
      totalWeekendDuty,
      weekendDutyEmployees
    };
  }, [searchedEmployees, statsByEmpId]);

  const visibleEmployees = useMemo(() => {
    let base = searchedEmployees;
    if (onlyPendingLate) {
      base = base.filter((emp) => (statsByEmpId[emp.user_id]?.pendingLate || 0) > 0);
    }
    if (onlyWeekendDuty) {
      base = base.filter((emp) => (statsByEmpId[emp.user_id]?.weekendDuty || 0) > 0);
    }

    const list = [...base];
    list.sort((a, b) => {
      const sa = statsByEmpId[a.user_id] || {};
      const sb = statsByEmpId[b.user_id] || {};
      switch (sortBy) {
        case 'absent_desc':
          return (sb.absent || 0) - (sa.absent || 0) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
        case 'late_desc':
          return (sb.late || 0) - (sa.late || 0) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
        case 'pending_late_desc':
          return (sb.pendingLate || 0) - (sa.pendingLate || 0) || (sb.late || 0) - (sa.late || 0);
        case 'weekend_duty_desc':
          return (sb.weekendDuty || 0) - (sa.weekendDuty || 0) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
        case 'net_desc':
          return (sb.netBalanceDays ?? 0) - (sa.netBalanceDays ?? 0) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
        case 'net_asc':
          return (sa.netBalanceDays ?? 0) - (sb.netBalanceDays ?? 0) || String(a.full_name || '').localeCompare(String(b.full_name || ''));
        case 'diff_asc':
          return (sa.diffMinutes ?? 0) - (sb.diffMinutes ?? 0);
        case 'diff_desc':
          return (sb.diffMinutes ?? 0) - (sa.diffMinutes ?? 0);
        case 'name_asc':
        default:
          return String(a.full_name || '').localeCompare(String(b.full_name || ''));
      }
    });
    return list;
  }, [searchedEmployees, onlyPendingLate, onlyWeekendDuty, statsByEmpId, sortBy]);

  // Daily column totals for the footer row
  const dailyTotals = useMemo(() => {
    const map = {};
    for (const d of daysList) {
      map[d.day] = { present: 0, late: 0, halfDay: 0, absent: 0, leave: 0, weekend: 0, isFuture: d.dateStr > todayStr };
    }
    let sumP = 0;
    let sumL = 0;
    let sumA = 0;
    let sumLv = 0;
    const sumLeaveBreakdown = { holiday: 0, festival: 0, unpaid: 0, halfDay: 0, other: 0 };
    for (const emp of visibleEmployees) {
      const st = statsByEmpId[emp.user_id];
      if (st) {
        sumP += st.present || 0;
        sumL += st.late || 0;
        sumA += st.absent || 0;
        sumLv += st.leave || 0;
        if (st.leaveBreakdown) {
          sumLeaveBreakdown.holiday += st.leaveBreakdown.holiday || 0;
          sumLeaveBreakdown.festival += st.leaveBreakdown.festival || 0;
          sumLeaveBreakdown.unpaid += st.leaveBreakdown.unpaid || 0;
          sumLeaveBreakdown.halfDay += st.leaveBreakdown.halfDay || 0;
          sumLeaveBreakdown.other += st.leaveBreakdown.other || 0;
        }
      }
      const userAtt = attendanceData[emp.user_id] || {};
      const joiningDate = /^\d{4}-\d{2}-\d{2}$/.test(String(emp.joining_date || '').trim())
        ? String(emp.joining_date).trim()
        : null;
      for (const d of daysList) {
        const isPast = d.dateStr < todayStr;
        const isFuture = d.dateStr > todayStr;
        const rec = userAtt[d.dateStr];
        const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[d.dateStr]);
        const isOffDay = d.isFriday && !isRosteredFriday;
        const hasPunch = Boolean(rec?.first_in);
        const hasApprovedLeave = Boolean(
          rec?.leave_type ||
          rec?.leave_half_day_period ||
          (rec?.leave_is_paid !== null && rec?.leave_is_paid !== undefined)
        );
        if (joiningDate && d.dateStr < joiningDate && !hasApprovedLeave && !hasPunch) continue;
        let status = rec?.status;
        if (!status) {
          if (isFuture) continue;
          if (isOffDay) {
            map[d.day].weekend += 1;
            continue;
          }
          if (d.isFriday || !isPast) continue;
          status = 'Absent';
        }
        const bucket = map[d.day];
        if (!bucket) continue;
        if (d.isFriday && status !== 'Present') {
          if (status === 'Weekend Duty' || status === 'Overtime') bucket.present += 1;
          else if (isRosteredFriday && (status === 'Leave' || (status === 'Half-Day' && rec?.leave_half_day_period))) bucket.leave += 1;
          else bucket.weekend += 1;
        } else if (status === 'Present' || status === 'Weekend Duty' || status === 'Overtime') {
          bucket.present += 1;
        } else if (status === 'Late') {
          bucket.present += 1;
          bucket.late += 1;
        } else if (status === 'Half-Day') {
          bucket.halfDay += 1;
          bucket.present += 0.5;
        } else if (status === 'Leave') {
          bucket.leave += 1;
        } else if (status === 'Weekend' || status === 'Holiday') {
          bucket.weekend += 1;
        } else if (status === 'Absent' || isPast) {
          bucket.absent += 1;
        }
      }
    }
    return {
      byDay: map,
      sumP: Number(sumP.toFixed(1)),
      sumL,
      sumA,
      sumLv,
      sumLeaveBreakdown
    };
  }, [daysList, visibleEmployees, statsByEmpId, attendanceData, fridayRoster, todayStr]);

  const toggleHighlight = (key) => {
    setHighlightStatus((prev) => (prev === key ? null : key));
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCellClick = (emp, dayInfo) => {
    if (!canEditAttendance) return;
    const userAttendance = attendanceData[emp.user_id] || {};
    const record = userAttendance[dayInfo.dateStr] || null;
    const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[dayInfo.dateStr]);
    const isOffDay = dayInfo.isFriday && !isRosteredFriday;

    const inTime = extractDhakaHHMM(record?.first_in);
    const outTime = extractDhakaHHMM(record?.last_out);
    const hasTimes = Boolean(inTime || outTime);
    const isSpecialStatus = ['Present', 'Absent', 'Weekend', 'Weekend Duty'].includes(record?.status) && !hasTimes;

    setAdjustCell({
      employee: emp,
      dateStr: dayInfo.dateStr,
      dayNum: dayInfo.day,
      isFriday: dayInfo.isFriday,
      isRosteredFriday,
      currentRecord: record
    });

    setAdjustForm({
      mode: isSpecialStatus ? 'special' : 'time',
      specialStatus: isSpecialStatus
        ? record.status
        : isRosteredFriday
        ? 'Weekend Duty'
        : isOffDay
        ? 'Weekend'
        : 'Absent',
      firstInTime: inTime,
      lastOutTime: outTime,
      notes: record?.notes || ''
    });

    setShowAdjustModal(true);
  };

  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustCell) return;

    setSubmittingAdjust(true);
    try {
      const payload = {
        userId: adjustCell.employee.user_id,
        date: adjustCell.dateStr,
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
          text: `${adjustCell.employee.full_name} (${adjustCell.dateStr}) হাজিরা আপডেট হয়েছে।`,
          timer: 1300,
          showConfirmButton: false
        });
        setShowAdjustModal(false);
        setAdjustCell(null);
        fetchMatrix();
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'আপডেট করা সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const handleApproveCellLate = async () => {
    const rec = adjustCell?.currentRecord;
    const summaryId = rec?.summary_id || rec?.id;
    if (!summaryId) return;

    const res = await Swal.fire({
      title: 'দেরিতে উপস্থিতি অনুমোদন',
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

    setApprovingLate(true);
    try {
      await approveLateArrival(summaryId, res.value.trim());
      setShowAdjustModal(false);
      setAdjustCell(null);
      await fetchMatrix();
      Swal.fire({
        icon: 'success',
        title: 'অনুমোদিত!',
        text: `${adjustCell.employee.full_name} এর উপস্থিতি Present হিসেবে আপডেট হয়েছে।`,
        timer: 1500,
        showConfirmButton: false
      });
    } catch (err) {
      Swal.fire('ত্রুটি', err?.response?.data?.message || 'অনুমোদন করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setApprovingLate(false);
    }
  };

  const handleExportExcel = async () => {
    if (visibleEmployees.length === 0) {
      Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
      return;
    }

    setExporting(true);
    try {
      await exportMonthlyAttendanceExcel({
        selectedMonth,
        employees: visibleEmployees,
        daysList,
        attendanceData,
        fridayRoster,
        statsByEmpId,
        todayStr,
        filters: {
          department,
          workLocation,
          searchTerm: searchTerm.trim(),
          onlyPendingLate,
          onlyWeekendDuty,
        },
        STATUS_META,
        getLeaveTypeMeta,
      });
    } catch (err) {
      Swal.fire('ব্যর্থ!', err?.message || 'Excel ফাইল তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setExporting(false);
    }
  };

  const computeLiveLatePreview = () => {
    if (!adjustForm.firstInTime || !adjustCell) return null;
    const shiftStart = adjustCell.employee.office_start_time || '09:30';
    const shiftEnd = adjustCell.employee.office_end_time || '19:30';
    const [sH, sM] = String(shiftStart).split(':').map(Number);
    const [eH, eM] = String(shiftEnd).split(':').map(Number);
    const [iH, iM] = String(adjustForm.firstInTime).split(':').map(Number);
    let baseStartMin = sH * 60 + (sM || 0);
    const isMorningHalf = String(adjustCell.currentRecord?.leave_half_day_period || '').toLowerCase() === 'morning';
    if (isMorningHalf && Number.isFinite(eH)) {
      const endMin = eH * 60 + (eM || 0);
      const duration = endMin > baseStartMin ? endMin - baseStartMin : (1440 - baseStartMin + endMin);
      baseStartMin = (baseStartMin + Math.floor(duration / 2)) % 1440;
    }
    let diffMin = iH * 60 + iM - baseStartMin;
    if (adjustCell.employee.is_night_shift && diffMin < -720) {
      diffMin += 1440;
    }
    const grace = adjustCell.employee.grace_period_minutes ?? 10;
    if (diffMin > grace) {
      const netLate = diffMin - grace;
      return { isLate: true, text: `Late (${netLate} মিনিট দেরি — গ্রেস বাদে)` };
    }
    return {
      isLate: false,
      text: isMorningHalf ? 'Half-Day (২য় হাফে সময়মতো উপস্থিত)' : 'Present (সময়মতো উপস্থিত)'
    };
  };

  const livePreview = computeLiveLatePreview();

  const toggleCardExpand = (userId) => {
    setExpandedCards((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  return (
    <div className={`ms-shell ${embedded ? '' : 'is-standalone'}`}>
      {/* Top Bar */}
      <div className="ms-topbar">
        {!embedded ? (
          <div>
            <h1 className="ms-title">মাসিক হাজিরা শিট ও অ্যাডজাস্টমেন্ট</h1>
            <p className="ms-subtitle">যেকোনো দিনের ঘরে ক্লিক করে সরাসরি হাজিরা স্ট্যাটাস বা সময় এডিট করুন</p>
          </div>
        ) : (
          <p className="ms-subtitle" style={{ margin: 0 }}>
            যেকোনো দিনের ঘরে ক্লিক করে সরাসরি হাজিরা স্ট্যাটাস, পাঞ্চ সময় বা লেট অনুমোদন করুন
          </p>
        )}

        <div className="ms-top-actions">
          <button
            type="button"
            className="ms-btn ms-view-toggle"
            onClick={() => setMobileView((v) => (v === 'cards' ? 'matrix' : 'cards'))}
          >
            <i className={`fas ${mobileView === 'cards' ? 'fa-table-cells' : 'fa-id-card'}`} aria-hidden="true" />
            <span>{mobileView === 'cards' ? 'ম্যাট্রিক্স ভিউ' : 'কার্ড ভিউ'}</span>
          </button>

          {!embedded && (
            <Link to="/attendance" className="ms-btn">
              <i className="fas fa-clock" aria-hidden="true" />
              <span>দৈনিক হাজিরা</span>
            </Link>
          )}

          <button
            type="button"
            className="ms-btn ms-hide-mobile"
            onClick={() => setIsFullscreen((prev) => !prev)}
            title={isFullscreen ? 'সাধারণ ভিউতে ফিরুন (Esc)' : 'পুরো স্ক্রিনে টেবিল দেখুন'}
          >
            <i className={`fas ${isFullscreen ? 'fa-compress' : 'fa-expand'}`} aria-hidden="true" />
            <span>{isFullscreen ? 'সাধারণ ভিউ' : 'বড় স্ক্রিন'}</span>
          </button>

          <button
            type="button"
            className="ms-btn"
            onClick={handlePrint}
            disabled={loading || visibleEmployees.length === 0}
            title="A4 ল্যান্ডস্কেপ প্রিন্ট বা PDF সেভ করুন"
          >
            <i className="fas fa-print" aria-hidden="true" />
            <span>প্রিন্ট</span>
          </button>

          <button
            type="button"
            className="ms-btn is-success"
            onClick={handleExportExcel}
            disabled={loading || exporting || visibleEmployees.length === 0}
          >
            <i className={`fas ${exporting ? 'fa-spinner fa-spin' : 'fa-file-excel'}`} aria-hidden="true" />
            <span>{exporting ? 'এক্সপোর্ট হচ্ছে...' : 'এক্সেলে এক্সপোর্ট'}</span>
          </button>
        </div>
      </div>

      {/* Single-Elevation Monthly KPI Strip */}
      <section className="ms-kpi-strip" aria-label="Monthly attendance overview">
        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">মোট কর্মী</span>
          <strong className="ms-kpi-value">{monthlyOverview.totalEmployees}</strong>
        </div>

        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">গড় উপস্থিতি হার</span>
          <strong className="ms-kpi-value tone-success">{monthlyOverview.attendanceRate}%</strong>
        </div>

        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">মোট লেট (দিন)</span>
          <strong className="ms-kpi-value tone-warn">{monthlyOverview.totalLate}</strong>
        </div>

        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">মোট অনুপস্থিত (দিন)</span>
          <strong className="ms-kpi-value tone-danger">{monthlyOverview.totalAbsent}</strong>
        </div>

        <button
          type="button"
          className={`ms-kpi-cell is-clickable ${onlyPendingLate ? 'is-active' : ''}`}
          onClick={() => setOnlyPendingLate((prev) => !prev)}
          title="ক্লিক করে শুধু অপেক্ষমান লেট থাকা কর্মী দেখুন"
        >
          <span className="ms-kpi-label">অপেক্ষমান লেট</span>
          <strong className={`ms-kpi-value ${monthlyOverview.totalPendingLate > 0 ? 'tone-danger' : ''}`}>
            {monthlyOverview.totalPendingLate}
          </strong>
        </button>

        <button
          type="button"
          className={`ms-kpi-cell is-clickable ${onlyWeekendDuty ? 'is-active' : ''}`}
          onClick={() => setOnlyWeekendDuty((prev) => !prev)}
          title="ক্লিক করে শুধু উইকেন্ড ডিউটি করা কর্মী দেখুন"
        >
          <span className="ms-kpi-label">মোট উইকেন্ড ডিউটি</span>
          <strong className={`ms-kpi-value ${monthlyOverview.totalWeekendDuty > 0 ? 'tone-duty' : ''}`}>
            {monthlyOverview.totalWeekendDuty}
            {monthlyOverview.weekendDutyEmployees > 0 && (
              <span className="ms-kpi-sub"> · {monthlyOverview.weekendDutyEmployees} জন</span>
            )}
          </strong>
        </button>
      </section>

      {errorMsg && (
        <section className="ms-banner" role="alert">
          <div className="ms-banner-copy">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" className="ms-btn is-compact" onClick={fetchMatrix}>
            <i className="fas fa-rotate-right" aria-hidden="true" />
            <span>আবার চেষ্টা করুন</span>
          </button>
        </section>
      )}

      {/* Main Single-Elevation Panel */}
      <section
        className={`ms-panel ${mobileView === 'cards' ? 'mobile-cards' : 'mobile-matrix'} ${
          isFullscreen ? 'is-fullscreen' : ''
        }`}
      >
        {/* Print-only header */}
        <div className="ms-print-header">
          <h2>মাসিক হাজিরা শিট — {selectedMonth}</h2>
          <span>
            বিভাগ: {department || 'সকল'} · ব্রাঞ্চ: {workLocation || 'সকল'} · মোট কর্মী: {visibleEmployees.length}
          </span>
        </div>

        <div className="ms-filters">
          <div className="ms-month-group" role="group" aria-label="Select month">
            <button
              type="button"
              className="ms-month-btn"
              onClick={() => handleShiftMonth(-1)}
              aria-label="Previous month"
              title="পূর্ববর্তী মাস"
            >
              <i className="fas fa-chevron-left" aria-hidden="true" />
            </button>
            <input
              type="month"
              className="ms-month-input"
              aria-label="Attendance month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || currentMonthStr)}
            />
            <button
              type="button"
              className="ms-month-btn"
              onClick={() => handleShiftMonth(1)}
              aria-label="Next month"
              title="পরবর্তী মাস"
            >
              <i className="fas fa-chevron-right" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`ms-month-btn ${selectedMonth === currentMonthStr ? 'is-active' : ''}`}
              onClick={() => setSelectedMonth(currentMonthStr)}
            >
              চলতি মাস
            </button>
          </div>

          <select
            className="ms-select"
            aria-label="Filter by department"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <option value="">সকল বিভাগ</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            className="ms-select"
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
            className="ms-select"
            aria-label="Sort employees"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                সাজান: {opt.label}
              </option>
            ))}
          </select>

          <div className="ms-search-box">
            <i className="fas fa-search" aria-hidden="true" />
            <input
              type="text"
              className="ms-search-input"
              placeholder="নাম বা আইডি খুঁজুন..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="ms-search-clear"
                aria-label="Clear search"
                onClick={() => setSearchTerm('')}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>

          {isFullscreen && (
            <div className="ms-filter-right-actions">
              <button
                type="button"
                className="ms-btn is-compact is-primary"
                onClick={() => setIsFullscreen(false)}
                title="সাধারণ ভিউতে ফিরুন (Esc)"
              >
                <i className="fas fa-compress" aria-hidden="true" />
                <span>বন্ধ করুন</span>
              </button>
            </div>
          )}
        </div>

        {/* Compact Interactive Legend */}
        <div className="ms-legend">
          <div className="ms-legend-items">
            {['Present', 'Late', 'Half-Day', 'Absent'].map((key) => {
              const cfg = STATUS_META[key];
              const isActive = highlightStatus === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`ms-legend-btn ${isActive ? 'is-active' : ''}`}
                  onClick={() => toggleHighlight(key)}
                  title="ক্লিক করে শুধু এই স্ট্যাটাসের ঘরগুলো হাইলাইট করুন"
                  aria-pressed={isActive}
                >
                  <span className={`ms-code ${cfg.cls}`}>{cfg.label}</span>
                  <span>{cfg.title}</span>
                </button>
              );
            })}

            {LEAVE_TYPE_LEGEND.map((lt) => {
              const isActive = highlightStatus === lt.key;
              return (
                <button
                  key={lt.key}
                  type="button"
                  className={`ms-legend-btn ${isActive ? 'is-active' : ''}`}
                  onClick={() => toggleHighlight(lt.key)}
                  title="ক্লিক করে শুধু এই ধরনের ছুটির ঘরগুলো হাইলাইট করুন"
                  aria-pressed={isActive}
                >
                  <span className={`ms-code ${lt.cls}`}>{lt.label}</span>
                  <span>{lt.title}</span>
                </button>
              );
            })}

            {dailyTotals.sumLeaveBreakdown?.other > 0 && (
              <button
                type="button"
                className={`ms-legend-btn ${highlightStatus === 'leave_other' ? 'is-active' : ''}`}
                onClick={() => toggleHighlight('leave_other')}
                title="ক্লিক করে ম্যানুয়াল বা অন্যান্য ছুটির ঘরগুলো হাইলাইট করুন"
                aria-pressed={highlightStatus === 'leave_other'}
              >
                <span className="ms-code st-leave">LV</span>
                <span>ম্যানুয়াল/অন্যান্য ছুটি</span>
              </button>
            )}

            {['Weekend', 'Weekend Duty'].map((key) => {
              const cfg = STATUS_META[key];
              const isActive = highlightStatus === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`ms-legend-btn ${isActive ? 'is-active' : ''}`}
                  onClick={() => toggleHighlight(key)}
                  title="ক্লিক করে শুধু এই স্ট্যাটাসের ঘরগুলো হাইলাইট করুন"
                  aria-pressed={isActive}
                >
                  <span className={`ms-code ${cfg.cls}`}>{cfg.label}</span>
                  <span>{cfg.title}</span>
                </button>
              );
            })}

            <button
              type="button"
              className={`ms-legend-btn ${highlightStatus === 'half_no_punch' ? 'is-active' : ''}`}
              onClick={() => toggleHighlight('half_no_punch')}
              title="উপরের অংশ ১ম হাফ, নিচের অংশ ২য় হাফ — ক্লিক করে যেসব হাফ-ডে ছুটির অন্য হাফে পাঞ্চ নেই সেগুলো হাইলাইট করুন"
              aria-pressed={highlightStatus === 'half_no_punch'}
            >
              <span className="ms-legend-split" aria-hidden="true">
                <span className="st-absent">A</span>
                <span className="st-halfday">HD</span>
              </span>
              <span>হাফ-ডে পাঞ্চ নেই</span>
            </button>

            <button
              type="button"
              className={`ms-legend-btn ${highlightStatus === 'pending' ? 'is-active' : ''}`}
              onClick={() => toggleHighlight('pending')}
              title="ক্লিক করে অপেক্ষমান লেট ডট থাকা ঘরগুলো হাইলাইট করুন"
              aria-pressed={highlightStatus === 'pending'}
            >
              <span className="ms-legend-dot is-pending" aria-hidden="true" />
              <span>অপেক্ষমান লেট</span>
            </button>

            <button
              type="button"
              className={`ms-legend-btn ${highlightStatus === 'approved_late' ? 'is-active' : ''}`}
              onClick={() => toggleHighlight('approved_late')}
              title="ক্লিক করে যেসব লেট অনুমোদন হয়ে Present হয়েছে সেগুলো হাইলাইট করুন"
              aria-pressed={highlightStatus === 'approved_late'}
            >
              <span className="ms-legend-late-ok" aria-hidden="true">L</span>
              <span>অনুমোদিত লেট</span>
            </button>

            <button
              type="button"
              className={`ms-legend-btn ${highlightStatus === 'adjusted' ? 'is-active' : ''}`}
              onClick={() => toggleHighlight('adjusted')}
              title="ক্লিক করে ম্যানুয়ালি এডিটেড ঘরগুলো হাইলাইট করুন"
              aria-pressed={highlightStatus === 'adjusted'}
            >
              <span className="ms-legend-dot is-adjusted" aria-hidden="true" />
              <span>এডিটেড</span>
            </button>
          </div>

          <div className="ms-legend-actions">
            {highlightStatus && (
              <button
                type="button"
                className="ms-btn is-compact"
                onClick={() => setHighlightStatus(null)}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
                <span>হাইলাইট সরান</span>
              </button>
            )}
            {(onlyPendingLate || onlyWeekendDuty) && (
              <button
                type="button"
                className="ms-btn is-compact is-warn-outline"
                onClick={() => {
                  setOnlyPendingLate(false);
                  setOnlyWeekendDuty(false);
                }}
              >
                সব কর্মী দেখুন
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '0.5rem 0' }} aria-busy="true">
            {[1, 2, 3, 4, 5, 6].map((k) => (
              <div key={k} className="ms-skeleton" />
            ))}
          </div>
        ) : visibleEmployees.length === 0 ? (
          <div className="ms-empty">
            <i className="fas fa-users-slash" aria-hidden="true" />
            <p>কোনো কর্মীর রেকর্ড পাওয়া যায়নি।</p>
            {(department || workLocation || searchTerm || onlyPendingLate || onlyWeekendDuty) && (
              <button
                type="button"
                className="ms-btn"
                onClick={() => {
                  setDepartment('');
                  setWorkLocation('');
                  setSearchTerm('');
                  setOnlyPendingLate(false);
                  setOnlyWeekendDuty(false);
                }}
              >
                ফিল্টার রিসেট করুন
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop & Optional Mobile Matrix Table */}
            <div className="ms-matrix-wrap">
              <table className={`ms-matrix ${highlightStatus ? 'is-filtering' : ''}`}>
                <colgroup>
                  <col className="ms-col-emp" />
                  {daysList.map((d) => (
                    <col key={d.day} className="ms-col-day" />
                  ))}
                  <col className="ms-col-sum" />
                  <col className="ms-col-sum" />
                  <col className="ms-col-sum" />
                  <col className="ms-col-sum" />
                  <col className="ms-col-sum" />
                  <col className="ms-col-net" />
                  <col className="ms-col-hours" />
                </colgroup>
                <thead>
                  <tr>
                    <th className="is-emp-col">কর্মী তথ্য ({visibleEmployees.length})</th>
                    {daysList.map((d) => (
                      <th
                        key={d.day}
                        className={d.isToday ? 'is-today' : d.isFriday ? 'is-friday' : ''}
                        title={`${d.dateStr} (${d.dayNameFull || d.dayName})`}
                      >
                        <div className="ms-day-num">{d.day}</div>
                        <div className="ms-day-name">{d.dayName}</div>
                      </th>
                    ))}
                    <th title="উপস্থিত দিন">P</th>
                    <th title="লেইট দিন">L</th>
                    <th title="অনুপস্থিত দিন">A</th>
                    <th title="ছুটির দিন">LV</th>
                    <th title="মোট উইকেন্ড ডিউটি (শুক্রবারের ডিউটি / ওভারটাইম)">WD</th>
                    <th
                      className="ms-th-net"
                      title="নেট (+/-) = (ফ্রাইডে ডিউটি × 2) − অনুপস্থিত − আনপেইড ছুটি"
                    >
                      <div>Net</div>
                      <div className="ms-th-sub">(+/-)</div>
                    </th>
                    <th title="মোট কর্মঘণ্টা ও ডিউটি ব্যালেন্স (+/-)">ঘণ্টা (+/-)</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEmployees.map((emp) => {
                    const st = statsByEmpId[emp.user_id] || {};
                    const userAtt = attendanceData[emp.user_id] || {};
                    const shiftLabel = `${formatTiming(emp.office_start_time || '09:30:00')} – ${formatTiming(
                      emp.office_end_time || '19:30:00'
                    )}`;

                    return (
                      <tr key={emp.user_id}>
                        <td className="is-emp-col">
                          <Link
                            to={`/profile/${emp.user_id}`}
                            state={{ from: '/attendance/monthly' }}
                            className="ms-emp-name"
                            title={emp.full_name}
                          >
                            {emp.full_name}
                          </Link>
                          <div className="ms-emp-sub">
                            {emp.employee_id}
                            {emp.department ? ` · ${emp.department}` : ''}
                          </div>
                          <div className="ms-emp-shift">
                            শিফট {shiftLabel}
                            {emp.is_night_shift && <span className="ms-night-tag"> · নাইট</span>}
                          </div>
                        </td>

                        {daysList.map((d) => {
                          const isFuture = d.dateStr > todayStr;
                          const record = userAtt[d.dateStr];
                          const rosterMeta = fridayRoster[emp.user_id]?.[d.dateStr];
                          const isRosteredFriday = Boolean(rosterMeta);
                          const isOffDay = d.isFriday && !isRosteredFriday;

                          let status = record?.status;
                          if (!status) {
                            status = isFuture ? (isOffDay ? 'Weekend' : 'Future') : isOffDay ? 'Weekend' : 'Absent';
                          }
                          const cfg = STATUS_META[status] || STATUS_META.Absent;
                          const leaveMeta = status === 'Leave' ? getLeaveTypeMeta(record) : null;
                          const cellCls = leaveMeta ? leaveMeta.cls : cfg.cls;
                          const cellCode = leaveMeta ? leaveMeta.code : cfg.label;
                          const isAdjusted = Boolean(record?.is_manually_adjusted);
                          const isPendingLate = record?.late_approval_status === 'Pending';
                          const isApprovedLate = record?.late_approval_status === 'Approved';
                          const isHalfNoPunch = status === 'Half-Day' && Boolean(record?.half_day_no_punch);
                          const halfSplit = getHalfDaySplit(status, record, isFuture);
                          const lateMins = Number(record?.late_minutes || 0);
                          const lateMinLabel =
                            lateMins > 0 && (isApprovedLate || isPendingLate || status === 'Late' || status === 'Weekend Duty' || status === 'Overtime' || Boolean(halfSplit))
                              ? formatLateCompact(lateMins)
                              : '';
                          const cellSubLabel = halfSplit ? '' : lateMinLabel || (isHalfNoPunch ? '0.5A' : '');

                          const isHighlighted =
                            !highlightStatus ||
                            (highlightStatus === 'pending' && isPendingLate) ||
                            (highlightStatus === 'approved_late' && isApprovedLate) ||
                            (highlightStatus === 'adjusted' && isAdjusted) ||
                            (highlightStatus === 'half_no_punch' && isHalfNoPunch) ||
                            (highlightStatus === 'Leave' && status === 'Leave') ||
                            (leaveMeta && highlightStatus === leaveMeta.key) ||
                            highlightStatus === status;

                          const tooltipLines = [
                            `${emp.full_name} (${d.dateStr})`,
                            `স্ট্যাটাস: ${
                              status === 'Future'
                                ? isRosteredFriday
                                  ? 'নির্ধারিত শুক্রবারের ডিউটি (আসন্ন)'
                                  : 'আসন্ন দিন'
                                : isApprovedLate
                                  ? `${status} (অনুমোদিত লেট)`
                                  : leaveMeta
                                    ? `Leave — ${leaveMeta.bnName}${leaveMeta.paidLabel ? ` (${leaveMeta.paidLabel})` : ''}`
                                    : status
                            }`,
                            halfSplit
                              ? `১ম হাফ (Morning): ${halfSplit.top.text}`
                              : null,
                            halfSplit
                              ? `২য় হাফ (Afternoon): ${halfSplit.bottom.text}`
                              : null,
                            !halfSplit && record?.leave_half_day_period
                              ? `হাফ-ডে ছুটি: ${record.leave_half_day_period === 'Morning' ? '১ম হাফ (Morning)' : '২য় হাফ (Afternoon)'}`
                              : null,
                            isHalfNoPunch ? 'হিসাব: 0.5 ছুটি + 0.5 অনুপস্থিত' : halfSplit && record?.first_in ? 'হিসাব: 0.5 ছুটি + 0.5 উপস্থিত' : null,
                            isRosteredFriday
                              ? `শুক্রবারের ডিউটি রস্টার${rosterMeta?.notes ? `: ${rosterMeta.notes}` : ''}`
                              : null,
                            isPendingLate ? `দেরি -${record.late_minutes || 0}মি. (অনুমোদন বাকি)` : null,
                            isApprovedLate
                              ? `দেরি -${record.late_minutes || 0}মি. (অনুমোদিত${
                                  record.late_approved_by_name ? ` — ${record.late_approved_by_name}` : ''
                                })`
                              : null,
                            lateMins > 0 && halfSplit
                              ? `${halfSplit.period === 'morning' ? '২য় হাফে' : '১ম হাফে'} দেরি -${lateMins}মি.`
                              : null,
                            record?.late_reason ? `কারণ: ${record.late_reason}` : null,
                            record?.late_approval_remark ? `অনুমোদন রিমার্ক: ${record.late_approval_remark}` : null,
                            record?.first_in ? `ইন: ${formatTimeDhaka(record.first_in)}` : null,
                            record?.last_out ? `আউট: ${formatTimeDhaka(record.last_out)}` : null,
                            record?.notes ? `নোট: ${record.notes}` : null,
                            canEditAttendance ? 'ক্লিক করে এডিট বা অনুমোদন করুন' : null
                          ]
                            .filter(Boolean)
                            .join('\n');

                          return (
                            <td
                              key={d.day}
                              onClick={() => handleCellClick(emp, d)}
                              className={`ms-cell ${halfSplit ? 'is-half-split' : cellCls} ${isHighlighted ? 'is-highlighted' : ''} ${cellSubLabel ? 'has-late-min' : ''}`}
                              title={tooltipLines}
                            >
                              {halfSplit ? (
                                <div className="ms-split-cell" aria-label={`১ম হাফ ${halfSplit.top.text}, ২য় হাফ ${halfSplit.bottom.text}`}>
                                  <span className={`ms-split-half is-top ${halfSplit.top.cls}`}>
                                    {halfSplit.top.code}
                                    {lateMinLabel && halfSplit.top.code === 'P' && (
                                      <small className="ms-split-late">{lateMinLabel}</small>
                                    )}
                                  </span>
                                  <span className={`ms-split-half is-bottom ${halfSplit.bottom.cls}`}>
                                    {halfSplit.bottom.code}
                                    {lateMinLabel && halfSplit.bottom.code === 'P' && (
                                      <small className="ms-split-late">{lateMinLabel}</small>
                                    )}
                                  </span>
                                </div>
                              ) : (
                                <>
                                  {cellCode}
                                  {cellSubLabel && (
                                    <span
                                      className={`ms-late-min ${isHalfNoPunch && !lateMinLabel ? 'is-danger' : ''}`}
                                      aria-label={isHalfNoPunch && !lateMinLabel ? 'অন্য হাফে পাঞ্চ নেই' : `${lateMins} মিনিট লেট`}
                                    >
                                      {cellSubLabel}
                                    </span>
                                  )}
                                  {isHalfNoPunch && <span className="ms-dot-no-punch" aria-hidden="true" />}
                                </>
                              )}
                              {isPendingLate && <span className="ms-dot-pending" aria-hidden="true" />}
                              {isApprovedLate && <span className="ms-badge-late-ok" aria-hidden="true">L</span>}
                              {isAdjusted && <span className="ms-dot-adjusted" aria-hidden="true" />}
                            </td>
                          );
                        })}

                        <td className="ms-sum-cell is-p">{st.present}</td>
                        <td
                          className="ms-sum-cell is-l"
                          title={
                            st.approvedLate > 0
                              ? `অননুমোদিত/সাধারণ লেট: ${st.late} | অনুমোদিত লেট: ${st.approvedLate}`
                              : `লেইট: ${st.late}`
                          }
                        >
                          <div>{st.late}</div>
                          {st.approvedLate > 0 && <div className="ms-sum-sub">+{st.approvedLate}</div>}
                        </td>
                        <td className="ms-sum-cell is-a">{st.absent}</td>
                        <td
                          className="ms-sum-cell is-lv"
                          title={formatLeaveBreakdownTooltip(st.leaveBreakdown) || `মোট ছুটি: ${st.leave}`}
                        >
                          {st.leave}
                        </td>
                        <td
                          className={`ms-sum-cell is-wd ${(st.weekendDuty || 0) === 0 ? 'is-zero' : ''}`}
                          title={`ফ্রাইডে ডিউটি: ${st.weekendDuty || 0} (+${st.rosterBonusDays || 0}) | অনুপস্থিত: ${st.absent || 0} | আনপেইড ছুটি: ${st.unpaidLeave || 0} | নেট (+/-): ${formatSignedDays(st.netBalanceDays)}`}
                        >
                          {st.weekendDuty > 0 ? st.weekendDuty : '—'}
                        </td>
                        {(() => {
                          const netDays = roundHalfDays(st.netBalanceDays);
                          const netLabel = formatSignedDays(netDays);
                          const netTone = netDays > 0 ? 'is-pos' : netDays < 0 ? 'is-neg' : 'is-zero';
                          return (
                            <td
                              className={`ms-sum-cell ms-net-cell ${netTone}`}
                              title={`ফ্রাইডে ডিউটি: ${st.weekendDuty || 0} (+${st.rosterBonusDays || 0}) − অনুপস্থিত: ${st.absent || 0} − আনপেইড ছুটি: ${st.unpaidLeave || 0} = ${netLabel}`}
                            >
                              {netLabel}
                            </td>
                          );
                        })()}
                        <td
                          className="ms-hours-cell"
                          title={[
                            `মোট কাজ: ${st.workHours}h | কাঙ্ক্ষিত: ${st.expectedHours}h`,
                            st.preShiftTrimmedMinutes > 0
                              ? `২ ঘণ্টার আগের / Morning ছুটির পাঞ্চ বাদ: ${st.preShiftTrimmedMinutes}মি.`
                              : null,
                            st.missingOutDays > 0
                              ? `আউট-পাঞ্চ মিসিং (বাদ): ${st.missingOutDays} দিন`
                              : null,
                            'শিফটের সর্বোচ্চ ২ ঘণ্টা আগে পর্যন্ত ধরা হয়েছে; পূর্ণ ছুটি, Holiday, Weekend, Absent ও Pending Late বাদ'
                          ]
                            .filter(Boolean)
                            .join('\n')}
                        >
                          <div
                            className={`ms-hours-diff ${
                              st.diffLabel === '--' ? 'is-flat' : st.diffMinutes >= 0 ? 'is-pos' : 'is-neg'
                            }`}
                          >
                            {st.diffLabel}
                          </div>
                          <div className="ms-hours-sub">
                            {st.workHours}h
                            {st.missingOutDays > 0 && (
                              <span className="ms-hours-warn" aria-label={`${st.missingOutDays} দিন আউট-পাঞ্চ মিসিং`}>
                                {' '}· ⚠{st.missingOutDays}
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

            {/* Mobile Card View with Expandable 7-Col Mini Calendar */}
            <div className="ms-mobile-list">
              {visibleEmployees.map((emp) => {
                const st = statsByEmpId[emp.user_id] || {};
                const userAtt = attendanceData[emp.user_id] || {};
                const isExpanded = Boolean(expandedCards[emp.user_id]);

                return (
                  <article key={emp.user_id} className="ms-mcard">
                    <div className="ms-mcard-head">
                      <div style={{ minWidth: 0 }}>
                        <Link
                          to={`/profile/${emp.user_id}`}
                          state={{ from: '/attendance/monthly' }}
                          className="ms-emp-name"
                        >
                          {emp.full_name}
                        </Link>
                        <div className="ms-emp-sub">
                          {emp.employee_id} · {emp.department || '--'} · {emp.work_location || 'Main Office'}
                        </div>
                        <div className="ms-emp-shift">
                          শিফট {formatTiming(emp.office_start_time || '09:30:00')} –{' '}
                          {formatTiming(emp.office_end_time || '19:30:00')}
                          {emp.is_night_shift && <span className="ms-night-tag"> · নাইট</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="ms-btn is-compact"
                        onClick={() => toggleCardExpand(emp.user_id)}
                      >
                        <i className={`fas ${isExpanded ? 'fa-chevron-up' : 'fa-calendar-days'}`} aria-hidden="true" />
                        <span>{isExpanded ? 'বন্ধ' : 'দিনসমূহ'}</span>
                      </button>
                    </div>

                    <div className="ms-mcard-stats">
                      <div>
                        <span className="ms-mstat-label">উপস্থিত</span>
                        <span className="ms-mstat-val" style={{ color: 'var(--success)' }}>{st.present}</span>
                      </div>
                      <div>
                        <span className="ms-mstat-label">লেট</span>
                        <span className="ms-mstat-val" style={{ color: 'var(--warn)' }}>
                          {st.late}
                          {st.approvedLate > 0 && (
                            <span className="ms-sum-sub-inline" title="অনুমোদিত লেট">
                              {' '}
                              (+{st.approvedLate})
                            </span>
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="ms-mstat-label">অনুপস্থিত</span>
                        <span className="ms-mstat-val" style={{ color: 'var(--danger)' }}>{st.absent}</span>
                      </div>
                      <div>
                        <span className="ms-mstat-label">ছুটি</span>
                        <span className="ms-mstat-val" style={{ color: 'var(--brand)' }}>{st.leave}</span>
                      </div>
                      <div>
                        <span className="ms-mstat-label">ডিউটি</span>
                        <span className="ms-mstat-val ms-tone-duty">
                          {st.weekendDuty || 0}
                        </span>
                      </div>
                      <div
                        title={`ফ্রাইডে ডিউটি: ${st.weekendDuty || 0} (+${st.rosterBonusDays || 0}) − অনুপস্থিত: ${st.absent || 0} − আনপেইড ছুটি: ${st.unpaidLeave || 0}`}
                      >
                        <span className="ms-mstat-label">নেট (+/-)</span>
                        <span
                          className={`ms-mstat-val ms-net-val ${
                            roundHalfDays(st.netBalanceDays) > 0
                              ? 'is-pos'
                              : roundHalfDays(st.netBalanceDays) < 0
                                ? 'is-neg'
                                : 'is-zero'
                          }`}
                        >
                          {formatSignedDays(st.netBalanceDays)}
                        </span>
                      </div>
                      <div
                        className="ms-mstat-span-2"
                        title={[
                          `মোট কাজ: ${st.workHours}h | কাঙ্ক্ষিত: ${st.expectedHours}h`,
                          st.preShiftTrimmedMinutes > 0
                            ? `২ ঘণ্টার আগের / Morning ছুটির পাঞ্চ বাদ: ${st.preShiftTrimmedMinutes}মি.`
                            : null,
                          st.missingOutDays > 0
                            ? `আউট-পাঞ্চ মিসিং (বাদ): ${st.missingOutDays} দিন`
                            : null
                        ]
                          .filter(Boolean)
                          .join('\n')}
                      >
                        <span className="ms-mstat-label">ব্যালেন্স</span>
                        <span
                          className="ms-mstat-val"
                          style={{
                            color:
                              st.diffLabel === '--'
                                ? 'var(--text-muted)'
                                : st.diffMinutes >= 0
                                  ? 'var(--success)'
                                  : 'var(--danger)'
                          }}
                        >
                          {st.diffLabel}
                          {st.missingOutDays > 0 && (
                            <span className="ms-hours-warn"> ⚠{st.missingOutDays}</span>
                          )}
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="ms-mini-grid">
                        {daysList.map((d) => {
                          const isFuture = d.dateStr > todayStr;
                          const record = userAtt[d.dateStr];
                          const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[d.dateStr]);
                          const isOffDay = d.isFriday && !isRosteredFriday;
                          let status = record?.status;
                          if (!status) {
                            status = isFuture ? (isOffDay ? 'Weekend' : 'Future') : isOffDay ? 'Weekend' : 'Absent';
                          }
                          const cfg = STATUS_META[status] || STATUS_META.Absent;
                          const leaveMeta = status === 'Leave' ? getLeaveTypeMeta(record) : null;
                          const cellCls = leaveMeta ? leaveMeta.cls : cfg.cls;
                          const cellCode = leaveMeta ? leaveMeta.code : cfg.label;
                          const isPendingLate = record?.late_approval_status === 'Pending';
                          const isApprovedLate = record?.late_approval_status === 'Approved';
                          const isHalfNoPunch = status === 'Half-Day' && Boolean(record?.half_day_no_punch);
                          const halfSplit = getHalfDaySplit(status, record, isFuture);
                          const lateMins = Number(record?.late_minutes || 0);
                          const lateMinLabel =
                            lateMins > 0 && (isApprovedLate || isPendingLate || status === 'Late' || status === 'Weekend Duty' || status === 'Overtime' || Boolean(halfSplit))
                              ? formatLateCompact(lateMins)
                              : '';
                          const cellSubLabel = halfSplit ? '' : lateMinLabel || (isHalfNoPunch ? '0.5A' : '');

                          return (
                            <button
                              key={d.day}
                              type="button"
                              className={`ms-mini-day ms-cell ${halfSplit ? 'is-half-split' : cellCls} ${cellSubLabel ? 'has-late-min' : ''}`}
                              onClick={() => handleCellClick(emp, d)}
                              title={
                                halfSplit
                                  ? `১ম হাফ: ${halfSplit.top.text} | ২য় হাফ: ${halfSplit.bottom.text}`
                                  : leaveMeta
                                    ? `${leaveMeta.bnName}${leaveMeta.paidLabel ? ` (${leaveMeta.paidLabel})` : ''}`
                                    : undefined
                              }
                            >
                              <span className="ms-mini-day-num">{d.day}</span>
                              {halfSplit ? (
                                <span className="ms-mini-split">
                                  <span className={`ms-mini-split-half ${halfSplit.top.cls}`}>{halfSplit.top.code}</span>
                                  <span className={`ms-mini-split-half ${halfSplit.bottom.cls}`}>{halfSplit.bottom.code}</span>
                                </span>
                              ) : (
                                <>
                                  <span className="ms-mini-day-code">{cellCode}</span>
                                  {cellSubLabel && (
                                    <span
                                      className={`ms-late-min ${isHalfNoPunch && !lateMinLabel ? 'is-danger' : ''}`}
                                      aria-label={isHalfNoPunch && !lateMinLabel ? 'অন্য হাফে পাঞ্চ নেই' : `${lateMins} মিনিট লেট`}
                                    >
                                      {cellSubLabel}
                                    </span>
                                  )}
                                  {isHalfNoPunch && <span className="ms-dot-no-punch" aria-hidden="true" />}
                                </>
                              )}
                              {isPendingLate && <span className="ms-dot-pending" aria-hidden="true" />}
                              {isApprovedLate && <span className="ms-badge-late-ok" aria-hidden="true">L</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Dark-Mode-Safe Cell Adjustment & Late Approval Modal */}
      {canEditAttendance && showAdjustModal && adjustCell && (
        <div
          className="ms-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingAdjust && !approvingLate) {
              setShowAdjustModal(false);
            }
          }}
        >
          <div className="ms-modal" role="dialog" aria-modal="true" aria-label="Edit monthly attendance cell">
            <div className="ms-modal-head">
              <div>
                <h2 className="ms-modal-title">
                  <i className="fas fa-pen-to-square" style={{ color: 'var(--brand)' }} aria-hidden="true" />
                  <span>হাজিরা সমন্বয় / এডিট</span>
                </h2>
                <p className="ms-modal-sub">
                  {adjustCell.employee.full_name} ({adjustCell.employee.employee_id}) · {adjustCell.dateStr}
                </p>
              </div>
              <button
                type="button"
                className="ms-modal-close"
                aria-label="Close"
                onClick={() => setShowAdjustModal(false)}
                disabled={submittingAdjust || approvingLate}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveAdjustment}>
              <div className="ms-modal-body">
                <div className="ms-context-box">
                  <div>
                    <strong>{adjustCell.employee.full_name}</strong> ({adjustCell.employee.department || '--'})
                  </div>
                  <div>
                    নির্ধারিত শিফট: {formatTiming(adjustCell.employee.office_start_time || '09:30:00')} –{' '}
                    {formatTiming(adjustCell.employee.office_end_time || '19:30:00')} · সাপ্তাহিক ছুটি: শুক্রবার
                    {adjustCell.isRosteredFriday ? ' (শুক্রবারের ডিউটি নির্ধারিত)' : ''}
                  </div>
                </div>

                {(() => {
                  const rec = adjustCell.currentRecord;
                  if (!rec || rec.status !== 'Leave') return null;
                  const lm = getLeaveTypeMeta(rec);
                  return (
                    <div className={`ms-leave-summary-box ${lm.key === 'leave_unpaid' ? 'is-unpaid' : ''}`}>
                      <div className="ms-half-summary-row">
                        <span className={`ms-code ${lm.cls}`}>{lm.code}</span>
                        <span>
                          <strong>ছুটির ধরন:</strong> {lm.bnName}
                          {lm.paidLabel ? ` (${lm.paidLabel})` : ''}
                        </span>
                      </div>
                      <div className="ms-half-summary-note">
                        {rec.leave_type
                          ? 'এই দিনটি অনুমোদিত ছুটির অন্তর্ভুক্ত। ছুটির ধরন বা তারিখ পরিবর্তন করতে Leave মডিউল ব্যবহার করুন।'
                          : 'এটি ম্যানুয়ালি দেওয়া Leave — কোনো ছুটির আবেদনের সাথে সংযুক্ত নয় (Payroll-এ বিনা বেতন হিসেবে গণ্য হতে পারে)।'}
                      </div>
                    </div>
                  );
                })()}

                {(() => {
                  const split = getHalfDaySplit(
                    adjustCell.currentRecord?.status,
                    adjustCell.currentRecord,
                    adjustCell.dateStr > todayStr
                  );
                  if (!split) return null;
                  return (
                    <div className={`ms-half-summary-box ${split.isNoPunch ? 'is-warn' : ''}`}>
                      <div className="ms-half-summary-row">
                        <span className={`ms-code ${split.top.cls}`}>{split.top.code}</span>
                        <span><strong>১ম হাফ (Morning):</strong> {split.top.text}</span>
                      </div>
                      <div className="ms-half-summary-row">
                        <span className={`ms-code ${split.bottom.cls}`}>{split.bottom.code}</span>
                        <span><strong>২য় হাফ (Afternoon):</strong> {split.bottom.text}</span>
                      </div>
                      <div className="ms-half-summary-note">
                        {split.isNoPunch
                          ? 'পেরোল ও মাসিক হিসাব: 0.5 দিন ছুটি + 0.5 দিন অনুপস্থিত'
                          : adjustCell.currentRecord?.first_in
                            ? 'পেরোল ও মাসিক হিসাব: 0.5 দিন ছুটি + 0.5 দিন উপস্থিত'
                            : 'অন্য হাফের পাঞ্চ এখনো অপেক্ষমাণ'}
                      </div>
                    </div>
                  );
                })()}

                {adjustCell.currentRecord?.late_approval_status === 'Pending' &&
                  (adjustCell.currentRecord?.summary_id || adjustCell.currentRecord?.id) && (
                    <div className="ms-late-approve-box">
                      <div>
                        <strong>দেরিতে উপস্থিতি অনুমোদন বাকি</strong> (-{adjustCell.currentRecord.late_minutes || 0}মি. লেট)
                        {adjustCell.currentRecord.late_reason && (
                          <div style={{ marginTop: '0.2rem', color: 'var(--text-muted)' }}>
                            এমপ্লয়ির কারণ: {adjustCell.currentRecord.late_reason}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="ms-btn is-compact is-success"
                        onClick={handleApproveCellLate}
                        disabled={approvingLate}
                      >
                        <i className={`fas ${approvingLate ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                        <span>Accept (Present)</span>
                      </button>
                    </div>
                  )}

                {adjustCell.currentRecord?.late_approval_status === 'Approved' && (
                  <div className="ms-late-approved-box">
                    <div className="ms-late-approved-head">
                      <span className="ms-legend-late-ok" aria-hidden="true">L</span>
                      <strong>
                        অনুমোদিত লেট (-{adjustCell.currentRecord.late_minutes || 0}মি. দেরি ছিল — Present হিসেবে গণ্য)
                      </strong>
                    </div>
                    {adjustCell.currentRecord.late_reason && (
                      <div>এমপ্লয়ির কারণ: {adjustCell.currentRecord.late_reason}</div>
                    )}
                    {adjustCell.currentRecord.late_approval_remark && (
                      <div>অনুমোদনের রিমার্ক: {adjustCell.currentRecord.late_approval_remark}</div>
                    )}
                    {adjustCell.currentRecord.late_approved_by_name && (
                      <div>অনুমোদনকারী: {adjustCell.currentRecord.late_approved_by_name}</div>
                    )}
                  </div>
                )}

                <div className="ms-seg-group" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adjustForm.mode === 'time'}
                    className={`ms-seg-btn ${adjustForm.mode === 'time' ? 'is-active' : ''}`}
                    onClick={() => setAdjustForm((prev) => ({ ...prev, mode: 'time' }))}
                  >
                    <i className="fas fa-clock" aria-hidden="true" />
                    <span>পাঞ্চ সময় / উপস্থিত</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adjustForm.mode === 'special'}
                    className={`ms-seg-btn ${adjustForm.mode === 'special' ? 'is-active' : ''}`}
                    onClick={() => setAdjustForm((prev) => ({ ...prev, mode: 'special' }))}
                  >
                    <i className="fas fa-calendar-xmark" aria-hidden="true" />
                    <span>পাঞ্চ ছাড়া স্ট্যাটাস</span>
                  </button>
                </div>

                {adjustForm.mode === 'time' ? (
                  <div className="ms-context-box" style={{ gap: '0.6rem' }}>
                    <div className="ms-grid-2">
                      <div className="ms-field">
                        <label className="ms-label">ইন টাইম (Dhaka)</label>
                        <input
                          type="time"
                          className="ms-input"
                          value={adjustForm.firstInTime}
                          onChange={(e) => setAdjustForm((prev) => ({ ...prev, firstInTime: e.target.value }))}
                          required
                        />
                      </div>
                      <div className="ms-field">
                        <label className="ms-label">আউট টাইম (Dhaka)</label>
                        <input
                          type="time"
                          className="ms-input"
                          value={adjustForm.lastOutTime}
                          onChange={(e) => setAdjustForm((prev) => ({ ...prev, lastOutTime: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="ms-live-calc">
                      <span>হিসাবকৃত স্ট্যাটাস:</span>
                      {livePreview ? (
                        <strong className={livePreview.isLate ? 'is-late' : 'is-ok'}>{livePreview.text}</strong>
                      ) : (
                        <span>ইন-টাইম দিলে স্বয়ংক্রিয় হিসাব হবে</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="ms-field">
                    <label className="ms-label">অবস্থা / স্ট্যাটাস</label>
                    <select
                      className="ms-input"
                      value={adjustForm.specialStatus}
                      onChange={(e) => setAdjustForm((prev) => ({ ...prev, specialStatus: e.target.value }))}
                    >
                      <option value="Absent">অনুপস্থিত (Absent)</option>
                      <option value="Present">উপস্থিত (Present)</option>
                      <option value="Weekend">সাপ্তাহিক ছুটি (Weekly Off)</option>
                      <option value="Weekend Duty">শুক্রবারের ডিউটি (Weekend Duty)</option>
                    </select>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {adjustForm.specialStatus === 'Present'
                        ? 'পাঞ্চ ছাড়াই দিনটি উপস্থিত হিসেবে গণনা হবে। Net (+/-) থেকে এক দিন কাটা হবে না।'
                        : 'এই মোডে পাঞ্চ টাইম খালি গণ্য হবে। অনুমোদিত ছুটির জন্য Leave মডিউল ব্যবহার করুন।'}
                    </span>
                  </div>
                )}

                <div className="ms-field">
                  <label className="ms-label">সংশোধনের কারণ ও রিমার্কস (ঐচ্ছিক)</label>
                  <textarea
                    className="ms-textarea"
                    rows="2"
                    placeholder="যেমন: ফিল্ড ভিজিট, পাঞ্চ মিসিং, বা বিশেষ অনুমোদন..."
                    value={adjustForm.notes}
                    onChange={(e) => setAdjustForm((prev) => ({ ...prev, notes: e.target.value }))}
                  />
                </div>
              </div>

              <div className="ms-modal-foot">
                <button
                  type="button"
                  className="ms-btn"
                  onClick={() => setShowAdjustModal(false)}
                  disabled={submittingAdjust || approvingLate}
                >
                  বাতিল
                </button>
                <button type="submit" className="ms-btn is-primary" disabled={submittingAdjust || approvingLate}>
                  <i className={`fas ${submittingAdjust ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                  <span>{submittingAdjust ? 'সেভ হচ্ছে...' : 'পরিবর্তন সেভ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MonthlyAttendanceSheet;
