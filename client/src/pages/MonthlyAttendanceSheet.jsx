import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import {
  getMonthlyAttendanceMatrix,
  adjustAttendance,
  approveLateArrival
} from '../services/attendanceService';
import { BRANCHES } from '../constants/branches';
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

const STATUS_META = {
  Present: { label: 'P', title: 'উপস্থিত (Present)', cls: 'st-present' },
  Late: { label: 'L', title: 'লেইট (Late)', cls: 'st-late' },
  'Half-Day': { label: 'HD', title: 'হাফ-ডে (Half-Day)', cls: 'st-halfday' },
  Absent: { label: 'A', title: 'অনুপস্থিত (Absent)', cls: 'st-absent' },
  Leave: { label: 'LV', title: 'ছুটি (Leave)', cls: 'st-leave' },
  Weekend: { label: 'W', title: 'সাপ্তাহিক ছুটি', cls: 'st-weekend' },
  'Weekend Duty': { label: 'WD', title: 'উইকেন্ড ডিউটি', cls: 'st-duty' },
  Overtime: { label: 'OT', title: 'ওভারটাইম', cls: 'st-duty' },
  Future: { label: '-', title: 'আসন্ন দিন', cls: 'st-future' }
};

const MonthlyAttendanceSheet = ({ embedded = false }) => {
  const todayStr = useMemo(() => getDhakaTodayStr(), []);
  const currentMonthStr = useMemo(() => getDhakaMonth(), []);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyPendingLate, setOnlyPendingLate] = useState(false);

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
        dayName: dateObj.toLocaleDateString('bn-BD', { weekday: 'short', timeZone: 'UTC' })
      });
    }
    return arr;
  }, [selectedMonth, daysInMonth, todayStr]);

  // Precompute stats per employee cleanly
  const statsByEmpId = useMemo(() => {
    const map = {};
    const parseMins = (tVal, fallback) => {
      if (!tVal) return fallback;
      const [h, m] = String(tVal).split(':').map(Number);
      return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
    };

    for (const emp of employees) {
      const userAttendance = attendanceData[emp.user_id] || {};
      const startMins = parseMins(emp.office_start_time, 9 * 60 + 30);
      const endMins = parseMins(emp.office_end_time, 19 * 60 + 30);
      const dailyShiftMinutes =
        endMins > startMins ? endMins - startMins : 24 * 60 - startMins + endMins || 600;

      let present = 0;
      let late = 0;
      let halfDay = 0;
      let absent = 0;
      let leave = 0;
      let weekend = 0;
      let pendingLate = 0;
      let totalWorkMinutes = 0;
      let totalExpectedMinutes = 0;

      for (const d of daysList) {
        const isFuture = d.dateStr > todayStr;
        const record = userAttendance[d.dateStr];
        const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[d.dateStr]);
        const isOffDay = d.isFriday && !isRosteredFriday;

        if (record?.late_approval_status === 'Pending') {
          pendingLate += 1;
        }

        let status = record?.status;
        if (!status) {
          if (isFuture) continue;
          status = isOffDay ? 'Weekend' : 'Absent';
        }

        const worked = Number(record?.work_minutes || 0);

        if (status === 'Present') present += 1;
        else if (status === 'Late') {
          late += 1;
          present += 1;
        } else if (status === 'Half-Day') {
          halfDay += 1;
          present += 0.5;
        } else if (status === 'Leave') leave += 1;
        else if (status === 'Weekend Duty' || status === 'Overtime') present += 1;
        else if (status === 'Weekend') weekend += 1;
        else if (!isFuture) absent += 1;

        if (worked > 0 && status !== 'Weekend') {
          totalWorkMinutes += worked;
          if (status === 'Overtime' || status === 'Holiday') {
            // extra duty
          } else if (status === 'Half-Day') {
            totalExpectedMinutes += Math.round(dailyShiftMinutes / 2);
          } else {
            totalExpectedMinutes += dailyShiftMinutes;
          }
        }
      }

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
        weekend,
        pendingLate,
        workHours,
        expectedHours,
        diffMinutes,
        diffLabel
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

    for (const emp of searchedEmployees) {
      const st = statsByEmpId[emp.user_id];
      if (!st) continue;
      totalPresent += st.present;
      totalLate += st.late;
      totalAbsent += st.absent;
      totalLeave += st.leave;
      totalPendingLate += st.pendingLate;
    }

    const totalWorkDays = totalPresent + totalAbsent + totalLeave;
    const attendanceRate = totalWorkDays > 0 ? Math.round((totalPresent / totalWorkDays) * 100) : 0;

    return {
      totalEmployees: searchedEmployees.length,
      attendanceRate,
      totalLate,
      totalAbsent,
      totalPendingLate
    };
  }, [searchedEmployees, statsByEmpId]);

  const visibleEmployees = useMemo(() => {
    if (!onlyPendingLate) return searchedEmployees;
    return searchedEmployees.filter((emp) => (statsByEmpId[emp.user_id]?.pendingLate || 0) > 0);
  }, [searchedEmployees, onlyPendingLate, statsByEmpId]);

  const handleCellClick = (emp, dayInfo) => {
    const userAttendance = attendanceData[emp.user_id] || {};
    const record = userAttendance[dayInfo.dateStr] || null;
    const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[dayInfo.dateStr]);
    const isOffDay = dayInfo.isFriday && !isRosteredFriday;

    const inTime = extractDhakaHHMM(record?.first_in);
    const outTime = extractDhakaHHMM(record?.last_out);
    const hasTimes = Boolean(inTime || outTime);
    const isSpecialStatus = ['Absent', 'Weekend', 'Weekend Duty'].includes(record?.status) && !hasTimes;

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

  const handleExportExcel = () => {
    if (visibleEmployees.length === 0) {
      Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
      return;
    }

    const header = ['Employee ID', 'Name', 'Department', 'Location'];
    daysList.forEach((d) => header.push(`${d.day}`));
    header.push('Present', 'Late', 'Absent', 'Leave', 'Total Hours', 'Duty (+/-)');

    const rows = visibleEmployees.map((emp) => {
      const st = statsByEmpId[emp.user_id] || {};
      const userAtt = attendanceData[emp.user_id] || {};
      const row = [emp.employee_id, emp.full_name, emp.department, emp.work_location || ''];
      daysList.forEach((d) => {
        const isFuture = d.dateStr > todayStr;
        const rec = userAtt[d.dateStr];
        const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[d.dateStr]);
        const isOffDay = d.isFriday && !isRosteredFriday;
        let status = rec?.status;
        if (!status) {
          status = isFuture ? (isOffDay ? 'Weekend' : 'Future') : isOffDay ? 'Weekend' : 'Absent';
        }
        const cfg = STATUS_META[status];
        row.push(cfg ? cfg.label : status);
      });
      row.push(st.present ?? 0, st.late ?? 0, st.absent ?? 0, st.leave ?? 0, st.workHours ?? '0.0', st.diffLabel ?? '--');
      return row;
    });

    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Attendance_${selectedMonth}`);
    XLSX.writeFile(wb, `Monthly_Attendance_${selectedMonth}.xlsx`);
  };

  const computeLiveLatePreview = () => {
    if (!adjustForm.firstInTime || !adjustCell) return null;
    const shiftStart = adjustCell.employee.office_start_time || '09:30';
    const [sH, sM] = String(shiftStart).split(':').map(Number);
    const [iH, iM] = String(adjustForm.firstInTime).split(':').map(Number);
    let diffMin = iH * 60 + iM - (sH * 60 + sM);
    if (adjustCell.employee.is_night_shift && diffMin < -720) {
      diffMin += 1440;
    }
    const grace = adjustCell.employee.grace_period_minutes ?? 10;
    if (diffMin > grace) {
      return { isLate: true, text: `Late (+${diffMin} মিনিট দেরি)` };
    }
    return { isLate: false, text: 'Present (সময়মতো উপস্থিত)' };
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
            className="ms-btn is-success"
            onClick={handleExportExcel}
            disabled={loading || visibleEmployees.length === 0}
          >
            <i className="fas fa-file-excel" aria-hidden="true" />
            <span>এক্সেলে এক্সপোর্ট</span>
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
      <section className={`ms-panel ${mobileView === 'cards' ? 'mobile-cards' : 'mobile-matrix'}`}>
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
        </div>

        {/* Compact Legend */}
        <div className="ms-legend">
          <div className="ms-legend-items">
            {['Present', 'Late', 'Half-Day', 'Absent', 'Leave', 'Weekend', 'Weekend Duty'].map((key) => {
              const cfg = STATUS_META[key];
              return (
                <span key={key} className="ms-legend-item">
                  <span className={`ms-code ${cfg.cls}`}>{cfg.label}</span>
                  <span>{cfg.title}</span>
                </span>
              );
            })}
          </div>
          {onlyPendingLate && (
            <button
              type="button"
              className="ms-btn is-compact is-warn-outline"
              onClick={() => setOnlyPendingLate(false)}
            >
              সব কর্মী দেখুন
            </button>
          )}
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
            {(department || workLocation || searchTerm || onlyPendingLate) && (
              <button
                type="button"
                className="ms-btn"
                onClick={() => {
                  setDepartment('');
                  setWorkLocation('');
                  setSearchTerm('');
                  setOnlyPendingLate(false);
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
              <table className="ms-matrix">
                <thead>
                  <tr>
                    <th className="is-emp-col">কর্মী তথ্য</th>
                    <th>শিফট</th>
                    {daysList.map((d) => (
                      <th
                        key={d.day}
                        className={d.isToday ? 'is-today' : d.isFriday ? 'is-friday' : ''}
                        title={`${d.dateStr} (${d.dayName})`}
                      >
                        <div className="ms-day-num">{d.day}</div>
                        <div className="ms-day-name">{d.dayName}</div>
                      </th>
                    ))}
                    <th title="উপস্থিত দিন">P</th>
                    <th title="লেইট দিন">L</th>
                    <th title="অনুপস্থিত দিন">A</th>
                    <th title="ছুটির দিন">LV</th>
                    <th title="মোট কর্মঘণ্টা ও ডিউটি ব্যালেন্স (+/-)">ঘণ্টা (+/-)</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEmployees.map((emp) => {
                    const st = statsByEmpId[emp.user_id] || {};
                    const userAtt = attendanceData[emp.user_id] || {};

                    return (
                      <tr key={emp.user_id}>
                        <td className="is-emp-col">
                          <Link
                            to={`/profile/${emp.user_id}`}
                            state={{ from: '/attendance/monthly' }}
                            className="ms-emp-name"
                          >
                            {emp.full_name}
                          </Link>
                          <div className="ms-emp-sub">
                            {emp.employee_id} · {emp.department || '--'}
                          </div>
                        </td>

                        <td className="ms-shift-cell">
                          <div>
                            {formatTiming(emp.office_start_time || '09:30:00')} –{' '}
                            {formatTiming(emp.office_end_time || '19:30:00')}
                          </div>
                          {emp.is_night_shift && (
                            <div style={{ color: '#7c3aed', fontWeight: 600 }}>নাইট</div>
                          )}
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
                          const isAdjusted = Boolean(record?.is_manually_adjusted);
                          const isPendingLate = record?.late_approval_status === 'Pending';

                          const tooltipLines = [
                            `${emp.full_name} (${d.dateStr})`,
                            `স্ট্যাটাস: ${status === 'Future' ? (isRosteredFriday ? 'নির্ধারিত শুক্রবারের ডিউটি (আসন্ন)' : 'আসন্ন দিন') : status}`,
                            isRosteredFriday ? `শুক্রবারের ডিউটি রস্টার${rosterMeta?.notes ? `: ${rosterMeta.notes}` : ''}` : null,
                            isPendingLate ? `দেরি +${record.late_minutes || 0}মি. (অনুমোদন বাকি)` : null,
                            record?.late_reason ? `কারণ: ${record.late_reason}` : null,
                            record?.first_in ? `ইন: ${formatTimeDhaka(record.first_in)}` : null,
                            record?.last_out ? `আউট: ${formatTimeDhaka(record.last_out)}` : null,
                            record?.notes ? `নোট: ${record.notes}` : null,
                            'ক্লিক করে এডিট বা অনুমোদন করুন'
                          ]
                            .filter(Boolean)
                            .join('\n');

                          return (
                            <td
                              key={d.day}
                              onClick={() => handleCellClick(emp, d)}
                              className={`ms-cell ${cfg.cls}`}
                              title={tooltipLines}
                            >
                              {cfg.label}
                              {isPendingLate && <span className="ms-dot-pending" aria-hidden="true" />}
                              {isAdjusted && <span className="ms-dot-adjusted" aria-hidden="true" />}
                            </td>
                          );
                        })}

                        <td className="ms-sum-cell is-p">{st.present}</td>
                        <td className="ms-sum-cell is-l">{st.late}</td>
                        <td className="ms-sum-cell is-a">{st.absent}</td>
                        <td className="ms-sum-cell is-lv">{st.leave}</td>
                        <td
                          className="ms-hours-cell"
                          title={`মোট কাজ: ${st.workHours}h | কাঙ্ক্ষিত: ${st.expectedHours}h`}
                        >
                          <div
                            className={`ms-hours-diff ${
                              st.diffLabel === '--' ? 'is-flat' : st.diffMinutes >= 0 ? 'is-pos' : 'is-neg'
                            }`}
                          >
                            {st.diffLabel}
                          </div>
                          <div className="ms-hours-sub">{st.workHours}h</div>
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
                        <span className="ms-mstat-val" style={{ color: 'var(--warn)' }}>{st.late}</span>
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
                          const isPendingLate = record?.late_approval_status === 'Pending';

                          return (
                            <button
                              key={d.day}
                              type="button"
                              className={`ms-mini-day ms-cell ${cfg.cls}`}
                              onClick={() => handleCellClick(emp, d)}
                            >
                              <span className="ms-mini-day-num">{d.day}</span>
                              <span className="ms-mini-day-code">{cfg.label}</span>
                              {isPendingLate && <span className="ms-dot-pending" aria-hidden="true" />}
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
      {showAdjustModal && adjustCell && (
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

                {adjustCell.currentRecord?.late_approval_status === 'Pending' &&
                  (adjustCell.currentRecord?.summary_id || adjustCell.currentRecord?.id) && (
                    <div className="ms-late-approve-box">
                      <div>
                        <strong>দেরিতে উপস্থিতি অনুমোদন বাকি</strong> (+{adjustCell.currentRecord.late_minutes || 0}মি. লেট)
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
                    <span>অনুপস্থিত / সাপ্তাহিক ছুটি</span>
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
                      <option value="Weekend">সাপ্তাহিক ছুটি (Weekly Off)</option>
                      <option value="Weekend Duty">শুক্রবারের ডিউটি (Weekend Duty)</option>
                    </select>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      এই মোডে পাঞ্চ টাইম খালি গণ্য হবে। অনুমোদিত ছুটির জন্য Leave মডিউল ব্যবহার করুন।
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
