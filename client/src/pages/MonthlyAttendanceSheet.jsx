import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import { getMonthlyAttendanceMatrix, adjustAttendance } from '../services/attendanceService';

const getDhakaMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return year && month ? `${year}-${month}` : new Date().toISOString().slice(0, 7);
};

const STATUS_CONFIG = {
  Present: { label: 'P', title: 'উপস্থিত (Present)', bg: '#d1e7dd', color: '#0f5132', border: '#badbcc' },
  Late: { label: 'L', title: 'লেইট (Late)', bg: '#fff3cd', color: '#664d03', border: '#ffecb5' },
  'Half-Day': { label: 'HD', title: 'হাফ-ডে (Half-Day)', bg: '#cff4fc', color: '#055160', border: '#b6effb' },
  Absent: { label: 'A', title: 'অনুপস্থিত (Absent)', bg: '#f8d7da', color: '#842029', border: '#f5c2c7' },
  Leave: { label: 'LV', title: 'ছুটি (Leave)', bg: '#e2d9f3', color: '#432874', border: '#d3c4ed' },
  Weekend: { label: 'W', title: 'সাপ্তাহিক ছুটি (Weekend)', bg: '#e9ecef', color: '#6c757d', border: '#dee2e6' },
  'Weekend Duty': { label: 'WD', title: 'উইকেন্ড ডিউটি (Weekend Duty)', bg: '#d1c4e9', color: '#311b92', border: '#b39ddb' },
  Future: { label: '-', title: 'আসন্ন দিন (Upcoming)', bg: '#f8f9fa', color: '#adb5bd', border: '#e9ecef' }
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

const MonthlyAttendanceSheet = () => {
  const todayStr = useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()), []);
  const currentMonthStr = useMemo(() => getDhakaMonth(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);

  const handleShiftMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1, 12, 0, 0));
    const newY = d.getUTCFullYear();
    const newM = String(d.getUTCMonth() + 1).padStart(2, '0');
    setSelectedMonth(`${newY}-${newM}`);
  };
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [loading, setLoading] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [attendanceData, setAttendanceData] = useState({});
  const [daysInMonth, setDaysInMonth] = useState(30);

  // Quick Adjustment Modal
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustCell, setAdjustCell] = useState(null); // { employee, dateStr, dayNum, currentRecord }
  const [adjustForm, setAdjustForm] = useState({
    status: 'Present',
    firstInTime: '',
    lastOutTime: '',
    notes: ''
  });
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  const fetchMatrix = async () => {
    setLoading(true);
    try {
      const res = await getMonthlyAttendanceMatrix({
        month: selectedMonth,
        department,
        workLocation,
        search: searchTerm
      });
      if (res.success) {
        setEmployees(res.employees || []);
        setAttendanceData(res.attendance || {});
        setDaysInMonth(res.daysInMonth || 30);
      }
    } catch (err) {
      console.error('Error loading monthly matrix:', err);
      Swal.fire('ত্রুটি!', 'মাসিক হাজিরা শিট লোড করতে ব্যর্থ হয়েছে।', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMatrix();
  }, [selectedMonth, department, workLocation]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchMatrix();
  };

  // Helper to construct day list [1, 2, 3, ... daysInMonth]
  const daysList = useMemo(() => {
    const arr = [];
    const [year, month] = selectedMonth.split('-').map(Number);
    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(year, month - 1, day);
      const dayOfWeek = dateObj.getDay(); // 0 = Sun, 5 = Fri
      const dateStr = `${selectedMonth}-${String(day).padStart(2, '0')}`;
      arr.push({
        day,
        dateStr,
        isFriday: dayOfWeek === 5,
        dayOfWeek,
        dayNameEnglish: dateObj.toLocaleDateString('en-US', { weekday: 'long' }),
        dayName: dateObj.toLocaleDateString('bn-BD', { weekday: 'short' })
      });
    }
    return arr;
  }, [selectedMonth, daysInMonth]);

  // Click on a cell to adjust
  const handleCellClick = (emp, dayInfo) => {
    const userAttendance = attendanceData[emp.user_id] || {};
    const record = userAttendance[dayInfo.dateStr] || null;

    const userWeeklyOff = (emp.weekly_off || 'Friday').trim().toLowerCase();
    const isOffDay = dayInfo.isFriday || (dayInfo.dayNameEnglish && dayInfo.dayNameEnglish.toLowerCase() === userWeeklyOff);

    let defaultStatus = isOffDay ? 'Weekend' : 'Absent';
    if (record?.status) {
      defaultStatus = record.status;
    }

    let inTime = '';
    let outTime = '';
    if (record?.first_in) {
      const d = new Date(record.first_in);
      inTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    if (record?.last_out) {
      const d = new Date(record.last_out);
      outTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }

    // Determine entry mode: 'time' if times exist or status was present/late, else 'special' (absent/weekend)
    const hasTimes = Boolean(inTime || outTime);
    const isSpecialStatus = ['Absent', 'Weekend'].includes(record?.status) && !hasTimes;
    const initialMode = isSpecialStatus ? 'special' : 'time';

    setAdjustCell({
      employee: emp,
      dateStr: dayInfo.dateStr,
      dayNum: dayInfo.day,
      currentRecord: record
    });

    setAdjustForm({
      mode: initialMode, // 'time' (অফিস উপস্থিতি/পাঞ্চ) or 'special' (অনুপস্থিত/সাপ্তাহিক ছুটি)
      specialStatus: isSpecialStatus ? record.status : (isOffDay ? 'Weekend' : 'Absent'),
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
      // In time mode, if user entered times, status will be auto-calculated by backend.
      // In special mode, send the selected status (Leave/Absent/Weekend) with empty times.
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
        fetchMatrix(); // Refresh matrix
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'আপডেট করা সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setSubmittingAdjust(false);
    }
  };

  // Calculate monthly stats per employee
  const getEmployeeStats = (empId) => {
    const userAttendance = attendanceData[empId] || {};
    const emp = employees.find(e => e.user_id === empId);
    const userWeeklyOff = (emp?.weekly_off || 'Friday').trim().toLowerCase();

    let present = 0;
    let late = 0;
    let halfDay = 0;
    let absent = 0;
    let leave = 0;
    let weekend = 0;
    let totalWorkMinutes = 0;
    let totalExpectedMinutes = 0;

    // Daily expected shift minutes from employee schedule (handles night shift)
    const parseMins = (t, fallback) => {
      if (!t) return fallback;
      const [h, m] = String(t).split(':').map(Number);
      return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
    };
    const startMins = parseMins(emp?.office_start_time, 9 * 60 + 30);
    const endMins = parseMins(emp?.office_end_time, 19 * 60 + 30);
    const dailyShiftMinutes = endMins > startMins
      ? (endMins - startMins)
      : ((24 * 60 - startMins) + endMins) || 600;

    daysList.forEach(({ dateStr, isFriday, dayNameEnglish }) => {
      const isFuture = dateStr > todayStr;
      const record = userAttendance[dateStr];
      const isOffDay = isFriday || (dayNameEnglish && dayNameEnglish.toLowerCase() === userWeeklyOff);

      let status = record?.status;
      if (!status) {
        if (isFuture) {
          // Future dates with no record are upcoming, not absent
          return;
        }
        status = isOffDay ? 'Weekend' : 'Absent';
      }

      const worked = Number(record?.work_minutes || 0);

      if (status === 'Present') present++;
      else if (status === 'Late') { late++; present++; }
      else if (status === 'Half-Day') { halfDay++; present += 0.5; }
      else if (status === 'Leave') leave++;
      else if (status === 'Weekend Duty') present++;
      else if (status === 'Weekend') weekend++;
      else if (!isFuture) absent++;

      // 'Weekend' means a short off-day visit (not a full duty day); it is not counted.
      if (worked > 0 && status !== 'Weekend') {
        totalWorkMinutes += worked;
        if (status === 'Overtime' || status === 'Holiday') {
          // Holiday / overtime work is extra duty
        } else if (status === 'Half-Day') {
          totalExpectedMinutes += Math.round(dailyShiftMinutes / 2);
        } else {
          totalExpectedMinutes += dailyShiftMinutes;
        }
      }
    });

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

    return { present, late, halfDay, absent, leave, weekend, workHours, expectedHours, diffMinutes, diffLabel };
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (employees.length === 0) {
      Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
      return;
    }

    const header = ['Employee ID', 'Name', 'Department', 'Location'];
    daysList.forEach(d => header.push(`${d.day}`));
    header.push('Present', 'Late', 'Absent', 'Leave', 'Total Hours', 'Duty (+/-)');

    const rows = employees.map(emp => {
      const stats = getEmployeeStats(emp.user_id);
      const userAtt = attendanceData[emp.user_id] || {};
      const userWeeklyOff = (emp.weekly_off || 'Friday').trim().toLowerCase();
      const row = [emp.employee_id, emp.full_name, emp.department, emp.work_location || ''];
      daysList.forEach(d => {
        const isFuture = d.dateStr > todayStr;
        const rec = userAtt[d.dateStr];
        const isOffDay = d.isFriday || (d.dayNameEnglish && d.dayNameEnglish.toLowerCase() === userWeeklyOff);
        let st = rec?.status;
        if (!st) {
          st = isFuture ? (isOffDay ? 'W' : '-') : (isOffDay ? 'W' : 'A');
        }
        const cfg = STATUS_CONFIG[st];
        row.push(cfg ? cfg.label : st);
      });
      row.push(stats.present, stats.late, stats.absent, stats.leave, stats.workHours, stats.diffLabel);
      return row;
    });

    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Attendance_${selectedMonth}`);
    XLSX.writeFile(wb, `Monthly_Attendance_${selectedMonth}.xlsx`);
  };

  return (
    <div className="attendance-dashboard-container py-4 px-3 px-md-4">
      {/* Header */}
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center mb-4 gap-3">
        <div>
          <h2 className="fw-bold mb-1" style={{ color: 'var(--text-primary)' }}>
            <i className="fas fa-calendar-alt text-primary me-2"></i>
            মাসিক হাজিরা শিট ও অ্যাডজাস্টমেন্ট
          </h2>
          <p className="text-muted mb-0 small">
            পুরো মাসের সকল কর্মীর হাজিরা ম্যাট্রিক্স দেখুন, সরাসরি ক্লিক করে এডিট ও সংশোধন করুন
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/attendance" className="btn btn-outline-secondary">
            <i className="fas fa-clock me-1"></i> দৈনিক ড্যাশবোর্ড
          </Link>
          <button onClick={handleExportExcel} className="btn btn-success">
            <i className="fas fa-file-excel me-1"></i> এক্সেলে এক্সপোর্ট
          </button>
        </div>
      </div>

      {/* Filter Card */}
      <div className="card shadow-sm border-0 mb-4" style={{ backgroundColor: 'var(--card-bg)' }}>
        <div className="card-body p-3">
          <form onSubmit={handleSearchSubmit} className="row g-2 align-items-end">
            <div className="col-12 col-md-5 col-lg-4">
              <label className="form-label small fw-semibold text-muted mb-1 d-flex justify-content-between align-items-center">
                <span>মাস নির্বাচন করুন</span>
                {selectedMonth === currentMonthStr && (
                  <span className="badge bg-primary-subtle text-primary border border-primary-subtle" style={{ fontSize: '0.72rem' }}>চলতি মাস</span>
                )}
              </label>
              <div className="input-group">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => handleShiftMonth(-1)}
                  title="পূর্ববর্তী মাস"
                >
                  <i className="fas fa-chevron-left"></i>
                </button>
                <input
                  type="month"
                  className="form-control text-center fw-medium"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => handleShiftMonth(1)}
                  title="পরবর্তী মাস"
                >
                  <i className="fas fa-chevron-right"></i>
                </button>
                <button
                  type="button"
                  className={`btn ${selectedMonth === currentMonthStr ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => setSelectedMonth(currentMonthStr)}
                  title="চলতি মাসে যান"
                >
                  চলতি মাস
                </button>
              </div>
            </div>
            <div className="col-6 col-md-3 col-lg-2">
              <label className="form-label small fw-semibold text-muted mb-1">বিভাগ (Department)</label>
              <select
                className="form-select"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                <option value="">সকল বিভাগ</option>
                <option value="IT">IT</option>
                <option value="Support">Support</option>
                <option value="Billing">Billing</option>
                <option value="Accounts">Accounts</option>
                <option value="HR">HR</option>
                <option value="Marketing">Marketing</option>
                <option value="Operations">Operations</option>
              </select>
            </div>
            <div className="col-6 col-md-4 col-lg-3">
              <label className="form-label small fw-semibold text-muted mb-1">অফিস লোকেশন</label>
              <select
                className="form-select"
                value={workLocation}
                onChange={(e) => setWorkLocation(e.target.value)}
              >
                <option value="">সকল অফিস</option>
                <option value="Khulna Main Office">Khulna Main Office</option>
                <option value="Sonadanga Office">Sonadanga Office</option>
                <option value="Boyra Office">Boyra Office</option>
              </select>
            </div>
            <div className="col-12 col-md-12 col-lg-3">
              <label className="form-label small fw-semibold text-muted mb-1">কর্মী অনুসন্ধান</label>
              <div className="input-group">
                <input
                  type="text"
                  className="form-control"
                  placeholder="নাম বা আইডি লিখুন..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                <button type="submit" className="btn btn-primary">
                  <i className="fas fa-search me-1"></i> খুঁজুন
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Status Legend */}
      <div className="d-flex flex-wrap gap-2 align-items-center mb-3 p-2 bg-light rounded border">
        <span className="small fw-bold text-muted me-2">সংকেত (Legend):</span>
        {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
          <div key={key} className="d-flex align-items-center gap-1 small me-2">
            <span
              style={{
                display: 'inline-block',
                width: '24px',
                height: '24px',
                lineHeight: '24px',
                textAlign: 'center',
                backgroundColor: cfg.bg,
                color: cfg.color,
                border: `1px solid ${cfg.border}`,
                borderRadius: '4px',
                fontWeight: 'bold',
                fontSize: '11px'
              }}
            >
              {cfg.label}
            </span>
            <span className="text-secondary" style={{ fontSize: '12px' }}>{cfg.title}</span>
          </div>
        ))}
        <span className="ms-auto small text-muted fst-italic">
          <i className="fas fa-info-circle me-1 text-primary"></i>যে কোনো তারিখের ঘরে ক্লিক করে সরাসরি স্ট্যাটাস বা সময় এডিট করুন
        </span>
      </div>

      {/* Matrix Table */}
      <div className="card shadow-sm border-0" style={{ backgroundColor: 'var(--card-bg)' }}>
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center py-5">
              <div className="spinner-border text-primary" role="status"></div>
              <p className="mt-2 text-muted">মাসিক ডেটা লোড হচ্ছে...</p>
            </div>
          ) : employees.length === 0 ? (
            <div className="text-center py-5 text-muted">
              <i className="fas fa-users-slash fa-3x mb-3 text-secondary opacity-50"></i>
              <p className="mb-0">কোনো কর্মীর রেকর্ড পাওয়া যায়নি।</p>
            </div>
          ) : (
            <div className="table-responsive" style={{ maxHeight: '72vh' }}>
              <table className="table table-bordered table-hover align-middle mb-0" style={{ fontSize: '13px' }}>
                <thead className="table-dark sticky-top" style={{ zIndex: 10 }}>
                  <tr>
                    <th style={{ minWidth: '180px', position: 'sticky', left: 0, zIndex: 11, backgroundColor: '#212529' }}>
                      কর্মী তথ্য
                    </th>
                    <th style={{ minWidth: '90px' }} className="text-center">শিফট</th>
                    {daysList.map(d => (
                      <th
                        key={d.day}
                        className={`text-center px-1 ${d.isFriday ? 'bg-secondary bg-opacity-50 text-warning' : ''}`}
                        style={{ minWidth: '34px', width: '34px' }}
                        title={`${d.dateStr} (${d.dayName})`}
                      >
                        <div style={{ fontSize: '12px', lineHeight: 1 }}>{d.day}</div>
                        <div style={{ fontSize: '9px', opacity: 0.8 }}>{d.dayName}</div>
                      </th>
                    ))}
                    <th className="text-center bg-success text-white" style={{ minWidth: '45px' }} title="উপস্থিত দিন">P</th>
                    <th className="text-center bg-warning text-dark" style={{ minWidth: '45px' }} title="লেইট দিন">L</th>
                    <th className="text-center bg-danger text-white" style={{ minWidth: '45px' }} title="অনুপস্থিত দিন">A</th>
                    <th className="text-center bg-info text-dark" style={{ minWidth: '45px' }} title="ছুটির দিন">LV</th>
                    <th className="text-center bg-primary text-white" style={{ minWidth: '80px' }} title="নির্ধারিত ডিউটির তুলনায় কম/বেশি (+/-) ও মোট কর্মঘণ্টা">ঘণ্টা (+/-)</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((emp) => {
                    const stats = getEmployeeStats(emp.user_id);
                    const userAtt = attendanceData[emp.user_id] || {};

                    return (
                      <tr key={emp.user_id}>
                        {/* Sticky Employee Name Column */}
                        <td
                          style={{
                            position: 'sticky',
                            left: 0,
                            zIndex: 5,
                            backgroundColor: 'var(--card-bg, #fff)'
                          }}
                        >
                          <div className="fw-bold text-dark text-truncate" style={{ maxWidth: '170px' }}>
                            {emp.full_name}
                          </div>
                          <div className="small text-muted" style={{ fontSize: '11px' }}>
                            {emp.employee_id} • {emp.department}
                          </div>
                        </td>

                        {/* Shift Info */}
                        <td className="text-center" style={{ fontSize: '10px', whiteSpace: 'nowrap' }}>
                          {emp.is_night_shift && (
                            <div>
                              <span className="badge bg-purple text-white mb-1" style={{ backgroundColor: '#6f42c1' }}>
                                <i className="fas fa-moon me-1"></i>নাইট
                              </span>
                            </div>
                          )}
                          <span className="badge bg-light text-dark border" style={{ fontWeight: 500 }}>
                            {formatTiming(emp.office_start_time || '09:30:00')} - {formatTiming(emp.office_end_time || '19:30:00')}
                          </span>
                        </td>

                        {/* Day Cells 1..31 */}
                        {daysList.map(d => {
                          const isFuture = d.dateStr > todayStr;
                          const record = userAtt[d.dateStr];
                          const userWeeklyOff = (emp.weekly_off || 'Friday').trim().toLowerCase();
                          const isOffDay = d.isFriday || (d.dayNameEnglish && d.dayNameEnglish.toLowerCase() === userWeeklyOff);

                          let st = record?.status;
                          if (!st) {
                            st = isFuture ? (isOffDay ? 'Weekend' : 'Future') : (isOffDay ? 'Weekend' : 'Absent');
                          }
                          const cfg = STATUS_CONFIG[st] || STATUS_CONFIG['Absent'];
                          const isAdjusted = record?.is_manually_adjusted;

                          return (
                            <td
                              key={d.day}
                              onClick={() => handleCellClick(emp, d)}
                              className="text-center p-0 position-relative"
                              style={{
                                cursor: 'pointer',
                                backgroundColor: cfg.bg,
                                color: cfg.color,
                                border: `1px solid ${cfg.border}`,
                                height: '38px',
                                transition: 'all 0.15s ease-in-out'
                              }}
                              title={`${emp.full_name}\nতারিখ: ${d.dateStr}\nস্ট্যাটাস: ${st === 'Future' ? 'আসন্ন দিন' : st}${record?.late_approval_status === 'Pending' ? ` (দেরি +${record.late_minutes || 0}মি. • অনুমোদন বাকি)` : ''}${record?.late_approval_status === 'Approved' ? ` (অনুমোদিত: ${record.late_approval_remark || ''})` : ''}${record?.first_in ? `\nইন: ${new Date(record.first_in).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}` : ''}${record?.last_out ? `\nআউট: ${new Date(record.last_out).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}` : ''}${record?.notes ? `\nনোট: ${record.notes}` : ''}\n(ক্লিক করে পরিবর্তন করুন)`}
                            >
                              <div className="fw-bold" style={{ fontSize: '11px', lineHeight: '38px' }}>
                                {cfg.label}
                              </div>
                              {record?.late_approval_status === 'Pending' && (
                                <span
                                  style={{
                                    position: 'absolute',
                                    top: '2px',
                                    left: '2px',
                                    width: '6px',
                                    height: '6px',
                                    borderRadius: '50%',
                                    backgroundColor: '#ffc107',
                                    border: '1px solid #856404'
                                  }}
                                  title="দেরিতে পাঞ্চ • অনুমোদন বাকি"
                                />
                              )}
                              {isAdjusted && (
                                <span
                                  style={{
                                    position: 'absolute',
                                    top: '2px',
                                    right: '2px',
                                    width: '5px',
                                    height: '5px',
                                    borderRadius: '50%',
                                    backgroundColor: '#fd7e14'
                                  }}
                                  title="ম্যানুয়ালি সমন্বয় করা হয়েছে"
                                />
                              )}
                            </td>
                          );
                        })}

                        {/* Summary Counts */}
                        <td className="text-center fw-bold text-success bg-success bg-opacity-10">{stats.present}</td>
                        <td className="text-center fw-bold text-warning bg-warning bg-opacity-10">{stats.late}</td>
                        <td className="text-center fw-bold text-danger bg-danger bg-opacity-10">{stats.absent}</td>
                        <td className="text-center fw-bold text-primary bg-primary bg-opacity-10">{stats.leave}</td>
                        <td
                          className="text-center bg-secondary bg-opacity-10"
                          title={`মোট কাজ: ${stats.workHours}h | কাঙ্ক্ষিত: ${stats.expectedHours}h`}
                        >
                          <div className={`fw-bold ${stats.diffLabel === '--' ? 'text-muted' : stats.diffMinutes >= 0 ? 'text-success' : 'text-danger'}`}>
                            {stats.diffLabel}
                          </div>
                          <small className="text-muted d-block" style={{ fontSize: '0.68rem' }}>
                            {stats.workHours}h
                          </small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Quick Cell Adjustment Modal */}
      {showAdjustModal && adjustCell && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content shadow-lg border-0">
              <div className="modal-header bg-primary text-white">
                <h5 className="modal-title fw-bold">
                  <i className="fas fa-edit me-2"></i>
                  হাজিরা সমন্বয় / এডিট
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => setShowAdjustModal(false)}
                ></button>
              </div>
              <form onSubmit={handleSaveAdjustment}>
                <div className="modal-body p-4">
                  {/* Context Info */}
                  <div className="alert alert-info py-2 px-3 small mb-3">
                    <div className="fw-bold text-dark">{adjustCell.employee.full_name} ({adjustCell.employee.employee_id})</div>
                    <div>তারিখ: <strong>{adjustCell.dateStr}</strong> (দিন: {adjustCell.dayNum})</div>
                    <div>বিভাগ: {adjustCell.employee.department} • নির্ধারিত শিফট: {formatTiming(adjustCell.employee.office_start_time || '09:30:00')} - {formatTiming(adjustCell.employee.office_end_time || '19:30:00')}</div>
                  </div>

                  {/* Mode Selector: Present/Punch vs Leave/Absent */}
                  <div className="mb-3">
                    <label className="form-label small fw-semibold text-secondary mb-1">সংশোধনের ধরন (Type)</label>
                    <div className="btn-group w-100" role="group">
                      <button
                        type="button"
                        className={`btn btn-sm ${adjustForm.mode === 'time' ? 'btn-primary' : 'btn-outline-primary'}`}
                        onClick={() => setAdjustForm({ ...adjustForm, mode: 'time' })}
                      >
                        <i className="fas fa-clock me-1"></i> অফিসে উপস্থিত / পাঞ্চ সময়
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${adjustForm.mode === 'special' ? 'btn-danger' : 'btn-outline-danger'}`}
                        onClick={() => setAdjustForm({ ...adjustForm, mode: 'special' })}
                      >
                        <i className="fas fa-calendar-times me-1"></i> অনুপস্থিতি / সাপ্তাহিক ছুটি
                      </button>
                    </div>
                  </div>

                  {adjustForm.mode === 'time' ? (
                    /* Scenario 1: Punch Times (Auto-calculated Status) */
                    <div className="p-3 bg-light rounded border mb-3">
                      <div className="row g-2 mb-2">
                        <div className="col-6">
                          <label className="form-label small fw-semibold text-dark">
                            <i className="fas fa-sign-in-alt text-success me-1"></i> ইন টাইম (First In)
                          </label>
                          <input
                            type="time"
                            className="form-control"
                            value={adjustForm.firstInTime}
                            onChange={(e) => setAdjustForm({ ...adjustForm, firstInTime: e.target.value })}
                            required
                          />
                        </div>
                        <div className="col-6">
                          <label className="form-label small fw-semibold text-dark">
                            <i className="fas fa-sign-out-alt text-danger me-1"></i> আউট টাইম (Last Out)
                          </label>
                          <input
                            type="time"
                            className="form-control"
                            value={adjustForm.lastOutTime}
                            onChange={(e) => setAdjustForm({ ...adjustForm, lastOutTime: e.target.value })}
                          />
                        </div>
                      </div>

                      {/* Live Auto Status Feedback */}
                      <div className="d-flex align-items-center gap-2 mt-2 pt-2 border-top">
                        <span className="small text-muted">হিসাবকৃত স্ট্যাটাস:</span>
                        {adjustForm.firstInTime ? (
                          (() => {
                            const shiftStart = adjustCell.employee.office_start_time || '09:30';
                            const [sH, sM] = shiftStart.split(':').map(Number);
                            const [iH, iM] = adjustForm.firstInTime.split(':').map(Number);
                            const diffMin = (iH * 60 + iM) - (sH * 60 + sM);
                            const grace = adjustCell.employee.grace_period_minutes ?? 15;
                            if (diffMin > grace) {
                              return (
                                <span className="badge bg-warning text-dark">
                                  <i className="fas fa-exclamation-triangle me-1"></i> Late ({diffMin} মিনিট দেরি)
                                </span>
                              );
                            }
                            return (
                              <span className="badge bg-success text-white">
                                <i className="fas fa-check-circle me-1"></i> Present (সময়মতো উপস্থিত)
                              </span>
                            );
                          })()
                        ) : (
                          <span className="small text-muted fst-italic">ইন-টাইম দিলে স্বয়ংক্রিয় হিসাব হবে</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Scenario 2: Special Status (Leave/Absent/Weekend) */
                    <div className="p-3 bg-light rounded border mb-3">
                      <label className="form-label small fw-semibold text-dark mb-1">অবস্থা / স্ট্যাটাস</label>
                      <select
                        className="form-select"
                        value={adjustForm.specialStatus}
                        onChange={(e) => setAdjustForm({ ...adjustForm, specialStatus: e.target.value })}
                      >
                        <option value="Absent">অনুপস্থিত (Absent / Uninformed)</option>
                        <option value="Weekend">সাপ্তাহিক ছুটি (Weekly Off)</option>
                      </select>
                      <small className="text-muted d-block mt-2" style={{ fontSize: '11px' }}>
                        * এই মোডে ইন ও আউট টাইম স্বয়ংক্রিয়ভাবে বাতিল হবে। অনুমোদিত ছুটির জন্য Leave মডিউল ব্যবহার করুন।
                      </small>
                    </div>
                  )}

                  {/* Remarks / Reason */}
                  <div className="mb-2">
                    <label className="form-label fw-semibold small text-secondary">
                      সংশোধনের কারণ ও রিমার্কস (Remarks / Notes) <span className="text-muted fw-normal">(ঐচ্ছিক)</span>
                    </label>
                    <textarea
                      className="form-control"
                      rows="2"
                      placeholder="যেমন: ফিল্ড ভিজিটে ছিলেন, পাঞ্চ মিসিং, বা বিশেষ অনুমোদন..."
                      value={adjustForm.notes}
                      onChange={(e) => setAdjustForm({ ...adjustForm, notes: e.target.value })}
                    ></textarea>
                  </div>
                </div>

                <div className="modal-footer bg-light">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowAdjustModal(false)}
                    disabled={submittingAdjust}
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submittingAdjust}
                  >
                    {submittingAdjust ? (
                      <>
                        <span className="spinner-border spinner-border-sm me-1"></span> সেভ হচ্ছে...
                      </>
                    ) : (
                      <>
                        <i className="fas fa-save me-1"></i> পরিবর্তন সেভ করুন
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MonthlyAttendanceSheet;
