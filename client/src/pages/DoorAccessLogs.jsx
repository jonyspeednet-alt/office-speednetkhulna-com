import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import {
  getRawPunchLogs,
  getBiometricDevices,
  addBiometricDevice,
  updateBiometricDevice,
  deleteBiometricDevice,
  sendDeviceCommand,
  triggerRemoteDoorUnlock
} from '../services/attendanceService';
import { BRANCHES } from '../constants/branches';
import { buildFeedExportRows } from '../utils/doorAccessExport.js';
import '../styles/DoorAccessLogs.css';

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

const formatTimeDhaka = (isoString, withSeconds = false) => {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('en-US', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: true
  });
};

const formatDateDhaka = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('bn-BD', {
    timeZone: DHAKA_TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

const getEntryCountTone = (count) => {
  if (count >= 6) return 'tone-high';
  if (count >= 4) return 'tone-warn';
  return 'tone-normal';
};

const DoorAccessLogs = ({ embedded = false }) => {
  const todayStr = useMemo(() => getDhakaTodayStr(), []);
  const yesterdayStr = useMemo(() => {
    const parts = todayStr.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1, 12, 0, 0));
    return new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(d);
  }, [todayStr]);

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [department, setDepartment] = useState('');
  const [deviceSn, setDeviceSn] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [departments, setDepartments] = useState([]);
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'feed' | 'devices'

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedLogs, setFeedLogs] = useState([]);
  const [userSummaries, setUserSummaries] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [uniqueUsersCount, setUniqueUsersCount] = useState(0);
  const [selectedUserForDetail, setSelectedUserForDetail] = useState(null);

  // Pagination for raw logs
  const [page, setPage] = useState(1);
  const limit = 50;

  // Biometric Devices state
  const [devices, setDevices] = useState([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [deviceForms, setDeviceForms] = useState({});
  const [savingDeviceId, setSavingDeviceId] = useState(null);
  const [deletingDeviceId, setDeletingDeviceId] = useState(null);
  const [commandRunningSn, setCommandRunningSn] = useState(null);
  const [unlocking, setUnlocking] = useState(false);
  const [showAddDeviceModal, setShowAddDeviceModal] = useState(false);
  const [addingDevice, setAddingDevice] = useState(false);
  const [newDeviceForm, setNewDeviceForm] = useState({
    serial_number: '',
    device_name: '',
    model: 'SenseFace 3A',
    location: 'Main Office Entrance',
    purpose: 'Access & Attendance',
    ip_address: ''
  });

  // Debounce search input so filtering feels instant without extra button click
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchTerm.trim();
      setAppliedSearch((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 280);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const handleShiftDay = (delta) => {
    const parts = (selectedDate || todayStr).split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta, 12, 0, 0));
    setSelectedDate(new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(d));
    setPage(1);
  };

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getRawPunchLogs({
        date: selectedDate,
        department: department || undefined,
        deviceSn: deviceSn || undefined,
        search: appliedSearch || undefined,
        page,
        limit
      });
      if (res?.success) {
        setDepartments(Array.isArray(res.departments) ? res.departments : []);
        setFeedLogs(Array.isArray(res.data) ? res.data : []);
        setUserSummaries(Array.isArray(res.userSummaries) ? res.userSummaries : []);
        setTotalCount(Number(res.totalCount || 0));
        setUniqueUsersCount(Number(res.uniqueUsersCount || 0));
      } else {
        setErrorMsg(res?.message || 'ডোর এক্সেস লগ লোড করা যায়নি।');
      }
    } catch (err) {
      setFeedLogs([]);
      setUserSummaries([]);
      setTotalCount(0);
      setUniqueUsersCount(0);
      setErrorMsg(err?.response?.data?.message || 'ডোর এক্সেস লগ লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, department, deviceSn, appliedSearch, page]);

  const fetchDevices = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingDevices(true);
    try {
      const res = await getBiometricDevices();
      if (res?.success) {
        setDevices(Array.isArray(res.data) ? res.data : []);
      }
    } catch (err) {
      console.error('Error fetching biometric devices:', err);
    } finally {
      if (showSpinner) setLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    fetchDevices(true);
    const interval = setInterval(() => fetchDevices(false), 30000);
    return () => clearInterval(interval);
  }, [fetchDevices]);

  useEffect(() => {
    if (devices.length > 0) {
      setDeviceForms((prev) => {
        const next = { ...prev };
        devices.forEach((d) => {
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

  const onlineDevicesCount = useMemo(
    () => devices.filter((d) => d.status === 'online').length,
    [devices]
  );

  const topVisitor = userSummaries.length > 0 ? userSummaries[0] : null;
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const hasActiveFilters = Boolean(department || deviceSn || searchTerm.trim());

  const handleResetFilters = () => {
    setDepartment('');
    setDeviceSn('');
    setSearchTerm('');
    setAppliedSearch('');
    setPage(1);
  };

  const handleRefreshAll = () => {
    if (activeTab === 'devices') {
      fetchDevices(true);
    } else {
      fetchLogs();
      fetchDevices(false);
    }
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (activeTab === 'summary') {
      if (userSummaries.length === 0) {
        Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
        return;
      }
      const data = userSummaries.map((u, i) => ({
        'ক্রমিক': i + 1,
        'Employee ID': u.employee_id || '-',
        Name: u.full_name || '-',
        Department: u.department || '-',
        Designation: u.designation || '-',
        'Total Entries (মোট প্রবেশ)': u.total_entries,
        'First Entry': formatTimeDhaka(u.first_entry, true),
        'Last Entry': formatTimeDhaka(u.last_entry, true),
        'All Entry Times': Array.isArray(u.entry_times) ? u.entry_times.join(', ') : ''
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Door_Entries_Summary');
      XLSX.writeFile(wb, `Door_Access_Summary_${selectedDate}.xlsx`);
    } else {
      if (feedLogs.length === 0) {
        Swal.fire('তথ্য নেই', 'এক্সপোর্ট করার মতো কোনো ডেটা নেই।', 'info');
        return;
      }
      const data = buildFeedExportRows(feedLogs, (iso) => formatTimeDhaka(iso, true));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Door_Access_Feed');
      XLSX.writeFile(wb, `Door_Access_Feed_${selectedDate}.xlsx`);
    }
  };

  // Biometric Device Handlers
  const handleDeviceFormChange = (id, field, value) => {
    setDeviceForms((prev) => {
      const current = prev[id] || {};
      if (field === 'purpose') {
        return {
          ...prev,
          [id]: {
            ...current,
            purpose: value,
            track_attendance: value === 'Access & Attendance'
          }
        };
      }
      return {
        ...prev,
        [id]: { ...current, [field]: value }
      };
    });
  };

  const handleSaveDevice = async (device) => {
    const formData = deviceForms[device.id];
    if (!formData) return;
    setSavingDeviceId(device.id);
    try {
      const res = await updateBiometricDevice(device.id, formData);
      if (res?.success) {
        Swal.fire({
          icon: 'success',
          title: 'সংরক্ষিত!',
          text: `${formData.device_name || device.serial_number} এর তথ্য সফলভাবে আপডেট হয়েছে।`,
          timer: 1500,
          showConfirmButton: false
        });
        fetchDevices(false);
      } else {
        Swal.fire('ব্যর্থ!', res?.message || 'আপডেট করা সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err?.response?.data?.message || err.message, 'error');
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
      if (res?.success) {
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
        fetchDevices(true);
      } else {
        Swal.fire('ব্যর্থ!', res?.message || 'ডিভাইস যুক্ত করা সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err?.response?.data?.message || err.message, 'error');
    } finally {
      setAddingDevice(false);
    }
  };

  const handleDeleteDevice = async (device) => {
    const confirmResult = await Swal.fire({
      title: 'ডিভাইসটি মুছে ফেলতে চান?',
      html: `<strong>${escapeHtml(device.device_name || device.serial_number)}</strong> (${escapeHtml(device.location || 'Door')}) সিস্টেম থেকে স্থায়ীভাবে ডিলিট হয়ে যাবে।`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#dc2626',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'হ্যাঁ, ডিলিট করুন',
      cancelButtonText: 'বাতিল'
    });

    if (!confirmResult.isConfirmed) return;

    setDeletingDeviceId(device.id);
    try {
      const res = await deleteBiometricDevice(device.id);
      if (res?.success) {
        Swal.fire({
          icon: 'success',
          title: 'ডিলিট সফল!',
          text: res.message || 'ডিভাইস সফলভাবে ডিলিট হয়েছে।',
          timer: 1500,
          showConfirmButton: false
        });
        setDeviceForms((prev) => {
          const next = { ...prev };
          delete next[device.id];
          return next;
        });
        fetchDevices(false);
      } else {
        Swal.fire('ব্যর্থ!', res?.message || 'ডিভাইস ডিলিট করা যায়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err?.response?.data?.message || err.message, 'error');
    } finally {
      setDeletingDeviceId(null);
    }
  };

  const handleTriggerCommand = async (deviceSnTarget, commandType, commandLabel) => {
    const confirmResult = await Swal.fire({
      title: `${commandLabel} নিশ্চিতকরণ`,
      text: `টার্মিনাল ${deviceSnTarget}-এ "${commandLabel}" কমান্ড পাঠানো হবে।`,
      icon: commandType === 'REBOOT' ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonText: 'হ্যাঁ, পাঠান',
      cancelButtonText: 'বাতিল'
    });

    if (!confirmResult.isConfirmed) return;

    setCommandRunningSn(deviceSnTarget);
    try {
      const res = await sendDeviceCommand(deviceSnTarget, commandType);
      if (res?.success) {
        Swal.fire({
          icon: 'success',
          title: 'কমান্ড পাঠানো হয়েছে!',
          text: res.message || 'পরবর্তী সিঙ্কে ডিভাইসটি কমান্ড কার্যকর করবে।',
          timer: 2000,
          showConfirmButton: false
        });
      } else {
        Swal.fire('ব্যর্থ!', res?.message || 'কমান্ড পাঠানো যায়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err?.response?.data?.message || err.message, 'error');
    } finally {
      setCommandRunningSn(null);
    }
  };

  const handleRemoteUnlock = async () => {
    const result = await Swal.fire({
      title: 'দরজা আনলক করতে চান?',
      text: 'প্রধান বায়োমেট্রিক ডোর ডিভাইসে রিমোট আনলক সিগন্যাল পাঠানো হবে।',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#2563eb',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'হ্যাঁ, আনলক করুন',
      cancelButtonText: 'বাতিল'
    });

    if (!result.isConfirmed) return;

    setUnlocking(true);
    try {
      const res = await triggerRemoteDoorUnlock();
      if (res?.success) {
        Swal.fire('সফল!', res.message || 'ডোর আনলক কমান্ড পাঠানো হয়েছে।', 'success');
      } else {
        Swal.fire('ব্যর্থ!', res?.message || 'কমান্ড পাঠানো সম্ভব হয়নি।', 'error');
      }
    } catch (err) {
      Swal.fire('ত্রুটি!', err?.response?.data?.message || err.message, 'error');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className={`dl-shell ${embedded ? '' : 'is-standalone'}`}>
      {/* Top Bar */}
      <div className={`dl-topbar ${embedded ? 'is-embedded' : ''}`}>
        {!embedded ? (
          <div>
            <h1 className="dl-title">ডোর লগ ও বায়োমেট্রিক ডিভাইস</h1>
            <p className="dl-subtitle">
              অফিসের দরজায় কর্মীদের প্রবেশের হিসাব, লাইভ পাঞ্চ ফিড এবং বায়োমেট্রিক ডিভাইস পরিচালনা
            </p>
          </div>
        ) : (
          <p className="dl-subtitle">
            দরজায় কর্মীদের প্রবেশের হিসাব, লাইভ পাঞ্চ ফিড এবং বায়োমেট্রিক ডিভাইস পরিচালনা
          </p>
        )}

        <div className="dl-top-actions">
          {!embedded && (
            <>
              <Link to="/attendance" className="dl-btn">
                <i className="fas fa-clock" aria-hidden="true" />
                <span>দৈনিক হাজিরা</span>
              </Link>
              <Link to="/attendance/monthly" className="dl-btn">
                <i className="fas fa-calendar-days" aria-hidden="true" />
                <span>মাসিক শিট</span>
              </Link>
            </>
          )}

          <button
            type="button"
            className="dl-btn"
            onClick={handleRemoteUnlock}
            disabled={unlocking}
            title="রিমোটলি অফিসের দরজা আনলক করুন"
          >
            <i className={`fas ${unlocking ? 'fa-spinner fa-spin' : 'fa-unlock-keyhole'}`} aria-hidden="true" />
            <span>ডোর আনলক</span>
          </button>

          <button
            type="button"
            className="dl-btn"
            onClick={handleRefreshAll}
            disabled={loading || loadingDevices}
            title="তথ্য রিফ্রেশ করুন"
          >
            <i className={`fas ${loading || loadingDevices ? 'fa-spinner fa-spin' : 'fa-rotate-right'}`} aria-hidden="true" />
            <span>রিফ্রেশ</span>
          </button>

          {activeTab === 'devices' ? (
            <button
              type="button"
              className="dl-btn is-primary"
              onClick={() => setShowAddDeviceModal(true)}
            >
              <i className="fas fa-plus" aria-hidden="true" />
              <span>নতুন ডিভাইস</span>
            </button>
          ) : (
            <button
              type="button"
              className="dl-btn is-success"
              onClick={handleExportExcel}
              disabled={loading || (activeTab === 'summary' ? userSummaries.length === 0 : feedLogs.length === 0)}
            >
              <i className="fas fa-file-excel" aria-hidden="true" />
              <span>এক্সপোর্ট</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Elevation 4-Cell Interactive KPI Strip */}
      <section className="dl-kpi-strip" aria-label="Door access and device summary">
        <button
          type="button"
          className={`dl-kpi-btn ${activeTab === 'feed' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('feed')}
        >
          <span className="dl-kpi-label">মোট দরজা খোলা (পাঞ্চ)</span>
          <div className="dl-kpi-value-row">
            <strong className="dl-kpi-value tone-brand">{totalCount}</strong>
            <span className="dl-kpi-unit">বার</span>
          </div>
          <span className="dl-kpi-meta">তারিখ: {selectedDate}</span>
        </button>

        <button
          type="button"
          className={`dl-kpi-btn ${activeTab === 'summary' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('summary')}
        >
          <span className="dl-kpi-label">প্রবেশকারী কর্মী</span>
          <div className="dl-kpi-value-row">
            <strong className="dl-kpi-value tone-success">{uniqueUsersCount}</strong>
            <span className="dl-kpi-unit">জন</span>
          </div>
          <span className="dl-kpi-meta">কর্মীভিত্তিক তালিকা দেখুন</span>
        </button>

        <button
          type="button"
          className="dl-kpi-btn"
          onClick={() => {
            if (topVisitor) setSelectedUserForDetail(topVisitor);
          }}
        >
          <span className="dl-kpi-label">সর্বাধিক প্রবেশকারী</span>
          <div className="dl-kpi-value-row">
            <strong className="dl-kpi-value is-text">
              {topVisitor ? topVisitor.full_name : 'রেকর্ড নেই'}
            </strong>
          </div>
          <span className="dl-kpi-meta">
            {topVisitor ? `মোট ${topVisitor.total_entries} বার প্রবেশ · বিস্তারিত দেখুন` : 'নির্বাচিত তারিখে কোনো পাঞ্চ নেই'}
          </span>
        </button>

        <button
          type="button"
          className={`dl-kpi-btn ${activeTab === 'devices' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('devices')}
        >
          <span className="dl-kpi-label">বায়োমেট্রিক ডিভাইস</span>
          <div className="dl-kpi-value-row">
            <strong className={`dl-kpi-value ${onlineDevicesCount > 0 ? 'tone-success' : devices.length > 0 ? 'tone-danger' : ''}`}>
              {onlineDevicesCount}/{devices.length}
            </strong>
            <span className="dl-kpi-unit">অনলাইন</span>
          </div>
          <span className="dl-kpi-meta">
            <span
              className={`dl-live-dot ${onlineDevicesCount > 0 ? 'is-online' : devices.length > 0 ? 'is-offline' : ''}`}
              aria-hidden="true"
            />
            <span>
              {devices.length === 0
                ? 'কোনো ডিভাইস যুক্ত নেই'
                : onlineDevicesCount === devices.length
                ? 'সব ডিভাইস সচল'
                : `${devices.length - onlineDevicesCount} টি অফলাইন · পরিচালনা করুন`}
            </span>
          </span>
        </button>
      </section>

      {/* Inline Error Banner */}
      {errorMsg && activeTab !== 'devices' && (
        <section className="dl-banner" role="alert">
          <div className="dl-banner-copy">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" className="dl-btn is-compact" onClick={fetchLogs}>
            <i className="fas fa-rotate-right" aria-hidden="true" />
            <span>আবার চেষ্টা করুন</span>
          </button>
        </section>
      )}

      {/* Main Single-Elevation Workspace Panel */}
      <section className="dl-panel" aria-label="Door logs and biometric devices workspace">
        {/* Sub-Tabs Bar */}
        <div className="dl-tabs-bar">
          <div className="dl-tabs" role="tablist" aria-label="Door logs views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'summary'}
              className={`dl-tab-btn ${activeTab === 'summary' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('summary')}
            >
              <i className="fas fa-users" aria-hidden="true" />
              <span>কর্মীভিত্তিক প্রবেশ</span>
              <span className="dl-tab-count">({userSummaries.length})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'feed'}
              className={`dl-tab-btn ${activeTab === 'feed' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('feed')}
            >
              <i className="fas fa-list-ul" aria-hidden="true" />
              <span>লাইভ পাঞ্চ ফিড</span>
              <span className="dl-tab-count">({totalCount})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'devices'}
              className={`dl-tab-btn ${activeTab === 'devices' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('devices')}
            >
              <i className="fas fa-server" aria-hidden="true" />
              <span>বায়োমেট্রিক ডিভাইস</span>
              <span className="dl-tab-count">({devices.length})</span>
            </button>
          </div>

          <div className="dl-tabs-meta">
            {activeTab === 'devices' ? (
              <span>প্রতি ৩০ সেকেন্ডে অটো-সিঙ্ক</span>
            ) : (
              <span>সময় অঞ্চল: Asia/Dhaka (BST)</span>
            )}
          </div>
        </div>

        {/* Filter Bar (Summary & Feed Views Only) */}
        {activeTab !== 'devices' && (
          <>
            <div className="dl-filters">
              <div className="dl-date-group" role="group" aria-label="Select log date">
                <button
                  type="button"
                  className="dl-date-btn"
                  title="পূর্ববর্তী দিন"
                  aria-label="Previous day"
                  onClick={() => handleShiftDay(-1)}
                >
                  <i className="fas fa-chevron-left" aria-hidden="true" />
                </button>
                <input
                  type="date"
                  className="dl-date-input"
                  aria-label="Log date"
                  value={selectedDate}
                  onChange={(e) => {
                    setSelectedDate(e.target.value || todayStr);
                    setPage(1);
                  }}
                />
                <button
                  type="button"
                  className="dl-date-btn"
                  title="পরবর্তী দিন"
                  aria-label="Next day"
                  onClick={() => handleShiftDay(1)}
                >
                  <i className="fas fa-chevron-right" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`dl-date-btn ${selectedDate === todayStr ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedDate(todayStr);
                    setPage(1);
                  }}
                >
                  আজ
                </button>
                <button
                  type="button"
                  className={`dl-date-btn ${selectedDate === yesterdayStr ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedDate(yesterdayStr);
                    setPage(1);
                  }}
                >
                  গতকাল
                </button>
              </div>

              <select
                className="dl-select"
                aria-label="Filter by department"
                value={department}
                onChange={(e) => {
                  setDepartment(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">সকল বিভাগ</option>
                {departments.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                className="dl-select"
                aria-label="Filter by biometric device"
                value={deviceSn}
                onChange={(e) => {
                  setDeviceSn(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">সকল ডিভাইস</option>
                {devices.map((d) => (
                  <option key={d.serial_number} value={d.serial_number}>
                    {d.device_name || 'Door'} ({d.location || 'Door'})
                  </option>
                ))}
              </select>

              <div className="dl-search-box">
                <i className="fas fa-search" aria-hidden="true" />
                <input
                  type="text"
                  className="dl-search-input"
                  placeholder="নাম বা আইডি খুঁজুন..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setPage(1);
                      setAppliedSearch(searchTerm.trim());
                    }
                  }}
                />
                {searchTerm && (
                  <button
                    type="button"
                    className="dl-search-clear"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchTerm('');
                      setAppliedSearch('');
                      setPage(1);
                    }}
                  >
                    <i className="fas fa-xmark" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="dl-result-meta">
              <span>
                {activeTab === 'summary'
                  ? `মোট ${userSummaries.length} জন কর্মী · ${totalCount} টি পাঞ্চ রেকর্ড`
                  : `মোট ${totalCount} টি পাঞ্চ রেকর্ডের মধ্যে দেখাচ্ছে ${feedLogs.length} টি`}
              </span>
              {hasActiveFilters && (
                <button type="button" className="dl-reset-link" onClick={handleResetFilters}>
                  ফিল্টার রিসেট করুন
                </button>
              )}
            </div>
          </>
        )}

        {/* VIEW 1: PER-PERSON ENTRY SUMMARY */}
        {activeTab === 'summary' && (
          loading ? (
            <div className="dl-state">
              <i className="fas fa-spinner fa-spin" aria-hidden="true" />
              <p>ডোর এক্সেস লগ লোড হচ্ছে...</p>
            </div>
          ) : userSummaries.length === 0 ? (
            <div className="dl-state">
              <i className="fas fa-door-closed" aria-hidden="true" />
              <p>নির্বাচিত তারিখে কোনো প্রবেশের তথ্য পাওয়া যায়নি।</p>
              {hasActiveFilters && (
                <span className="dl-state-hint">ফিল্টার পরিবর্তন বা রিসেট করে আবার দেখুন।</span>
              )}
            </div>
          ) : (
            <>
              <div className="dl-table-wrap">
                <table className="dl-table">
                  <thead>
                    <tr>
                      <th className="is-center" style={{ width: '54px' }}>#</th>
                      <th>কর্মী</th>
                      <th>বিভাগ ও পদবী</th>
                      <th className="is-center">মোট প্রবেশ</th>
                      <th>প্রথম প্রবেশ</th>
                      <th>শেষ প্রবেশ</th>
                      <th className="is-right">সময়সূচী</th>
                    </tr>
                  </thead>
                  <tbody>
                    {userSummaries.map((u, idx) => (
                      <tr key={u.user_id || idx}>
                        <td className="is-center dl-idx">{idx + 1}</td>
                        <td>
                          {u.user_id ? (
                            <Link to={`/profile/${u.user_id}`} className="dl-emp-name">
                              {u.full_name}
                            </Link>
                          ) : (
                            <span className="dl-emp-name">{u.full_name}</span>
                          )}
                          <div className="dl-sub">{u.employee_id || '-'}</div>
                        </td>
                        <td>
                          <div>{u.department || '-'}</div>
                          <div className="dl-sub">{u.designation || '-'}</div>
                        </td>
                        <td className="is-center">
                          <span
                            className={`dl-count ${getEntryCountTone(u.total_entries)}`}
                            title={`নির্বাচিত তারিখে মোট ${u.total_entries} বার প্রবেশ`}
                          >
                            <i className="fas fa-person-walking" aria-hidden="true" />
                            <span>{u.total_entries} বার</span>
                          </span>
                        </td>
                        <td>
                          <span className="dl-time is-in">{formatTimeDhaka(u.first_entry, true)}</span>
                        </td>
                        <td>
                          <span className="dl-time is-out">{formatTimeDhaka(u.last_entry, true)}</span>
                        </td>
                        <td className="is-right">
                          <button
                            type="button"
                            className="dl-btn is-compact"
                            onClick={() => setSelectedUserForDetail(u)}
                          >
                            <i className="fas fa-clock-rotate-left" aria-hidden="true" />
                            <span>সময়গুলো দেখুন</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Summary Cards */}
              <div className="dl-mobile-list">
                {userSummaries.map((u, idx) => (
                  <article key={u.user_id || idx} className="dl-mcard">
                    <div className="dl-mcard-head">
                      <div>
                        {u.user_id ? (
                          <Link to={`/profile/${u.user_id}`} className="dl-emp-name">
                            {u.full_name}
                          </Link>
                        ) : (
                          <div className="dl-emp-name">{u.full_name}</div>
                        )}
                        <div className="dl-sub">
                          {u.employee_id || '-'} · {u.department || '-'}
                        </div>
                      </div>
                      <span className={`dl-count ${getEntryCountTone(u.total_entries)}`}>
                        {u.total_entries} বার
                      </span>
                    </div>

                    <div className="dl-mcard-grid">
                      <div className="dl-mcard-metric">
                        <span className="dl-mcard-metric-label">প্রথম প্রবেশ</span>
                        <span className="dl-time is-in">{formatTimeDhaka(u.first_entry, true)}</span>
                      </div>
                      <div className="dl-mcard-metric">
                        <span className="dl-mcard-metric-label">শেষ প্রবেশ</span>
                        <span className="dl-time is-out">{formatTimeDhaka(u.last_entry, true)}</span>
                      </div>
                    </div>

                    <div className="dl-mcard-foot">
                      <span className="dl-sub">{u.designation || ''}</span>
                      <button
                        type="button"
                        className="dl-btn is-compact"
                        onClick={() => setSelectedUserForDetail(u)}
                      >
                        <i className="fas fa-clock-rotate-left" aria-hidden="true" />
                        <span>সময়গুলো দেখুন</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )
        )}

        {/* VIEW 2: LIVE RAW ACCESS FEED */}
        {activeTab === 'feed' && (
          loading ? (
            <div className="dl-state">
              <i className="fas fa-spinner fa-spin" aria-hidden="true" />
              <p>লাইভ পাঞ্চ ফিড লোড হচ্ছে...</p>
            </div>
          ) : feedLogs.length === 0 ? (
            <div className="dl-state">
              <i className="fas fa-list" aria-hidden="true" />
              <p>কোনো পাঞ্চ লগ পাওয়া যায়নি।</p>
              {hasActiveFilters && (
                <span className="dl-state-hint">ফিল্টার পরিবর্তন বা রিসেট করে আবার দেখুন।</span>
              )}
            </div>
          ) : (
            <>
              <div className="dl-table-wrap">
                <table className="dl-table">
                  <thead>
                    <tr>
                      <th>সময়</th>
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
                          <div className="dl-time">{formatTimeDhaka(log.punch_time, true)}</div>
                          <div className="dl-sub">{formatDateDhaka(log.punch_time)}</div>
                        </td>
                        <td>
                          {log.full_name ? (
                            <>
                              {log.user_id ? (
                                <Link to={`/profile/${log.user_id}`} className="dl-emp-name">
                                  {log.full_name}
                                </Link>
                              ) : (
                                <span className="dl-emp-name">{log.full_name}</span>
                              )}
                              <div className="dl-sub">
                                {log.employee_id || '-'}
                                {log.department ? ` · ${log.department}` : ''}
                              </div>
                            </>
                          ) : (
                            <span className="dl-unmatched">Unknown / Unmatched punch</span>
                          )}
                        </td>
                        <td>
                          <div>{log.device_name || log.device_sn || '-'}</div>
                          <div className="dl-sub">{log.device_location || 'Main Door'}</div>
                        </td>
                        <td>
                          <span className="dl-method">
                            <i className="fas fa-shield-halved" aria-hidden="true" />
                            <span>{log.verify_mode || 'Face'}</span>
                          </span>
                        </td>
                        <td>
                          <span className="dl-punch-type">{log.punch_type || 'Check-In'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Feed Cards */}
              <div className="dl-mobile-list">
                {feedLogs.map((log) => (
                  <article key={log.id} className="dl-mcard">
                    <div className="dl-mcard-head">
                      <div>
                        {log.full_name ? (
                          <>
                            {log.user_id ? (
                              <Link to={`/profile/${log.user_id}`} className="dl-emp-name">
                                {log.full_name}
                              </Link>
                            ) : (
                              <div className="dl-emp-name">{log.full_name}</div>
                            )}
                            <div className="dl-sub">
                              {log.employee_id || '-'}
                              {log.department ? ` · ${log.department}` : ''}
                            </div>
                          </>
                        ) : (
                          <div className="dl-unmatched">Unknown / Unmatched punch</div>
                        )}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="dl-time">{formatTimeDhaka(log.punch_time, true)}</div>
                        <div className="dl-sub">{formatDateDhaka(log.punch_time)}</div>
                      </div>
                    </div>

                    <div className="dl-mcard-foot">
                      <span className="dl-sub">
                        <i className="fas fa-door-open" style={{ marginRight: '0.3rem' }} aria-hidden="true" />
                        {log.device_name || log.device_sn || '-'} ({log.device_location || 'Main Door'})
                      </span>
                      <span className="dl-method">
                        <span>{log.verify_mode || 'Face'}</span>
                        <span className="dl-sep">·</span>
                        <span className="dl-punch-type">{log.punch_type || 'Check-In'}</span>
                      </span>
                    </div>
                  </article>
                ))}
              </div>

              {/* Pagination */}
              {totalCount > limit && (
                <div className="dl-pagination">
                  <span>
                    মোট {totalCount} টি লগের মধ্যে দেখাচ্ছে {(page - 1) * limit + 1} -{' '}
                    {Math.min(page * limit, totalCount)}
                  </span>
                  <div className="dl-page-controls">
                    <button
                      type="button"
                      className="dl-btn is-compact"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <i className="fas fa-chevron-left" aria-hidden="true" />
                      <span>আগের পৃষ্ঠা</span>
                    </button>
                    <span className="dl-page-info">
                      {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      className="dl-btn is-compact"
                      disabled={page * limit >= totalCount}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      <span>পরের পৃষ্ঠা</span>
                      <i className="fas fa-chevron-right" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )
        )}

        {/* VIEW 3: BIOMETRIC DEVICE MANAGEMENT */}
        {activeTab === 'devices' && (
          <>
            <div className="dl-devices-bar">
              <div className="dl-devices-summary">
                <span>
                  মোট <strong>{devices.length}</strong> টি ডিভাইস
                </span>
                <span className="dl-sep" aria-hidden="true">·</span>
                <span>
                  অনলাইন <strong style={{ color: 'var(--success)' }}>{onlineDevicesCount}</strong> টি
                </span>
                <span className="dl-sep" aria-hidden="true">·</span>
                <span>
                  অফলাইন <strong style={{ color: devices.length - onlineDevicesCount > 0 ? 'var(--danger)' : 'var(--text)' }}>{devices.length - onlineDevicesCount}</strong> টি
                </span>
              </div>

              <div className="dl-action-group">
                <button
                  type="button"
                  className="dl-btn is-compact"
                  onClick={() => fetchDevices(true)}
                  disabled={loadingDevices}
                >
                  <i className={`fas ${loadingDevices ? 'fa-spinner fa-spin' : 'fa-rotate-right'}`} aria-hidden="true" />
                  <span>স্ট্যাটাস চেক</span>
                </button>
                <button
                  type="button"
                  className="dl-btn is-compact is-primary"
                  onClick={() => setShowAddDeviceModal(true)}
                >
                  <i className="fas fa-plus" aria-hidden="true" />
                  <span>নতুন ডিভাইস যুক্ত করুন</span>
                </button>
              </div>
            </div>

            {loadingDevices && devices.length === 0 ? (
              <div className="dl-state">
                <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                <p>বায়োমেট্রিক ডিভাইস তালিকা লোড হচ্ছে...</p>
              </div>
            ) : devices.length === 0 ? (
              <div className="dl-state">
                <i className="fas fa-microchip" aria-hidden="true" />
                <p>কোনো বায়োমেট্রিক ডিভাইস এখনো সংযুক্ত হয়নি।</p>
                <span className="dl-state-hint">
                  ডিভাইসের ক্লাউড সার্ভার সেটিংসে office.speednetkhulna.com (Port 443) যুক্ত করুন অথবা উপরে নতুন ডিভাইস যোগ করুন।
                </span>
              </div>
            ) : (
              <div className="dl-devices-grid">
                {devices.map((device) => {
                  const form = deviceForms[device.id] || {
                    device_name: device.device_name || '',
                    location: device.location || '',
                    purpose: device.purpose || 'Access & Attendance',
                    track_attendance: device.track_attendance ?? true
                  };
                  const isOnline = device.status === 'online';
                  const isSaving = savingDeviceId === device.id;
                  const isDeleting = deletingDeviceId === device.id;
                  const isExecuting = commandRunningSn === device.serial_number;

                  return (
                    <article key={device.id} className="dl-device-card">
                      <div className="dl-device-card-head">
                        <div className="dl-device-identity">
                          <span className={`dl-live-dot ${isOnline ? 'is-online' : 'is-offline'}`} aria-hidden="true" />
                          <span className={`dl-device-state ${isOnline ? 'is-online' : 'is-offline'}`}>
                            {isOnline ? 'ONLINE' : 'OFFLINE'}
                          </span>
                          <span className="dl-sep" aria-hidden="true">·</span>
                          <span className="dl-device-model">{device.model || 'ZKTeco'}</span>
                          <span className="dl-sep" aria-hidden="true">·</span>
                          <span>SN: {device.serial_number}</span>
                          {device.ip_address && (
                            <>
                              <span className="dl-sep" aria-hidden="true">·</span>
                              <span>IP: {device.ip_address}</span>
                            </>
                          )}
                        </div>

                        <div className="dl-device-sync">
                          <i className="fas fa-clock" aria-hidden="true" />
                          <span>
                            {device.last_heartbeat
                              ? `সর্বশেষ সিঙ্ক: ${formatTimeDhaka(device.last_heartbeat)}`
                              : 'কখনো সিঙ্ক হয়নি'}
                          </span>
                        </div>
                      </div>

                      <div className="dl-form-grid-3">
                        <div className="dl-field">
                          <label className="dl-label" htmlFor={`dev-name-${device.id}`}>
                            ডিভাইসের নাম
                          </label>
                          <input
                            id={`dev-name-${device.id}`}
                            type="text"
                            className="dl-input"
                            value={form.device_name}
                            onChange={(e) => handleDeviceFormChange(device.id, 'device_name', e.target.value)}
                            placeholder="যেমন: হেড অফিস মেইন ডোর"
                          />
                        </div>

                        <div className="dl-field">
                          <label className="dl-label" htmlFor={`dev-loc-${device.id}`}>
                            লোকেশন / ব্রাঞ্চ
                          </label>
                          <input
                            id={`dev-loc-${device.id}`}
                            type="text"
                            className="dl-input"
                            value={form.location}
                            onChange={(e) => handleDeviceFormChange(device.id, 'location', e.target.value)}
                            placeholder="যেমন: Corporate Office"
                            list={`dl-branch-list-${device.id}`}
                          />
                          <datalist id={`dl-branch-list-${device.id}`}>
                            {BRANCHES.map((b) => (
                              <option key={b.id} value={b.name}>
                                {b.name}
                              </option>
                            ))}
                            <option value="Head Office">Head Office</option>
                            <option value="Server Room">Server Room</option>
                            <option value="IT Room">IT Room</option>
                          </datalist>
                        </div>

                        <div className="dl-field">
                          <label className="dl-label" htmlFor={`dev-purpose-${device.id}`}>
                            কাজের ধরন (Purpose)
                          </label>
                          <select
                            id={`dev-purpose-${device.id}`}
                            className="dl-input"
                            value={form.purpose}
                            onChange={(e) => handleDeviceFormChange(device.id, 'purpose', e.target.value)}
                          >
                            <option value="Access & Attendance">হাজিরা ও ডোর এক্সেস</option>
                            <option value="Access Only">শুধুমাত্র ডোর এক্সেস</option>
                          </select>
                        </div>
                      </div>

                      <div className="dl-device-actions">
                        <div className="dl-action-group">
                          <button
                            type="button"
                            className="dl-btn is-compact"
                            onClick={() => handleTriggerCommand(device.serial_number, 'UNLOCK_DOOR', 'ডোর আনলক')}
                            disabled={isExecuting}
                          >
                            <i className="fas fa-door-open" aria-hidden="true" />
                            <span>ডোর আনলক</span>
                          </button>
                          <button
                            type="button"
                            className="dl-btn is-compact"
                            onClick={() => handleTriggerCommand(device.serial_number, 'SYNC_USERS', 'ইউজার ডাটা সিঙ্ক')}
                            disabled={isExecuting}
                          >
                            <i className="fas fa-arrows-rotate" aria-hidden="true" />
                            <span>ইউজার সিঙ্ক</span>
                          </button>
                          <button
                            type="button"
                            className="dl-btn is-compact is-danger-outline"
                            onClick={() => handleTriggerCommand(device.serial_number, 'REBOOT', 'ডিভাইস রিস্টার্ট')}
                            disabled={isExecuting}
                          >
                            <i className="fas fa-power-off" aria-hidden="true" />
                            <span>রিবুট</span>
                          </button>
                        </div>

                        <div className="dl-action-group">
                          <button
                            type="button"
                            className="dl-btn is-compact is-danger-outline"
                            onClick={() => handleDeleteDevice(device)}
                            disabled={isDeleting}
                          >
                            <i className={`fas ${isDeleting ? 'fa-spinner fa-spin' : 'fa-trash'}`} aria-hidden="true" />
                            <span>ডিলিট</span>
                          </button>
                          <button
                            type="button"
                            className="dl-btn is-compact is-success"
                            onClick={() => handleSaveDevice(device)}
                            disabled={isSaving}
                          >
                            <i className={`fas ${isSaving ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                            <span>সংরক্ষণ</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      {/* Dark-Mode-Safe User Punch Timeline Modal */}
      {selectedUserForDetail && (
        <div
          className="dl-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedUserForDetail(null);
          }}
        >
          <div className="dl-modal" role="dialog" aria-modal="true" aria-label="Employee door entry timeline">
            <div className="dl-modal-head">
              <div>
                <h2 className="dl-modal-title">
                  <i className="fas fa-person-walking" style={{ color: 'var(--brand)' }} aria-hidden="true" />
                  <span>{selectedUserForDetail.full_name}-এর প্রবেশের সময়সূচী</span>
                </h2>
                <p className="dl-modal-sub">
                  {selectedUserForDetail.employee_id || '-'}
                  {selectedUserForDetail.designation ? ` · ${selectedUserForDetail.designation}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="dl-modal-close"
                aria-label="Close"
                onClick={() => setSelectedUserForDetail(null)}
              >
                ×
              </button>
            </div>

            <div className="dl-modal-body">
              <div className="dl-timeline-meta">
                <div className="dl-timeline-meta-item">
                  <span className="dl-timeline-meta-label">তারিখ</span>
                  <span className="dl-timeline-meta-val">{selectedDate}</span>
                </div>
                <div className="dl-timeline-meta-item">
                  <span className="dl-timeline-meta-label">বিভাগ</span>
                  <span className="dl-timeline-meta-val">{selectedUserForDetail.department || '-'}</span>
                </div>
                <div className="dl-timeline-meta-item">
                  <span className="dl-timeline-meta-label">মোট প্রবেশ</span>
                  <span className="dl-timeline-meta-val" style={{ color: 'var(--brand)' }}>
                    {selectedUserForDetail.total_entries} বার
                  </span>
                </div>
              </div>

              <div className="dl-timeline-list">
                {(
                  selectedUserForDetail.entry_details ||
                  (selectedUserForDetail.entry_times || []).map((t) => ({ time: t }))
                ).map((entry, idx, arr) => {
                  const doorLabel = entry.device_name
                    ? entry.location && entry.location !== entry.device_name
                      ? `${entry.device_name} (${entry.location})`
                      : entry.device_name
                    : entry.device_sn || '';
                  return (
                    <div key={idx} className="dl-timeline-item">
                      <div className="dl-timeline-left">
                        <span className="dl-timeline-step">{idx + 1}</span>
                        <div>
                          <div className="dl-timeline-title">
                            {idx === 0
                              ? 'দিনের প্রথম প্রবেশ (First-In)'
                              : idx === arr.length - 1
                              ? 'দিনের শেষ প্রবেশ (Last-In)'
                              : `প্রবেশ #${idx + 1}`}
                          </div>
                          {doorLabel && (
                            <div className="dl-timeline-door">
                              <i className="fas fa-door-open" style={{ marginRight: '0.3rem' }} aria-hidden="true" />
                              {doorLabel}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="dl-timeline-time">{entry.time}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="dl-modal-foot">
              {selectedUserForDetail.user_id && (
                <Link to={`/profile/${selectedUserForDetail.user_id}`} className="dl-btn is-compact">
                  <i className="fas fa-user" aria-hidden="true" />
                  <span>প্রোফাইল দেখুন</span>
                </Link>
              )}
              <button
                type="button"
                className="dl-btn is-compact"
                onClick={() => setSelectedUserForDetail(null)}
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dark-Mode-Safe Add Biometric Device Modal */}
      {showAddDeviceModal && (
        <div
          className="dl-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !addingDevice) setShowAddDeviceModal(false);
          }}
        >
          <div className="dl-modal" role="dialog" aria-modal="true" aria-label="Add biometric device">
            <div className="dl-modal-head">
              <div>
                <h2 className="dl-modal-title">
                  <i className="fas fa-circle-plus" style={{ color: 'var(--success)' }} aria-hidden="true" />
                  <span>নতুন বায়োমেট্রিক ডিভাইস যুক্ত করুন</span>
                </h2>
                <p className="dl-modal-sub">নতুন ZKTeco বায়োমেট্রিক টার্মিনাল সিস্টেমে নিবন্ধন করুন</p>
              </div>
              <button
                type="button"
                className="dl-modal-close"
                aria-label="Close"
                onClick={() => setShowAddDeviceModal(false)}
                disabled={addingDevice}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleAddDeviceSubmit}>
              <div className="dl-modal-body">
                <div className="dl-field">
                  <label className="dl-label" htmlFor="new-dev-sn">
                    ডিভাইস সিরিয়াল নম্বর *
                  </label>
                  <input
                    id="new-dev-sn"
                    type="text"
                    className="dl-input"
                    placeholder="উদাঃ BTD9240360057"
                    value={newDeviceForm.serial_number}
                    onChange={(e) => setNewDeviceForm({ ...newDeviceForm, serial_number: e.target.value })}
                    required
                  />
                </div>

                <div className="dl-field">
                  <label className="dl-label" htmlFor="new-dev-name">
                    ডিভাইসের নাম
                  </label>
                  <input
                    id="new-dev-name"
                    type="text"
                    className="dl-input"
                    placeholder="উদাঃ Main Entrance SenseFace"
                    value={newDeviceForm.device_name}
                    onChange={(e) => setNewDeviceForm({ ...newDeviceForm, device_name: e.target.value })}
                  />
                </div>

                <div className="dl-form-grid-2">
                  <div className="dl-field">
                    <label className="dl-label" htmlFor="new-dev-model">
                      মডেল
                    </label>
                    <input
                      id="new-dev-model"
                      type="text"
                      className="dl-input"
                      placeholder="SenseFace 3A / MB10-VL"
                      value={newDeviceForm.model}
                      onChange={(e) => setNewDeviceForm({ ...newDeviceForm, model: e.target.value })}
                    />
                  </div>
                  <div className="dl-field">
                    <label className="dl-label" htmlFor="new-dev-ip">
                      আইপি অ্যাড্রেস (ঐচ্ছিক)
                    </label>
                    <input
                      id="new-dev-ip"
                      type="text"
                      className="dl-input"
                      placeholder="192.168.1.201"
                      value={newDeviceForm.ip_address}
                      onChange={(e) => setNewDeviceForm({ ...newDeviceForm, ip_address: e.target.value })}
                    />
                  </div>
                </div>

                <div className="dl-field">
                  <label className="dl-label" htmlFor="new-dev-loc">
                    লোকেশন / রুম
                  </label>
                  <input
                    id="new-dev-loc"
                    type="text"
                    className="dl-input"
                    placeholder="উদাঃ Main Office Entrance"
                    value={newDeviceForm.location}
                    onChange={(e) => setNewDeviceForm({ ...newDeviceForm, location: e.target.value })}
                    list="dl-new-device-branches"
                  />
                  <datalist id="dl-new-device-branches">
                    {BRANCHES.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                    <option value="Main Office Entrance">Main Office Entrance</option>
                    <option value="Server Room">Server Room</option>
                    <option value="IT Room">IT Room</option>
                  </datalist>
                </div>

                <div className="dl-field">
                  <label className="dl-label" htmlFor="new-dev-purpose">
                    ডিভাইসের উদ্দেশ্য (Purpose)
                  </label>
                  <select
                    id="new-dev-purpose"
                    className="dl-input"
                    value={newDeviceForm.purpose}
                    onChange={(e) => setNewDeviceForm({ ...newDeviceForm, purpose: e.target.value })}
                  >
                    <option value="Access & Attendance">হাজিরা ও ডোর এক্সেস (Attendance + Door)</option>
                    <option value="Access Only">শুধুমাত্র ডোর এক্সেস (No Attendance)</option>
                  </select>
                </div>
              </div>

              <div className="dl-modal-foot">
                <button
                  type="button"
                  className="dl-btn"
                  onClick={() => setShowAddDeviceModal(false)}
                  disabled={addingDevice}
                >
                  বাতিল
                </button>
                <button type="submit" className="dl-btn is-success" disabled={addingDevice}>
                  <i className={`fas ${addingDevice ? 'fa-spinner fa-spin' : 'fa-plus'}`} aria-hidden="true" />
                  <span>{addingDevice ? 'যুক্ত হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DoorAccessLogs;
