import React, { useState, useMemo, useEffect, useRef } from 'react';
import moment from 'moment';
import html2canvas from 'html2canvas';
import BrandLogo from '../components/BrandLogo';
import { getEmployees } from '../services/employeeService';
import {
  deleteMonthlyAward,
  getMonthlyAwards,
  publishMonthlyAward,
  saveMonthlyAward,
} from '../services/employeeOfTheMonthService';
import '../styles/EmployeeOfTheMonthGenerator.css';

const formatAwardMonth = (value) => {
  const parsed = moment(value, 'YYYY-MM', true);
  return parsed.isValid() ? parsed.format('MMMM, YYYY').toUpperCase() : '';
};

const formatDisplayMonthYear = (value) => {
  const parsed = moment(value, 'YYYY-MM', true);
  return parsed.isValid() ? parsed.format('MMMM, YYYY') : '';
};

const isSuperAdminRole = (role) => {
  const r = String(role || '').trim().toLowerCase();
  return r === 'super admin' || r === 'superadmin';
};

const getTodayDhaka = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

const buildFallbackAvatar = (name, bg = '2563eb') =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(name || 'U')}&background=${bg}&color=fff&size=64`;

const buildDefaultCertData = (monthValue = moment().format('YYYY-MM')) => {
  const parsed = moment(monthValue, 'YYYY-MM', true);
  const ym = parsed.isValid() ? parsed.format('YYYYMM') : moment().format('YYYYMM');
  const yr = parsed.isValid() ? parsed.format('YYYY') : moment().format('YYYY');
  return {
    refNo: `SNKHL/HR/EOM/${ym}/01`,
    issueDate: moment().format('DD/MM/YYYY'),
    headerPrefix: 'FOR EMPLOYEE OF THE MONTH',
    monthYear: formatAwardMonth(monthValue) || moment().format('MMMM, YYYY').toUpperCase(),
    awardLead: 'This certificate is awarded to',
    employeeName: 'SK Mehadi Hasan Jony',
    appreciationLine1: 'We strongly appreciate your outstanding participation & achievement',
    appreciationLine2: 'for',
    orgName: 'Speed Net',
    yearBanner: `During The Year ${yr}`,
    signerTitle: 'SIGNATURE',
    signerDesignation: 'Director',
    signerOrg: 'Speed Net Khulna',
    frameColor: '#476778',
  };
};

const buildDefaultPhotoData = (monthValue = moment().format('YYYY-MM')) => {
  const parsed = moment(monthValue, 'YYYY-MM', true);
  return {
    year: parsed.isValid() ? parsed.format('YYYY') : moment().format('YYYY'),
    month: parsed.isValid() ? parsed.format('MMMM') : moment().format('MMMM'),
    title: 'Employee of The Month',
    employeeName: 'Abu Bakkar Siddik',
    designation: 'Finance Manager',
    department: 'Finance',
    functionName: 'Accounts & Revenue',
    thankYouText: 'Thank You For Your Hard Work',
    photoUrl: '',
  };
};

const EmployeeOfTheMonthGenerator = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const isSuperAdmin = isSuperAdminRole(user?.role);
  const hasPermission = (perm) => {
    if (isSuperAdmin) return true;
    return Boolean(
      user?.all_access ||
      user?.permissions?.all_access ||
      user?.permissions?.[perm] ||
      user?.[perm]
    );
  };
  const canAccess = hasPermission('appointment_letters.generate') || hasPermission('p_appointment_letter');

  const [templateMode, setTemplateMode] = useState('photo_frame');
  const [dockTab, setDockTab] = useState('winner'); // 'winner' | 'customize' | 'history'
  const [awardMonth, setAwardMonth] = useState(() => moment().format('YYYY-MM'));

  const [monthlyAwards, setMonthlyAwards] = useState([]);
  const [awardsLoading, setAwardsLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [savingAward, setSavingAward] = useState(false);
  const [deletingAwardMonth, setDeletingAwardMonth] = useState('');
  const [publishingMonth, setPublishingMonth] = useState('');
  const [publishAt, setPublishAt] = useState('');
  const [editingAwardMonth, setEditingAwardMonth] = useState('');
  const [awardMessage, setAwardMessage] = useState('');
  const [downloadingPng, setDownloadingPng] = useState(false);

  const [certData, setCertData] = useState(() => buildDefaultCertData(moment().format('YYYY-MM')));
  const [photoData, setPhotoData] = useState(() => buildDefaultPhotoData(moment().format('YYYY-MM')));
  const [refNoDirty, setRefNoDirty] = useState(false);

  // Zoom / Fit stage state
  const [zoomMode, setZoomMode] = useState('fit'); // 'fit' | '0.75' | '0.85' | '1' | '1.15'
  const [stageWidth, setStageWidth] = useState(900);
  const canvasStageRef = useRef(null);
  const certificateRef = useRef(null);
  const posterRef = useRef(null);

  // DB Employee Select
  const [employees, setEmployees] = useState([]);
  const [empLoading, setEmpLoading] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [showEmpDropdown, setShowEmpDropdown] = useState(false);
  const [selectedEmpId, setSelectedEmpId] = useState(null);
  const empSearchWrapRef = useRef(null);

  useEffect(() => {
    document.body.classList.add('certificate-generator-active');
    return () => document.body.classList.remove('certificate-generator-active');
  }, []);

  // Measure preview stage width for responsive 'Fit' zoom
  useEffect(() => {
    const el = canvasStageRef.current;
    if (!el) return undefined;
    const updateSize = () => {
      if (el.clientWidth > 0) setStageWidth(el.clientWidth);
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    let alive = true;
    setEmpLoading(true);
    getEmployees()
      .then((data) => {
        if (alive) setEmployees(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (alive) setEmployees([]);
      })
      .finally(() => {
        if (alive) setEmpLoading(false);
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    setAwardsLoading(true);
    getMonthlyAwards()
      .then((records) => {
        if (alive) setMonthlyAwards(Array.isArray(records) ? records : []);
      })
      .catch(() => {
        if (alive) setAwardMessage('Could not load saved monthly winner records.');
      })
      .finally(() => {
        if (alive) setAwardsLoading(false);
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onDocClick = (e) => {
      if (empSearchWrapRef.current && !empSearchWrapRef.current.contains(e.target)) {
        setShowEmpDropdown(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employees.slice(0, 30);
    return employees.filter((emp) => {
      const hay = `${emp.full_name || ''} ${emp.employee_id || ''} ${emp.designation || ''} ${emp.department || ''}`.toLowerCase();
      return hay.includes(q);
    }).slice(0, 30);
  }, [employees, empSearch]);

  const selectedEmployee = useMemo(() => {
    if (selectedEmpId == null) return null;
    return employees.find((e) => Number(e.id) === Number(selectedEmpId)) || null;
  }, [employees, selectedEmpId]);

  const filteredAwards = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return monthlyAwards;
    return monthlyAwards.filter((record) => {
      const monthLabel = formatAwardMonth(record.award_month).toLowerCase();
      const empName = String(record.employee_name || '').toLowerCase();
      return monthLabel.includes(q) || empName.includes(q) || String(record.award_month || '').toLowerCase().includes(q);
    });
  }, [monthlyAwards, historySearch]);

  const buildProfilePicUrl = (emp) => {
    if (!emp?.profile_pic || emp.profile_pic === 'default.png') return '';
    return `/uploads/${emp.profile_pic}`;
  };

  const handleSelectEmployee = (emp) => {
    setSelectedEmpId(emp.id);
    setEmpSearch('');
    setShowEmpDropdown(false);
    const picUrl = buildProfilePicUrl(emp);
    setPhotoData((prev) => ({
      ...prev,
      employeeName: emp.full_name || prev.employeeName,
      designation: emp.designation || prev.designation,
      department: emp.department || prev.department,
      photoUrl: picUrl || prev.photoUrl,
    }));
    setCertData((prev) => ({
      ...prev,
      employeeName: emp.full_name || prev.employeeName,
    }));
  };

  const handleClearSelectedEmployee = () => {
    setSelectedEmpId(null);
    setEmpSearch('');
    setShowEmpDropdown(false);
  };

  const handleCertChange = (e) => {
    const { name, value } = e.target;
    if (name === 'employeeName') {
      setSelectedEmpId(null);
      setPhotoData((prev) => ({ ...prev, employeeName: value }));
    }
    if (name === 'refNo') setRefNoDirty(true);
    setCertData((prev) => ({ ...prev, [name]: value }));
  };

  const handlePhotoChange = (e) => {
    const { name, value } = e.target;
    if (name === 'employeeName') {
      setSelectedEmpId(null);
      setCertData((prev) => ({ ...prev, employeeName: value }));
    }
    setPhotoData((prev) => ({ ...prev, [name]: value }));
  };

  const handleAwardMonthChange = (e) => {
    const value = e.target.value;
    const parsed = moment(value, 'YYYY-MM', true);
    setAwardMonth(value);
    setCertData((prev) => ({
      ...prev,
      monthYear: formatAwardMonth(value),
      ...(refNoDirty ? {} : { refNo: `SNKHL/HR/EOM/${value.replace('-', '')}/01` }),
    }));
    if (parsed.isValid()) {
      setPhotoData((prev) => ({
        ...prev,
        year: parsed.format('YYYY'),
        month: parsed.format('MMMM'),
      }));
    }
  };

  const updateAwardMonthPart = (part, value) => {
    const [, year = moment().format('YYYY'), month = moment().format('MM')] = awardMonth.match(/^(\d{4})-(\d{2})$/) || [];
    handleAwardMonthChange({ target: { value: part === 'year' ? `${value}-${month}` : `${year}-${value}` } });
  };

  const applyRecordToPreview = (record) => {
    const month = String(record.award_month || '').slice(0, 7);
    const parsed = moment(month, 'YYYY-MM', true);
    const savedCertificate = record.certificate_data && typeof record.certificate_data === 'object'
      ? record.certificate_data
      : {};
    const empName = record.employee_name || savedCertificate.employeeName || '';
    const matchedEmp = record.employee_id
      ? employees.find((e) => Number(e.id) === Number(record.employee_id))
      : null;

    setAwardMonth(month);
    setCertData((prev) => ({
      ...prev,
      ...savedCertificate,
      monthYear: formatAwardMonth(month),
      employeeName: empName,
    }));
    setPhotoData((prev) => ({
      ...prev,
      year: parsed.isValid() ? parsed.format('YYYY') : prev.year,
      month: parsed.isValid() ? parsed.format('MMMM') : prev.month,
      employeeName: empName || prev.employeeName,
      designation: matchedEmp?.designation || prev.designation,
      department: matchedEmp?.department || prev.department,
      photoUrl: matchedEmp ? (buildProfilePicUrl(matchedEmp) || prev.photoUrl) : prev.photoUrl,
    }));
    setRefNoDirty(false);
    setSelectedEmpId(record.employee_id ? Number(record.employee_id) : null);
  };

  const handleLoadAward = (record) => {
    const month = String(record.award_month || '').slice(0, 7);
    applyRecordToPreview(record);
    setEditingAwardMonth('');
    setAwardMessage(`Loaded ${formatAwardMonth(month)} — ${record.employee_name}.`);
  };

  const handleEditAward = (record) => {
    const month = String(record.award_month || '').slice(0, 7);
    applyRecordToPreview(record);
    setEditingAwardMonth(month);
    setPublishAt(record.publish_at ? String(record.publish_at).slice(0, 10) : '');
    setDockTab('winner');
    setAwardMessage(`Editing ${formatAwardMonth(month)} — ${record.employee_name}.`);
  };

  const activeEmployeeName = String(
    (templateMode === 'photo_frame' ? photoData.employeeName : certData.employeeName) ||
    certData.employeeName ||
    photoData.employeeName ||
    ''
  ).trim();

  const handleSaveAward = async () => {
    const employeeName = activeEmployeeName;
    const monthLabel = formatAwardMonth(awardMonth);
    if (!monthLabel) {
      setAwardMessage('Choose a valid month and year first.');
      return;
    }
    if (!employeeName) {
      setAwardMessage('Enter or select the employee name first.');
      return;
    }
    if (selectedEmpId == null) {
      setAwardMessage('Select the employee from the DB list so employee_id is saved.');
      return;
    }
    if (!publishAt) {
      setAwardMessage('Select a Publish Date first.');
      return;
    }
    const existing = monthlyAwards.find((record) => record.award_month === awardMonth);
    if (existing && editingAwardMonth !== awardMonth && !window.confirm(`${monthLabel} already has a saved winner (${existing.employee_name}). Replace that record with ${employeeName}?`)) {
      return;
    }

    setSavingAward(true);
    setAwardMessage('');
    try {
      const saved = await saveMonthlyAward(awardMonth, {
        employee_id: selectedEmpId,
        employee_name: employeeName,
        certificate_data: { ...certData, employeeName, monthYear: monthLabel },
        is_published: Boolean(publishAt),
        publish_at: publishAt || null,
      });
      setMonthlyAwards((current) => [saved, ...current.filter((record) => record.award_month !== saved.award_month)]
        .sort((a, b) => b.award_month.localeCompare(a.award_month)));
      setEditingAwardMonth('');
      setAwardMessage(`${editingAwardMonth ? 'Updated' : 'Saved'} ${monthLabel} — ${employeeName} (${saved.is_published ? (saved.publish_at ? `Scheduled ${saved.publish_at}` : 'Published') : 'Draft - Hidden'}).`);
    } catch (error) {
      setAwardMessage(error.response?.data?.message || 'Could not save the monthly winner.');
    } finally {
      setSavingAward(false);
    }
  };

  const handleTogglePublish = async (record) => {
    const month = String(record.award_month || '').slice(0, 7);
    const nextPublished = !record.is_published;
    setPublishingMonth(month);
    setAwardMessage('');
    try {
      const updated = await publishMonthlyAward(month, { is_published: nextPublished, publish_at: null });
      setMonthlyAwards((current) => current.map((r) => (r.award_month === updated.award_month ? updated : r)));
      setAwardMessage(`${nextPublished ? 'Published' : 'Unpublished'} ${formatAwardMonth(month)} — ${updated.employee_name}.`);
    } catch (error) {
      setAwardMessage(error.response?.data?.message || 'Could not update publish status.');
    } finally {
      setPublishingMonth('');
    }
  };

  const handleDeleteAward = async (record) => {
    const month = String(record.award_month || '').slice(0, 7);
    const monthLabel = formatAwardMonth(month);
    if (!window.confirm(`Delete ${monthLabel} winner record for ${record.employee_name}? This cannot be undone.`)) return;
    setDeletingAwardMonth(month);
    setAwardMessage('');
    try {
      await deleteMonthlyAward(month);
      setMonthlyAwards((current) => current.filter((item) => item.award_month !== month));
      if (editingAwardMonth === month) setEditingAwardMonth('');
      setAwardMessage(`Deleted ${monthLabel} winner record.`);
    } catch (error) {
      setAwardMessage(error.response?.data?.message || 'Could not delete the monthly winner.');
    } finally {
      setDeletingAwardMonth('');
    }
  };

  const awardYear = awardMonth.slice(0, 4);
  const awardMonthNumber = awardMonth.slice(5, 7);
  const awardYears = useMemo(() => {
    const currentYear = moment().year();
    const years = new Set(Array.from({ length: 11 }, (_, index) => String(currentYear - 5 + index)));
    monthlyAwards.forEach((record) => years.add(String(record.award_month || '').slice(0, 4)));
    years.add(awardYear);
    return [...years].filter((year) => /^\d{4}$/.test(year)).sort((a, b) => Number(b) - Number(a));
  }, [monthlyAwards, awardYear]);

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        setPhotoData((prev) => ({ ...prev, photoUrl: uploadEvent.target?.result || '' }));
      };
      reader.readAsDataURL(file);
    }
  };

  const downloadCertificatePng = async () => {
    const target = templateMode === 'certificate' ? certificateRef.current : posterRef.current;
    if (!target || downloadingPng) return;
    setDownloadingPng(true);
    try {
      const canvas = await html2canvas(target, {
        scale: 2,
        useCORS: true,
        backgroundColor: null,
        logging: false,
      });
      const link = document.createElement('a');
      link.download = templateMode === 'certificate'
        ? `employee-of-the-month-${certData.employeeName || 'certificate'}.png`
        : `employee-of-the-month-poster-${photoData.employeeName || 'poster'}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleReset = () => {
    const currentMonth = moment().format('YYYY-MM');
    if (templateMode === 'certificate') {
      setCertData(buildDefaultCertData(currentMonth));
      setPhotoData((prev) => ({
        ...prev,
        year: moment(currentMonth, 'YYYY-MM').format('YYYY'),
        month: moment(currentMonth, 'YYYY-MM').format('MMMM'),
      }));
      setAwardMonth(currentMonth);
      setAwardMessage('');
      setEditingAwardMonth('');
      setRefNoDirty(false);
    } else {
      setPhotoData(buildDefaultPhotoData(currentMonth));
      setAwardMonth(currentMonth);
      setCertData((prev) => ({
        ...prev,
        monthYear: formatAwardMonth(currentMonth),
        ...(refNoDirty ? {} : { refNo: `SNKHL/HR/EOM/${currentMonth.replace('-', '')}/01` }),
      }));
    }
    setZoomMode('fit');
  };

  // Compute artwork zoom scale
  const baseWidth = templateMode === 'certificate' ? 1000 : 620;
  const baseHeight = templateMode === 'certificate' ? 750 : 877;
  const fitZoom = useMemo(() => {
    const availableW = Math.max(320, stageWidth - 24);
    const maxStageScale = templateMode === 'certificate' ? 0.92 : 0.78;
    return Math.min(maxStageScale, Math.max(0.38, Number((availableW / baseWidth).toFixed(3))));
  }, [stageWidth, baseWidth, templateMode]);

  const effectiveZoom = zoomMode === 'fit' ? fitZoom : Number(zoomMode);
  const scaledWidth = Math.round(baseWidth * effectiveZoom);
  const scaledHeight = Math.round(baseHeight * effectiveZoom);

  const isSuccessMessage = ['Saved', 'Updated', 'Published', 'Unpublished', 'Deleted', 'Loaded', 'Editing', 'Edit cancelled']
    .some((prefix) => awardMessage.startsWith(prefix));

  const todayStr = getTodayDhaka();

  if (!canAccess) {
    return (
      <div className="container-fluid p-4">
        <div className="alert alert-danger mb-0">
          <i className="fas fa-lock me-2"></i>
          No permission to generate Employee Of The Month. (Permission: appointment_letters.generate)
        </div>
      </div>
    );
  }

  return (
    <div className="eotm-studio-shell">
      <style>{`@media print { @page { size: ${templateMode === 'certificate' ? '8in 6in' : 'A4 portrait'}; margin: 0; } }`}</style>

      {/* Top Studio Header Bar */}
      <header className="eotm-studio-header no-print">
        <div className="eotm-header-left">
          <div className="eotm-brand-badge" aria-hidden="true">
            <i className="fas fa-award"></i>
          </div>
          <div className="eotm-title-block">
            <div className="eotm-title-row">
              <h1 className="eotm-title">Employee of the Month Studio</h1>
              {editingAwardMonth ? (
                <span className="eotm-status-pill is-editing">
                  <i className="fas fa-pen"></i>
                  Editing {formatDisplayMonthYear(editingAwardMonth)}
                </span>
              ) : selectedEmployee ? (
                <span className="eotm-status-pill is-winner">
                  <i className="fas fa-user-check"></i>
                  {selectedEmployee.full_name}
                </span>
              ) : (
                <span className="eotm-status-pill">
                  <i className="far fa-calendar"></i>
                  {formatDisplayMonthYear(awardMonth)}
                </span>
              )}
            </div>
            <p className="eotm-subtitle">
              Select a winner, schedule publication, and export print-ready A4 Poster or 8×6 Certificate
            </p>
          </div>
        </div>

        {/* Segmented Template Switcher */}
        <div className="eotm-template-switcher" role="tablist" aria-label="Template format">
          <button
            type="button"
            role="tab"
            aria-selected={templateMode === 'photo_frame'}
            className={`eotm-template-btn ${templateMode === 'photo_frame' ? 'is-active is-poster' : ''}`}
            onClick={() => setTemplateMode('photo_frame')}
          >
            <i className="fas fa-image"></i>
            Photo Frame (A4 Portrait)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={templateMode === 'certificate'}
            className={`eotm-template-btn ${templateMode === 'certificate' ? 'is-active' : ''}`}
            onClick={() => setTemplateMode('certificate')}
          >
            <i className="fas fa-certificate"></i>
            Certificate (8×6 Landscape)
          </button>
        </div>

        {/* Header Actions */}
        <div className="eotm-header-actions">
          <button
            type="button"
            className="eotm-action-btn eotm-action-ghost"
            onClick={handleReset}
            title="Reset current template to defaults"
          >
            <i className="fas fa-undo"></i>
            Reset
          </button>
          <button
            type="button"
            className="eotm-action-btn eotm-action-gold"
            onClick={() => window.print()}
          >
            <i className="fas fa-print"></i>
            Print / PDF
          </button>
          <button
            type="button"
            className="eotm-action-btn eotm-action-primary"
            onClick={downloadCertificatePng}
            disabled={downloadingPng}
          >
            <i className={`fas ${downloadingPng ? 'fa-spinner fa-spin' : 'fa-download'}`}></i>
            {downloadingPng ? 'Rendering PNG...' : 'Download PNG'}
          </button>
        </div>
      </header>

      {/* Main Two-Column Studio Workspace */}
      <div className="eotm-studio-grid">
        {/* Left Control Dock */}
        <aside className="eotm-control-dock no-print" aria-label="Studio controls">
          <div className="eotm-dock-tabs" role="tablist" aria-label="Studio sections">
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'winner'}
              className={`eotm-dock-tab ${dockTab === 'winner' ? 'is-active' : ''}`}
              onClick={() => setDockTab('winner')}
            >
              <i className="fas fa-trophy"></i>
              Winner &amp; Save
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'customize'}
              className={`eotm-dock-tab ${dockTab === 'customize' ? 'is-active' : ''}`}
              onClick={() => setDockTab('customize')}
            >
              <i className="fas fa-sliders-h"></i>
              Customize
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'history'}
              className={`eotm-dock-tab ${dockTab === 'history' ? 'is-active' : ''}`}
              onClick={() => setDockTab('history')}
            >
              <i className="fas fa-clock-rotate-left"></i>
              History
              <span className="eotm-tab-count">{monthlyAwards.length}</span>
            </button>
          </div>

          <div className="eotm-dock-scroll">
            {/* TAB 1: WINNER & SAVE (Always visible in both Photo Frame and Certificate modes) */}
            {dockTab === 'winner' && (
              <>
                {/* Step 1: Select Winner from Database */}
                <section className="eotm-card">
                  <div className="eotm-card-head">
                    <h2 className="eotm-card-title">
                      <span className="eotm-step-num is-emerald">1</span>
                      Select Winner from Database
                    </h2>
                  </div>

                  <div className="eotm-search-wrap" ref={empSearchWrapRef}>
                    <label className="eotm-label" htmlFor="eotm-emp-search">
                      <span>Search employee (name / ID / role / dept)</span>
                    </label>
                    <div className="eotm-search-input-box">
                      <i className="fas fa-search eotm-search-icon" aria-hidden="true"></i>
                      <input
                        id="eotm-emp-search"
                        type="text"
                        className="eotm-input"
                        value={empSearch}
                        onChange={(e) => {
                          setEmpSearch(e.target.value);
                          setShowEmpDropdown(true);
                        }}
                        onFocus={() => setShowEmpDropdown(true)}
                        placeholder={empLoading ? 'Loading directory...' : 'Type e.g. Jony, SNKHL, Finance...'}
                      />
                      {empSearch && (
                        <button
                          type="button"
                          className="eotm-search-clear"
                          onClick={() => setEmpSearch('')}
                          aria-label="Clear search"
                        >
                          <i className="fas fa-times"></i>
                        </button>
                      )}
                    </div>

                    {showEmpDropdown && (
                      <div className="eotm-emp-dropdown" role="listbox" aria-label="Employee results">
                        {empLoading ? (
                          <div style={{ padding: '16px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            <i className="fas fa-spinner fa-spin me-2"></i>Loading employees...
                          </div>
                        ) : filteredEmployees.length === 0 ? (
                          <div style={{ padding: '16px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            No matching employees found
                          </div>
                        ) : (
                          filteredEmployees.map((emp) => (
                            <button
                              type="button"
                              key={emp.id}
                              className="eotm-emp-item"
                              onClick={() => handleSelectEmployee(emp)}
                            >
                              <img
                                src={emp.profile_pic && emp.profile_pic !== 'default.png' ? `/uploads/${emp.profile_pic}` : buildFallbackAvatar(emp.full_name)}
                                alt={emp.full_name}
                                className="eotm-emp-avatar"
                                onError={(e) => { e.target.src = buildFallbackAvatar(emp.full_name); }}
                              />
                              <div className="eotm-emp-meta">
                                <div className="eotm-emp-name">{emp.full_name}</div>
                                <div className="eotm-emp-sub">
                                  {emp.designation || '—'} • {emp.department || '—'}{emp.employee_id ? ` • ${emp.employee_id}` : ''}
                                </div>
                              </div>
                              <i className="fas fa-plus eotm-emp-pick-icon" aria-hidden="true"></i>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <div className="eotm-search-meta">
                    <span>{empLoading ? 'Syncing employee list...' : `${employees.length} staff in directory`}</span>
                    <span>Showing {filteredEmployees.length}</span>
                  </div>

                  {selectedEmployee ? (
                    <>
                      <div className="eotm-winner-card">
                        <img
                          src={selectedEmployee.profile_pic && selectedEmployee.profile_pic !== 'default.png'
                            ? `/uploads/${selectedEmployee.profile_pic}`
                            : buildFallbackAvatar(selectedEmployee.full_name, '059669')}
                          alt={selectedEmployee.full_name}
                          className="eotm-winner-avatar"
                          onError={(e) => { e.target.src = buildFallbackAvatar(selectedEmployee.full_name, '059669'); }}
                        />
                        <div className="eotm-winner-info">
                          <div className="eotm-winner-name">{selectedEmployee.full_name}</div>
                          <div className="eotm-winner-role">
                            {selectedEmployee.designation || '—'} • {selectedEmployee.department || '—'}
                          </div>
                          {selectedEmployee.employee_id && (
                            <span className="eotm-winner-id-badge">ID: {selectedEmployee.employee_id}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="eotm-winner-clear"
                          onClick={handleClearSelectedEmployee}
                          title="Clear selected winner"
                        >
                          Clear
                        </button>
                      </div>
                      <div className="eotm-autofill-note">
                        <i className="fas fa-check-circle"></i>
                        Auto-filled across both Photo Frame &amp; Certificate.
                      </div>
                    </>
                  ) : (
                    <div className="eotm-empty-winner-hint">
                      <i className="fas fa-info-circle"></i>
                      <span>Pick a staff member above to link their employee ID &amp; photo before saving.</span>
                    </div>
                  )}
                </section>

                {/* Step 2: Award Period & Ref */}
                <section className="eotm-card">
                  <div className="eotm-card-head">
                    <h2 className="eotm-card-title">
                      <span className="eotm-step-num">2</span>
                      Award Period &amp; Reference
                    </h2>
                    {editingAwardMonth && (
                      <button
                        type="button"
                        className="eotm-link-btn"
                        onClick={() => {
                          setEditingAwardMonth('');
                          setAwardMessage('Edit cancelled.');
                        }}
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  <div className="eotm-two-col">
                    <div className="eotm-field">
                      <label className="eotm-label" htmlFor="eotm-award-month">Month</label>
                      <select
                        id="eotm-award-month"
                        aria-label="Award month"
                        className="eotm-select"
                        value={awardMonthNumber}
                        disabled={Boolean(editingAwardMonth)}
                        onChange={(e) => updateAwardMonthPart('month', e.target.value)}
                      >
                        {moment.months().map((month, index) => (
                          <option key={month} value={String(index + 1).padStart(2, '0')}>{month}</option>
                        ))}
                      </select>
                    </div>
                    <div className="eotm-field">
                      <label className="eotm-label" htmlFor="eotm-award-year">Year</label>
                      <select
                        id="eotm-award-year"
                        aria-label="Award year"
                        className="eotm-select"
                        value={awardYear}
                        disabled={Boolean(editingAwardMonth)}
                        onChange={(e) => updateAwardMonthPart('year', e.target.value)}
                      >
                        {awardYears.map((year) => (
                          <option key={year} value={year}>{year}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {editingAwardMonth && (
                    <div style={{ fontSize: '0.73rem', color: 'var(--studio-gold)', marginTop: 6 }}>
                      <i className="fas fa-lock me-1"></i>
                      Month locked while editing. Click &ldquo;Cancel Edit&rdquo; to switch months.
                    </div>
                  )}

                  <div className="eotm-ref-preview">
                    <span>Ref: <code>{certData.refNo}</code></span>
                    <button
                      type="button"
                      className="eotm-link-btn"
                      onClick={() => {
                        setTemplateMode('certificate');
                        setDockTab('customize');
                      }}
                    >
                      Edit Ref
                    </button>
                  </div>
                </section>

                {/* Step 3: Schedule & Save Winner (Always Visible) */}
                <section className="eotm-card">
                  <div className="eotm-card-head">
                    <h2 className="eotm-card-title">
                      <span className="eotm-step-num is-gold">3</span>
                      Schedule &amp; Save Winner
                    </h2>
                  </div>

                  <p className="eotm-helper-text">
                    Set the Publish Date (required). Staff will see this winner on or after the chosen date.
                  </p>

                  <div className="eotm-field">
                    <label className="eotm-label ui-required" htmlFor="eotm-publish-date">
                      <span>Publish Date</span>
                    </label>
                    <div className="eotm-date-row">
                      <input
                        id="eotm-publish-date"
                        type="date"
                        className="eotm-input"
                        value={publishAt}
                        onChange={(e) => setPublishAt(e.target.value)}
                        required
                      />
                      <button
                        type="button"
                        className="eotm-today-btn"
                        onClick={() => setPublishAt(todayStr)}
                      >
                        Today
                      </button>
                    </div>
                  </div>

                  {(selectedEmpId == null || !activeEmployeeName || !publishAt) && (
                    <div className="eotm-validation-hints" role="note">
                      {selectedEmpId == null && (
                        <div><i className="fas fa-circle-exclamation me-1"></i>Select an employee from the DB search in Step 1.</div>
                      )}
                      {!activeEmployeeName && (
                        <div><i className="fas fa-circle-exclamation me-1"></i>Employee name cannot be empty.</div>
                      )}
                      {!publishAt && (
                        <div><i className="fas fa-circle-exclamation me-1"></i>Choose a Publish Date (or click &ldquo;Today&rdquo;).</div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    className="eotm-save-btn"
                    onClick={handleSaveAward}
                    disabled={savingAward || awardsLoading || selectedEmpId == null || !activeEmployeeName || !publishAt}
                  >
                    <i className={`fas ${savingAward ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}`}></i>
                    {savingAward
                      ? 'Saving...'
                      : editingAwardMonth
                        ? `Update ${formatAwardMonth(awardMonth) || 'Monthly'} Winner`
                        : `Save & Publish ${formatAwardMonth(awardMonth) || 'Monthly'} Winner`}
                  </button>

                  {editingAwardMonth && (
                    <button
                      type="button"
                      className="eotm-cancel-edit-btn"
                      onClick={() => {
                        setEditingAwardMonth('');
                        setAwardMessage('Edit cancelled.');
                      }}
                      disabled={savingAward}
                    >
                      Cancel Edit
                    </button>
                  )}

                  {awardMessage && (
                    <div
                      role="status"
                      className={`eotm-feedback-banner ${isSuccessMessage ? 'is-success' : 'is-error'}`}
                    >
                      <i className={`fas ${isSuccessMessage ? 'fa-check-circle' : 'fa-triangle-exclamation'}`} style={{ marginTop: 2 }}></i>
                      <span>{awardMessage}</span>
                    </div>
                  )}
                </section>
              </>
            )}

            {/* TAB 2: CUSTOMIZE */}
            {dockTab === 'customize' && (
              <>
                {templateMode === 'photo_frame' ? (
                  <>
                    <section className="eotm-card">
                      <div className="eotm-card-head">
                        <h2 className="eotm-card-title">
                          <i className="fas fa-heading text-success"></i>
                          Poster Info
                        </h2>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="photo-title">Header Title</label>
                        <input id="photo-title" className="eotm-input" name="title" value={photoData.title} onChange={handlePhotoChange} placeholder="Employee of The Month" />
                      </div>
                      <div className="eotm-two-col">
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="photo-year">Year</label>
                          <input id="photo-year" className="eotm-input" name="year" value={photoData.year} onChange={handlePhotoChange} placeholder="2026" />
                        </div>
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="photo-month">Month Name</label>
                          <input id="photo-month" className="eotm-input" name="month" value={photoData.month} onChange={handlePhotoChange} placeholder="November" />
                        </div>
                      </div>
                    </section>

                    <section className="eotm-card">
                      <div className="eotm-card-head">
                        <h2 className="eotm-card-title">
                          <i className="fas fa-camera text-primary"></i>
                          Employee Photo
                        </h2>
                        {photoData.photoUrl && (
                          <button
                            type="button"
                            className="eotm-link-btn"
                            onClick={() => setPhotoData((prev) => ({ ...prev, photoUrl: '' }))}
                          >
                            Remove Photo
                          </button>
                        )}
                      </div>

                      <label className="eotm-upload-zone" htmlFor="eotm-photo-upload">
                        {photoData.photoUrl ? (
                          <img src={photoData.photoUrl} alt="Preview" className="eotm-upload-thumb" />
                        ) : (
                          <div className="eotm-upload-thumb">
                            <i className="fas fa-cloud-arrow-up"></i>
                          </div>
                        )}
                        <div className="eotm-upload-copy">
                          <div className="eotm-upload-title">Upload Portrait Photo</div>
                          <div className="eotm-upload-sub">PNG, JPG, or WEBP — cropped into golden frame</div>
                        </div>
                        <input
                          id="eotm-photo-upload"
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoUpload}
                          style={{ display: 'none' }}
                        />
                      </label>

                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="photo-url">Or Photo Image URL</label>
                        <input
                          id="photo-url"
                          className="eotm-input"
                          name="photoUrl"
                          value={photoData.photoUrl}
                          onChange={handlePhotoChange}
                          placeholder="https://... or /uploads/..."
                        />
                      </div>
                    </section>

                    <section className="eotm-card">
                      <div className="eotm-card-head">
                        <h2 className="eotm-card-title">
                          <i className="fas fa-id-card text-warning"></i>
                          Employee Details
                        </h2>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="photo-emp-name">Employee Name</label>
                        <input id="photo-emp-name" className="eotm-input" name="employeeName" value={photoData.employeeName} onChange={handlePhotoChange} placeholder="Abu Bakkar Siddik" />
                      </div>
                      <div className="eotm-two-col">
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="photo-designation">Designation</label>
                          <input id="photo-designation" className="eotm-input" name="designation" value={photoData.designation} onChange={handlePhotoChange} placeholder="Finance Manager" />
                        </div>
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="photo-department">Department</label>
                          <input id="photo-department" className="eotm-input" name="department" value={photoData.department} onChange={handlePhotoChange} placeholder="Finance" />
                        </div>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="photo-function">Function</label>
                        <input id="photo-function" className="eotm-input" name="functionName" value={photoData.functionName} onChange={handlePhotoChange} placeholder="Accounts & Revenue" />
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="photo-thankyou">Appreciation Line</label>
                        <input id="photo-thankyou" className="eotm-input" name="thankYouText" value={photoData.thankYouText} onChange={handlePhotoChange} placeholder="Thank You For Your Hard Work" />
                      </div>
                    </section>
                  </>
                ) : (
                  <>
                    <section className="eotm-card">
                      <div className="eotm-card-head">
                        <h2 className="eotm-card-title">
                          <i className="fas fa-certificate text-primary"></i>
                          Certificate Info
                        </h2>
                      </div>
                      <div className="eotm-two-col">
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="cert-ref">Reference No.</label>
                          <input id="cert-ref" className="eotm-input" name="refNo" value={certData.refNo} onChange={handleCertChange} />
                        </div>
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="cert-date">Issue Date</label>
                          <input id="cert-date" className="eotm-input" name="issueDate" value={certData.issueDate} onChange={handleCertChange} />
                        </div>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="cert-prefix">Header Prefix</label>
                        <input id="cert-prefix" className="eotm-input" name="headerPrefix" value={certData.headerPrefix} onChange={handleCertChange} />
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="cert-emp-name">Employee Name</label>
                        <input id="cert-emp-name" className="eotm-input" name="employeeName" value={certData.employeeName} onChange={handleCertChange} placeholder="SK Mehadi Hasan Jony" />
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="cert-lead">Award Intro</label>
                        <input id="cert-lead" className="eotm-input" name="awardLead" value={certData.awardLead} onChange={handleCertChange} />
                      </div>
                    </section>

                    <section className="eotm-card">
                      <div className="eotm-card-head">
                        <h2 className="eotm-card-title">
                          <i className="fas fa-quote-left text-info"></i>
                          Citation / Body
                        </h2>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="cert-line1">Appreciation Line 1</label>
                        <input id="cert-line1" className="eotm-input" name="appreciationLine1" value={certData.appreciationLine1} onChange={handleCertChange} />
                      </div>
                      <div className="eotm-two-col">
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="cert-line2">Connecting Word (Line 2)</label>
                          <input id="cert-line2" className="eotm-input" name="appreciationLine2" value={certData.appreciationLine2} onChange={handleCertChange} />
                        </div>
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="cert-org">Company Name</label>
                          <input id="cert-org" className="eotm-input" name="orgName" value={certData.orgName} onChange={handleCertChange} />
                        </div>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="cert-year-banner">Year Banner</label>
                        <input id="cert-year-banner" className="eotm-input" name="yearBanner" value={certData.yearBanner} onChange={handleCertChange} />
                      </div>
                    </section>

                    <section className="eotm-card">
                      <div className="eotm-card-head">
                        <h2 className="eotm-card-title">
                          <i className="fas fa-signature text-warning"></i>
                          Signer Details
                        </h2>
                      </div>
                      <div className="eotm-field">
                        <label className="eotm-label" htmlFor="cert-signer-title">Signature Label</label>
                        <input id="cert-signer-title" className="eotm-input" name="signerTitle" value={certData.signerTitle} onChange={handleCertChange} />
                      </div>
                      <div className="eotm-two-col">
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="cert-signer-desig">Designation</label>
                          <input id="cert-signer-desig" className="eotm-input" name="signerDesignation" value={certData.signerDesignation} onChange={handleCertChange} placeholder="Director" />
                        </div>
                        <div className="eotm-field">
                          <label className="eotm-label" htmlFor="cert-signer-org">Organization</label>
                          <input id="cert-signer-org" className="eotm-input" name="signerOrg" value={certData.signerOrg} onChange={handleCertChange} placeholder="Speed Net Khulna" />
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </>
            )}

            {/* TAB 3: HISTORY */}
            {dockTab === 'history' && (
              <section className="eotm-card">
                <div className="eotm-card-head">
                  <h2 className="eotm-card-title">
                    <i className="fas fa-medal text-warning"></i>
                    Saved Monthly Winners
                  </h2>
                </div>

                <div className="eotm-field">
                  <div className="eotm-search-input-box">
                    <i className="fas fa-search eotm-search-icon" aria-hidden="true"></i>
                    <input
                      type="text"
                      className="eotm-input"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Filter by month or employee..."
                      aria-label="Filter saved monthly winners"
                    />
                    {historySearch && (
                      <button
                        type="button"
                        className="eotm-search-clear"
                        onClick={() => setHistorySearch('')}
                        aria-label="Clear filter"
                      >
                        <i className="fas fa-times"></i>
                      </button>
                    )}
                  </div>
                </div>

                {awardsLoading ? (
                  <div className="eotm-history-list">
                    <div className="ui-skeleton" style={{ height: 78 }}></div>
                    <div className="ui-skeleton" style={{ height: 78 }}></div>
                    <div className="ui-skeleton" style={{ height: 78 }}></div>
                  </div>
                ) : filteredAwards.length > 0 ? (
                  <div className="eotm-history-list">
                    {filteredAwards.map((record) => {
                      const monthKey = String(record.award_month || '').slice(0, 7);
                      const isScheduled = Boolean(
                        record.is_published &&
                        record.publish_at &&
                        record.publish_at > todayStr
                      );
                      return (
                        <div
                          key={record.award_month}
                          className={`eotm-history-card ${editingAwardMonth === monthKey ? 'is-editing' : ''}`}
                        >
                          <div className="eotm-history-top">
                            <span className="eotm-history-month">{formatAwardMonth(record.award_month)}</span>
                            {record.is_published ? (
                              isScheduled ? (
                                <span className="eotm-history-badge is-scheduled">
                                  <i className="far fa-clock"></i>
                                  Scheduled: {record.publish_at}
                                </span>
                              ) : (
                                <span className="eotm-history-badge is-published">
                                  <i className="fas fa-check"></i>
                                  Published
                                </span>
                              )
                            ) : (
                              <span className="eotm-history-badge is-draft">
                                <i className="far fa-eye-slash"></i>
                                Draft (Hidden)
                              </span>
                            )}
                          </div>

                          <div className="eotm-history-name">{record.employee_name}</div>

                          <div className="eotm-history-actions">
                            <button
                              type="button"
                              className="eotm-hist-btn"
                              onClick={() => handleLoadAward(record)}
                              title="Load into preview"
                            >
                              <i className="fas fa-eye"></i>
                              View
                            </button>
                            <button
                              type="button"
                              className="eotm-hist-btn is-edit"
                              onClick={() => handleEditAward(record)}
                              disabled={Boolean(deletingAwardMonth)}
                              title="Edit winner"
                            >
                              <i className="fas fa-pen"></i>
                              Edit
                            </button>
                            <button
                              type="button"
                              className="eotm-hist-btn is-publish"
                              onClick={() => handleTogglePublish(record)}
                              disabled={publishingMonth === monthKey}
                              title={record.is_published ? 'Hide from staff profiles' : 'Announce on all staff profiles'}
                            >
                              <i className={`fas ${publishingMonth === monthKey ? 'fa-spinner fa-spin' : record.is_published ? 'fa-eye-slash' : 'fa-bullhorn'}`}></i>
                              {record.is_published ? 'Hide' : 'Publish'}
                            </button>
                            <button
                              type="button"
                              className="eotm-hist-btn is-delete"
                              onClick={() => handleDeleteAward(record)}
                              disabled={Boolean(deletingAwardMonth)}
                              title="Delete winner"
                            >
                              <i className={`fas ${deletingAwardMonth === monthKey ? 'fa-spinner fa-spin' : 'fa-trash'}`}></i>
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="ui-empty" style={{ padding: '1.5rem 0.75rem' }}>
                    <i className="fas fa-award ui-empty-icon"></i>
                    <div className="ui-empty-title">
                      {monthlyAwards.length ? 'No Matching Records' : 'No Winners Saved Yet'}
                    </div>
                    <div className="ui-empty-sub">
                      {monthlyAwards.length
                        ? 'Try clearing your search filter.'
                        : 'Select an employee in Winner & Save to record your first monthly winner.'}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </aside>

        {/* Right Live Preview Stage */}
        <section className="eotm-preview-stage" aria-label="Live artwork preview">
          <div className="eotm-preview-toolbar no-print">
            <div className="eotm-toolbar-left">
              <span className={`eotm-format-pill ${templateMode === 'photo_frame' ? 'is-poster' : ''}`}>
                <i className={`fas ${templateMode === 'photo_frame' ? 'fa-portrait' : 'fa-scroll'}`}></i>
                {templateMode === 'photo_frame' ? 'A4 Portrait · 210×297mm' : 'Landscape · 8×6 in'}
              </span>
              <span className="eotm-meta-pill">100% Print-Matched Canvas</span>
              {templateMode === 'certificate' && (
                <span className="certificate-meta-external">
                  Ref: {certData.refNo} · Date: {certData.issueDate}
                </span>
              )}
            </div>

            <div className="eotm-zoom-controls" role="group" aria-label="Preview zoom">
              {[
                { key: 'fit', label: `Fit (${Math.round(fitZoom * 100)}%)` },
                { key: '0.75', label: '75%' },
                { key: '0.85', label: '85%' },
                { key: '1', label: '100%' },
                { key: '1.15', label: '115%' },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`eotm-zoom-btn ${zoomMode === item.key ? 'is-active' : ''}`}
                  onClick={() => setZoomMode(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="eotm-canvas-stage" ref={canvasStageRef}>
            <div
              className="eotm-canvas-sizer"
              style={{ width: scaledWidth, height: scaledHeight }}
            >
              <div
                className={`cert-outer-wrapper ${templateMode === 'certificate' ? 'is-certificate' : 'is-photo-frame'}`}
                style={{ transform: `scale(${effectiveZoom})` }}
              >
                {/* ========================================================================= */}
                {/* TEMPLATE 1: PHOTO FRAME POSTER (PORTRAIT)                                 */}
                {/* ========================================================================= */}
                {templateMode === 'photo_frame' && (
                  <div ref={posterRef} className="photo-poster-page">
                    {/* Background Geometric Vector Patterns */}
                    <svg className="photo-poster-bg" viewBox="0 0 620 877" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
                      {/* Top Right Dotted Matrix Grid */}
                      <g fill="#ffffff" opacity="0.32">
                        <circle cx="510" cy="35" r="3" />
                        <circle cx="530" cy="35" r="3" />
                        <circle cx="550" cy="35" r="3" />
                        <circle cx="570" cy="35" r="3" />
                        <circle cx="590" cy="35" r="3" />
                        <circle cx="510" cy="50" r="3" />
                        <circle cx="530" cy="50" r="3" />
                        <circle cx="550" cy="50" r="3" />
                        <circle cx="570" cy="50" r="3" />
                        <circle cx="590" cy="50" r="3" />
                      </g>

                      {/* Left Diagonal Stripes Hatching */}
                      <g stroke="#ffffff" strokeWidth="2.5" strokeOpacity="0.22">
                        <line x1="-20" y1="280" x2="160" y2="100" />
                        <line x1="-20" y1="310" x2="190" y2="100" />
                        <line x1="-20" y1="340" x2="220" y2="100" />
                        <line x1="-20" y1="370" x2="250" y2="100" />
                        <line x1="-20" y1="400" x2="280" y2="100" />
                        <line x1="-20" y1="430" x2="310" y2="100" />
                        <line x1="-20" y1="460" x2="340" y2="100" />
                        <line x1="-20" y1="490" x2="370" y2="100" />
                        <line x1="-20" y1="520" x2="400" y2="100" />
                        <line x1="-20" y1="550" x2="430" y2="100" />
                      </g>

                      {/* Squiggly / Wavy Lines */}
                      <path
                        d="M100,340 Q108,348 116,340 T132,340 T148,340 T164,340"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeOpacity="0.45"
                      />
                      <path
                        d="M120,630 Q128,638 136,630 T152,630 T168,630 T184,630"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeOpacity="0.45"
                      />
                      <path
                        d="M480,670 Q488,678 496,670 T512,670 T528,670 T544,670"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeOpacity="0.45"
                      />

                      {/* Right Side Matrix Dots */}
                      <g fill="#ffffff" opacity="0.35">
                        <circle cx="510" cy="580" r="3.2" />
                        <circle cx="530" cy="580" r="3.2" />
                        <circle cx="550" cy="580" r="3.2" />
                        <circle cx="510" cy="600" r="3.2" />
                        <circle cx="530" cy="600" r="3.2" />
                        <circle cx="550" cy="600" r="3.2" />
                        <circle cx="510" cy="620" r="3.2" />
                        <circle cx="530" cy="620" r="3.2" />
                        <circle cx="550" cy="620" r="3.2" />
                      </g>

                      {/* Decorative Circles & Pluses */}
                      <circle cx="255" cy="38" r="7" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeOpacity="0.4" />
                      <circle cx="510" cy="225" r="5" fill="none" stroke="#ffffff" strokeWidth="2" strokeOpacity="0.35" />
                      <text x="60" y="680" fill="#ffffff" opacity="0.4" fontSize="20" fontWeight="bold" fontFamily="sans-serif">+</text>
                      <text x="60" y="710" fill="#ffffff" opacity="0.4" fontSize="20" fontWeight="bold" fontFamily="sans-serif">+</text>

                      {/* Bottom Diagonal Stripe Accents */}
                      <g stroke="#ffffff" strokeWidth="2" strokeOpacity="0.2">
                        <line x1="0" y1="780" x2="620" y2="780" />
                        <line x1="0" y1="830" x2="620" y2="830" />
                      </g>
                    </svg>

                    <div className="photo-poster-content">
                      {/* 1. Top Header Row: Speed Net Logo & Year/Month */}
                      <div className="poster-top-row">
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                          <BrandLogo alt="Speed Net" style={{ height: '120px', width: 'auto', objectFit: 'contain' }} />
                        </div>

                        <div className="poster-date-box">
                          <div className="poster-year">{photoData.year}</div>
                          <div className="poster-month">{photoData.month}</div>
                        </div>
                      </div>

                      {/* 2. Employee of The Month Title Banner */}
                      <div className="poster-title-banner">
                        <h1 className="poster-title-text">{photoData.title}</h1>
                      </div>

                      {/* 3. Center Photo Frame with Corner Accents */}
                      <div className="photo-frame-container">
                        <div className="photo-mat-inner">
                          {/* Golden Photo Corner Mounts */}
                          <svg className="photo-corner corner-tl" viewBox="0 0 40 40">
                            <polygon points="0,0 40,0 0,40" fill="#fbbf24" />
                            <polygon points="0,0 28,0 0,28" fill="#f59e0b" />
                          </svg>
                          <svg className="photo-corner corner-tr" viewBox="0 0 40 40">
                            <polygon points="40,0 0,0 40,40" fill="#fbbf24" />
                            <polygon points="40,0 12,0 40,28" fill="#f59e0b" />
                          </svg>
                          <svg className="photo-corner corner-bl" viewBox="0 0 40 40">
                            <polygon points="0,40 40,40 0,0" fill="#fbbf24" />
                            <polygon points="0,40 28,40 0,12" fill="#f59e0b" />
                          </svg>
                          <svg className="photo-corner corner-br" viewBox="0 0 40 40">
                            <polygon points="40,40 0,40 40,0" fill="#fbbf24" />
                            <polygon points="40,40 12,40 40,12" fill="#f59e0b" />
                          </svg>

                          {/* Photo */}
                          {photoData.photoUrl ? (
                            <img src={photoData.photoUrl} alt={photoData.employeeName} className="employee-photo-img" />
                          ) : (
                            <div className="d-flex flex-column align-items-center justify-content-center h-100 w-100 bg-white text-muted">
                              <i className="fas fa-user-tie fa-4x mb-2 text-secondary"></i>
                              <span style={{ fontSize: '11px', fontWeight: 600 }}>Employee Photo</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 4. Thank You Banner */}
                      <div className="poster-thankyou-banner">
                        <div className="poster-thankyou-text">{photoData.thankYouText}</div>
                      </div>

                      {/* 5. Employee Details */}
                      <div style={{ width: '100%', textAlign: 'center' }}>
                        <div className="poster-recipient-name">{photoData.employeeName || 'Abu Bakkar Siddik'}</div>

                        <div className="poster-details-list">
                          {photoData.designation && <div>Designation: {photoData.designation}</div>}
                          {photoData.department && <div>Department: {photoData.department}</div>}
                          {photoData.functionName && <div>Function: {photoData.functionName}</div>}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ========================================================================= */}
                {/* TEMPLATE 2: AWARD CERTIFICATE (LANDSCAPE)                                  */}
                {/* ========================================================================= */}
                {templateMode === 'certificate' && (
                  <div
                    ref={certificateRef}
                    className="certificate-page"
                    style={{ background: certData.frameColor || '#476778' }}
                  >
                    <div className="certificate-inner">
                      {/* SVG Polygonal Crystal Artwork matching PDF */}
                      <svg className="poly-canvas" viewBox="0 0 1000 700" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
                        <defs>
                          <linearGradient id="facetDeep1" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#1e5f8a" stopOpacity="0.95" />
                            <stop offset="100%" stopColor="#0c3e60" stopOpacity="0.98" />
                          </linearGradient>
                          <linearGradient id="facetDeep2" x1="100%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor="#0e7490" stopOpacity="0.92" />
                            <stop offset="100%" stopColor="#08495d" stopOpacity="0.96" />
                          </linearGradient>
                          <linearGradient id="facetCyan1" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.88" />
                            <stop offset="100%" stopColor="#0284c7" stopOpacity="0.92" />
                          </linearGradient>
                          <linearGradient id="facetCyan2" x1="100%" y1="100%" x2="0%" y2="0%">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
                            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.9" />
                          </linearGradient>
                          <linearGradient id="facetLight1" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.8" />
                            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.65" />
                          </linearGradient>
                          <linearGradient id="facetLight2" x1="0%" y1="100%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#a5f3fc" stopOpacity="0.75" />
                            <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.55" />
                          </linearGradient>
                          <linearGradient id="facetIce1" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor="#cffafe" stopOpacity="0.7" />
                            <stop offset="100%" stopColor="#e0f2fe" stopOpacity="0.35" />
                          </linearGradient>
                          <linearGradient id="facetIce2" x1="100%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.6" />
                            <stop offset="100%" stopColor="#f0f9ff" stopOpacity="0.2" />
                          </linearGradient>
                          <linearGradient id="facetCenterGlow" x1="50%" y1="0%" x2="50%" y2="100%">
                            <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.6" />
                            <stop offset="60%" stopColor="#a5f3fc" stopOpacity="0.25" />
                            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                          </linearGradient>
                          <radialGradient id="ambientSoftGlow" cx="50%" cy="12%" r="55%">
                            <stop offset="0%" stopColor="#e0f7fa" stopOpacity="0.75" />
                            <stop offset="50%" stopColor="#e0f2fe" stopOpacity="0.3" />
                            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                          </radialGradient>
                        </defs>

                        <ellipse cx="500" cy="110" rx="460" ry="240" fill="url(#ambientSoftGlow)" />

                        <polygon points="500,0 360,0 430,90" fill="url(#facetLight2)" />
                        <polygon points="500,0 640,0 570,90" fill="url(#facetLight1)" />
                        <polygon points="500,0 430,90 500,120" fill="url(#facetIce1)" />
                        <polygon points="500,0 570,90 500,120" fill="url(#facetLight2)" />
                        <polygon points="430,90 570,90 500,185" fill="url(#facetCenterGlow)" />
                        <polygon points="360,0 430,90 310,120" fill="url(#facetLight2)" />
                        <polygon points="640,0 570,90 690,120" fill="url(#facetCyan2)" />
                        <polygon points="430,90 500,185 380,210" fill="url(#facetIce2)" />
                        <polygon points="570,90 500,185 620,210" fill="url(#facetLight1)" />
                        <polygon points="380,210 500,185 500,280" fill="url(#facetIce1)" />
                        <polygon points="620,210 500,185 500,280" fill="url(#facetIce2)" />

                        <polygon points="0,0 130,0 65,75" fill="url(#facetLight1)" />
                        <polygon points="130,0 250,0 190,85" fill="url(#facetCyan2)" />
                        <polygon points="250,0 360,0 310,80" fill="url(#facetLight2)" />
                        <polygon points="0,0 65,75 0,140" fill="url(#facetCyan1)" />
                        <polygon points="65,75 190,85 125,165" fill="url(#facetLight1)" />
                        <polygon points="190,85 310,80 255,160" fill="url(#facetIce1)" />
                        <polygon points="310,80 360,0 310,120" fill="url(#facetLight2)" />
                        <polygon points="310,80 310,120 255,160" fill="url(#facetIce2)" />
                        <polygon points="0,140 125,165 0,230" fill="url(#facetLight2)" />
                        <polygon points="125,165 255,160 185,245" fill="url(#facetIce1)" />
                        <polygon points="255,160 310,120 380,210" fill="url(#facetIce2)" />
                        <polygon points="255,160 380,210 300,265" fill="url(#facetIce1)" />
                        <polygon points="0,230 185,245 0,310" fill="url(#facetIce2)" />
                        <polygon points="185,245 300,265 220,325" fill="url(#facetIce2)" />
                        <polygon points="300,265 380,210 340,320" fill="#e0f2fe" opacity="0.3" />

                        <polygon points="1000,0 870,0 945,85" fill="url(#facetDeep1)" />
                        <polygon points="870,0 750,0 825,95" fill="url(#facetDeep2)" />
                        <polygon points="750,0 640,0 705,80" fill="url(#facetCyan1)" />
                        <polygon points="640,0 690,120 705,80" fill="url(#facetCyan2)" />

                        <polygon points="1000,0 945,85 1000,165" fill="url(#facetDeep2)" />
                        <polygon points="945,85 825,95 915,185" fill="url(#facetCyan1)" />
                        <polygon points="825,95 705,80 775,185" fill="url(#facetCyan2)" />
                        <polygon points="705,80 690,120 775,185" fill="url(#facetLight1)" />
                        <polygon points="690,120 570,90 620,210" fill="url(#facetLight2)" />
                        <polygon points="690,120 620,210 720,225" fill="url(#facetCyan2)" />
                        <polygon points="690,120 720,225 775,185" fill="url(#facetLight1)" />

                        <polygon points="1000,165 915,185 1000,270" fill="url(#facetDeep1)" />
                        <polygon points="915,185 775,185 870,285" fill="url(#facetCyan1)" />
                        <polygon points="775,185 720,225 805,305" fill="url(#facetCyan2)" />
                        <polygon points="720,225 620,210 670,305" fill="url(#facetLight1)" />
                        <polygon points="620,210 500,280 580,345" fill="url(#facetIce1)" />
                        <polygon points="620,210 580,345 670,305" fill="url(#facetLight2)" />

                        <polygon points="1000,270 870,285 1000,370" fill="url(#facetCyan1)" />
                        <polygon points="870,285 805,305 910,390" fill="url(#facetCyan2)" />
                        <polygon points="805,305 670,305 765,395" fill="url(#facetLight1)" />
                        <polygon points="670,305 580,345 640,415" fill="url(#facetIce1)" />

                        <polygon points="1000,370 910,390 1000,460" fill="url(#facetCyan2)" />
                        <polygon points="910,390 765,395 865,475" fill="url(#facetLight1)" />
                        <polygon points="765,395 640,415 730,485" fill="url(#facetLight2)" />
                        <polygon points="1000,460 865,475 970,530" fill="url(#facetLight1)" />
                        <polygon points="865,475 730,485 810,545" fill="url(#facetIce1)" />
                        <polygon points="1000,460 970,530 1000,545" fill="url(#facetLight2)" />

                        <polygon points="500,280 580,345 510,410" fill="#e0f2fe" opacity="0.4" />
                        <polygon points="580,345 640,415 570,470" fill="#bae6fd" opacity="0.3" />
                        <polygon points="640,415 730,485 660,535" fill="#e0f2fe" opacity="0.25" />
                        <polygon points="730,485 810,545 745,585" fill="#bae6fd" opacity="0.2" />
                      </svg>

                      {/* Certificate Content */}
                      <div className="cert-content">
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                          <svg className="diamond-emblem" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <defs>
                              <linearGradient id="diaTop" x1="50%" y1="0%" x2="50%" y2="100%">
                                <stop offset="0%" stopColor="#7dd3fc" />
                                <stop offset="100%" stopColor="#38bdf8" />
                              </linearGradient>
                              <linearGradient id="diaBottom" x1="50%" y1="0%" x2="50%" y2="100%">
                                <stop offset="0%" stopColor="#0284c7" />
                                <stop offset="100%" stopColor="#0369a1" />
                              </linearGradient>
                              <linearGradient id="diaLeft" x1="0%" y1="50%" x2="100%" y2="50%">
                                <stop offset="0%" stopColor="#0284c7" />
                                <stop offset="100%" stopColor="#38bdf8" />
                              </linearGradient>
                              <linearGradient id="diaRight" x1="100%" y1="50%" x2="0%" y2="50%">
                                <stop offset="0%" stopColor="#0369a1" />
                                <stop offset="100%" stopColor="#0ea5e9" />
                              </linearGradient>
                            </defs>
                            <polygon points="50,4 66,38 50,50 34,38" fill="url(#diaTop)" />
                            <polygon points="96,50 62,66 50,50 62,34" fill="url(#diaRight)" />
                            <polygon points="50,96 34,62 50,50 66,62" fill="url(#diaBottom)" />
                            <polygon points="4,50 38,34 50,50 38,66" fill="url(#diaLeft)" />
                            <line x1="50" y1="4" x2="50" y2="96" stroke="#ffffff" strokeWidth="0.8" opacity="0.7" />
                            <line x1="4" y1="50" x2="96" y2="50" stroke="#ffffff" strokeWidth="0.8" opacity="0.7" />
                          </svg>

                          <div className="certificate-meta-row">
                            <span>Ref: {certData.refNo}</span>
                            <span>Date: {certData.issueDate}</span>
                          </div>
                          <h1 className="title-certificate">Certificate</h1>

                          <div className="cert-subtitle">
                            {certData.headerPrefix} {certData.monthYear}
                          </div>

                          <div className="cert-awarded-to">
                            {certData.awardLead}
                          </div>

                          <div className="employee-name-wrap">
                            <div className="employee-name-text">
                              {certData.employeeName || 'SK Mehadi Hasan Jony'}
                            </div>
                          </div>

                          <div className="citation-line1">
                            {certData.appreciationLine1}
                          </div>
                          <div className="citation-line2">
                            {certData.appreciationLine2}
                          </div>
                          <div className="citation-line3">
                            {certData.orgName}
                          </div>

                          <div className="year-pill-badge">
                            <div className="citation-line4">
                              {certData.yearBanner}
                            </div>
                          </div>
                        </div>

                        <div className="cert-footer-row">
                          <div className="footer-col-left" style={{ position: 'relative' }}>
                            <svg width="125" height="65" viewBox="0 0 140 75" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <defs>
                                <linearGradient id="thankGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                                  <stop offset="0%" stopColor="#0284c7" />
                                  <stop offset="100%" stopColor="#0ea5e9" />
                                </linearGradient>
                              </defs>
                              <path d="M12,22 L14,16 L20,14 L14,12 L12,6 L10,12 L4,14 L10,16 Z" fill="#38bdf8" />
                              <circle cx="26" cy="46" r="2.2" fill="#38bdf8" />
                              <circle cx="118" cy="18" r="2.5" fill="#38bdf8" />
                              <path d="M126,24 L127.5,20 L131.5,18.5 L127.5,17 L126,13 L124.5,17 L120.5,18.5 L124.5,20 Z" fill="#38bdf8" />
                              <circle cx="12" cy="54" r="1.8" fill="#7dd3fc" />
                              <circle cx="110" cy="52" r="2" fill="#7dd3fc" />
                              <circle cx="124" cy="48" r="1.5" fill="#38bdf8" />
                            </svg>
                            <div style={{ position: 'absolute', left: '8px', top: '1px', width: '102px', textAlign: 'center', fontFamily: "'Great Vibes', 'Alex Brush', cursive", fontSize: '32px', fontWeight: 600, lineHeight: 0.95, letterSpacing: '0.4px', color: '#0284c7', transform: 'rotate(-7deg)', textShadow: '1px 2px 2px rgba(2, 132, 199, 0.2)', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
                              <div style={{ whiteSpace: 'nowrap' }}>thank</div>
                              <div style={{ whiteSpace: 'nowrap', marginLeft: '7px' }}>you</div>
                            </div>
                          </div>

                          <div className="footer-col-center">
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <BrandLogo alt="Speed Net Logo" style={{ height: '120px', width: 'auto', objectFit: 'contain' }} />
                            </div>
                          </div>

                          <div className="footer-col-right">
                            <img
                              src="/director-signature.jpg"
                              alt="Director Signature"
                              style={{
                                height: '58px',
                                width: 'auto',
                                maxWidth: '170px',
                                objectFit: 'contain',
                                display: 'block',
                                margin: '0 auto -6px',
                                mixBlendMode: 'multiply',
                                pointerEvents: 'none',
                              }}
                            />
                            <div className="signature-line-bar"></div>
                            <div className="sig-label-top">{certData.signerTitle}</div>
                            <div className="sig-label-role">{certData.signerDesignation}</div>
                            <div className="sig-label-org">{certData.signerOrg}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default EmployeeOfTheMonthGenerator;
