import React, { useState, useEffect } from 'react';
import Swal from 'sweetalert2';
import { 
  getDailyAttendanceSummary, 
  getBiometricDevices, 
  triggerRemoteDoorUnlock 
} from '../services/attendanceService';
import { BRANCHES } from '../constants/branches';
import '../styles/AdminDashboard.css';

const AttendanceDashboard = () => {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [department, setDepartment] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [data, setData] = useState([]);
  const [stats, setStats] = useState({
    totalEmployees: 0,
    present: 0,
    late: 0,
    halfDay: 0,
    leave: 0,
    absent: 0
  });
  const [devices, setDevices] = useState([]);

  // Fetch Attendance Data
  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await getDailyAttendanceSummary({
        date: selectedDate,
        department: department || undefined,
        workLocation: workLocation || undefined,
        status: statusFilter || undefined,
        search: searchTerm || undefined
      });
      if (res.success) {
        setData(res.data || []);
        setStats(res.stats || {});
      }
    } catch (err) {
      console.error('Error fetching attendance:', err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch Devices
  const fetchDevices = async () => {
    try {
      const res = await getBiometricDevices();
      if (res.success) setDevices(res.data || []);
    } catch (err) {
      console.error('Error fetching devices:', err);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedDate, department, workLocation, statusFilter]);

  useEffect(() => {
    fetchDevices();
    const interval = setInterval(fetchDevices, 30000); // 30s auto-refresh for heartbeat
    return () => clearInterval(interval);
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchData();
  };

  // Remote Door Unlock
  const handleRemoteUnlock = async () => {
    const result = await Swal.fire({
      title: 'দরজা আনলক করতে চান?',
      text: 'SenseFace 3A ডিভাইসে রিমোট ডোর আনলক সিগন্যাল পাঠানো হবে।',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'হ্যাঁ, আনলক করুন!',
      cancelButtonText: 'বাতিল'
    });

    if (result.isConfirmed) {
      setUnlocking(true);
      try {
        const res = await triggerRemoteDoorUnlock();
        if (res.success) {
          Swal.fire('সফল!', res.message || 'ডোর আনলক কমান্ড পাঠানো হয়েছে।', 'success');
        } else {
          Swal.fire('ব্যর্থ!', res.message || 'কমান্ড পাঠানো সম্ভব হয়নি।', 'error');
        }
      } catch (err) {
        Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
      } finally {
        setUnlocking(false);
      }
    }
  };

  const formatTime = (isoString) => {
    if (!isoString) return '--:--';
    const date = new Date(isoString);
    return date.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Present':
        return <span className="badge bg-success">Present</span>;
      case 'Late':
        return <span className="badge bg-warning text-dark">Late</span>;
      case 'Half-Day':
        return <span className="badge bg-orange text-white" style={{ backgroundColor: '#fd7e14' }}>Half-Day</span>;
      case 'Leave':
        return <span className="badge bg-info text-dark">On Leave</span>;
      case 'Absent':
      default:
        return <span className="badge bg-danger">Absent</span>;
    }
  };

  return (
    <div className="container-fluid py-4">
      {/* Header & Controls */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-3">
        <div>
          <h2 className="h4 fw-bold mb-1">স্মার্ট উপস্থিতি ও ডোর এক্সেস ম্যানেজমেন্ট</h2>
          <p className="text-muted small mb-0">ZKTeco SenseFace 3A টার্মিনাল ইন্টিগ্রেশন (First-In, Last-Out লজিক)</p>
        </div>

        <div className="d-flex align-items-center gap-2">
          {/* Device Live Status Pill */}
          {devices.length > 0 ? (
            devices.map(d => (
              <span 
                key={d.id} 
                className={`badge d-flex align-items-center gap-1 py-2 px-3 ${d.status === 'online' ? 'bg-success-subtle text-success border border-success' : 'bg-danger-subtle text-danger border border-danger'}`}
                title={`Last Heartbeat: ${d.last_heartbeat ? new Date(d.last_heartbeat).toLocaleTimeString() : 'N/A'}`}
              >
                <span className={`spinner-grow spinner-grow-sm ${d.status === 'online' ? 'text-success' : 'text-danger'}`} style={{ width: '8px', height: '8px' }}></span>
                {d.device_name} ({d.status.toUpperCase()})
              </span>
            ))
          ) : (
            <span className="badge bg-secondary-subtle text-secondary py-2 px-3 border">ডিভাইস অপেক্ষমাণ</span>
          )}

          {/* Remote Door Unlock Button */}
          <button 
            className="btn btn-outline-primary d-flex align-items-center gap-2"
            onClick={handleRemoteUnlock}
            disabled={unlocking}
          >
            {unlocking ? (
              <span className="spinner-border spinner-border-sm"></span>
            ) : (
              <i className="bi bi-door-open-fill"></i>
            )}
            রিমোট ডোর আনলক
          </button>
        </div>
      </div>

      {/* Quick Summary Cards */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-md-4 col-lg-2">
          <div className="card shadow-sm border-0 border-start border-4 border-primary h-100">
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">মোট সক্রিয় কর্মী</span>
              <h3 className="fw-bold mt-1 mb-0">{stats.totalEmployees || 0}</h3>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4 col-lg-2">
          <div className="card shadow-sm border-0 border-start border-4 border-success h-100">
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">উপস্থিত (সময়মতো)</span>
              <h3 className="fw-bold text-success mt-1 mb-0">{stats.present || 0}</h3>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4 col-lg-2">
          <div className="card shadow-sm border-0 border-start border-4 border-warning h-100">
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">দেরিতে আগমন (Late)</span>
              <h3 className="fw-bold text-warning mt-1 mb-0">{stats.late || 0}</h3>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4 col-lg-2">
          <div className="card shadow-sm border-0 border-start border-4 border-secondary h-100">
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">হাফ-ডে (Half Day)</span>
              <h3 className="fw-bold text-secondary mt-1 mb-0">{stats.halfDay || 0}</h3>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4 col-lg-2">
          <div className="card shadow-sm border-0 border-start border-4 border-info h-100">
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">ছুটিতে (On Leave)</span>
              <h3 className="fw-bold text-info mt-1 mb-0">{stats.leave || 0}</h3>
            </div>
          </div>
        </div>
        <div className="col-6 col-md-4 col-lg-2">
          <div className="card shadow-sm border-0 border-start border-4 border-danger h-100">
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">অনুপস্থিত (Absent)</span>
              <h3 className="fw-bold text-danger mt-1 mb-0">{stats.absent || 0}</h3>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card shadow-sm border-0 mb-4">
        <div className="card-body p-3">
          <form onSubmit={handleSearchSubmit} className="row g-2 align-items-center">
            <div className="col-12 col-sm-6 col-md-3">
              <label className="form-label small text-muted mb-1">তারিখ নির্বাচন</label>
              <input 
                type="date" 
                className="form-control form-control-sm"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <label className="form-label small text-muted mb-1">ব্রাঞ্চ / অফিস</label>
              <select 
                className="form-select form-select-sm"
                value={workLocation}
                onChange={(e) => setWorkLocation(e.target.value)}
              >
                <option value="">সকল ব্রাঞ্চ</option>
                {BRANCHES.map(b => (
                  <option key={b.id} value={b.name}>{b.name}</option>
                ))}
              </select>
            </div>

            <div className="col-12 col-sm-6 col-md-2">
              <label className="form-label small text-muted mb-1">স্ট্যাটাস ফিল্টার</label>
              <select 
                className="form-select form-select-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">সব স্ট্যাটাস</option>
                <option value="Present">Present</option>
                <option value="Late">Late</option>
                <option value="Half-Day">Half-Day</option>
                <option value="Leave">On Leave</option>
                <option value="Absent">Absent</option>
              </select>
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <label className="form-label small text-muted mb-1">কর্মী খুঁজুন</label>
              <div className="input-group input-group-sm">
                <input 
                  type="text" 
                  className="form-control"
                  placeholder="নাম বা আইডি লিখুন..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                <button type="submit" className="btn btn-outline-secondary">খুঁজুন</button>
              </div>
            </div>

            <div className="col-12 col-sm-6 col-md-1 d-flex align-items-end">
              <button 
                type="button" 
                className="btn btn-sm btn-outline-primary w-100"
                onClick={fetchData}
                title="রিফ্রেশ"
              >
                <i className="bi bi-arrow-clockwise"></i>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Attendance Table */}
      <div className="card shadow-sm border-0">
        <div className="card-body p-0">
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th className="ps-3">এমপ্লয়ি</th>
                  <th>ব্রাঞ্চ / অফিস</th>
                  <th>ডিপার্টমেন্ট ও পদবী</th>
                  <th>বায়োমেট্রিক পিন</th>
                  <th>ইন-টাইম (First In)</th>
                  <th>আউট-টাইম (Last Out)</th>
                  <th>মোট কাজের সময়</th>
                  <th>বিলম্ব (Late)</th>
                  <th>স্ট্যাটাস</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan="8" className="text-center py-4 text-muted">
                      <div className="spinner-border spinner-border-sm me-2"></div>
                      তথ্য লোড হচ্ছে...
                    </td>
                  </tr>
                ) : data.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="text-center py-4 text-muted">কোনো রেকর্ড পাওয়া যায়নি।</td>
                  </tr>
                ) : (
                  data.map((row) => (
                    <tr key={row.user_id}>
                      <td className="ps-3">
                        <div className="fw-semibold text-dark">{row.full_name}</div>
                        <small className="text-muted">{row.employee_id}</small>
                      </td>
                      <td>
                        <span className="badge bg-light text-dark border">
                          {row.work_location || 'Corporate Office'}
                        </span>
                      </td>
                      <td>
                        <div>{row.department || '--'}</div>
                        <small className="text-muted">{row.designation || '--'}</small>
                      </td>
                      <td>
                        <span className="badge bg-light text-secondary border">
                          {row.biometric_pin || 'অসংযুক্ত'}
                        </span>
                      </td>
                      <td>
                        <span className="fw-medium text-success">{formatTime(row.first_in)}</span>
                      </td>
                      <td>
                        <span className="fw-medium text-primary">
                          {row.last_out ? formatTime(row.last_out) : (row.first_in ? <span className="badge bg-light text-muted border">অফিসে আছেন</span> : '--:--')}
                        </span>
                      </td>
                      <td>
                        {row.work_minutes > 0 ? (
                          <span>{Math.floor(row.work_minutes / 60)}ঘণ্টা {row.work_minutes % 60}মিনিট</span>
                        ) : '--'}
                      </td>
                      <td>
                        {row.late_minutes > 0 ? (
                          <span className="text-danger fw-semibold">{row.late_minutes} মিনিট</span>
                        ) : (
                          <span className="text-muted">--</span>
                        )}
                      </td>
                      <td>
                        {getStatusBadge(row.status)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AttendanceDashboard;
