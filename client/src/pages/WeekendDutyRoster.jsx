import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  getWeekendDutyRoster,
  getWeekendDutyRosterHistory,
  saveWeekendDutyRoster,
  saveMonthlyWeekendDutyRoster,
  copyWeekendDutyRoster,
} from '../services/attendanceService';
import { BRANCHES, normalizeOfficeName } from '../constants/branches';
import { canManageRoster, currentUserFromStorage } from '../utils/pageAccess';
import WeekendDutyNoticeModal from '../components/WeekendDutyNoticeModal';
import {
  DUTY_GROUPS,
  formatClockDhaka,
  formatDateDotBn,
  formatDateOnlyDhakaBn,
  formatDuration,
  formatFridayFull,
  formatFridayShort,
  formatMonthTitle,
  formatTimestampBn,
  getDhakaMonth,
  getDisplayMemberName,
  getDutyGroupLabel,
  getStatusDisplay,
  normalizeHHMM,
  resolveUploadUrl,
  subtractDaysIso,
  toBnDigits,
} from '../utils/weekendDutyUtils';
import '../styles/WeekendDutyRoster.css';

// Build normalized month draft: { [dutyDate]: [{ userId, fullName, employeeId, department, designation, dutyGroup, displayName, shiftStart, shiftEnd, notes }] }
const buildMonthDraft = (monthSchedule = []) => {
  const out = {};
  for (const day of monthSchedule) {
    out[day.date] = (day.entries || []).map((e) => ({
      userId: Number(e.user_id),
      fullName: e.full_name || '',
      employeeId: e.employee_id || '',
      department: e.department || '',
      designation: e.designation || '',
      dutyGroup: e.duty_group || null,
      displayName: e.display_name || '',
      shiftStart: normalizeHHMM(e.roster_shift_start),
      shiftEnd: normalizeHHMM(e.roster_shift_end),
      notes: e.roster_notes || '',
      effectiveStatus: e.effective_status || 'Scheduled',
      firstIn: e.first_in || null,
      lastOut: e.last_out || null,
      workMinutes: e.work_minutes || 0,
    }));
  }
  return out;
};

const serializeMonthDraft = (monthDraft) => {
  const dates = Object.keys(monthDraft || {}).sort();
  return JSON.stringify(
    dates.map((d) => ({
      d,
      e: (monthDraft[d] || []).map((item) => ({
        u: item.userId,
        g: item.dutyGroup || '',
        n: (item.displayName || '').trim(),
      })),
    }))
  );
};

// Build weekly draft map: { [userId]: { dutyGroup, displayName, shiftStart, shiftEnd, notes } }
const buildWeeklyDraft = (employees = []) => {
  const map = {};
  for (const emp of employees) {
    if (emp.is_rostered) {
      map[emp.user_id] = {
        dutyGroup: emp.duty_group || null,
        displayName: emp.display_name || emp.default_short_name || '',
        shiftStart: normalizeHHMM(emp.roster_shift_start),
        shiftEnd: normalizeHHMM(emp.roster_shift_end),
        notes: emp.roster_notes || '',
      };
    }
  }
  return map;
};

const serializeWeeklyDraft = (draftMap) => {
  const keys = Object.keys(draftMap || {})
    .map(Number)
    .sort((a, b) => a - b);
  return JSON.stringify(
    keys.map((id) => ({
      id,
      g: draftMap[id]?.dutyGroup || '',
      dn: (draftMap[id]?.displayName || '').trim(),
      s: draftMap[id]?.shiftStart || '',
      e: draftMap[id]?.shiftEnd || '',
      n: (draftMap[id]?.notes || '').trim(),
    }))
  );
};

const MemberPickerPopover = ({
  employees,
  assignedUserIds,
  onSelect,
  onClose,
  groupLabel,
}) => {
  const [term, setTerm] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const candidates = useMemo(() => {
    const q = term.trim().toLowerCase();
    return (employees || [])
      .filter((emp) => {
        if (assignedUserIds.has(Number(emp.user_id))) return false;
        if (!q) return true;
        return (
          String(emp.full_name || '').toLowerCase().includes(q) ||
          String(emp.employee_id || '').toLowerCase().includes(q) ||
          String(emp.default_short_name || '').toLowerCase().includes(q) ||
          String(emp.department || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [employees, assignedUserIds, term]);

  return (
    <div className="wdr-picker-backdrop" onClick={onClose}>
      <div
        className="wdr-picker-dialog"
        role="dialog"
        aria-label={`${groupLabel} এ কর্মী যুক্ত করুন`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wdr-picker-head">
          <strong>{groupLabel} — কর্মী যুক্ত করুন</strong>
          <button type="button" className="wdr-picker-close" onClick={onClose} aria-label="বন্ধ করুন">
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        </div>
        <div className="wdr-picker-search">
          <i className="fas fa-magnifying-glass" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            className="wdr-input"
            placeholder="নাম, আইডি বা ডিপার্টমেন্ট খুঁজুন..."
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </div>
        <div className="wdr-picker-list">
          {candidates.length === 0 ? (
            <div className="wdr-picker-empty">আর কোনো কর্মী পাওয়া যায়নি</div>
          ) : (
            candidates.map((emp) => {
              const shortPreview = emp.default_short_name || emp.full_name;
              return (
                <button
                  key={emp.user_id}
                  type="button"
                  className="wdr-picker-item"
                  onClick={() => onSelect(emp)}
                >
                  <div className="wdr-picker-item-main">
                    <span className="wdr-picker-name">{emp.full_name}</span>
                    <span className="wdr-picker-meta">
                      {emp.employee_id || '—'}
                      {emp.department ? ` · ${emp.department}` : ''}
                      {emp.default_short_name ? ` · নোটিশ নাম: ${shortPreview}` : ''}
                    </span>
                  </div>
                  <i className="fas fa-plus" aria-hidden="true" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

const WeekendDutyRoster = ({ embedded = false }) => {
  const currentUser = useMemo(() => currentUserFromStorage(), []);
  const canEditRoster = useMemo(() => canManageRoster(currentUser), [currentUser]);
  const queryClient = useQueryClient();
  const currentMonth = useMemo(() => getDhakaMonth(), []);

  const [activeTab, setActiveTab] = useState('monthly'); // monthly | weekly | history
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState('');
  const [noticeOpen, setNoticeOpen] = useState(false);

  // Monthly grid draft + inline states
  const [monthDraft, setMonthDraft] = useState({});
  const [monthUpdateNote, setMonthUpdateNote] = useState('');
  const [savingMonth, setSavingMonth] = useState(false);
  const [pickerTarget, setPickerTarget] = useState(null); // { date, dutyGroup }
  const [editingMember, setEditingMember] = useState(null); // { date, userId, value }
  const [monthSearch, setMonthSearch] = useState('');

  // Weekly detail tab filters & draft
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [viewFilter, setViewFilter] = useState('all'); // all | assigned | worked | missed | off
  const [showAllInWeekly, setShowAllInWeekly] = useState(false);
  const [draftRoster, setDraftRoster] = useState({});
  const [savingWeekly, setSavingWeekly] = useState(false);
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

  const {
    data: historyData,
    isLoading: historyLoading,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: ['weekendDutyRosterHistory'],
    queryFn: getWeekendDutyRosterHistory,
    enabled: activeTab === 'history',
  });

  const activeDate = data?.selectedDate || selectedDate;
  const fridays = useMemo(() => data?.fridays || [], [data?.fridays]);
  const monthSchedule = useMemo(() => data?.monthSchedule || [], [data?.monthSchedule]);
  const noticeMeta = data?.noticeMeta || null;
  const employees = useMemo(() => data?.employees || [], [data?.employees]);
  const departments = useMemo(() => data?.departments || [], [data?.departments]);
  const today = data?.today || '';

  // Sync monthly draft when server data loads for selectedMonth
  const serverMonthDraft = useMemo(() => buildMonthDraft(monthSchedule), [monthSchedule]);
  const serverMonthSerialized = useMemo(
    () => serializeMonthDraft(serverMonthDraft),
    [serverMonthDraft]
  );

  useEffect(() => {
    if (data?.month === selectedMonth) {
      setMonthDraft(buildMonthDraft(data.monthSchedule || []));
    }
  }, [data?.month, data?.monthSchedule, selectedMonth]);

  const isMonthDirty = useMemo(
    () => serializeMonthDraft(monthDraft) !== serverMonthSerialized,
    [monthDraft, serverMonthSerialized]
  );

  // Sync weekly draft when server data loads for activeDate
  const serverWeeklyDraft = useMemo(() => buildWeeklyDraft(employees), [employees]);
  const serverWeeklySerialized = useMemo(
    () => serializeWeeklyDraft(serverWeeklyDraft),
    [serverWeeklyDraft]
  );

  useEffect(() => {
    if (data?.selectedDate) {
      setDraftRoster(buildWeeklyDraft(data.employees || []));
    }
  }, [data?.selectedDate, data?.employees]);

  const isWeeklyDirty = useMemo(
    () => serializeWeeklyDraft(draftRoster) !== serverWeeklySerialized,
    [draftRoster, serverWeeklySerialized]
  );

  const hasAnyUnassignedInMonth = useMemo(() => {
    return Object.values(monthDraft).some((list) =>
      (list || []).some((item) => !item.dutyGroup)
    );
  }, [monthDraft]);

  const confirmDiscardIfDirty = async () => {
    if (!isMonthDirty && !isWeeklyDirty) return true;
    const res = await Swal.fire({
      title: 'অসংরক্ষিত পরিবর্তন রয়েছে',
      text: 'সেভ না করেই চলে যেতে চান?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'হ্যাঁ, বাদ দিন',
      cancelButtonText: 'ফিরে যান',
    });
    return res.isConfirmed;
  };

  const shiftMonth = async (delta) => {
    if (!(await confirmDiscardIfDirty())) return;
    const [y, m] = selectedMonth.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + delta, 15, 12, 0, 0));
    const ym = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(ym);
    setSelectedDate('');
    setViewFilter('all');
    setMonthUpdateNote('');
  };

  const jumpToMonth = async (ym, openNotice = false) => {
    if (ym !== selectedMonth && !(await confirmDiscardIfDirty())) return;
    setSelectedMonth(ym);
    setSelectedDate('');
    setViewFilter('all');
    setActiveTab('monthly');
    if (openNotice) {
      setTimeout(() => setNoticeOpen(true), 250);
    }
  };

  const handleTabChange = async (nextTab) => {
    if (nextTab === activeTab) return;
    if ((activeTab === 'monthly' && isMonthDirty) || (activeTab === 'weekly' && isWeeklyDirty)) {
      if (!(await confirmDiscardIfDirty())) return;
    }
    setActiveTab(nextTab);
    if (nextTab === 'history') refetchHistory();
  };

  const openWeekDetail = async (dateStr) => {
    if (activeTab === 'monthly' && isMonthDirty) {
      if (!(await confirmDiscardIfDirty())) return;
    }
    setSelectedDate(dateStr);
    setViewFilter('all');
    setShowAllInWeekly(false);
    setActiveTab('weekly');
  };

  // Monthly grid actions
  const handleAddMemberToGroup = (emp) => {
    if (!pickerTarget || !canEditRoster) return;
    const { date, dutyGroup } = pickerTarget;
    setMonthDraft((prev) => {
      const existing = prev[date] || [];
      if (existing.some((x) => x.userId === Number(emp.user_id))) return prev;
      const nextItem = {
        userId: Number(emp.user_id),
        fullName: emp.full_name || '',
        employeeId: emp.employee_id || '',
        department: emp.department || '',
        designation: emp.designation || '',
        dutyGroup,
        displayName: emp.default_short_name || emp.full_name || '',
        shiftStart: '',
        shiftEnd: '',
        notes: '',
        effectiveStatus: date > today ? 'Scheduled' : 'Absent',
      };
      return { ...prev, [date]: [...existing, nextItem] };
    });
    setPickerTarget(null);
  };

  const handleRemoveMemberFromDate = (date, userId) => {
    if (!canEditRoster) return;
    setMonthDraft((prev) => ({
      ...prev,
      [date]: (prev[date] || []).filter((x) => x.userId !== userId),
    }));
  };

  const handleCommitDisplayName = () => {
    if (!editingMember) return;
    const { date, userId, value } = editingMember;
    const trimmed = value.trim().slice(0, 60);
    setMonthDraft((prev) => ({
      ...prev,
      [date]: (prev[date] || []).map((item) =>
        item.userId === userId ? { ...item, displayName: trimmed } : item
      ),
    }));
    setEditingMember(null);
  };

  const handleCopyPrevFridayInDraft = (dateStr, idx) => {
    if (!canEditRoster || idx <= 0) return;
    const prevDate = monthSchedule[idx - 1]?.date;
    if (!prevDate) return;
    const sourceItems = monthDraft[prevDate] || [];
    if (sourceItems.length === 0) {
      Swal.fire('খালি', `${formatDateDotBn(prevDate)} তারিখে কোনো ডিউটি তালিকা নেই।`, 'info');
      return;
    }
    setMonthDraft((prev) => ({
      ...prev,
      [dateStr]: sourceItems.map((item) => ({
        ...item,
        effectiveStatus: dateStr > today ? 'Scheduled' : 'Absent',
        firstIn: null,
        lastOut: null,
        workMinutes: 0,
      })),
    }));
  };

  const handleSaveMonth = async () => {
    if (!canEditRoster || savingMonth || monthSchedule.length === 0) return;
    setSavingMonth(true);
    try {
      const schedules = monthSchedule.map((day) => ({
        dutyDate: day.date,
        entries: (monthDraft[day.date] || []).map((item) => ({
          userId: item.userId,
          dutyGroup: item.dutyGroup || null,
          displayName: item.displayName?.trim() || null,
        })),
      }));
      const res = await saveMonthlyWeekendDutyRoster({
        month: selectedMonth,
        schedules,
        updateNote: monthUpdateNote.trim() || undefined,
      });
      setMonthUpdateNote('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekendDutyRoster'] }),
        queryClient.invalidateQueries({ queryKey: ['weekendDutyRosterHistory'] }),
        queryClient.invalidateQueries({ queryKey: ['dailyAttendance'] }),
        queryClient.invalidateQueries({ queryKey: ['monthlyAttendance'] }),
      ]);
      const result = await Swal.fire({
        icon: 'success',
        title: 'রস্টার সংরক্ষিত হয়েছে',
        text: res?.message || 'এখন আপডেটেড নোটিশ ডাউনলোড করতে পারবেন।',
        showCancelButton: true,
        confirmButtonText: 'নোটিশ দেখুন / ডাউনলোড',
        cancelButtonText: 'ঠিক আছে',
      });
      if (result.isConfirmed) setNoticeOpen(true);
    } catch (err) {
      Swal.fire(
        'ত্রুটি',
        err?.response?.data?.message || 'মাসিক ডিউটি রস্টার সেভ করতে সমস্যা হয়েছে।',
        'error'
      );
    } finally {
      setSavingMonth(false);
    }
  };

  // Weekly tab handlers
  const handleSelectFriday = async (dateStr) => {
    if (dateStr === activeDate) return;
    if (isWeeklyDirty && !(await confirmDiscardIfDirty())) return;
    setSelectedDate(dateStr);
    setViewFilter('all');
  };

  const toggleEmployee = useCallback(
    (emp) => {
      if (!canEditRoster) return;
      setDraftRoster((prev) => {
        const next = { ...prev };
        if (next[emp.user_id]) {
          delete next[emp.user_id];
        } else {
          next[emp.user_id] = {
            dutyGroup: emp.duty_group || emp.default_duty_group || 'day_support',
            displayName: emp.display_name || emp.default_short_name || emp.full_name || '',
            shiftStart: normalizeHHMM(emp.roster_shift_start) || '',
            shiftEnd: normalizeHHMM(emp.roster_shift_end) || '',
            notes: emp.roster_notes || '',
          };
        }
        return next;
      });
    },
    [canEditRoster]
  );

  const updateEmployeeField = useCallback(
    (userId, field, value) => {
      if (!canEditRoster) return;
      setDraftRoster((prev) => {
        if (!prev[userId]) return prev;
        return {
          ...prev,
          [userId]: { ...prev[userId], [field]: value },
        };
      });
    },
    [canEditRoster]
  );

  const handleSaveWeekly = async () => {
    if (!canEditRoster || !activeDate || savingWeekly) return;
    setSavingWeekly(true);
    try {
      const entries = Object.entries(draftRoster).map(([userId, meta]) => ({
        userId: Number(userId),
        dutyGroup: meta.dutyGroup || null,
        displayName: meta.displayName?.trim() || null,
        shiftStart: meta.shiftStart || null,
        shiftEnd: meta.shiftEnd || null,
        notes: meta.notes ? meta.notes.trim() : null,
      }));
      const res = await saveWeekendDutyRoster({ dutyDate: activeDate, entries });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekendDutyRoster'] }),
        queryClient.invalidateQueries({ queryKey: ['weekendDutyRosterHistory'] }),
        queryClient.invalidateQueries({ queryKey: ['dailyAttendance'] }),
        queryClient.invalidateQueries({ queryKey: ['monthlyAttendance'] }),
      ]);
      const result = await Swal.fire({
        icon: 'success',
        title: 'সংরক্ষিত হয়েছে',
        text: res?.message || 'শুক্রবারের ডিউটি রস্টার আপডেট হয়েছে।',
        showCancelButton: true,
        confirmButtonText: 'আপডেটেড নোটিশ দেখুন',
        cancelButtonText: 'ঠিক আছে',
      });
      if (result.isConfirmed) setNoticeOpen(true);
    } catch (err) {
      Swal.fire(
        'ত্রুটি',
        err?.response?.data?.message || 'শুক্রবারের ডিউটি রস্টার সেভ করতে সমস্যা হয়েছে।',
        'error'
      );
    } finally {
      setSavingWeekly(false);
    }
  };

  const handleCopyPreviousFriday = async () => {
    if (!canEditRoster || !activeDate || copying) return;
    const prevFriday = subtractDaysIso(activeDate, 7);
    const confirm = await Swal.fire({
      title: 'আগের শুক্রবার থেকে রস্টার কপি করবেন?',
      text: `${formatFridayShort(prevFriday)} (${formatDateDotBn(prevFriday)}) তারিখের ডিউটি তালিকা ${formatFridayShort(activeDate)} তারিখে কপি হবে।`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'হ্যাঁ, কপি করুন',
      cancelButtonText: 'বাতিল',
    });
    if (!confirm.isConfirmed) return;

    setCopying(true);
    try {
      const res = await copyWeekendDutyRoster(prevFriday, activeDate);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekendDutyRoster'] }),
        queryClient.invalidateQueries({ queryKey: ['weekendDutyRosterHistory'] }),
        queryClient.invalidateQueries({ queryKey: ['dailyAttendance'] }),
        queryClient.invalidateQueries({ queryKey: ['monthlyAttendance'] }),
      ]);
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

  // Monthly employee-wise summary (answers "অমুক মাসে কারা রস্টারে ছিল বিস্তারিত?")
  const monthlyEmployeeSummary = useMemo(() => {
    const map = new Map();
    for (const day of monthSchedule) {
      for (const e of day.entries || []) {
        const uid = Number(e.user_id);
        if (!map.has(uid)) {
          map.set(uid, {
            userId: uid,
            fullName: e.full_name,
            displayName: getDisplayMemberName(e),
            employeeId: e.employee_id,
            department: e.department,
            groups: new Set(),
            dates: [],
            worked: 0,
            missed: 0,
          });
        }
        const rec = map.get(uid);
        if (e.duty_group) rec.groups.add(getDutyGroupLabel(e.duty_group));
        rec.dates.push({
          date: day.date,
          dateBn: formatDateDotBn(day.date),
          status: e.effective_status,
        });
        if (['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(e.effective_status)) {
          rec.worked += 1;
        } else if (day.date <= today && e.effective_status === 'Absent') {
          rec.missed += 1;
        }
      }
    }
    const q = monthSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((r) => {
        if (!q) return true;
        return (
          String(r.fullName || '').toLowerCase().includes(q) ||
          String(r.displayName || '').toLowerCase().includes(q) ||
          String(r.employeeId || '').toLowerCase().includes(q) ||
          String(r.department || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.dates.length - a.dates.length || a.fullName.localeCompare(b.fullName));
  }, [monthSchedule, today, monthSearch]);

  // Weekly filtered employees
  const draftAssignedCount = useMemo(() => Object.keys(draftRoster).length, [draftRoster]);

  const weeklyRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const base = employees.filter((emp) => {
      const isDraftAssigned = Boolean(draftRoster[emp.user_id]);
      if (!showAllInWeekly && viewFilter === 'all' && !isDraftAssigned) return false;
      if (department && String(emp.department || '').trim() !== department) return false;
      if (
        workLocation &&
        normalizeOfficeName(emp.work_location).toLowerCase() !== workLocation.toLowerCase()
      ) {
        return false;
      }
      if (term) {
        const match =
          String(emp.full_name || '').toLowerCase().includes(term) ||
          String(emp.employee_id || '').toLowerCase().includes(term) ||
          String(emp.designation || '').toLowerCase().includes(term) ||
          String(emp.display_name || '').toLowerCase().includes(term);
        if (!match) return false;
      }
      if (viewFilter === 'assigned') return isDraftAssigned;
      if (viewFilter === 'off') return !isDraftAssigned;
      if (viewFilter === 'worked') {
        return isDraftAssigned && ['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(emp.effective_status);
      }
      if (viewFilter === 'missed') {
        return isDraftAssigned && activeDate <= today && emp.effective_status === 'Absent';
      }
      return true;
    });
    const order = { day_support: 1, night_support: 2, technician: 3 };
    return base.sort((a, b) => {
      const aOn = draftRoster[a.user_id] ? 0 : 1;
      const bOn = draftRoster[b.user_id] ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      if (aOn === 0) {
        const ga = order[draftRoster[a.user_id]?.dutyGroup] || 9;
        const gb = order[draftRoster[b.user_id]?.dutyGroup] || 9;
        if (ga !== gb) return ga - gb;
      }
      return String(a.full_name || '').localeCompare(String(b.full_name || ''));
    });
  }, [employees, draftRoster, showAllInWeekly, viewFilter, department, workLocation, search, activeDate, today]);

  const kpiCounts = useMemo(() => {
    const total = employees.length;
    const assigned = draftAssignedCount;
    const worked = employees.filter(
      (e) =>
        draftRoster[e.user_id] &&
        ['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(e.effective_status)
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

  const revisionNo = Number(noticeMeta?.revisionNo || 1);
  const updatedDateBn = formatDateOnlyDhakaBn(noticeMeta?.updatedAt);

  const monthTotals = useMemo(() => {
    let assignments = 0;
    let worked = 0;
    let missed = 0;
    for (const day of monthSchedule) {
      assignments += day.assignedCount || 0;
      worked += day.workedCount || 0;
      missed += day.missedCount || 0;
    }
    return { assignments, worked, missed };
  }, [monthSchedule]);

  const effectiveMonthScheduleForNotice = useMemo(() => {
    if (!isMonthDirty) return monthSchedule;
    return monthSchedule.map((day) => ({
      ...day,
      entries: (monthDraft[day.date] || []).map((item) => ({
        user_id: item.userId,
        full_name: item.fullName,
        duty_group: item.dutyGroup,
        display_name: item.displayName,
      })),
    }));
  }, [isMonthDirty, monthSchedule, monthDraft]);

  const pickerAssignedIds = useMemo(() => {
    if (!pickerTarget) return new Set();
    return new Set((monthDraft[pickerTarget.date] || []).map((x) => x.userId));
  }, [pickerTarget, monthDraft]);

  return (
    <div className={`wdr-page ${embedded ? 'is-embedded' : ''}`}>
      {!embedded && (
        <header className="wdr-standalone-header">
          <div>
            <h1 className="wdr-title">শুক্রবারের ডিউটি রস্টার</h1>
            <p className="wdr-subtitle">
              মাসের শুরুতে সহজে পুরো শিডিউল তৈরি করুন, প্রয়োজনে আপডেট করুন ও নোটিশ ডাউনলোড করুন
            </p>
          </div>
          <button
            type="button"
            className="wdr-btn is-primary"
            onClick={() => setNoticeOpen(true)}
            disabled={monthSchedule.length === 0}
          >
            <i className="fas fa-file-arrow-down" aria-hidden="true" />
            <span>নোটিশ দেখুন / ডাউনলোড</span>
          </button>
        </header>
      )}

      {/* Top Controls: Segmented Tabs + Month Navigation */}
      <section className="wdr-control-bar">
        <div className="wdr-tabs" role="tablist" aria-label="রস্টার ভিউ">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'monthly'}
            className={`wdr-tab-btn ${activeTab === 'monthly' ? 'is-active' : ''}`}
            onClick={() => handleTabChange('monthly')}
          >
            মাসিক শিডিউল
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'weekly'}
            className={`wdr-tab-btn ${activeTab === 'weekly' ? 'is-active' : ''}`}
            onClick={() => handleTabChange('weekly')}
          >
            সাপ্তাহিক বিস্তারিত
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={`wdr-tab-btn ${activeTab === 'history' ? 'is-active' : ''}`}
            onClick={() => handleTabChange('history')}
          >
            মাসিক ইতিহাস
          </button>
        </div>

        <div className="wdr-top-right">
          {activeTab !== 'history' && (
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
                  onClick={() => jumpToMonth(currentMonth)}
                >
                  চলতি মাস
                </button>
              )}
            </div>
          )}

          {embedded && activeTab !== 'history' && (
            <button
              type="button"
              className="wdr-btn is-primary"
              onClick={() => setNoticeOpen(true)}
              disabled={monthSchedule.length === 0}
            >
              <i className="fas fa-file-arrow-down" aria-hidden="true" />
              <span>নোটিশ ডাউনলোড</span>
            </button>
          )}
        </div>
      </section>

      {error && activeTab !== 'history' && (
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

      {/* ==================== TAB 1: MONTHLY SCHEDULE ==================== */}
      {activeTab === 'monthly' && (
        <>
          {canEditRoster && isMonthDirty && (
            <div className="wdr-dirty-bar" role="status">
              <div className="wdr-dirty-left">
                <i className="fas fa-circle-info" aria-hidden="true" />
                <span>মাসিক শিডিউলে অসংরক্ষিত পরিবর্তন রয়েছে</span>
                <input
                  type="text"
                  className="wdr-input wdr-update-note-input"
                  placeholder="আপডেট নোট (ঐচ্ছিক, যেমন: ১৮ তারিখে পরিবর্তন)"
                  maxLength={300}
                  value={monthUpdateNote}
                  onChange={(e) => setMonthUpdateNote(e.target.value)}
                />
              </div>
              <div className="wdr-dirty-actions">
                <button
                  type="button"
                  className="wdr-btn"
                  onClick={() => {
                    setMonthDraft(serverMonthDraft);
                    setMonthUpdateNote('');
                  }}
                  disabled={savingMonth}
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  className="wdr-btn is-primary"
                  onClick={handleSaveMonth}
                  disabled={savingMonth}
                >
                  <i className={`fas ${savingMonth ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}`} aria-hidden="true" />
                  <span>{savingMonth ? 'সেভ হচ্ছে...' : 'পুরো মাস সেভ করুন'}</span>
                </button>
              </div>
            </div>
          )}

          <section className="wdr-table-card">
            <div className="wdr-table-headbar">
              <div className="wdr-table-meta">
                <strong>{formatMonthTitle(selectedMonth)}</strong>
                <span aria-hidden="true"> · </span>
                <span>{toBnDigits(monthSchedule.length)}টি শুক্রবার</span>
                <span aria-hidden="true"> · </span>
                <span>মোট {toBnDigits(monthTotals.assignments)}টি ডিউটি</span>
                {monthTotals.worked > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="wdr-text-ok">{toBnDigits(monthTotals.worked)} উপস্থিত</span>
                  </>
                )}
                {monthTotals.missed > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="wdr-text-bad">{toBnDigits(monthTotals.missed)} অনুপস্থিত</span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span>সংস্করণ {toBnDigits(revisionNo)}</span>
                {updatedDateBn && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>আপডেট {updatedDateBn}</span>
                  </>
                )}
              </div>

              {canEditRoster && (
                <div className="wdr-hint-text">
                  নামে ক্লিক করে নোটিশের সংক্ষিপ্ত বাংলা নাম পরিবর্তন করুন
                </div>
              )}
            </div>

            {isLoading && monthSchedule.length === 0 ? (
              <div className="wdr-empty">
                <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                <h3>মাসিক শিডিউল লোড হচ্ছে...</h3>
              </div>
            ) : (
              <div className="wdr-table-wrap wdr-table-wrap--monthly">
                <table className="wdr-table wdr-monthly-table">
                  <thead>
                    <tr>
                      <th style={{ width: 165 }}>তারিখ</th>
                      {DUTY_GROUPS.map((g) => (
                        <th key={g.key}>{g.label}</th>
                      ))}
                      {hasAnyUnassignedInMonth && <th style={{ width: 170 }}>অন্যান্য</th>}
                      <th style={{ width: 120, textAlign: 'right' }}>বিস্তারিত</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthSchedule.map((day, idx) => {
                      const items = monthDraft[day.date] || [];
                      const timeTag = day.isToday ? 'আজ' : day.isFuture ? 'আসন্ন' : 'সম্পন্ন';
                      const unassignedItems = items.filter((x) => !x.dutyGroup);

                      return (
                        <tr key={day.date} className={day.isToday ? 'is-today-row' : ''}>
                          <td>
                            <div className="wdr-date-cell">
                              <strong className="wdr-date-bn">{formatDateDotBn(day.date)}</strong>
                              <span className="wdr-date-meta">
                                {timeTag} · {toBnDigits(items.length)} জন
                              </span>
                              {!day.isFuture && day.assignedCount > 0 && (
                                <span className="wdr-date-meta">
                                  <span className="wdr-text-ok">{toBnDigits(day.workedCount)} উপস্থিত</span>
                                  {day.missedCount > 0 && (
                                    <>
                                      {' · '}
                                      <span className="wdr-text-bad">
                                        {toBnDigits(day.missedCount)} অনুপস্থিত
                                      </span>
                                    </>
                                  )}
                                </span>
                              )}
                            </div>
                          </td>

                          {DUTY_GROUPS.map((g) => {
                            const groupItems = items.filter((x) => x.dutyGroup === g.key);
                            return (
                              <td key={g.key} className="wdr-group-cell">
                                <div className="wdr-member-list">
                                  {groupItems.length === 0 && !canEditRoster && (
                                    <span className="wdr-off-text">—</span>
                                  )}
                                  {groupItems.map((item) => {
                                    const isEditingThis =
                                      editingMember &&
                                      editingMember.date === day.date &&
                                      editingMember.userId === item.userId;
                                    const label = item.displayName || item.fullName;

                                    return isEditingThis ? (
                                      <input
                                        key={item.userId}
                                        type="text"
                                        autoFocus
                                        className="wdr-inline-name-input"
                                        value={editingMember.value}
                                        maxLength={60}
                                        onChange={(e) =>
                                          setEditingMember((prev) => ({
                                            ...prev,
                                            value: e.target.value,
                                          }))
                                        }
                                        onBlur={handleCommitDisplayName}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') handleCommitDisplayName();
                                          if (e.key === 'Escape') setEditingMember(null);
                                        }}
                                        aria-label="নোটিশের নাম"
                                      />
                                    ) : (
                                      <span
                                        key={item.userId}
                                        className={`wdr-member-item ${
                                          !day.isFuture && item.effectiveStatus === 'Absent'
                                            ? 'is-absent'
                                            : ['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(
                                                item.effectiveStatus
                                              )
                                            ? 'is-worked'
                                            : ''
                                        }`}
                                      >
                                        {canEditRoster ? (
                                          <button
                                            type="button"
                                            className="wdr-member-name-btn"
                                            title={`${item.fullName} (${item.employee_id || item.employeeId || '—'}) — নোটিশের নাম বদলাতে ক্লিক করুন`}
                                            onClick={() =>
                                              setEditingMember({
                                                date: day.date,
                                                userId: item.userId,
                                                value: label,
                                              })
                                            }
                                          >
                                            {label}
                                          </button>
                                        ) : (
                                          <Link
                                            to={`/profile/${item.userId}`}
                                            state={{ from: '/attendance/weekend-duty' }}
                                            className="wdr-member-name-link"
                                            title={`${item.fullName}${item.employeeId ? ` (${item.employeeId})` : ''}`}
                                          >
                                            {label}
                                          </Link>
                                        )}
                                        {canEditRoster && (
                                          <button
                                            type="button"
                                            className="wdr-member-remove"
                                            onClick={() => handleRemoveMemberFromDate(day.date, item.userId)}
                                            aria-label={`${label} বাদ দিন`}
                                            title="বাদ দিন"
                                          >
                                            ×
                                          </button>
                                        )}
                                      </span>
                                    );
                                  })}

                                  {canEditRoster && (
                                    <button
                                      type="button"
                                      className="wdr-add-inline-btn"
                                      onClick={() =>
                                        setPickerTarget({ date: day.date, dutyGroup: g.key })
                                      }
                                    >
                                      <i className="fas fa-plus" aria-hidden="true" />
                                      <span>যুক্ত</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            );
                          })}

                          {hasAnyUnassignedInMonth && (
                            <td className="wdr-group-cell">
                              <div className="wdr-member-list">
                                {unassignedItems.length === 0 ? (
                                  <span className="wdr-off-text">—</span>
                                ) : (
                                  unassignedItems.map((item) => (
                                    <span key={item.userId} className="wdr-member-item">
                                      <span>{item.displayName || item.fullName}</span>
                                      {canEditRoster && (
                                        <button
                                          type="button"
                                          className="wdr-member-remove"
                                          onClick={() => handleRemoveMemberFromDate(day.date, item.userId)}
                                          aria-label="বাদ দিন"
                                        >
                                          ×
                                        </button>
                                      )}
                                    </span>
                                  ))
                                )}
                              </div>
                            </td>
                          )}

                          <td style={{ textAlign: 'right' }}>
                            <div className="wdr-row-actions">
                              {canEditRoster && idx > 0 && (
                                <button
                                  type="button"
                                  className="wdr-link-btn"
                                  title="আগের শুক্রবার থেকে কপি করুন"
                                  onClick={() => handleCopyPrevFridayInDraft(day.date, idx)}
                                >
                                  <i className="fas fa-copy" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                className="wdr-link-btn"
                                onClick={() => openWeekDetail(day.date)}
                              >
                                বিস্তারিত
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Mobile stack for Monthly Schedule */}
            <div className="wdr-mobile-list">
              {monthSchedule.map((day, idx) => {
                const items = monthDraft[day.date] || [];
                const timeTag = day.isToday ? 'আজ' : day.isFuture ? 'আসন্ন' : 'সম্পন্ন';
                return (
                  <article key={day.date} className="wdr-mobile-card">
                    <div className="wdr-mobile-top">
                      <div>
                        <strong className="wdr-date-bn">{formatDateDotBn(day.date)}</strong>
                        <span className="wdr-emp-meta">
                          {' '}· {timeTag} · {toBnDigits(items.length)} জন
                        </span>
                      </div>
                      <div className="wdr-row-actions">
                        {canEditRoster && idx > 0 && (
                          <button
                            type="button"
                            className="wdr-link-btn"
                            onClick={() => handleCopyPrevFridayInDraft(day.date, idx)}
                            aria-label="আগের শুক্রবার কপি"
                          >
                            <i className="fas fa-copy" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="wdr-link-btn"
                          onClick={() => openWeekDetail(day.date)}
                        >
                          বিস্তারিত
                        </button>
                      </div>
                    </div>

                    {DUTY_GROUPS.map((g) => {
                      const gItems = items.filter((x) => x.dutyGroup === g.key);
                      return (
                        <div key={g.key} className="wdr-mobile-group">
                          <span className="wdr-mobile-group-label">{g.label}</span>
                          <div className="wdr-member-list">
                            {gItems.map((item) => (
                              <span key={item.userId} className="wdr-member-item">
                                <span>{item.displayName || item.fullName}</span>
                                {canEditRoster && (
                                  <button
                                    type="button"
                                    className="wdr-member-remove"
                                    onClick={() => handleRemoveMemberFromDate(day.date, item.userId)}
                                    aria-label="বাদ দিন"
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            ))}
                            {canEditRoster && (
                              <button
                                type="button"
                                className="wdr-add-inline-btn"
                                onClick={() => setPickerTarget({ date: day.date, dutyGroup: g.key })}
                              >
                                <i className="fas fa-plus" aria-hidden="true" />
                                <span>যুক্ত</span>
                              </button>
                            )}
                            {gItems.length === 0 && !canEditRoster && (
                              <span className="wdr-off-text">—</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </article>
                );
              })}
            </div>
          </section>

          {/* Employee-wise Monthly Roster Summary */}
          <section className="wdr-table-card">
            <div className="wdr-table-headbar">
              <div className="wdr-table-meta">
                <strong>কর্মীভিত্তিক মাসিক তালিকা</strong>
                <span aria-hidden="true"> · </span>
                <span>মোট {toBnDigits(monthlyEmployeeSummary.length)} জন কর্মী</span>
              </div>
              <div className="wdr-search-wrap wdr-search-wrap--compact">
                <i className="fas fa-magnifying-glass wdr-search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="wdr-input"
                  placeholder="কর্মী খুঁজুন..."
                  value={monthSearch}
                  onChange={(e) => setMonthSearch(e.target.value)}
                />
              </div>
            </div>

            {monthlyEmployeeSummary.length === 0 ? (
              <div className="wdr-empty">
                <i className="fas fa-calendar-plus" aria-hidden="true" />
                <h3>এই মাসে এখনো কোনো ডিউটি তালিকা তৈরি হয়নি</h3>
                <p>উপরের টেবিল থেকে প্রতিটি শুক্রবারের দিনে সাপোর্ট, রাতে সাপোর্ট বা টেকনিশিয়ান যুক্ত করুন।</p>
              </div>
            ) : (
              <div className="wdr-table-wrap">
                <table className="wdr-table">
                  <thead>
                    <tr>
                      <th>কর্মী</th>
                      <th>গ্রুপ</th>
                      <th>নির্ধারিত শুক্রবারসমূহ</th>
                      <th style={{ width: 95, textAlign: 'right' }}>মোট দিন</th>
                      <th style={{ width: 95, textAlign: 'right' }}>উপস্থিত</th>
                      <th style={{ width: 105, textAlign: 'right' }}>অনুপস্থিত</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyEmployeeSummary.map((emp) => (
                      <tr key={emp.userId}>
                        <td>
                          <div className="wdr-emp-info">
                            <Link
                              to={`/profile/${emp.userId}`}
                              state={{ from: '/attendance/weekend-duty' }}
                              className="wdr-emp-name"
                            >
                              {emp.fullName}
                            </Link>
                            <span className="wdr-emp-meta">
                              {emp.employeeId || '—'}
                              {emp.displayName && emp.displayName !== emp.fullName
                                ? ` · নোটিশ: ${emp.displayName}`
                                : ''}
                              {emp.department ? ` · ${emp.department}` : ''}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="wdr-emp-meta">
                            {emp.groups.size > 0 ? Array.from(emp.groups).join(', ') : 'অনির্ধারিত'}
                          </span>
                        </td>
                        <td>
                          <div className="wdr-dates-inline">
                            {emp.dates.map((d) => (
                              <button
                                key={d.date}
                                type="button"
                                className={`wdr-date-link ${
                                  d.status === 'Absent' && d.date <= today
                                    ? 'is-absent'
                                    : ['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(d.status)
                                    ? 'is-worked'
                                    : ''
                                }`}
                                onClick={() => openWeekDetail(d.date)}
                              >
                                {d.dateBn}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="num" style={{ textAlign: 'right' }}>
                          {toBnDigits(emp.dates.length)}
                        </td>
                        <td className="num wdr-text-ok" style={{ textAlign: 'right' }}>
                          {toBnDigits(emp.worked)}
                        </td>
                        <td
                          className={`num ${emp.missed > 0 ? 'wdr-text-bad' : 'wdr-off-text'}`}
                          style={{ textAlign: 'right' }}
                        >
                          {toBnDigits(emp.missed)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ==================== TAB 2: WEEKLY DETAIL ==================== */}
      {activeTab === 'weekly' && (
        <>
          <section className="wdr-panel" aria-label="শুক্রবার নির্বাচন">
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
                      <span className="wdr-friday-count">{toBnDigits(fri.assignedCount)} জন ডিউটি</span>
                      {!fri.isFuture && fri.assignedCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{toBnDigits(fri.workedCount)} উপস্থিত</span>
                          {fri.missedCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="wdr-friday-missed">
                                {toBnDigits(fri.missedCount)} অনুপস্থিত
                              </span>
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

          <section className="wdr-kpi-strip" aria-label="নির্বাচিত শুক্রবারের সারসংক্ষেপ">
            <button
              type="button"
              className={`wdr-kpi-btn ${viewFilter === 'assigned' ? 'is-active' : ''}`}
              onClick={() => setViewFilter((prev) => (prev === 'assigned' ? 'all' : 'assigned'))}
            >
              <span className="wdr-kpi-label">নির্ধারিত ডিউটি</span>
              <span className="wdr-kpi-value is-duty">{toBnDigits(kpiCounts.assigned)}</span>
              <span className="wdr-kpi-sub">মোট {toBnDigits(kpiCounts.total)} জন কর্মীর মধ্যে</span>
            </button>

            <button
              type="button"
              className={`wdr-kpi-btn ${viewFilter === 'worked' ? 'is-active' : ''}`}
              onClick={() => setViewFilter((prev) => (prev === 'worked' ? 'all' : 'worked'))}
            >
              <span className="wdr-kpi-label">উপস্থিত (WD)</span>
              <span className="wdr-kpi-value is-present">{toBnDigits(kpiCounts.worked)}</span>
              <span className="wdr-kpi-sub">শুক্রবার পাঞ্চ সম্পন্ন</span>
            </button>

            <button
              type="button"
              className={`wdr-kpi-btn ${viewFilter === 'missed' ? 'is-active' : ''}`}
              onClick={() => setViewFilter((prev) => (prev === 'missed' ? 'all' : 'missed'))}
            >
              <span className="wdr-kpi-label">ডিউটিতে অনুপস্থিত</span>
              <span className="wdr-kpi-value is-absent">{toBnDigits(kpiCounts.missed)}</span>
              <span className="wdr-kpi-sub">
                {activeDate && activeDate > today ? 'আসন্ন তারিখ' : 'নির্ধারিত হয়েও অনুপস্থিত'}
              </span>
            </button>

            <button
              type="button"
              className={`wdr-kpi-btn ${viewFilter === 'off' ? 'is-active' : ''}`}
              onClick={() => {
                setViewFilter((prev) => (prev === 'off' ? 'all' : 'off'));
                setShowAllInWeekly(true);
              }}
            >
              <span className="wdr-kpi-label">সাপ্তাহিক ছুটি</span>
              <span className="wdr-kpi-value">{toBnDigits(kpiCounts.regularOff)}</span>
              <span className="wdr-kpi-sub">সাধারণ শুক্রবার ছুটি</span>
            </button>
          </section>

          {canEditRoster && isWeeklyDirty && (
            <div className="wdr-dirty-bar" role="status">
              <div className="wdr-dirty-left">
                <i className="fas fa-circle-info" aria-hidden="true" />
                <span>
                  {formatFridayFull(activeDate)} — বর্তমানে <strong>{toBnDigits(draftAssignedCount)} জন</strong> সিলেক্টেড (সেভ করা বাকি)
                </span>
              </div>
              <div className="wdr-dirty-actions">
                <button
                  type="button"
                  className="wdr-btn"
                  onClick={() => setDraftRoster(serverWeeklyDraft)}
                  disabled={savingWeekly}
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  className="wdr-btn is-primary"
                  onClick={handleSaveWeekly}
                  disabled={savingWeekly}
                >
                  <i className={`fas ${savingWeekly ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}`} aria-hidden="true" />
                  <span>{savingWeekly ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                </button>
              </div>
            </div>
          )}

          <section className="wdr-toolbar">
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

              <button
                type="button"
                className={`wdr-btn ${showAllInWeekly ? 'is-soft-active' : ''}`}
                onClick={() => {
                  setShowAllInWeekly((v) => !v);
                  setViewFilter('all');
                }}
              >
                {showAllInWeekly ? 'শুধু রস্টার্ড দেখুন' : 'সব কর্মী দেখুন'}
              </button>
            </div>

            {canEditRoster && (
              <div className="wdr-actions">
                <button
                  type="button"
                  className="wdr-btn"
                  onClick={handleCopyPreviousFriday}
                  disabled={!activeDate || copying || savingWeekly}
                >
                  <i className={`fas ${copying ? 'fa-spinner fa-spin' : 'fa-copy'}`} aria-hidden="true" />
                  <span>আগের শুক্রবার কপি</span>
                </button>
                <button
                  type="button"
                  className="wdr-btn is-primary"
                  onClick={handleSaveWeekly}
                  disabled={!isWeeklyDirty || savingWeekly}
                >
                  <i className={`fas ${savingWeekly ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                  <span>{savingWeekly ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                </button>
              </div>
            )}
          </section>

          <section className="wdr-table-card">
            <div className="wdr-table-headbar">
              <div className="wdr-table-meta">
                <strong>{activeDate ? formatFridayFull(activeDate) : 'শুক্রবার'}</strong>
                <span aria-hidden="true"> · </span>
                <span>দেখানো হচ্ছে {toBnDigits(weeklyRows.length)} জন</span>
                <span aria-hidden="true"> · </span>
                <span>নির্ধারিত {toBnDigits(draftAssignedCount)} জন</span>
              </div>
            </div>

            {weeklyRows.length === 0 ? (
              <div className="wdr-empty">
                <i className="fas fa-users" aria-hidden="true" />
                <h3>এই সপ্তাহে কোনো কর্মী পাওয়া যায়নি</h3>
                <p>
                  {showAllInWeekly
                    ? 'ফিল্টার বা সার্চ পরিবর্তন করে আবার দেখুন।'
                    : 'এই শুক্রবারে কাউকে অ্যাসাইন করতে "সব কর্মী দেখুন" অথবা "মাসিক শিডিউল" ট্যাব ব্যবহার করুন।'}
                </p>
              </div>
            ) : (
              <div className="wdr-table-wrap">
                <table className="wdr-table">
                  <thead>
                    <tr>
                      <th style={{ width: 120 }}>ডিউটি</th>
                      <th>কর্মী</th>
                      <th style={{ width: 165 }}>গ্রুপ ও নোটিশ নাম</th>
                      <th>শিফট ও নোট (ঐচ্ছিক)</th>
                      <th style={{ width: 195 }}>হাজিরা অবস্থা</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weeklyRows.map((emp) => {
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
                      const avatarUrl = resolveUploadUrl(emp.profile_pic);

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
                              <span>{isAssigned ? 'ডিউটি' : 'ছুটি'}</span>
                            </button>
                          </td>

                          <td>
                            <div className="wdr-emp-cell">
                              {avatarUrl ? (
                                <img
                                  src={avatarUrl}
                                  alt={emp.full_name}
                                  className="wdr-avatar"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <span className="wdr-avatar-fallback" aria-hidden="true">
                                  {initials}
                                </span>
                              )}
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
                              <div className="wdr-group-edit-col">
                                <select
                                  className="wdr-select wdr-select--sm"
                                  value={draftItem.dutyGroup || ''}
                                  onChange={(e) =>
                                    updateEmployeeField(emp.user_id, 'dutyGroup', e.target.value || null)
                                  }
                                  disabled={!canEditRoster}
                                  aria-label="ডিউটি গ্রুপ"
                                >
                                  <option value="">অনির্ধারিত</option>
                                  {DUTY_GROUPS.map((g) => (
                                    <option key={g.key} value={g.key}>
                                      {g.label}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  className="wdr-note-input wdr-note-input--sm"
                                  placeholder="নোটিশ নাম (বাংলা)"
                                  maxLength={60}
                                  value={draftItem.displayName}
                                  onChange={(e) =>
                                    updateEmployeeField(emp.user_id, 'displayName', e.target.value)
                                  }
                                  disabled={!canEditRoster}
                                  aria-label="নোটিশে দেখানোর নাম"
                                />
                              </div>
                            ) : (
                              <span className="wdr-off-text">—</span>
                            )}
                          </td>

                          <td>
                            {isAssigned ? (
                              <div className="wdr-duty-controls">
                                <div className="wdr-time-pair">
                                  <input
                                    type="time"
                                    className="wdr-time-input"
                                    value={draftItem.shiftStart}
                                    onChange={(e) =>
                                      updateEmployeeField(emp.user_id, 'shiftStart', e.target.value)
                                    }
                                    disabled={!canEditRoster}
                                    aria-label="শুরুর সময়"
                                  />
                                  <span className="wdr-time-sep" aria-hidden="true">–</span>
                                  <input
                                    type="time"
                                    className="wdr-time-input"
                                    value={draftItem.shiftEnd}
                                    onChange={(e) =>
                                      updateEmployeeField(emp.user_id, 'shiftEnd', e.target.value)
                                    }
                                    disabled={!canEditRoster}
                                    aria-label="শেষ সময়"
                                  />
                                </div>
                                <input
                                  type="text"
                                  className="wdr-note-input"
                                  placeholder="নোট (ঐচ্ছিক)"
                                  maxLength={300}
                                  value={draftItem.notes}
                                  onChange={(e) =>
                                    updateEmployeeField(emp.user_id, 'notes', e.target.value)
                                  }
                                  disabled={!canEditRoster}
                                  aria-label="ডিউটি নোট"
                                />
                              </div>
                            ) : (
                              <span className="wdr-off-text">সাপ্তাহিক ছুটি</span>
                            )}
                          </td>

                          <td>
                            <div className="wdr-status-block">
                              <span className={`wdr-status-label ${statusInfo.cls}`}>
                                <i className={`fas ${statusInfo.icon}`} aria-hidden="true" />
                                <span>{statusInfo.label}</span>
                              </span>
                              {emp.first_in || emp.last_out ? (
                                <span className="wdr-time-meta">
                                  {formatClockDhaka(emp.first_in)} – {formatClockDhaka(emp.last_out)}
                                  {Number(emp.work_minutes) > 0
                                    ? ` · ${formatDuration(emp.work_minutes)}`
                                    : ''}
                                </span>
                              ) : emp.leave_type ? (
                                <span className="wdr-time-meta">{emp.leave_type}</span>
                              ) : (
                                <span className="wdr-time-meta">
                                  {activeDate > today ? 'আসন্ন শুক্রবার' : 'পাঞ্চ নেই'}
                                </span>
                              )}
                              {emp.assigned_by_name && isAssigned && (
                                <span className="wdr-time-meta">দায়িত্ব: {emp.assigned_by_name}</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ==================== TAB 3: HISTORY ARCHIVE ==================== */}
      {activeTab === 'history' && (
        <section className="wdr-table-card">
          <div className="wdr-table-headbar">
            <div className="wdr-table-meta">
              <strong>পূর্ববর্তী মাসসমূহের রস্টার ইতিহাস</strong>
              <span aria-hidden="true"> · </span>
              <span>যেকোনো মাসে ক্লিক করে বিস্তারিত ও নোটিশ দেখুন</span>
            </div>
          </div>

          {historyLoading ? (
            <div className="wdr-empty">
              <i className="fas fa-spinner fa-spin" aria-hidden="true" />
              <h3>ইতিহাস লোড হচ্ছে...</h3>
            </div>
          ) : !historyData?.history || historyData.history.length === 0 ? (
            <div className="wdr-empty">
              <i className="fas fa-clock-rotate-left" aria-hidden="true" />
              <h3>কোনো সংরক্ষিত রস্টার পাওয়া যায়নি</h3>
              <p>মাসিক শিডিউল ট্যাব থেকে প্রথম রস্টার তৈরি করুন।</p>
            </div>
          ) : (
            <div className="wdr-table-wrap">
              <table className="wdr-table">
                <thead>
                  <tr>
                    <th>মাস</th>
                    <th style={{ textAlign: 'right' }}>শুক্রবার</th>
                    <th style={{ textAlign: 'right' }}>মোট ডিউটি</th>
                    <th style={{ textAlign: 'right' }}>কর্মী</th>
                    <th style={{ textAlign: 'right' }}>উপস্থিত</th>
                    <th style={{ textAlign: 'right' }}>অনুপস্থিত</th>
                    <th>সর্বশেষ আপডেট</th>
                    <th style={{ width: 190, textAlign: 'right' }}>অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody>
                  {historyData.history.map((item) => (
                    <tr key={item.month}>
                      <td>
                        <div className="wdr-emp-info">
                          <span className="wdr-emp-name">{formatMonthTitle(item.month)}</span>
                          <span className="wdr-emp-meta">
                            সংস্করণ {toBnDigits(item.revisionNo)}
                            {item.lastUpdatedNote ? ` · ${item.lastUpdatedNote}` : ''}
                          </span>
                        </div>
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        {toBnDigits(item.fridaysCount)}
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        {toBnDigits(item.totalAssignments)}
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        {toBnDigits(item.uniqueEmployees)}
                      </td>
                      <td className="num wdr-text-ok" style={{ textAlign: 'right' }}>
                        {toBnDigits(item.workedCount)}
                      </td>
                      <td
                        className={`num ${item.missedCount > 0 ? 'wdr-text-bad' : 'wdr-off-text'}`}
                        style={{ textAlign: 'right' }}
                      >
                        {toBnDigits(item.missedCount)}
                      </td>
                      <td>
                        <span className="wdr-emp-meta">
                          {formatTimestampBn(item.updatedAt)}
                          {item.updatedByName ? ` · ${item.updatedByName}` : ''}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="wdr-row-actions">
                          <button
                            type="button"
                            className="wdr-link-btn"
                            onClick={() => jumpToMonth(item.month, false)}
                          >
                            বিস্তারিত
                          </button>
                          <button
                            type="button"
                            className="wdr-link-btn"
                            onClick={() => jumpToMonth(item.month, true)}
                          >
                            <i className="fas fa-file-arrow-down" aria-hidden="true" />
                            <span>নোটিশ</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Quick Member Picker Modal */}
      {pickerTarget && (
        <MemberPickerPopover
          employees={employees}
          assignedUserIds={pickerAssignedIds}
          groupLabel={getDutyGroupLabel(pickerTarget.dutyGroup)}
          onSelect={handleAddMemberToGroup}
          onClose={() => setPickerTarget(null)}
        />
      )}

      {/* Notice Preview & Download Modal */}
      <WeekendDutyNoticeModal
        open={noticeOpen}
        onClose={() => setNoticeOpen(false)}
        month={selectedMonth}
        monthSchedule={effectiveMonthScheduleForNotice}
        noticeMeta={noticeMeta}
        canEditRoster={canEditRoster}
        onMetaSaved={() => {
          queryClient.invalidateQueries({ queryKey: ['weekendDutyRoster'] });
          queryClient.invalidateQueries({ queryKey: ['weekendDutyRosterHistory'] });
        }}
      />
    </div>
  );
};

export default WeekendDutyRoster;
