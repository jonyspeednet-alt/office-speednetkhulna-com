import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import Swal from 'sweetalert2';
import { getMyAttendance, submitLateReason } from '../services/attendanceService';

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

const formatDuration = (minutes) => {
  if (!minutes || minutes <= 0) return '--';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}ঘ ${m}মি`;
};

const getDhakaMonth = () => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date()).slice(0, 7);
};

const MyAttendance = () => {
  const queryClient = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState(getDhakaMonth);
  const [statusFilter, setStatusFilter] = useState('All');

  const { data, isLoading, error } = useQuery({
    queryKey: ['myAttendance', selectedMonth],
    queryFn: () => getMyAttendance({ month: selectedMonth }),
  });

  const records = useMemo(() => data?.records || [], [data?.records]);
  const emp = useMemo(() => data?.employee || {}, [data?.employee]);

  const handleSubmitReason = async (r) => {
    const res = await Swal.fire({
      title: 'দেরির কারণ জানান',
      input: 'textarea',
      inputValue: r.late_reason || '',
      inputLabel: `${r.date_str} (+${r.late_minutes}মি. লেট)`,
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
      Swal.fire({ icon: 'success', title: 'সংরক্ষিত!', text: 'আপনার দেরির কারণ অ্যাপ্রুভারের কাছে পাঠানো হয়েছে।', timer: 1400, showConfirmButton: false });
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

    const parseMins = (t, fallback) => {
      if (!t) return fallback;
      const [h, m] = String(t).split(':').map(Number);
      return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
    };
    const startMins = parseMins(emp?.office_start_time, 9 * 60 + 30);
    const endMins = parseMins(emp?.office_end_time, 19 * 60 + 30);
    const dailyShiftMin = endMins > startMins ? (endMins - startMins) : ((24 * 60 - startMins) + endMins) || 600;

    for (const r of records) {
      const worked = Number(r.work_minutes || 0);

      if (r.status === 'Present' || r.status === 'Late') present++;
      else if (r.status === 'Half-Day') { halfDay++; present += 0.5; }
      else if (r.status === 'Leave') leave++;
      else if (r.status === 'Weekend Duty') present++;
      else if (r.status === 'Absent') {
        absent++;
        if (r.late_approval_status === 'Pending') pendingLate++;
      }

      // 'Weekend' means a short off-day visit (not a full duty day); it is not counted.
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
    if (statusFilter === 'Present') return records.filter((r) => r.status === 'Present' || r.status === 'Late');
    return records.filter((r) => r.status === statusFilter);
  }, [records, statusFilter]);

  const shiftMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  return (
    <div className="container-fluid py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div>
          <h3 className="fw-bold text-dark mb-1">
            <i className="fas fa-fingerprint text-primary me-2"></i>
            আমার হাজিরা (My Attendance)
          </h3>
          <p className="text-muted small mb-0">
            {emp.full_name ? `${emp.full_name} (${emp.employee_id}) • ` : ''}
            নির্ধারিত শিফট: {formatTiming(emp.office_start_time || '09:30:00')} - {formatTiming(emp.office_end_time || '19:30:00')}
          </p>
        </div>

        <div className="d-flex align-items-center gap-2">
          <button type="button" className="btn btn-outline-secondary btn-sm" style={{ minWidth: '38px', minHeight: '38px' }} onClick={() => shiftMonth(-1)} aria-label="Previous month">
            <i className="fas fa-chevron-left"></i>
          </button>
          <input
            type="month"
            className="form-control form-control-sm"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            style={{ width: '160px', minHeight: '38px' }}
          />
          <button type="button" className="btn btn-outline-secondary btn-sm" style={{ minWidth: '38px', minHeight: '38px' }} onClick={() => shiftMonth(1)} aria-label="Next month">
            <i className="fas fa-chevron-right"></i>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-md-2">
          <div className="card border-0 shadow-sm h-100 border-start border-4 border-success">
            <div className="card-body py-3">
              <div className="text-muted small">উপস্থিত (Present)</div>
              <div className="fs-4 fw-bold text-success">{stats.present}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-2">
          <div className="card border-0 shadow-sm h-100 border-start border-4 border-info">
            <div className="card-body py-3">
              <div className="text-muted small">হাফ-ডে (Half-Day)</div>
              <div className="fs-4 fw-bold text-info">{stats.halfDay}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-2">
          <div className="card border-0 shadow-sm h-100 border-start border-4 border-danger">
            <div className="card-body py-3">
              <div className="text-muted small">অনুপস্থিত (Absent)</div>
              <div className="fs-4 fw-bold text-danger">{stats.absent}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-2">
          <div className="card border-0 shadow-sm h-100 border-start border-4 border-warning">
            <div className="card-body py-3">
              <div className="text-muted small">অনুমোদন বাকি</div>
              <div className="fs-4 fw-bold text-warning">{stats.pendingLate}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-2">
          <div className="card border-0 shadow-sm h-100 border-start border-4 border-primary">
            <div className="card-body py-3">
              <div className="text-muted small">ছুটি (Leave)</div>
              <div className="fs-4 fw-bold text-primary">{stats.leave}</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-2">
          <div className="card border-0 shadow-sm h-100 border-start border-4 border-secondary">
            <div className="card-body py-3">
              <div className="text-muted small">ঘণ্টা (+/-)</div>
              <div className={`fs-5 fw-bold ${stats.diffLabel === '--' ? 'text-muted' : stats.diffMin >= 0 ? 'text-success' : 'text-danger'}`}>
                {stats.diffLabel}
              </div>
              <small className="text-muted">{stats.totalHours}h মোট</small>
            </div>
          </div>
        </div>
      </div>

      {/* Pending Late Approval Alert Banner */}
      {!isLoading && stats.pendingLate > 0 && (
        <div className="alert alert-warning d-flex flex-wrap justify-content-between align-items-center gap-2 shadow-sm mb-4">
          <div>
            <i className="fas fa-exclamation-triangle me-2"></i>
            আপনার <strong>{stats.pendingLate}</strong> দিনের দেরিতে উপস্থিতি অ্যাপ্রুভারের অনুমোদনের অপেক্ষায় আছে (বর্তমানে Absent হিসেবে আছে)।
          </div>
          <button
            type="button"
            className="btn btn-sm btn-warning text-dark fw-semibold"
            onClick={() => setStatusFilter('PendingLate')}
          >
            অনুমোদন বাকি দিনগুলো দেখুন
          </button>
        </div>
      )}

      {/* Table */}
      <div className="card border-0 shadow-sm">
        <div className="card-header bg-white border-bottom py-2 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
          <span className="fw-semibold text-secondary small">দৈনিক হাজিরার তালিকা ({filteredRecords.length} দিন)</span>
          <div className="d-flex flex-wrap gap-1">
            {[
              { key: 'All', label: 'সকল' },
              { key: 'Present', label: 'Present' },
              { key: 'Absent', label: 'Absent' },
              { key: 'PendingLate', label: 'অনুমোদন বাকি' },
              { key: 'Leave', label: 'Leave' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`btn btn-sm ${statusFilter === tab.key ? 'btn-primary' : 'btn-outline-secondary'}`}
                style={{ minHeight: '36px' }}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body p-0">
          {error && (
            <div className="alert alert-danger m-3">হাজিরার তথ্য লোড করতে সমস্যা হয়েছে।</div>
          )}
          <div className="table-responsive d-none d-md-block">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th className="ps-3">তারিখ</th>
                  <th>বার</th>
                  <th>ইন-টাইম</th>
                  <th>আউট-টাইম</th>
                  <th>কাজের সময়</th>
                  <th>স্ট্যাটাস ও মন্তব্য</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan="6" className="text-center py-5">লোড হচ্ছে...</td></tr>
                )}
                {!isLoading && filteredRecords.length === 0 && (
                  <tr><td colSpan="6" className="text-center py-5 text-muted">এই ফিল্টারে কোনো হাজিরার রেকর্ড নেই।</td></tr>
                )}
                {!isLoading && filteredRecords.map((r) => (
                  <tr key={r.date_str}>
                    <td className="ps-3 fw-semibold">{r.date_str}</td>
                    <td className="text-muted small">{moment(r.date_str).format('dddd')}</td>
                    <td>
                      {r.first_in ? (
                        <div>
                          <span className="fw-semibold text-success">
                            {new Date(r.first_in).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}
                          </span>
                          {r.late_minutes > 0 && (
                            <div>
                              <span className="badge bg-warning-subtle text-danger border border-warning" style={{ fontSize: '0.68rem' }}>
                                +{r.late_minutes}মি. লেট
                              </span>
                            </div>
                          )}
                        </div>
                      ) : <span className="text-muted">--</span>}
                    </td>
                    <td>
                      {r.last_out
                        ? new Date(r.last_out).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
                        : <span className="text-muted">--</span>}
                    </td>
                    <td>{formatDuration(r.work_minutes)}</td>
                    <td>
                      {r.status === 'Present' && <span className="badge bg-success">Present</span>}
                      {r.status === 'Late' && <span className="badge bg-warning text-dark">Late</span>}
                      {r.status === 'Half-Day' && (
                        <div>
                          <span className="badge bg-info text-dark">Half-Day</span>
                          {r.leave_half_day_period && (
                            <small className="text-muted ms-1">
                              ({r.leave_half_day_period === 'Morning' ? '1st Half' : '2nd Half'})
                            </small>
                          )}
                        </div>
                      )}
                      {r.status === 'Leave' && (
                        <span className="badge bg-primary">Leave {r.leave_type ? `(${r.leave_type})` : ''}</span>
                      )}
                      {r.status === 'Weekend' && <span className="badge bg-secondary">Weekend</span>}
                      {r.status === 'Weekend Duty' && <span className="badge bg-purple text-white" style={{ backgroundColor: '#6f42c1' }}>Weekend Duty</span>}
                      {r.status === 'Absent' && <span className="badge bg-danger">Absent</span>}
                      {r.late_approval_status === 'Pending' && (
                        <div className="mt-1">
                          <div className="text-danger small fw-semibold">অ্যাপ্রুভারের অনুমোদন বাকি</div>
                          {r.late_reason && (
                            <div className="text-muted small">কারণ: {r.late_reason}</div>
                          )}
                          {r.id && (
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm mt-1 py-0 px-2"
                              style={{ fontSize: '0.72rem' }}
                              onClick={() => handleSubmitReason(r)}
                            >
                              <i className="fas fa-comment-dots me-1"></i>
                              {r.late_reason ? 'কারণ পরিবর্তন করুন' : 'কারণ পাঠান'}
                            </button>
                          )}
                        </div>
                      )}
                      {r.late_approval_status === 'Approved' && (
                        <div className="text-success small mt-1">
                          অনুমোদিত ({r.late_approved_by_name || 'Approver'}): {r.late_approval_remark}
                        </div>
                      )}
                      {r.notes && !r.late_approval_remark && (
                        <div className="text-muted small mt-1">{r.notes}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (< 768px) */}
          <div className="d-md-none p-2 d-flex flex-column gap-2" style={{ backgroundColor: '#f8fafc' }}>
            {isLoading ? (
              <div className="text-center py-4 text-muted bg-white rounded-3 border">লোড হচ্ছে...</div>
            ) : filteredRecords.length === 0 ? (
              <div className="text-center py-4 text-muted bg-white rounded-3 border">এই ফিল্টারে কোনো হাজিরার রেকর্ড নেই।</div>
            ) : (
              filteredRecords.map((r) => (
                <div key={`m-${r.date_str}`} className="bg-white border rounded-3 p-3 shadow-sm">
                  <div className="d-flex justify-content-between align-items-center gap-2 pb-2 mb-2 border-bottom">
                    <div>
                      <span className="fw-bold text-dark">{r.date_str}</span>
                      <span className="text-muted small ms-2">({moment(r.date_str).format('dddd')})</span>
                    </div>
                    <div>
                      {r.status === 'Present' && <span className="badge bg-success">Present</span>}
                      {r.status === 'Late' && <span className="badge bg-warning text-dark">Late</span>}
                      {r.status === 'Half-Day' && <span className="badge bg-info text-dark">Half-Day</span>}
                      {r.status === 'Leave' && <span className="badge bg-primary">Leave {r.leave_type ? `(${r.leave_type})` : ''}</span>}
                      {r.status === 'Weekend' && <span className="badge bg-secondary">Weekend</span>}
                      {r.status === 'Weekend Duty' && <span className="badge text-white" style={{ backgroundColor: '#6f42c1' }}>Weekend Duty</span>}
                      {r.status === 'Absent' && <span className="badge bg-danger">Absent</span>}
                    </div>
                  </div>
                  <div className="row g-2 text-center small">
                    <div className="col-4">
                      <div className="text-muted" style={{ fontSize: '11px' }}>ইন-টাইম</div>
                      <div className="fw-semibold text-success">
                        {r.first_in ? new Date(r.first_in).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }) : '--'}
                      </div>
                    </div>
                    <div className="col-4">
                      <div className="text-muted" style={{ fontSize: '11px' }}>আউট-টাইম</div>
                      <div className="fw-semibold text-dark">
                        {r.last_out ? new Date(r.last_out).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }) : '--'}
                      </div>
                    </div>
                    <div className="col-4">
                      <div className="text-muted" style={{ fontSize: '11px' }}>কাজের সময়</div>
                      <div className="fw-semibold text-dark">{formatDuration(r.work_minutes)}</div>
                    </div>
                  </div>
                  {(r.late_minutes > 0 || r.late_approval_status === 'Pending' || r.late_approval_status === 'Approved' || (r.notes && !r.late_approval_remark)) && (
                    <div className="mt-2 pt-2 border-top small">
                      {r.late_minutes > 0 && (
                        <span className="badge bg-warning-subtle text-danger border border-warning me-2">+{r.late_minutes}মি. লেট</span>
                      )}
                      {r.late_approval_status === 'Pending' && (
                        <div className="mt-1">
                          <div className="text-danger fw-semibold">অ্যাপ্রুভারের অনুমোদন বাকি</div>
                          {r.late_reason && <div className="text-muted">কারণ: {r.late_reason}</div>}
                          {r.id && (
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm mt-2 w-100"
                              style={{ minHeight: '38px' }}
                              onClick={() => handleSubmitReason(r)}
                            >
                              <i className="fas fa-comment-dots me-1"></i>
                              {r.late_reason ? 'কারণ পরিবর্তন করুন' : 'কারণ পাঠান'}
                            </button>
                          )}
                        </div>
                      )}
                      {r.late_approval_status === 'Approved' && (
                        <div className="text-success mt-1">অনুমোদিত ({r.late_approved_by_name || 'Approver'}): {r.late_approval_remark}</div>
                      )}
                      {r.notes && !r.late_approval_remark && (
                        <div className="text-muted mt-1">{r.notes}</div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MyAttendance;
