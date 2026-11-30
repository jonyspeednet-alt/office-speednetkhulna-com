import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import {
  getDailyAttendanceSummary,
  getBiometricDevices,
  addBiometricDevice,
  updateBiometricDevice,
  deleteBiometricDevice,
  sendDeviceCommand,
  triggerRemoteDoorUnlock,
  adjustAttendance
} from '../services/attendanceService';
import { BRANCHES } from '../constants/branches';
import '../styles/AdminDashboard.css';

const AttendanceDashboard = () => {
  const todayStr = useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()), []);
  const yesterdayStr = useMemo(() => {
    const parts = todayStr.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1, 12, 0, 0));
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d);
  }, [todayStr]);

  const [selectedDate, setSelectedDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()));

  const handleShiftDay = (delta) => {
    const parts = selectedDate.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta, 12, 0, 0));
    setSelectedDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d));
  };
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
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [showAddDeviceModal, setShowAddDeviceModal] = useState(false);
  const [newDeviceForm, setNewDeviceForm] = useState({
    serial_number: '',
    device_name: '',
    model: 'SenseFace 3A',
    location: 'Main Office Entrance',
    purpose: 'Access & Attendance',
    ip_address: ''
  });
  const [addingDevice, setAddingDevice] = useState(false);
  const [deviceForms, setDeviceForms] = useState({});
  const [savingDeviceId, setSavingDeviceId] = useState(null);
  const [deletingDeviceId, setDeletingDeviceId] = useState(null);
  const [commandRunningSn, setCommandRunningSn] = useState(null);
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustTargetRow, setAdjustTargetRow] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    status: 'Present',
    firstInTime: '',
    lastOutTime: '',
    notes: ''
  });
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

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

  // Sync device form state with loaded devices
  useEffect(() => {
    if (devices && devices.length > 0) {
      setDeviceForms(prev => {
        const next = { ...prev };
        devices.forEach(d => {
          if (!next[d.id]) {
            next[d.id] = {
              device_name: d.device_name || '',
              location: d.location || '',
              purpose: d.purpose || 'Access & Attendance',
              track_attendance: d.track_attendance ?? (d.purpose !== 'Access Only')
            };
          }
        });
        return next;
      });
    }
  }, [devices]);

  const handleDeviceFormChange = (id, field, value) => {
    setDeviceForms(prev => {
      const current = prev[id] || {};
      if (field === 'purpose') {
        const isAttendance = value === 'Access & Attendance';
        return {
          ...prev,
          [id]: {
            ...current,
            purpose: value,
            track_attendance: isAttendance
          }
        };
      }
      return {
        ...prev,
        [id]: {
          ...current,
          [field]: value
        }
      };
    });
  };

  const handleSaveDevice = async (device) => {
    const formData = deviceForms[device.id];
    if (!formData) return;
    setSavingDeviceId(device.id);
    try {
      const res = await updateBiometricDevice(device.id, formData);
      if (res.success) {
        Swal.fire({
          icon: 'success',
          title: 'সংরক্ষিত!',
          text: `${formData.device_name || device.serial_number} এর তথ্য সফলভাবে আপডেট হয়েছে।`,
          timer: 1500,
          showConfirmButton: false
        });
        fetchDevices();
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'আপডেট করা সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setSavingDeviceId(null);
    }
  };

  const handleAddDeviceSubmit = async (e) => {
    e.preventDefault();
    if (!newDeviceForm.serial_number.trim()) {
      Swal.fire('সতর্কতা', 'ডিভাইসের সিরিয়াল নম্বর প্রদান করুন।', 'warning');
      return;
    }

    setAddingDevice(true);
    try {
      const res = await addBiometricDevice(newDeviceForm);
      if (res.success) {
        Swal.fire({
          icon: 'success',
          title: 'ডিভাইস যুক্ত হয়েছে!',
          text: `${newDeviceForm.device_name || newDeviceForm.serial_number} সফলভাবে তালিকায় যুক্ত করা হয়েছে।`,
          timer: 1500,
          showConfirmButton: false
        });
        setShowAddDeviceModal(false);
        setNewDeviceForm({
          serial_number: '',
          device_name: '',
          model: 'SenseFace 3A',
          location: 'Main Office Entrance',
          purpose: 'Access & Attendance',
          ip_address: ''
        });
        fetchDevices();
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'ডিভাইস যুক্ত করা সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setAddingDevice(false);
    }
  };

  const handleDeleteDevice = async (device) => {
    const confirmResult = await Swal.fire({
      title: 'ডিভাইসটি মুছে ফেলতে চান?',
      html: `<strong>${device.device_name || device.serial_number}</strong> (${device.location || 'Door'}) সিস্টেম থেকে স্থায়ীভাবে ডিলিট হয়ে যাবে।`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#6c757d',
      confirmButtonText: 'হ্যাঁ, ডিলিট করুন!',
      cancelButtonText: 'বাতিল'
    });

    if (!confirmResult.isConfirmed) return;

    setDeletingDeviceId(device.id);
    try {
      const res = await deleteBiometricDevice(device.id);
      if (res.success) {
        Swal.fire({
          icon: 'success',
          title: 'ডিলিট সফল!',
          text: res.message || 'ডিভাইস সফলভাবে ডিলিট হয়েছে।',
          timer: 1500,
          showConfirmButton: false
        });
        fetchDevices();
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'ডিভাইস ডিলিট করা যায়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setDeletingDeviceId(null);
    }
  };

  const handleTriggerCommand = async (deviceSn, commandType, commandLabel) => {
    const confirmResult = await Swal.fire({
      title: `${commandLabel} নিশ্চিতকরণ`,
      text: `টার্মিনাল ${deviceSn}-এ "${commandLabel}" কমান্ড পাঠানো হবে।`,
      icon: commandType === 'REBOOT' ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonText: 'হ্যাঁ, পাঠান',
      cancelButtonText: 'বাতিল'
    });

    if (!confirmResult.isConfirmed) return;

    setCommandRunningSn(deviceSn);
    try {
      const res = await sendDeviceCommand(deviceSn, commandType);
      if (res.success) {
        Swal.fire({
          icon: 'success',
          title: 'কমান্ড পাঠানো হয়েছে!',
          text: res.message || 'পরবর্তী সিঙ্কে ডিভাইসটি কমান্ড কার্যকর করবে।',
          timer: 2000,
          showConfirmButton: false
        });
      } else {
        Swal.fire('ব্যর্থ!', res.message || 'কমান্ড পাঠানো যায়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err.response?.data?.message || err.message, 'error');
    } finally {
      setCommandRunningSn(null);
    }
  };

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

  const handleOpenAdjustModal = (row) => {
    setAdjustTargetRow(row);
    // Extract HH:MM from ISO string if present
    let inTime = '';
    let outTime = '';
    if (row.first_in) {
      const d = new Date(row.first_in);
      inTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    if (row.last_out) {
      const d = new Date(row.last_out);
      outTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }

    const hasTimes = Boolean(inTime || outTime);
    const isSpecialStatus = ['Absent', 'Weekend'].includes(row.status) && !hasTimes;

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

  const formatTime = (isoString) => {
    if (!isoString) return '--:--';
    const date = new Date(isoString);
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  const formatTiming = (timeStr) => {
    if (!timeStr) return '--:--';
    const [h, m] = String(timeStr).split(':');
    if (!h || !m) return timeStr;
    const hour = parseInt(h, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const formattedHour = hour % 12 || 12;
    return `${String(formattedHour).padStart(2, '0')}:${m} ${ampm}`;
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Present':
        return <span className="badge bg-success">Present</span>;
      case 'Weekend Duty':
      case 'Overtime':
        return (
          <span
            className="badge text-white d-inline-flex align-items-center gap-1 shadow-sm"
            style={{ backgroundColor: '#6f42c1', fontWeight: 600 }}
            title="সাপ্তাহিক ছুটির দিনে ওভারটাইম ডিউটি"
          >
            <i className="fas fa-business-time"></i> Weekend Duty
          </span>
        );
      case 'Weekend':
      case 'Weekly Off':
        return <span className="badge bg-secondary-subtle text-secondary border border-secondary-subtle">Weekly Off</span>;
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
                style={{ cursor: 'pointer' }}
                onClick={() => setShowDeviceModal(true)}
                title={`ক্লিক করে পরিচালনা করুন | Last Heartbeat: ${d.last_heartbeat ? new Date(d.last_heartbeat).toLocaleTimeString() : 'N/A'}`}
              >
                <span className={`spinner-grow spinner-grow-sm ${d.status === 'online' ? 'text-success' : 'text-danger'}`} style={{ width: '8px', height: '8px' }}></span>
                {d.device_name} ({d.status.toUpperCase()})
              </span>
            ))
          ) : (
            <span className="badge bg-secondary-subtle text-secondary py-2 px-3 border">ডিভাইস অপেক্ষমাণ</span>
          )}

          {/* Device Settings / Management Button */}
          {/* Door Access Logs Link Button */}
          <Link
            to="/attendance/door-logs"
            className="btn btn-outline-info d-flex align-items-center gap-2"
            title="ডোর এক্সেস ও প্রবেশের পূর্ণাঙ্গ লগ"
          >
            <i className="fas fa-door-open"></i>
            ডোর এক্সেস লগ
          </Link>

          {/* Monthly Sheet Link Button */}
          <Link
            to="/attendance/monthly"
            className="btn btn-outline-success d-flex align-items-center gap-2"
            title="মাসিক পূর্ণাঙ্গ হাজিরা শিট ও এডিট"
          >
            <i className="fas fa-calendar-alt"></i>
            মাসিক হাজিরা শিট
          </Link>

          <button
            className="btn btn-outline-secondary d-flex align-items-center gap-2"
            onClick={() => setShowDeviceModal(true)}
            title="বায়োমেট্রিক ডিভাইস ম্যানেজমেন্ট ও কনফিগারেশন"
          >
            <i className="bi bi-gear-fill"></i>
            ডিভাইস সেটিংস ({devices.length})
          </button>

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

      {/* Quick Summary Cards - Clickable to filter */}
      <div className="row g-2 mb-4">
        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 border-primary h-100 ${!statusFilter ? 'bg-primary bg-opacity-10 shadow' : ''}`}
            style={{ cursor: 'pointer', transition: 'all 0.15s ease-in-out' }}
            onClick={() => setStatusFilter('')}
            title="সব কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">মোট কর্মী</span>
              <h3 className="fw-bold mt-1 mb-0">{stats.totalEmployees || 0}</h3>
              {!statusFilter && <small className="text-primary fw-semibold" style={{ fontSize: '0.72rem' }}>● সক্রিয় ভিউ</small>}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 border-success h-100 ${statusFilter === 'Present' ? 'bg-success bg-opacity-10 shadow' : ''}`}
            style={{ cursor: 'pointer', transition: 'all 0.15s ease-in-out' }}
            onClick={() => setStatusFilter(statusFilter === 'Present' ? '' : 'Present')}
            title="ক্লিক করে শুধু সময়মতো উপস্থিত কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">উপস্থিত (সময়মতো)</span>
              <h3 className="fw-bold text-success mt-1 mb-0">{stats.present || 0}</h3>
              {statusFilter === 'Present' && <small className="text-success fw-semibold" style={{ fontSize: '0.72rem' }}>● ফিল্টার চালু</small>}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 h-100 ${statusFilter === 'Weekend Duty' ? 'shadow' : ''}`}
            style={{ borderLeftColor: '#6f42c1', cursor: 'pointer', transition: 'all 0.15s ease-in-out', backgroundColor: statusFilter === 'Weekend Duty' ? '#f3e8ff' : '' }}
            onClick={() => setStatusFilter(statusFilter === 'Weekend Duty' ? '' : 'Weekend Duty')}
            title="ক্লিক করে ছুটির দিনে কাজ করা কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">উইকেন্ড ডিউটি (OT)</span>
              <h3 className="fw-bold mt-1 mb-0" style={{ color: '#6f42c1' }}>{stats.weekendDuty || 0}</h3>
              {statusFilter === 'Weekend Duty' && <small className="fw-semibold" style={{ color: '#6f42c1', fontSize: '0.72rem' }}>● ফিল্টার চালু</small>}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 border-warning h-100 ${statusFilter === 'Late' ? 'bg-warning bg-opacity-10 shadow' : ''}`}
            style={{ cursor: 'pointer', transition: 'all 0.15s ease-in-out' }}
            onClick={() => setStatusFilter(statusFilter === 'Late' ? '' : 'Late')}
            title="ক্লিক করে দেরিতে আসা কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">দেরিতে আগমন (Late)</span>
              <h3 className="fw-bold text-warning mt-1 mb-0">{stats.late || 0}</h3>
              {statusFilter === 'Late' && <small className="text-warning fw-semibold" style={{ fontSize: '0.72rem' }}>● ফিল্টার চালু</small>}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 border-secondary h-100 ${statusFilter === 'Half-Day' ? 'bg-secondary bg-opacity-10 shadow' : ''}`}
            style={{ cursor: 'pointer', transition: 'all 0.15s ease-in-out' }}
            onClick={() => setStatusFilter(statusFilter === 'Half-Day' ? '' : 'Half-Day')}
            title="ক্লিক করে অর্ধদিবস কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">হাফ-ডে (Half Day)</span>
              <h3 className="fw-bold text-secondary mt-1 mb-0">{stats.halfDay || 0}</h3>
              {statusFilter === 'Half-Day' && <small className="text-secondary fw-semibold" style={{ fontSize: '0.72rem' }}>● ফিল্টার চালু</small>}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 border-info h-100 ${statusFilter === 'Leave' ? 'bg-info bg-opacity-10 shadow' : ''}`}
            style={{ cursor: 'pointer', transition: 'all 0.15s ease-in-out' }}
            onClick={() => setStatusFilter(statusFilter === 'Leave' ? '' : 'Leave')}
            title="ক্লিক করে ছুটিতে থাকা কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">ছুটিতে (On Leave)</span>
              <h3 className="fw-bold text-info mt-1 mb-0">{stats.leave || 0}</h3>
              {statusFilter === 'Leave' && <small className="text-info fw-semibold" style={{ fontSize: '0.72rem' }}>● ফিল্টার চালু</small>}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3 col-xl">
          <div
            className={`card shadow-sm border-0 border-start border-4 border-danger h-100 ${statusFilter === 'Absent' ? 'bg-danger bg-opacity-10 shadow' : ''}`}
            style={{ cursor: 'pointer', transition: 'all 0.15s ease-in-out' }}
            onClick={() => setStatusFilter(statusFilter === 'Absent' ? '' : 'Absent')}
            title="ক্লিক করে অনুপস্থিত কর্মী দেখুন"
          >
            <div className="card-body p-3">
              <span className="text-muted small fw-medium">অনুপস্থিত (Absent)</span>
              <h3 className="fw-bold text-danger mt-1 mb-0">{stats.absent || 0}</h3>
              {statusFilter === 'Absent' && <small className="text-danger fw-semibold" style={{ fontSize: '0.72rem' }}>● ফিল্টার চালু</small>}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card shadow-sm border-0 mb-4">
        <div className="card-body p-3">
          <form onSubmit={handleSearchSubmit} className="row g-2 align-items-center">
            <div className="col-12 col-md-4">
              <label className="form-label small text-muted mb-1 d-flex justify-content-between">
                <span>তারিখ নির্বাচন</span>
                <span className="fw-bold text-primary">
                  {selectedDate === todayStr ? 'আজ' : (selectedDate === yesterdayStr ? 'গতকাল' : '')}
                </span>
              </label>
              <div className="input-group input-group-sm">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  title="পূর্ববর্তী দিন"
                  onClick={() => handleShiftDay(-1)}
                >
                  <i className="fas fa-chevron-left"></i>
                </button>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  title="পরবর্তী দিন"
                  onClick={() => handleShiftDay(1)}
                >
                  <i className="fas fa-chevron-right"></i>
                </button>
                <button
                  type="button"
                  className={`btn ${selectedDate === todayStr ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => setSelectedDate(todayStr)}
                  title="আজকের দিনে যান"
                >
                  আজ
                </button>
                <button
                  type="button"
                  className={`btn ${selectedDate === yesterdayStr ? 'btn-secondary' : 'btn-outline-secondary'}`}
                  onClick={() => setSelectedDate(yesterdayStr)}
                  title="গতকালের দিনে যান"
                >
                  গতকাল
                </button>
              </div>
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
              <label className="form-label small text-muted mb-1 d-flex justify-content-between">
                <span>স্ট্যাটাস ফিল্টার</span>
                {statusFilter && (
                  <span
                    className="text-danger fw-normal"
                    style={{ cursor: 'pointer', fontSize: '0.72rem' }}
                    onClick={() => setStatusFilter('')}
                  >
                    রিসেট
                  </span>
                )}
              </label>
              <select
                className="form-select form-select-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">সব স্ট্যাটাস</option>
                <option value="Present">Present</option>
                <option value="Weekend Duty">Weekend Duty (Overtime)</option>
                <option value="Weekend">Weekly Off</option>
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
                  <th className="ps-3" style={{ minWidth: '170px' }}>এমপ্লয়ি</th>
                  <th style={{ minWidth: '150px' }}>পদবী ও ব্রাঞ্চ</th>
                  <th style={{ minWidth: '130px' }}>শিফট</th>
                  <th style={{ minWidth: '120px' }}>ইন-টাইম (First In)</th>
                  <th style={{ minWidth: '120px' }}>আউট-টাইম (Last Out)</th>
                  <th style={{ minWidth: '120px' }}>কাজের সময়</th>
                  <th style={{ minWidth: '110px' }}>স্ট্যাটাস</th>
                  <th className="text-end pe-3" style={{ width: '80px' }}>অ্যাকশন</th>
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
                        <div className="small text-muted d-flex align-items-center flex-wrap gap-1" style={{ fontSize: '0.78rem' }}>
                          <span>{row.employee_id}</span>
                          {row.has_biometric_pin ? (
                            <span
                              className="badge bg-success-subtle text-success border border-success-subtle"
                              style={{ fontSize: '0.68rem' }}
                              title="Biometric PIN সেভ করা আছে"
                            >
                              <i className="fas fa-fingerprint me-1"></i>PIN Saved
                            </span>
                          ) : (
                            <span
                              className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle"
                              style={{ fontSize: '0.68rem' }}
                              title="Biometric PIN সেট করা নেই"
                            >
                              <i className="fas fa-fingerprint me-1"></i>No PIN
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="fw-medium text-dark">{row.department || '--'}</div>
                        <small className="text-muted" style={{ fontSize: '0.78rem' }}>
                          {row.designation || '--'} • {row.work_location || 'Main Office'}
                        </small>
                      </td>
                      <td>
                        <div className="d-flex flex-column gap-1">
                          <span className="badge bg-light text-primary border font-monospace" style={{ width: 'fit-content' }} title={`গ্রেস পিরিয়ড: ${row.grace_period_minutes ?? 15} মিনিট`}>
                            {formatTiming(row.office_start_time || '09:30:00')} - {formatTiming(row.office_end_time || '19:30:00')}
                          </span>
                          {row.is_night_shift && (
                            <span className="badge text-white" style={{ backgroundColor: '#6f42c1', fontSize: '0.68rem', width: 'fit-content' }}>
                              <i className="fas fa-moon me-1"></i>নাইট শিফট
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div>
                          <span className="fw-medium text-success">{formatTime(row.first_in)}</span>
                          {row.late_minutes > 0 && row.status !== 'Weekend Duty' && (
                            <div className="mt-1">
                              <span className="badge bg-warning-subtle text-danger border border-warning" style={{ fontSize: '0.7rem' }}>
                                +{row.late_minutes}মি. লেট
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="fw-medium text-primary">
                          {row.last_out ? formatTime(row.last_out) : (row.first_in ? (
                            selectedDate === todayStr ? (
                              <span className="badge bg-light text-primary border">অফিসে আছেন</span>
                            ) : (
                              <span className="badge bg-warning-subtle text-danger border border-warning" title="বের হওয়ার সময় পাঞ্চ করা হয়নি">আউট পাঞ্চ নেই</span>
                            )
                          ) : '--:--')}
                        </span>
                      </td>
                      <td>
                        {row.work_minutes > 0 ? (
                          <div>
                            <span className="fw-semibold text-dark">{Math.floor(row.work_minutes / 60)}ঘণ্টা {row.work_minutes % 60}মিনিট</span>
                            {(row.status === 'Weekend Duty' || row.status === 'Overtime') && (
                              <div>
                                <span className="badge border" style={{ fontSize: '0.7rem', color: '#6f42c1', backgroundColor: '#f3e8ff', borderColor: '#d8b4fe' }}>
                                  ওভারটাইম
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (row.status === 'Weekend Duty' || row.status === 'Overtime') ? (
                          <span className="badge bg-light text-muted border">অফিসে আছেন</span>
                        ) : row.first_in && selectedDate < todayStr ? (
                          <span className="badge bg-light text-danger border" title="পাঞ্চ আউট না করায় সময় গণনা হয়নি">পাঞ্চ অসম্পূর্ণ</span>
                        ) : '--'}
                      </td>
                      <td>
                        <div className="d-flex flex-column gap-1">
                          {getStatusBadge(row.status)}
                          {row.late_approval_status === 'Pending' && (
                            <div className="text-danger mt-1" style={{ fontSize: '0.68rem', fontWeight: 600 }}>
                              দেরি • অনুমোদন বাকি
                            </div>
                          )}
                          {row.late_approval_status === 'Approved' && (
                            <div
                              className="text-success mt-1"
                              style={{ fontSize: '0.68rem', fontWeight: 600 }}
                              title={`অনুমোদিত (${row.late_approved_by_name || 'Approver'}): ${row.late_approval_remark || ''}`}
                            >
                              অনুমোদিত (Late)
                            </div>
                          )}
                          {row.status === 'Half-Day' && row.leave_half_day_period && (
                            <div className="text-muted mt-1" style={{ fontSize: '0.7rem', fontWeight: 600 }}>
                              {row.leave_half_day_period === 'Morning' ? '1st Half Leave' : '2nd Half Leave'}
                            </div>
                          )}
                          {row.is_manually_adjusted && (
                            <span
                              className="badge bg-warning-subtle text-dark border border-warning-subtle"
                              style={{ fontSize: '0.68rem', cursor: 'pointer', width: 'fit-content' }}
                              title={row.notes ? `সংশোধন নোট: ${row.notes} (সংশোধনকারী: ${row.adjusted_by_name || 'Admin'})` : 'ম্যানুয়ালি অ্যাডজাস্ট করা হয়েছে'}
                            >
                              <i className="fas fa-edit me-1"></i>ম্যানুয়াল
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-end pe-3">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                          onClick={() => handleOpenAdjustModal(row)}
                          title="হাজিরা সংশোধন / অ্যাডজাস্ট করুন"
                        >
                          <i className="fas fa-pencil-alt"></i>
                          <span>এডিট</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Device Management Modal */}
      {showDeviceModal && (
        <div
          className="modal fade show d-block"
          style={{ backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 1050 }}
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <div className="modal-content shadow-lg border-0 rounded-3">
              <div className="modal-header bg-primary text-white py-3">
                <div className="d-flex align-items-center gap-2">
                  <i className="bi bi-hdd-network-fill fs-4"></i>
                  <div>
                    <h5 className="modal-title fw-bold mb-0">বায়োমেট্রিক ডিভাইস ম্যানেজমেন্ট</h5>
                    <small className="opacity-75">সিস্টেমে সংযুক্ত টার্মিনাল কনফিগারেশন, রোল সেটিংস ও রিমোট কন্ট্রোল</small>
                  </div>
                </div>
                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-light text-primary fw-semibold d-flex align-items-center gap-1"
                    onClick={() => setShowAddDeviceModal(true)}
                  >
                    <i className="bi bi-plus-circle-fill"></i> নতুন ডিভাইস যুক্ত করুন
                  </button>
                  <button
                    type="button"
                    className="btn-close btn-close-white"
                    onClick={() => setShowDeviceModal(false)}
                    aria-label="Close"
                  ></button>
                </div>
              </div>

              <div className="modal-body p-3 bg-light">
                {devices.length === 0 ? (
                  <div className="text-center py-5 text-muted bg-white rounded-3 border">
                    <i className="bi bi-cpu fs-1 d-block mb-2 text-secondary"></i>
                    <p className="mb-0 fw-medium">কোনো বায়োমেট্রিক ডিভাইস এখনো সংযুক্ত হয়নি।</p>
                    <small className="text-muted">ডিভাইসের ক্লাউড সার্ভার সেটিংসে office.speednetkhulna.com (Port 443) যুক্ত করুন।</small>
                  </div>
                ) : (
                  <div className="d-flex flex-column gap-3">
                    {devices.map(device => {
                      const form = deviceForms[device.id] || {
                        device_name: device.device_name || '',
                        location: device.location || '',
                        purpose: device.purpose || 'Access & Attendance',
                        track_attendance: device.track_attendance ?? true
                      };
                      const isOnline = device.status === 'online';
                      const isSaving = savingDeviceId === device.id;
                      const isExecuting = commandRunningSn === device.serial_number;

                      return (
                        <div key={device.id} className="card border-0 shadow-sm rounded-3">
                          {/* Device Top Info Bar */}
                          <div className="card-header bg-white py-2 px-3 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <div className="d-flex flex-wrap align-items-center gap-2">
                              <span className={`badge px-2 py-1 d-flex align-items-center gap-1 ${isOnline ? 'bg-success-subtle text-success border border-success' : 'bg-secondary-subtle text-secondary border border-secondary'}`}>
                                <span className={`spinner-grow spinner-grow-sm ${isOnline ? 'text-success' : 'text-secondary opacity-50'}`} style={{ width: '6px', height: '6px' }}></span>
                                {isOnline ? 'ONLINE (লাইভ)' : 'OFFLINE (অফলাইন)'}
                              </span>
                              <span className="fw-bold text-dark">{device.model || 'ZKTeco'}</span>
                              <span className="badge bg-secondary-subtle text-secondary font-monospace">SN: {device.serial_number}</span>
                              {device.ip_address && (
                                <span className="badge bg-light text-muted border font-monospace">IP: {device.ip_address}</span>
                              )}
                              <span className={`badge ${form.purpose === 'Access & Attendance' ? 'bg-primary-subtle text-primary border border-primary' : 'bg-warning-subtle text-warning-emphasis border border-warning'}`}>
                                {form.purpose === 'Access & Attendance' ? 'হাজিরা ও ডোর' : 'শুধুমাত্র ডোর'}
                              </span>
                            </div>
                            <div className="small text-muted" title={device.last_heartbeat ? `সর্বশেষ সংকেত: ${new Date(device.last_heartbeat).toLocaleString('bn-BD')}` : ''}>
                              <i className="bi bi-clock-history me-1"></i>
                              {device.last_heartbeat ? (
                                <>
                                  সর্বশেষ সিঙ্ক: {new Date(device.last_heartbeat).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                                  {device.seconds_since_heartbeat > 120 && (
                                    <span className="text-danger ms-1">
                                      ({Math.floor(device.seconds_since_heartbeat / 60)} মিনিট আগে)
                                    </span>
                                  )}
                                </>
                              ) : (
                                'কখনো সিঙ্ক হয়নি'
                              )}
                            </div>
                          </div>

                          {/* Device Config Inputs */}
                          <div className="card-body p-3">
                            <div className="row g-2">
                              <div className="col-md-5">
                                <label className="form-label small fw-semibold text-secondary mb-1">ডিভাইসের নাম (Custom Name)</label>
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  value={form.device_name}
                                  onChange={(e) => handleDeviceFormChange(device.id, 'device_name', e.target.value)}
                                  placeholder="যেমন: হেড অফিস মেইন ডোর"
                                />
                              </div>
                              <div className="col-md-3">
                                <label className="form-label small fw-semibold text-secondary mb-1">লোকেশন / ব্রাঞ্চ</label>
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  value={form.location}
                                  onChange={(e) => handleDeviceFormChange(device.id, 'location', e.target.value)}
                                  placeholder="যেমন: Corporate Office"
                                  list={`branch-list-${device.id}`}
                                />
                                <datalist id={`branch-list-${device.id}`}>
                                  {BRANCHES.map(b => (
                                    <option key={b.id} value={b.name}>{b.name}</option>
                                  ))}
                                  <option value="Head Office">Head Office</option>
                                  <option value="Server Room">Server Room</option>
                                  <option value="IT Room">IT Room</option>
                                </datalist>
                              </div>
                              <div className="col-md-4">
                                <label className="form-label small fw-semibold text-secondary mb-1">কাজের ধরন (Purpose)</label>
                                <select
                                  className="form-select form-select-sm"
                                  value={form.purpose}
                                  onChange={(e) => handleDeviceFormChange(device.id, 'purpose', e.target.value)}
                                >
                                  <option value="Access & Attendance">হাজিরা ও ডোর এক্সেস (Attendance + Door)</option>
                                  <option value="Access Only">শুধুমাত্র ডোর এক্সেস (No Attendance)</option>
                                </select>
                              </div>
                            </div>

                            {/* Remote Action Buttons & Save */}
                            <div className="d-flex flex-wrap justify-content-between align-items-center mt-3 pt-2 border-top gap-2">
                              <div className="d-flex align-items-center gap-2">
                                <button
                                  className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1"
                                  onClick={() => handleTriggerCommand(device.serial_number, 'UNLOCK_DOOR', 'ডোর আনলক')}
                                  disabled={isExecuting}
                                  title="রিমোটলি দরজা খুলে দিন"
                                >
                                  <i className="bi bi-door-open"></i> ডোর আনলক
                                </button>
                                <button
                                  className="btn btn-sm btn-outline-info d-flex align-items-center gap-1"
                                  onClick={() => handleTriggerCommand(device.serial_number, 'SYNC_USERS', 'ইউজার ডাটা সিঙ্ক')}
                                  disabled={isExecuting}
                                  title="ডিভাইসের মেমোরিতে ইউজার তালিকা সিঙ্ক করুন"
                                >
                                  <i className="bi bi-arrow-repeat"></i> ইউজার সিঙ্ক
                                </button>
                                <button
                                  className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                                  onClick={() => handleTriggerCommand(device.serial_number, 'REBOOT', 'ডিভাইস রিস্টার্ট')}
                                  disabled={isExecuting}
                                  title="টার্মিনাল দূর থেকেই রিবুট করুন"
                                >
                                  <i className="bi bi-power"></i> রিবুট
                                </button>
                              </div>

                              <div className="d-flex align-items-center gap-2">
                                <button
                                  className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                                  onClick={() => handleDeleteDevice(device)}
                                  disabled={deletingDeviceId === device.id}
                                  title="ডিভাইসটি সিস্টেম থেকে ডিলিট করুন"
                                >
                                  {deletingDeviceId === device.id ? (
                                    <span className="spinner-border spinner-border-sm"></span>
                                  ) : (
                                    <i className="bi bi-trash"></i>
                                  )}
                                  ডিলিট
                                </button>
                                <button
                                  className="btn btn-sm btn-success d-flex align-items-center gap-1 px-3 fw-medium"
                                  onClick={() => handleSaveDevice(device)}
                                  disabled={isSaving}
                                >
                                  {isSaving ? (
                                    <span className="spinner-border spinner-border-sm"></span>
                                  ) : (
                                    <i className="bi bi-check2-circle"></i>
                                  )}
                                  সংরক্ষণ করুন
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="modal-footer bg-white py-2 px-3 d-flex justify-content-between">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1"
                  onClick={fetchDevices}
                >
                  <i className="bi bi-arrow-clockwise"></i> ডিভাইস লিস্ট রিফ্রেশ
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm px-3"
                  onClick={() => setShowDeviceModal(false)}
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Add Device Modal */}
      {showAddDeviceModal && (
        <div
          className="modal fade show d-block"
          style={{ backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1070 }}
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content shadow-lg border-0 rounded-3">
              <div className="modal-header bg-success text-white py-3">
                <h5 className="modal-title fw-bold mb-0">
                  <i className="bi bi-plus-circle me-2"></i>
                  নতুন বায়োমেট্রিক ডিভাইস যুক্ত করুন
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => setShowAddDeviceModal(false)}
                ></button>
              </div>
              <form onSubmit={handleAddDeviceSubmit}>
                <div className="modal-body p-4 bg-light">
                  <div className="mb-3">
                    <label className="form-label small fw-semibold text-secondary mb-1">
                      ডিভাইস সিরিয়াল নম্বর (Serial Number) <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      className="form-control font-monospace"
                      placeholder="উদাঃ BTD9240360057"
                      value={newDeviceForm.serial_number}
                      onChange={(e) => setNewDeviceForm({ ...newDeviceForm, serial_number: e.target.value })}
                      required
                    />
                    <small className="text-muted" style={{ fontSize: '11px' }}>ডিভাইসের পিছনে বা সিস্টেম ইনফো মেনুতে পাওয়া যাবে।</small>
                  </div>

                  <div className="mb-3">
                    <label className="form-label small fw-semibold text-secondary mb-1">ডিভাইসের নাম (Device Name)</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="উদাঃ Main Entrance SenseFace"
                      value={newDeviceForm.device_name}
                      onChange={(e) => setNewDeviceForm({ ...newDeviceForm, device_name: e.target.value })}
                    />
                  </div>

                  <div className="row g-2 mb-3">
                    <div className="col-6">
                      <label className="form-label small fw-semibold text-secondary mb-1">মডেল (Model)</label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="SenseFace 3A / MB10-VL"
                        value={newDeviceForm.model}
                        onChange={(e) => setNewDeviceForm({ ...newDeviceForm, model: e.target.value })}
                      />
                    </div>
                    <div className="col-6">
                      <label className="form-label small fw-semibold text-secondary mb-1">আইপি অ্যাড্রেস (ঐচ্ছিক)</label>
                      <input
                        type="text"
                        className="form-control font-monospace"
                        placeholder="192.168.1.201"
                        value={newDeviceForm.ip_address}
                        onChange={(e) => setNewDeviceForm({ ...newDeviceForm, ip_address: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="mb-3">
                    <label className="form-label small fw-semibold text-secondary mb-1">লোকেশন / রুম</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="উদাঃ Main Office Entrance / Server Room Door"
                      value={newDeviceForm.location}
                      onChange={(e) => setNewDeviceForm({ ...newDeviceForm, location: e.target.value })}
                    />
                  </div>

                  <div className="mb-2">
                    <label className="form-label small fw-semibold text-secondary mb-1">ডিভাইসের ভূমিকা / উদ্দেশ্য (Purpose)</label>
                    <select
                      className="form-select"
                      value={newDeviceForm.purpose}
                      onChange={(e) => setNewDeviceForm({ ...newDeviceForm, purpose: e.target.value })}
                    >
                      <option value="Access & Attendance">হাজিরা ও ডোর এক্সেস (Attendance + Door)</option>
                      <option value="Access Only">শুধুমাত্র ডোর এক্সেস (No Attendance)</option>
                    </select>
                    <small className="text-muted" style={{ fontSize: '11px' }}>
                      ভিতরের দরজার জন্য "শুধুমাত্র ডোর এক্সেস" নির্বাচন করুন যাতে হাজিরা প্রভাবিত না হয়।
                    </small>
                  </div>
                </div>

                <div className="modal-footer bg-white py-2 px-3">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAddDeviceModal(false)}
                    disabled={addingDevice}
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    className="btn btn-success btn-sm px-3"
                    disabled={addingDevice}
                  >
                    {addingDevice ? (
                      <>
                        <span className="spinner-border spinner-border-sm me-1"></span> যুক্ত হচ্ছে...
                      </>
                    ) : (
                      <>
                        <i className="bi bi-plus-lg me-1"></i> ডিভাইস সংরক্ষণ করুন
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Manual Attendance Adjustment Modal */}
      {showAdjustModal && adjustTargetRow && (
        <div
          className="modal fade show d-block"
          style={{ backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 1060 }}
          tabIndex="-1"
          role="dialog"
        >
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content shadow-lg border-0 rounded-3">
              <div className="modal-header bg-dark text-white py-3">
                <div className="d-flex align-items-center gap-2">
                  <i className="fas fa-user-clock fs-5 text-warning"></i>
                  <div>
                    <h5 className="modal-title fw-bold mb-0">হাজিরা ম্যানুয়াল অ্যাডজাস্টমেন্ট</h5>
                    <small className="text-white-50">{adjustTargetRow.full_name} ({adjustTargetRow.employee_id}) — তারিখ: {selectedDate}</small>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => setShowAdjustModal(false)}
                ></button>
              </div>

              <form onSubmit={handleSubmitAdjustment}>
                <div className="modal-body p-4">
                  {/* Two clear modes: Office Presence vs Special/Leave */}
                  <div className="btn-group w-100 mb-3" role="group">
                    <button
                      type="button"
                      className={`btn btn-sm ${adjustForm.mode === 'time' ? 'btn-primary' : 'btn-outline-primary'}`}
                      onClick={() => setAdjustForm(prev => ({ ...prev, mode: 'time' }))}
                    >
                      <i className="fas fa-business-time me-1"></i> অফিসে উপস্থিত / পাঞ্চ সময়
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${adjustForm.mode === 'special' ? 'btn-primary' : 'btn-outline-primary'}`}
                      onClick={() => setAdjustForm(prev => ({ ...prev, mode: 'special', specialStatus: prev.specialStatus === 'Absent' || prev.specialStatus === 'Weekend' ? prev.specialStatus : 'Absent' }))}
                    >
                      <i className="fas fa-calendar-times me-1"></i> অনুপস্থিতি / সাপ্তাহিক ছুটি
                    </button>
                  </div>

                  {adjustForm.mode === 'time' ? (
                    <>
                      {/* Time Inputs */}
                      <div className="row g-2 mb-2">
                        <div className="col-6">
                          <label className="form-label fw-semibold small text-secondary">
                            <i className="fas fa-sign-in-alt text-success me-1"></i> ইন-টাইম (First In)
                          </label>
                          <input
                            type="time"
                            className="form-control form-control-sm"
                            value={adjustForm.firstInTime}
                            onChange={(e) => setAdjustForm(prev => ({ ...prev, firstInTime: e.target.value }))}
                          />
                        </div>
                        <div className="col-6">
                          <label className="form-label fw-semibold small text-secondary">
                            <i className="fas fa-sign-out-alt text-danger me-1"></i> আউট-টাইম (Last Out)
                          </label>
                          <input
                            type="time"
                            className="form-control form-control-sm"
                            value={adjustForm.lastOutTime}
                            onChange={(e) => setAdjustForm(prev => ({ ...prev, lastOutTime: e.target.value }))}
                          />
                        </div>
                      </div>

                      {/* Smart auto-calculated status notice */}
                      <div className="alert alert-light border py-2 px-3 small text-muted mb-3 d-flex align-items-center gap-2">
                        <i className="fas fa-magic text-primary"></i>
                        <div>
                          <strong>স্বয়ংক্রিয় স্ট্যাটাস:</strong> সময় ইনপুট অনুযায়ী শিফট টাইম এবং গ্রেস পিরিয়ড মিলিয়ে সিস্টেম নিজে থেকে
                          <span className="badge bg-success-subtle text-success border ms-1">Present</span> বা
                          <span className="badge bg-warning-subtle text-warning border ms-1">Late</span> নির্ধারণ করবে।
                        </div>
                      </div>
                    </>
                  ) : (
                    /* Special Status Selection */
                    <div className="mb-3">
                      <label className="form-label fw-semibold small text-secondary">অবস্থা / স্ট্যাটাস (Special Status)</label>
                      <select
                        className="form-select form-select-sm"
                        value={adjustForm.specialStatus}
                        onChange={(e) => setAdjustForm(prev => ({ ...prev, specialStatus: e.target.value }))}
                        required
                      >
                        <option value="Absent">Absent (অনুপস্থিত)</option>
                        <option value="Weekend">Weekly Off (সাপ্তাহিক ছুটি)</option>
                      </select>
                      <div className="form-text small text-muted mt-1">
                        এই মোডে পাঞ্চ টাইম খালি গণ্য করা হবে। অনুমোদিত ছুটির জন্য Leave মডিউল ব্যবহার করুন।
                      </div>
                    </div>
                  )}

                  {/* Remarks / Reason */}
                  <div className="mb-2">
                    <label className="form-label fw-semibold small text-secondary">
                      সংশোধনের কারণ ও রিমার্কস (Remarks / Notes) <span className="text-muted fw-normal">(ঐচ্ছিক)</span>
                    </label>
                    <textarea
                      className="form-control form-control-sm"
                      rows="3"
                      placeholder="উদাঃ ফিল্ড ভিজিটে ছিলেন / বায়োমেট্রিক মিসিং / অনুমোদিত বিলম্ব (ঐচ্ছিক)..."
                      value={adjustForm.notes}
                      onChange={(e) => setAdjustForm(prev => ({ ...prev, notes: e.target.value }))}
                    ></textarea>
                    <small className="text-muted" style={{ fontSize: '0.75rem' }}>
                      অ্যাডজাস্টমেন্টের কারণ অডিট লগ ও হিস্টোরির জন্য সংরক্ষিত থাকবে।
                    </small>
                  </div>
                </div>

                <div className="modal-footer bg-light py-2 px-3 d-flex justify-content-end gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAdjustModal(false)}
                    disabled={submittingAdjust}
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm px-3 d-inline-flex align-items-center gap-1"
                    disabled={submittingAdjust}
                  >
                    {submittingAdjust ? (
                      <>
                        <span className="spinner-border spinner-border-sm"></span>
                        <span>সংরক্ষণ হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <i className="fas fa-check-circle"></i>
                        <span>সংরক্ষণ করুন</span>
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

export default AttendanceDashboard;
