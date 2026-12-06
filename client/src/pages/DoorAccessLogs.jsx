import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import { getRawPunchLogs, getBiometricDevices } from '../services/attendanceService';
import { buildFeedExportRows } from '../utils/doorAccessExport.js';

const DoorAccessLogs = () => {
  const todayStr = useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()), []);
  const yesterdayStr = useMemo(() => {
    const parts = todayStr.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1, 12, 0, 0));
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d);
  }, [todayStr]);

  const [selectedDate, setSelectedDate] = useState(todayStr);

  const handleShiftDay = (delta) => {
    const parts = (selectedDate || todayStr).split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta, 12, 0, 0));
    setSelectedDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d));
    setPage(1);
  };
  const [department, setDepartment] = useState('');
  const [deviceSn, setDeviceSn] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [departments, setDepartments] = useState([]);
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' (Per Person) or 'feed' (Live Feed)

  const [loading, setLoading] = useState(false);
  const [devices, setDevices] = useState([]);
  const [feedLogs, setFeedLogs] = useState([]);
  const [userSummaries, setUserSummaries] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [uniqueUsersCount, setUniqueUsersCount] = useState(0);
  const [selectedUserForDetail, setSelectedUserForDetail] = useState(null);

  // Pagination for raw logs
  const [page, setPage] = useState(1);
  const limit = 50;

  useEffect(() => {
    let current = true;
    const fetchLogs = async () => {
      setLoading(true);
      try {
        const res = await getRawPunchLogs({
          date: selectedDate,
          department,
          deviceSn,
          search: appliedSearch,
          page,
          limit
        });
        if (current && res.success) {
          setDepartments(res.departments || []);
          setFeedLogs(res.data || []);
          setUserSummaries(res.userSummaries || []);
          setTotalCount(res.totalCount || 0);
          setUniqueUsersCount(res.uniqueUsersCount || 0);
        }
      } catch (err) {
        if (!current) return;
        setFeedLogs([]);
        setUserSummaries([]);
        setTotalCount(0);
        setUniqueUsersCount(0);
        console.error('Error fetching door access logs:', err);
        Swal.fire('ত্রুটি!', 'ডোর এক্সেস লগ লোড করা যায়নি।', 'error');
      } finally {
        if (current) setLoading(false);
      }
    };
    fetchLogs();
    return () => { current = false; };
  }, [selectedDate, department, deviceSn, appliedSearch, page]);

  useEffect(() => {
    getBiometricDevices()
      .then(res => {
        if (res.success) setDevices(res.data || []);
      })
      .catch(err => console.error('Error loading devices:', err));
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchTerm.trim());
  };

  const formatTime = (isoString) => {
    if (!isoString) return '--:--';
    const date = new Date(isoString);
    return date.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (activeTab === 'summary') {
      if (userSummaries.length === 0) return Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
      const data = userSummaries.map((u, i) => ({
        'ক্রমিক': i + 1,
        'Employee ID': u.employee_id,
        'Name': u.full_name,
        'Department': u.department,
        'Designation': u.designation,
        'Total Entries (মোট প্রবেশ)': u.total_entries,
        'First Entry': formatTime(u.first_entry),
        'Last Entry': formatTime(u.last_entry),
        'All Entry Times': Array.isArray(u.entry_times) ? u.entry_times.join(', ') : ''
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Door_Entries_Summary');
      XLSX.writeFile(wb, `Door_Access_Summary_${selectedDate}.xlsx`);
    } else {
      if (feedLogs.length === 0) return Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
      const data = buildFeedExportRows(feedLogs, formatTime);
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Door_Access_Feed');
      XLSX.writeFile(wb, `Door_Access_Feed_${selectedDate}.xlsx`);
    }
  };

  return (
    <div className="attendance-dashboard-container py-4 px-3 px-md-4">
      {/* Header */}
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center mb-4 gap-3">
        <div>
          <h2 className="fw-bold mb-1" style={{ color: 'var(--text-primary)' }}>
            <i className="fas fa-door-open text-primary me-2"></i>
            ডোর এক্সেস ও এন্ট্রি লগ (Door Access & Entry Logs)
          </h2>
          <p className="text-muted mb-0 small">
            অফিসের প্রধান দরজায় কে কতবার প্রবেশ করেছে এবং প্রতিটি পাঞ্চের বিস্তারিত সময়সূচী
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/attendance" className="btn btn-outline-secondary">
            <i className="fas fa-clock me-1"></i> দৈনিক হাজিরা
          </Link>
          <Link to="/attendance/monthly" className="btn btn-outline-success">
            <i className="fas fa-calendar-alt me-1"></i> মাসিক শিট
          </Link>
          <button onClick={handleExportExcel} className="btn btn-primary" disabled={loading}>
            <i className="fas fa-file-excel me-1"></i> এক্সপোর্ট
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="row g-3 mb-4">
        <div className="col-12 col-sm-6 col-md-4">
          <div className="card shadow-sm border-0 border-start border-4 border-primary h-100" style={{ backgroundColor: 'var(--card-bg)' }}>
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">আজকের মোট দরজা খোলা (Total Punches)</span>
              <h3 className="fw-bold text-primary mt-1 mb-0">{totalCount} বার</h3>
            </div>
          </div>
        </div>
        <div className="col-12 col-sm-6 col-md-4">
          <div className="card shadow-sm border-0 border-start border-4 border-success h-100" style={{ backgroundColor: 'var(--card-bg)' }}>
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">প্রবেশকারী কর্মী সংখ্যা (Unique Persons)</span>
              <h3 className="fw-bold text-success mt-1 mb-0">{uniqueUsersCount} জন</h3>
            </div>
          </div>
        </div>
        <div className="col-12 col-sm-12 col-md-4">
          <div className="card shadow-sm border-0 border-start border-4 border-warning h-100" style={{ backgroundColor: 'var(--card-bg)' }}>
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">সর্বাধিক প্রবেশকারী কর্মী</span>
              <div className="fw-bold text-dark mt-1 mb-0 text-truncate">
                {userSummaries.length > 0 ? (
                  <>
                    {userSummaries[0].full_name}{' '}
                    <span className="badge bg-warning text-dark ms-1">
                      {userSummaries[0].total_entries} বার
                    </span>
                  </>
                ) : (
                  'রেকর্ড নেই'
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Card */}
      <div className="card shadow-sm border-0 mb-4" style={{ backgroundColor: 'var(--card-bg)' }}>
        <div className="card-body p-3">
          <form onSubmit={handleSearchSubmit} className="row g-2 align-items-end">
            <div className="col-12 col-md-5 col-lg-4">
              <label className="form-label small fw-semibold text-muted mb-1 d-flex justify-content-between align-items-center">
                <span>তারিখ নির্বাচন করুন</span>
                {selectedDate === todayStr ? (
                  <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: '0.72rem' }}>আজ</span>
                ) : selectedDate === yesterdayStr ? (
                  <span className="badge bg-secondary-subtle text-secondary border" style={{ fontSize: '0.72rem' }}>গতকাল</span>
                ) : null}
              </label>
              <div className="input-group">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => handleShiftDay(-1)}
                  title="পূর্ববর্তী দিন"
                >
                  <i className="fas fa-chevron-left"></i>
                </button>
                <input
                  type="date"
                  className="form-control text-center fw-medium"
                  value={selectedDate}
                  onChange={(e) => { setSelectedDate(e.target.value || todayStr); setPage(1); }}
                />
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => handleShiftDay(1)}
                  title="পরবর্তী দিন"
                >
                  <i className="fas fa-chevron-right"></i>
                </button>
                <button
                  type="button"
                  className={`btn ${selectedDate === todayStr ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => { setSelectedDate(todayStr); setPage(1); }}
                  title="আজকের তারিখ"
                >
                  আজ
                </button>
                <button
                  type="button"
                  className={`btn ${selectedDate === yesterdayStr ? 'btn-secondary' : 'btn-outline-secondary'}`}
                  onClick={() => { setSelectedDate(yesterdayStr); setPage(1); }}
                  title="গতকালের তারিখ"
                >
                  গতকাল
                </button>
              </div>
            </div>
            <div className="col-6 col-md-3 col-lg-2">
              <label className="form-label small fw-semibold text-muted mb-1">বিভাগ (Department)</label>
              <select
                className="form-select"
                value={department}
                onChange={(e) => { setDepartment(e.target.value); setPage(1); }}
              >
                <option value="">সকল বিভাগ</option>
                {departments.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div className="col-6 col-md-4 col-lg-3">
              <label className="form-label small fw-semibold text-muted mb-1">ডিভাইস</label>
              <select
                className="form-select"
                value={deviceSn}
                onChange={(e) => { setDeviceSn(e.target.value); setPage(1); }}
              >
                <option value="">সকল ডিভাইস</option>
                {devices.map(d => (
                  <option key={d.serial_number} value={d.serial_number}>
                    {d.device_name || 'Door'} ({d.location || 'Door'}) — {d.serial_number}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-12 col-md-12 col-lg-3">
              <label className="form-label small fw-semibold text-muted mb-1">অনুসন্ধান</label>
              <div className="input-group">
                <input
                  type="text"
                  className="form-control"
                  placeholder="নাম বা আইডি..."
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

      {/* Tabs */}
      <div className="d-flex justify-content-between align-items-center mb-3">
        <ul className="nav nav-pills">
          <li className="nav-item">
            <button
              className={`nav-link fw-semibold px-3 py-2 ${activeTab === 'summary' ? 'active' : ''}`}
              onClick={() => setActiveTab('summary')}
            >
              <i className="fas fa-user-friends me-2"></i>
              কর্মীভিত্তিক প্রবেশের সংখ্যা ({userSummaries.length})
            </button>
          </li>
          <li className="nav-item">
            <button
              className={`nav-link fw-semibold px-3 py-2 ${activeTab === 'feed' ? 'active' : ''}`}
              onClick={() => setActiveTab('feed')}
            >
              <i className="fas fa-stream me-2"></i>
              লাইভ এক্সেস ফিড / প্রতিটি পাঞ্চ ({totalCount})
            </button>
          </li>
        </ul>
      </div>

      {/* Main Content Area */}
      <div className="card shadow-sm border-0" style={{ backgroundColor: 'var(--card-bg)' }}>
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center py-5">
              <div className="spinner-border text-primary" role="status"></div>
              <p className="mt-2 text-muted">ডোর এক্সেস লগ লোড হচ্ছে...</p>
            </div>
          ) : activeTab === 'summary' ? (
            /* TAB 1: USER ENTRY COUNT SUMMARY */
            userSummaries.length === 0 ? (
              <div className="text-center py-5 text-muted">
                <i className="fas fa-door-closed fa-3x mb-3 text-secondary opacity-50"></i>
                <p className="mb-0">নির্বাচিত তারিখে কোনো প্রবেশের তথ্য পাওয়া যায়নি।</p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead className="table-light">
                    <tr>
                      <th style={{ width: '60px' }} className="text-center">#</th>
                      <th>কর্মী</th>
                      <th>বিভাগ ও পদবী</th>
                      <th className="text-center">মোট প্রবেশ সংখ্যা</th>
                      <th>প্রথম প্রবেশ</th>
                      <th>শেষ প্রবেশ</th>
                      <th className="text-end pe-4">প্রবেশের সময়সূচী</th>
                    </tr>
                  </thead>
                  <tbody>
                    {userSummaries.map((u, idx) => (
                      <tr key={u.user_id}>
                        <td className="text-center text-muted fw-bold">{idx + 1}</td>
                        <td>
                          <div className="fw-bold text-dark">{u.full_name}</div>
                          <div className="small text-muted">{u.employee_id}</div>
                        </td>
                        <td>
                          <div>{u.department}</div>
                          <div className="small text-muted">{u.designation || '-'}</div>
                        </td>
                        <td className="text-center">
                          <span
                            className={`badge px-3 py-2 fs-6 rounded-pill ${
                              u.total_entries >= 6
                                ? 'bg-danger text-white'
                                : u.total_entries >= 4
                                ? 'bg-warning text-dark'
                                : 'bg-success text-white'
                            }`}
                            title={`আজকে মোট ${u.total_entries} বার দরজা খুলে ভেতরে ঢুকেছে`}
                          >
                            <i className="fas fa-walking me-1"></i>
                            {u.total_entries} বার
                          </span>
                        </td>
                        <td>
                          <span className="badge bg-light text-dark border">
                            <i className="fas fa-sign-in-alt text-success me-1"></i>
                            {formatTime(u.first_entry)}
                          </span>
                        </td>
                        <td>
                          <span className="badge bg-light text-dark border">
                            <i className="fas fa-history text-primary me-1"></i>
                            {formatTime(u.last_entry)}
                          </span>
                        </td>
                        <td className="text-end pe-4">
                          <button
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => setSelectedUserForDetail(u)}
                          >
                            <i className="fas fa-list-ul me-1"></i> সময়গুলো দেখুন
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            /* TAB 2: LIVE RAW ACCESS LOG FEED */
            feedLogs.length === 0 ? (
              <div className="text-center py-5 text-muted">
                <i className="fas fa-list fa-3x mb-3 text-secondary opacity-50"></i>
                <p className="mb-0">কোনো পাঞ্চ লগ পাওয়া যায়নি।</p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>সময়</th>
                      <th>কর্মী</th>
                      <th>ডিভাইস ও লোকেশন</th>
                      <th>ভেরিফাই মেথড</th>
                      <th>টাইপ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feedLogs.map((log) => (
                      <tr key={log.id}>
                        <td>
                          <div className="fw-bold text-dark">{formatTime(log.punch_time)}</div>
                          <div className="small text-muted">{new Date(log.punch_time).toLocaleDateString('bn-BD')}</div>
                        </td>
                        <td>
                          {log.full_name ? (
                            <>
                              <div className="fw-bold text-dark">{log.full_name}</div>
                              <div className="small text-muted">{log.employee_id} • {log.department}</div>
                            </>
                          ) : (
                            <span className="badge bg-secondary">
                              Unknown / Unmatched punch
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="fw-medium">{log.device_name || log.device_sn}</div>
                          <div className="small text-muted">{log.device_location || 'Main Door'}</div>
                        </td>
                        <td>
                          <span className="badge bg-light text-dark border">
                            <i className="fas fa-shield-alt text-info me-1"></i>
                            {log.verify_mode || 'Face'}
                          </span>
                        </td>
                        <td>
                          <span className="badge bg-success bg-opacity-10 text-success border border-success">
                            {log.punch_type || 'Check-In'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Pagination */}
                {totalCount > limit && (
                  <div className="d-flex justify-content-between align-items-center p-3 border-top">
                    <span className="small text-muted">
                      মোট {totalCount} টি লগের মধ্যে দেখাচ্ছে {(page - 1) * limit + 1} - {Math.min(page * limit, totalCount)}
                    </span>
                    <div className="btn-group">
                      <button
                        className="btn btn-sm btn-outline-secondary"
                        disabled={page === 1}
                        onClick={() => setPage(p => Math.max(1, p - 1))}
                      >
                        আগের পৃষ্ঠা
                      </button>
                      <button
                        className="btn btn-sm btn-outline-secondary"
                        disabled={page * limit >= totalCount}
                        onClick={() => setPage(p => p + 1)}
                      >
                        পরের পৃষ্ঠা
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>

      {/* User Punch Timeline Detail Modal */}
      {selectedUserForDetail && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content shadow-lg border-0">
              <div className="modal-header bg-primary text-white">
                <h5 className="modal-title fw-bold">
                  <i className="fas fa-walking me-2"></i>
                  {selectedUserForDetail.full_name}-এর প্রবেশের সময়সূচী
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => setSelectedUserForDetail(null)}
                ></button>
              </div>
              <div className="modal-body p-4">
                <div className="alert alert-light border py-2 px-3 mb-3 small">
                  <div><strong>তারিখ:</strong> {selectedDate}</div>
                  <div><strong>বিভাগ:</strong> {selectedUserForDetail.department} ({selectedUserForDetail.designation})</div>
                  <div><strong>আজকের মোট প্রবেশ:</strong> <span className="badge bg-primary fs-6">{selectedUserForDetail.total_entries} বার</span></div>
                </div>

                <h6 className="fw-bold mb-3 text-secondary">
                  <i className="fas fa-history me-1"></i> প্রতিটি প্রবেশের ক্রম (Timeline):
                </h6>
                <div className="list-group">
                  {(selectedUserForDetail.entry_details || (selectedUserForDetail.entry_times || []).map(t => ({ time: t }))).map((entry, idx, arr) => {
                    const doorLabel = entry.device_name
                      ? (entry.location && entry.location !== entry.device_name ? `${entry.device_name} (${entry.location})` : entry.device_name)
                      : entry.device_sn || '';
                    return (
                      <div key={idx} className="list-group-item d-flex justify-content-between align-items-center py-2">
                        <div className="d-flex align-items-center gap-2">
                          <span className="badge bg-secondary rounded-pill">{idx + 1}</span>
                          <div>
                            <div className="fw-semibold">
                              {idx === 0 ? 'দিনের প্রথম প্রবেশ (First-In)' : idx === arr.length - 1 ? 'দিনের শেষ প্রবেশ (Last-In)' : `প্রবেশ #${idx + 1}`}
                            </div>
                            {doorLabel && (
                              <div className="small text-muted">
                                <i className="fas fa-door-open me-1"></i>{doorLabel}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="badge bg-success bg-opacity-10 text-success border border-success px-3 py-1 fs-6">
                          <i className="far fa-clock me-1"></i>
                          {entry.time}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="modal-footer bg-light">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSelectedUserForDetail(null)}
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DoorAccessLogs;
