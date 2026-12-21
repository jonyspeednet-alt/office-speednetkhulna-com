import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import moment from 'moment';
import Swal from 'sweetalert2';
import {
  getMyLeaves,
  getMyLeavesSummary,
  updateMyLeave,
  cancelMyLeave,
} from '../services/myLeavesService';
import TimeLeaveNav from '../components/TimeLeaveNav';
import { t } from '../i18n';
import '../styles/MyLeaves.css';

const STATUS_TABS = ['All', 'Pending', 'Primary Approved', 'Approved', 'Rejected'];

const getDhakaCurrentYear = () => {
  try {
    const y = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
    }).format(new Date());
    const parsed = parseInt(y, 10);
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear();
  } catch {
    return new Date().getFullYear();
  }
};

const formatNum = (val) => {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

const mapStatus = (status) => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === 'approved') return t('myLeaves.approved');
  if (normalized === 'primary approved') return 'প্রাথমিক অনুমোদিত';
  if (normalized === 'rejected') return t('myLeaves.rejected');
  return t('myLeaves.pending');
};

const getStatusClass = (status) => {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized === 'approved') return 'is-approved';
  if (normalized === 'primary approved') return 'is-primary';
  if (normalized === 'rejected') return 'is-rejected';
  return 'is-pending';
};

const getTypeDotColor = (leave) => {
  const idNum = Number(leave.leave_type_id);
  const nameLower = String(leave.leave_name || '').toLowerCase();
  if (idNum === 1 || nameLower.includes('holiday') || nameLower.includes('general')) return '#2563eb';
  if (idNum === 2 || nameLower.includes('festival')) return '#059669';
  if (idNum === 3 || nameLower.includes('half')) return '#d97706';
  if (idNum === 4 || nameLower.includes('unpaid')) return '#dc2626';
  return '#0f766e';
};

const countDays = (leave) => {
  if (Number.isFinite(Number(leave.actual_days))) {
    return Number(leave.actual_days);
  }
  if (parseInt(leave.leave_type_id, 10) === 3 || leave.leave_name === 'Half Day') {
    return 0.5;
  }
  const startDate = moment(leave.start_date, 'YYYY-MM-DD', true).isValid()
    ? moment(leave.start_date, 'YYYY-MM-DD')
    : moment(leave.start_date);
  const endDate = moment(leave.end_date, 'YYYY-MM-DD', true).isValid()
    ? moment(leave.end_date, 'YYYY-MM-DD')
    : moment(leave.end_date);
  return Math.max(1, endDate.diff(startDate, 'days') + 1);
};

const formatPeriod = (startStr, endStr) => {
  const start = moment(startStr, 'YYYY-MM-DD', true).isValid()
    ? moment(startStr, 'YYYY-MM-DD')
    : moment(startStr);
  const end = moment(endStr || startStr, 'YYYY-MM-DD', true).isValid()
    ? moment(endStr || startStr, 'YYYY-MM-DD')
    : moment(endStr || startStr);
  if (start.isSame(end, 'day')) {
    return start.format('DD MMM, YYYY');
  }
  if (start.year() === end.year()) {
    return `${start.format('DD MMM')} – ${end.format('DD MMM, YYYY')}`;
  }
  return `${start.format('DD MMM, YYYY')} – ${end.format('DD MMM, YYYY')}`;
};

const MyLeaves = () => {
  const defaultYear = useMemo(() => getDhakaCurrentYear(), []);
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [yearFilter, setYearFilter] = useState('All');
  const [typeFilterId, setTypeFilterId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [balanceYear, setBalanceYear] = useState(defaultYear);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');
  const [showGuide, setShowGuide] = useState(false);

  const [editingLeave, setEditingLeave] = useState(null);
  const [editForm, setEditForm] = useState({
    leave_type_id: '',
    start_date: '',
    end_date: '',
    half_day_period: 'Morning',
    reason: '',
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [cancellingId, setCancellingId] = useState(null);

  const fetchLeaves = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await getMyLeaves();
      setLeaves(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || err?.message || 'Could not load your leave history.');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSummary = useCallback(async (yr) => {
    setSummaryLoading(true);
    setSummaryError('');
    try {
      const data = await getMyLeavesSummary(yr);
      setSummary(data || null);
    } catch (err) {
      setSummaryError(err?.response?.data?.message || err?.message || t('myLeaves.balanceLoadError'));
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaves();
  }, [fetchLeaves]);

  useEffect(() => {
    fetchSummary(balanceYear);
  }, [balanceYear, fetchSummary]);

  const availableYears = useMemo(() => {
    const years = new Set();
    leaves.forEach((leave) => {
      const y = String(leave.start_date || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) years.add(y);
    });
    if (yearFilter !== 'All' && /^\d{4}$/.test(yearFilter)) years.add(yearFilter);
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [leaves, yearFilter]);

  const stats = useMemo(() => {
    return leaves.reduce(
      (acc, leave) => {
        const st = String(leave.status || '').trim().toLowerCase();
        acc.total += 1;
        if (st === 'approved') {
          acc.approved += 1;
          acc.approvedDays += countDays(leave);
        } else if (st === 'pending' || st === 'primary approved') {
          acc.pending += 1;
        }
        return acc;
      },
      { total: 0, pending: 0, approved: 0, approvedDays: 0 }
    );
  }, [leaves]);

  const balanceYears = useMemo(() => {
    const set = new Set([defaultYear, balanceYear]);
    if (Array.isArray(summary?.years)) {
      summary.years.forEach((y) => {
        const n = Number(y);
        if (Number.isFinite(n)) set.add(n);
      });
    }
    availableYears.forEach((y) => {
      const n = Number(y);
      if (Number.isFinite(n)) set.add(n);
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [defaultYear, balanceYear, summary?.years, availableYears]);

  const balanceItems = useMemo(
    () => (Array.isArray(summary?.items) ? summary.items : []),
    [summary?.items]
  );

  const selectedTypeName = useMemo(() => {
    if (typeFilterId === null) return '';
    const match = balanceItems.find((item) => Number(item.leave_type_id) === Number(typeFilterId));
    return match?.leave_name || '';
  }, [typeFilterId, balanceItems]);

  const handleToggleTypeFilter = (leaveTypeId) => {
    const numericId = Number(leaveTypeId);
    const turningOff = typeFilterId !== null && Number(typeFilterId) === numericId;
    setTypeFilterId(turningOff ? null : numericId);
    if (!turningOff) {
      setYearFilter(String(balanceYear));
    }
  };

  const filteredLeaves = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leaves.filter((leave) => {
      const st = String(leave.status || '').trim();
      if (statusFilter !== 'All' && st.toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (yearFilter !== 'All' && !String(leave.start_date || '').startsWith(yearFilter)) {
        return false;
      }
      if (typeFilterId !== null && Number(leave.leave_type_id) !== Number(typeFilterId)) {
        return false;
      }
      if (q) {
        const haystack = `${leave.leave_name || ''} ${leave.reason || ''} ${leave.status || ''} ${leave.start_date || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [leaves, searchQuery, statusFilter, yearFilter, typeFilterId]);

  const isHalfDayType = useCallback(
    (typeId) => {
      const tid = Number(typeId);
      if (tid === 3) return true;
      const match = balanceItems.find((item) => Number(item.leave_type_id) === tid);
      return String(match?.leave_name || '').toLowerCase() === 'half day';
    },
    [balanceItems]
  );

  const editTypeOptions = useMemo(() => {
    const opts = balanceItems.map((item) => ({
      id: Number(item.leave_type_id),
      name: item.leave_name,
    }));
    if (
      editingLeave &&
      !opts.some((opt) => opt.id === Number(editingLeave.leave_type_id))
    ) {
      opts.unshift({
        id: Number(editingLeave.leave_type_id),
        name: editingLeave.leave_name || 'Leave',
      });
    }
    return opts;
  }, [balanceItems, editingLeave]);

  const openEditModal = (leave) => {
    const startStr = String(leave.start_date || '').slice(0, 10);
    const endStr = String(leave.end_date || startStr).slice(0, 10);
    setEditError('');
    setEditForm({
      leave_type_id: String(leave.leave_type_id || ''),
      start_date: startStr,
      end_date: endStr,
      half_day_period: leave.half_day_period === 'Evening' ? 'Evening' : 'Morning',
      reason: leave.reason || '',
    });
    setEditingLeave(leave);
  };

  const closeEditModal = useCallback(() => {
    if (editSaving) return;
    setEditingLeave(null);
    setEditError('');
  }, [editSaving]);

  useEffect(() => {
    if (!editingLeave) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeEditModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingLeave, closeEditModal]);

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingLeave) return;
    const reasonTrim = editForm.reason.trim();
    const isHalf = isHalfDayType(editForm.leave_type_id);
    const startDate = editForm.start_date;
    const endDate = isHalf ? startDate : editForm.end_date || startDate;

    if (!startDate || !endDate) {
      setEditError('সঠিক শুরুর ও শেষের তারিখ নির্বাচন করুন।');
      return;
    }
    if (endDate < startDate) {
      setEditError('শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।');
      return;
    }
    if (!reasonTrim) {
      setEditError('ছুটির কারণ লেখা বাধ্যতামূলক।');
      return;
    }

    setEditSaving(true);
    setEditError('');
    try {
      await updateMyLeave(editingLeave.id, {
        leave_type_id: Number(editForm.leave_type_id),
        start_date: startDate,
        end_date: endDate,
        half_day_period: isHalf ? editForm.half_day_period : null,
        reason: reasonTrim,
      });
      setEditingLeave(null);
      await Promise.all([fetchLeaves(), fetchSummary(balanceYear)]);
      Swal.fire({
        icon: 'success',
        title: 'আপডেট হয়েছে!',
        text: 'আপনার ছুটির আবেদন সফলভাবে পরিবর্তন করা হয়েছে।',
        timer: 1400,
        showConfirmButton: false,
      });
    } catch (err) {
      setEditError(
        err?.response?.data?.message || err?.message || 'আবেদন আপডেট করতে সমস্যা হয়েছে।'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const handleCancelLeave = async (leave) => {
    const confirm = await Swal.fire({
      title: 'আবেদন বাতিল করবেন?',
      text: `${leave.leave_name} (${formatPeriod(leave.start_date, leave.end_date)}) আবেদনটি স্থায়ীভাবে বাতিল হবে।`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'হ্যাঁ, বাতিল করুন',
      cancelButtonText: 'না, রাখুন',
      confirmButtonColor: '#dc2626',
    });
    if (!confirm.isConfirmed) return;

    setCancellingId(leave.id);
    try {
      await cancelMyLeave(leave.id);
      await Promise.all([fetchLeaves(), fetchSummary(balanceYear)]);
      Swal.fire({
        icon: 'success',
        title: 'বাতিল হয়েছে',
        text: 'আপনার ছুটির আবেদন বাতিল করা হয়েছে।',
        timer: 1400,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire(
        'ত্রুটি',
        err?.response?.data?.message || err?.message || 'আবেদন বাতিল করতে সমস্যা হয়েছে।',
        'error'
      );
    } finally {
      setCancellingId(null);
    }
  };

  const renderActionCell = (leave) => {
    const st = String(leave.status || '').trim().toLowerCase();
    if (st === 'approved') {
      return (
        <a
          href={`/approval/${leave.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="myl-download-btn"
        >
          <i className="fas fa-file-invoice" aria-hidden="true" />
          <span>{t('myLeaves.download')}</span>
        </a>
      );
    }
    if (st === 'pending') {
      const isBusy = cancellingId === leave.id;
      return (
        <div className="myl-action-group">
          <button
            type="button"
            className="myl-act-btn is-edit"
            onClick={() => openEditModal(leave)}
            disabled={isBusy}
          >
            <i className="fas fa-pen" aria-hidden="true" />
            <span>এডিট</span>
          </button>
          <button
            type="button"
            className="myl-act-btn is-cancel"
            onClick={() => handleCancelLeave(leave)}
            disabled={isBusy}
          >
            <i className="fas fa-trash-can" aria-hidden="true" />
            <span>{isBusy ? 'বাতিল হচ্ছে...' : 'বাতিল'}</span>
          </button>
        </div>
      );
    }
    if (st === 'rejected') {
      return <span className="myl-action-muted">{t('myLeaves.rejected')}</span>;
    }
    return <span className="myl-action-muted">{t('myLeaves.processing')}</span>;
  };

  return (
    <div className="myl-shell">
      <TimeLeaveNav active="leaves" />

      <header className="myl-header">
        <div className="myl-header-copy">
          <h1 className="myl-title">{t('myLeaves.title')}</h1>
          <p className="myl-subtitle">{t('myLeaves.subtitle')}</p>
        </div>

        <div className="myl-header-actions">
          <button
            type="button"
            className={`myl-link-btn ${showGuide ? 'is-active' : ''}`}
            aria-expanded={showGuide}
            aria-controls="myl-guide-panel"
            onClick={() => setShowGuide((prev) => !prev)}
          >
            <i className="fas fa-circle-question" aria-hidden="true" />
            <span>ব্যবহার নির্দেশিকা</span>
          </button>
          <Link to="/apply-leave" className="myl-link-btn is-primary">
            <i className="fas fa-plus" aria-hidden="true" />
            <span>{t('myLeaves.newRequest')}</span>
          </Link>
        </div>
      </header>

      <section className="myl-kpi-strip" aria-label="My leave overview">
        <button
          type="button"
          className={`myl-kpi-btn ${statusFilter === 'All' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter('All')}
        >
          <span className="myl-kpi-label">Total Requests</span>
          <strong className="myl-kpi-value">{stats.total}</strong>
        </button>
        <button
          type="button"
          className={`myl-kpi-btn ${statusFilter === 'Pending' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter('Pending')}
        >
          <span className="myl-kpi-label">Pending</span>
          <strong className="myl-kpi-value tone-pending">{stats.pending}</strong>
        </button>
        <button
          type="button"
          className={`myl-kpi-btn ${statusFilter === 'Approved' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter('Approved')}
        >
          <span className="myl-kpi-label">Approved</span>
          <strong className="myl-kpi-value tone-approved">{stats.approved}</strong>
        </button>
        <div className="myl-kpi-btn" aria-label="Total approved working days">
          <span className="myl-kpi-label">Approved Days</span>
          <strong className="myl-kpi-value tone-brand">
            {Math.round(stats.approvedDays * 10) / 10}
          </strong>
        </div>
      </section>

      {showGuide && (
        <section id="myl-guide-panel" className="myl-guide-panel" aria-label="My leaves usage guide">
          <div className="myl-guide-head">
            <div className="myl-guide-title">
              <i className="fas fa-book-open" aria-hidden="true" />
              <span>আমার ছুটি (My Leaves) ব্যবহার নির্দেশিকা</span>
            </div>
            <button
              type="button"
              className="myl-guide-close"
              onClick={() => setShowGuide(false)}
              aria-label="Close guide"
            >
              <i className="fas fa-xmark" aria-hidden="true" />
            </button>
          </div>
          <div className="myl-guide-grid">
            <div className="myl-guide-item">
              <i className="fas fa-calendar-plus myl-guide-icon is-brand" aria-hidden="true" />
              <div>
                <strong>নতুন ছুটি ও ব্যালেন্স দেখা</strong>
                <p>
                  উপরের <strong>«নতুন ছুটির আবেদন»</strong> বাটন থেকে ছুটি নিন। বছর বদলে প্রতিটি ছুটির কোটা, ব্যবহৃত ও বাকি দিন দেখুন—যেকোনো ব্যালেন্স কার্ডে ক্লিক করলে নিচের তালিকা ওই ধরনে ফিল্টার হবে।
                </p>
              </div>
            </div>
            <div className="myl-guide-item">
              <i className="fas fa-pen-to-square myl-guide-icon is-warn" aria-hidden="true" />
              <div>
                <strong>আবেদন এডিট বা বাতিল (Pending)</strong>
                <p>
                  আবেদন যতক্ষণ <strong>Pending</strong> আছে, ততক্ষণ ওই সারির <strong>«এডিট»</strong> বাটনে তারিখ/ধরন/কারণ বদলাতে বা <strong>«বাতিল»</strong> বাটনে আবেদনটি মুছে ফেলতে পারবেন। অনুমোদন প্রক্রিয়া শুরু হলে আর বদলানো যাবে না।
                </p>
              </div>
            </div>
            <div className="myl-guide-item">
              <i className="fas fa-user-check myl-guide-icon" aria-hidden="true" />
              <div>
                <strong>দুই ধাপের অনুমোদন প্রক্রিয়া</strong>
                <p>
                  আবেদন প্রথমে প্রাথমিক অ্যাপ্রুভারের কাছে (<code>প্রাথমিক অনুমোদিত</code>) এবং পরে চূড়ান্ত অ্যাপ্রুভারের কাছে যায়। প্রতিটি সারির স্ট্যাটাসের নিচে আপনার অ্যাপ্রুভারদের নাম দেখাবে।
                </p>
              </div>
            </div>
            <div className="myl-guide-item">
              <i className="fas fa-file-invoice myl-guide-icon is-ok" aria-hidden="true" />
              <div>
                <strong>অনুমোদনপত্র ডাউনলোড ও খোঁজা</strong>
                <p>
                  আবেদন <strong>Approved</strong> হলে <strong>«ডাউনলোড»</strong> বাটন থেকে অনুমোদনপত্র খুলে প্রিন্ট বা সেভ করতে পারবেন। সার্চ বক্স, বছর ও স্ট্যাটাস ট্যাব দিয়ে পুরনো আবেদন সহজেই খুঁজে পাওয়া যায়।
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="myl-balance-panel" aria-label={t('myLeaves.balanceTitle').replace('{year}', String(balanceYear))}>
        <div className="myl-balance-head">
          <div className="myl-balance-title-wrap">
            <h2 className="myl-balance-title">
              {t('myLeaves.balanceTitle').replace('{year}', String(balanceYear))}
            </h2>
            <p className="myl-balance-subtitle">{t('myLeaves.balanceSubtitle')}</p>
          </div>
          <div className="myl-balance-controls">
            <select
              className="myl-select myl-balance-year"
              aria-label={t('myLeaves.balanceTitle').replace('{year}', String(balanceYear))}
              value={balanceYear}
              onChange={(e) => setBalanceYear(Number(e.target.value))}
            >
              {balanceYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {summaryLoading ? (
          <div className="myl-balance-grid" aria-busy="true">
            {[1, 2, 3, 4].map((k) => (
              <div key={k} className="myl-balance-skeleton" />
            ))}
          </div>
        ) : summaryError ? (
          <div className="myl-balance-error" role="alert">
            <span>{summaryError}</span>
            <button
              type="button"
              className="myl-link-btn"
              onClick={() => fetchSummary(balanceYear)}
            >
              <i className="fas fa-rotate-right" aria-hidden="true" />
              <span>Try Again</span>
            </button>
          </div>
        ) : balanceItems.length === 0 ? (
          <p className="myl-balance-subtitle">{t('myLeaves.balanceNoTypes')}</p>
        ) : (
          <>
            {summary?.totals && (
              <div className="myl-balance-totals">
                {summary.totals.configured_types > 0 && (
                  <span>
                    {t('myLeaves.balanceTotalQuota')}:{' '}
                    <strong>
                      {formatNum(summary.totals.total_quota)} {t('myLeaves.day')}
                    </strong>
                  </span>
                )}
                <span>
                  {t('myLeaves.balanceTotalUsed')}:{' '}
                  <strong>
                    {formatNum(summary.totals.total_used)} {t('myLeaves.day')}
                  </strong>
                </span>
                {summary.totals.total_pending > 0 && (
                  <span>
                    {t('myLeaves.balancePending')}:{' '}
                    <strong className="tone-pending">
                      {formatNum(summary.totals.total_pending)} {t('myLeaves.day')}
                    </strong>
                  </span>
                )}
                {summary.totals.configured_types > 0 && (
                  <span>
                    {t('myLeaves.balanceTotalRemaining')}:{' '}
                    <strong className={summary.totals.total_remaining < 0 ? 'tone-neg' : 'tone-ok'}>
                      {formatNum(summary.totals.total_remaining)} {t('myLeaves.day')}
                    </strong>
                  </span>
                )}
              </div>
            )}

            <div className="myl-balance-grid">
              {balanceItems.map((item) => {
                const hasQuota = item.quota !== null && item.quota !== undefined;
                const quotaNum = hasQuota ? Number(item.quota) : 0;
                const usedNum = Number(item.used || 0);
                const pendingNum = Number(item.pending || 0);
                const remainingNum = hasQuota ? Number(item.remaining) : null;
                const isActive = Number(typeFilterId) === Number(item.leave_type_id);

                const stateClass = !hasQuota
                  ? 'is-unset'
                  : remainingNum < 0
                  ? 'is-neg'
                  : remainingNum === 0
                  ? 'is-zero'
                  : 'is-ok';

                const stateText = !hasQuota
                  ? t('myLeaves.balanceNotSet')
                  : remainingNum < 0
                  ? t('myLeaves.balanceOver')
                  : t('myLeaves.balanceRemaining');

                const usedPct = quotaNum > 0 ? Math.min(100, (usedNum / quotaNum) * 100) : 0;
                const pendingPct =
                  quotaNum > 0 ? Math.min(Math.max(0, 100 - usedPct), (pendingNum / quotaNum) * 100) : 0;

                return (
                  <button
                    key={item.leave_type_id}
                    type="button"
                    className={`myl-bcard ${isActive ? 'is-active' : ''}`}
                    onClick={() => handleToggleTypeFilter(item.leave_type_id)}
                    title={t('myLeaves.balanceFilterHint')}
                    aria-pressed={isActive}
                  >
                    <div className="myl-bcard-top">
                      <span className="myl-bcard-type">
                        <span
                          className="myl-type-dot"
                          style={{ backgroundColor: getTypeDotColor(item) }}
                          aria-hidden="true"
                        />
                        <span>{item.leave_name}</span>
                      </span>
                      <span className={`myl-bcard-state ${stateClass}`}>{stateText}</span>
                    </div>

                    <div className="myl-bcard-main">
                      <div>
                        <span className={`myl-bcard-rem-val ${stateClass}`}>
                          {hasQuota ? formatNum(remainingNum) : formatNum(usedNum)}
                        </span>
                        <span className="myl-bcard-rem-unit">{t('myLeaves.day')}</span>
                      </div>
                      <span className="myl-bcard-rem-label">
                        {hasQuota ? t('myLeaves.balanceRemaining') : t('myLeaves.balanceUsed')}
                      </span>
                    </div>

                    {hasQuota && quotaNum > 0 && (
                      <div className="myl-bcard-track" aria-hidden="true">
                        <div
                          className={`myl-bcard-fill-used ${remainingNum < 0 ? 'is-over' : ''}`}
                          style={{ width: `${usedPct}%` }}
                        />
                        {pendingPct > 0 && (
                          <div className="myl-bcard-fill-pending" style={{ width: `${pendingPct}%` }} />
                        )}
                      </div>
                    )}

                    <div className="myl-bcard-meta">
                      {hasQuota ? (
                        <>
                          <span>
                            {t('myLeaves.balanceQuota')}: <strong>{formatNum(quotaNum)}</strong>
                          </span>
                          <span>
                            {t('myLeaves.balanceUsed')}: <strong>{formatNum(usedNum)}</strong>
                          </span>
                        </>
                      ) : (
                        <span>
                          {t('myLeaves.balanceUsed')}: <strong>{formatNum(usedNum)} {t('myLeaves.day')}</strong>
                        </span>
                      )}
                      {pendingNum > 0 && (
                        <span className="myl-bcard-pending">
                          {t('myLeaves.balancePendingCount').replace('{count}', formatNum(pendingNum))}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section className="myl-panel" aria-label="Leave history">
        <div className="myl-toolbar">
          <div className="myl-toolbar-inputs">
            <div className="myl-search-box">
              <i className="fas fa-search" aria-hidden="true" />
              <input
                type="text"
                className="myl-input"
                placeholder="Search leave type or reason..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {availableYears.length > 0 && (
              <select
                className="myl-select"
                aria-label="Filter by year"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
              >
                <option value="All">All Years</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            )}

            {typeFilterId !== null && (
              <button
                type="button"
                className="myl-type-filter-btn"
                onClick={() => setTypeFilterId(null)}
              >
                <span>{selectedTypeName || t('myLeaves.leaveType')}</span>
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>

          <span className="myl-count-label">
            {loading ? 'Loading...' : `${filteredLeaves.length} ${filteredLeaves.length === 1 ? 'record' : 'records'}`}
          </span>
        </div>

        <div className="myl-status-bar" role="tablist" aria-label="Filter by status">
          {STATUS_TABS.map((status) => (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={statusFilter === status}
              className={`myl-status-tab ${statusFilter === status ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(status)}
            >
              {status === 'All' ? 'All' : mapStatus(status)}
            </button>
          ))}
        </div>

        {loading ? (
          <div style={{ padding: '0.5rem 0' }} aria-busy="true">
            {[1, 2, 3, 4].map((k) => (
              <div key={k} className="myl-skeleton-row" />
            ))}
          </div>
        ) : errorMsg ? (
          <div className="myl-empty" role="alert">
            <i className="fas fa-triangle-exclamation" aria-hidden="true" />
            <p>{errorMsg}</p>
            <button type="button" className="myl-link-btn" onClick={fetchLeaves}>
              <i className="fas fa-rotate-right" aria-hidden="true" />
              <span>Try Again</span>
            </button>
          </div>
        ) : filteredLeaves.length === 0 ? (
          <div className="myl-empty">
            <i className="far fa-calendar-check" aria-hidden="true" />
            <p>{t('myLeaves.noData')}</p>
            {leaves.length === 0 && (
              <Link to="/apply-leave" className="myl-link-btn is-primary">
                <i className="fas fa-plus" aria-hidden="true" />
                <span>{t('myLeaves.newRequest')}</span>
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="myl-table-wrap">
              <table className="myl-table">
                <thead>
                  <tr>
                    <th>{t('myLeaves.requestDate')}</th>
                    <th>{t('myLeaves.leaveType')}</th>
                    <th>{t('myLeaves.period')}</th>
                    <th>{t('myLeaves.totalDays')}</th>
                    <th>{t('myLeaves.state')}</th>
                    <th className="is-right">{t('myLeaves.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeaves.map((leave) => {
                    const isHalfDay = Number(leave.leave_type_id) === 3 || leave.leave_name === 'Half Day';
                    const halfLabel =
                      isHalfDay && leave.half_day_period
                        ? leave.half_day_period === 'Evening'
                          ? 'Afternoon'
                          : leave.half_day_period
                        : '';

                    return (
                      <tr key={leave.id}>
                        <td>
                          <span className="myl-date-main">{moment(leave.applied_at).format('DD MMM, YYYY')}</span>
                          <span className="myl-date-sub">{moment(leave.applied_at).format('h:mm A')}</span>
                        </td>
                        <td>
                          <span className="myl-type-name">
                            <span
                              className="myl-type-dot"
                              style={{ backgroundColor: getTypeDotColor(leave) }}
                              aria-hidden="true"
                            />
                            <span>
                              {leave.leave_name}
                              {halfLabel ? ` (${halfLabel})` : ''}
                            </span>
                          </span>
                          {leave.reason && (
                            <div className="myl-reason-snippet" title={leave.reason}>
                              {leave.reason}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="myl-date-main">{formatPeriod(leave.start_date, leave.end_date)}</span>
                        </td>
                        <td>
                          <span className="myl-days-num">
                            {countDays(leave)} {t('myLeaves.day')}
                          </span>
                        </td>
                        <td>
                          <span className={`myl-status ${getStatusClass(leave.status)}`}>
                            {mapStatus(leave.status)}
                          </span>
                          {(leave.primary_approver_name || leave.final_approver_name) && (
                            <div className="myl-approver-meta">
                              {leave.primary_approver_name && <span>প্রাথমিক: {leave.primary_approver_name}</span>}
                              {leave.primary_approver_name && leave.final_approver_name && <span> · </span>}
                              {leave.final_approver_name && <span>চূড়ান্ত: {leave.final_approver_name}</span>}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>{renderActionCell(leave)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="myl-mobile-list">
              {filteredLeaves.map((leave) => {
                const isHalfDay = Number(leave.leave_type_id) === 3 || leave.leave_name === 'Half Day';
                const halfLabel =
                  isHalfDay && leave.half_day_period
                    ? leave.half_day_period === 'Evening'
                      ? 'Afternoon'
                      : leave.half_day_period
                    : '';

                return (
                  <article key={`m-${leave.id}`} className="myl-mcard">
                    <div className="myl-mcard-top">
                      <div>
                        <span className="myl-type-name">
                          <span
                            className="myl-type-dot"
                            style={{ backgroundColor: getTypeDotColor(leave) }}
                            aria-hidden="true"
                          />
                          <span>
                            {leave.leave_name}
                            {halfLabel ? ` (${halfLabel})` : ''}
                          </span>
                        </span>
                        <span className="myl-date-sub">
                          {moment(leave.applied_at).format('DD MMM, YYYY · h:mm A')}
                        </span>
                      </div>
                      <span className={`myl-status ${getStatusClass(leave.status)}`}>
                        {mapStatus(leave.status)}
                      </span>
                    </div>

                    <div className="myl-mcard-grid">
                      <div className="myl-mcard-kv">
                        <span className="myl-mcard-k">{t('myLeaves.period')}</span>
                        <span className="myl-mcard-v">{formatPeriod(leave.start_date, leave.end_date)}</span>
                      </div>
                      <div className="myl-mcard-kv">
                        <span className="myl-mcard-k">{t('myLeaves.totalDays')}</span>
                        <span className="myl-mcard-v">
                          {countDays(leave)} {t('myLeaves.day')}
                        </span>
                      </div>
                      {leave.reason && (
                        <div className="myl-mcard-kv is-full">
                          <span className="myl-mcard-k">Reason</span>
                          <span className="myl-mcard-v">{leave.reason}</span>
                        </div>
                      )}
                      {(leave.primary_approver_name || leave.final_approver_name) && (
                        <div className="myl-mcard-kv is-full">
                          <span className="myl-mcard-k">Approvers</span>
                          <span className="myl-mcard-v">
                            {[
                              leave.primary_approver_name ? `প্রাথমিক: ${leave.primary_approver_name}` : '',
                              leave.final_approver_name ? `চূড়ান্ত: ${leave.final_approver_name}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="myl-mcard-footer">{renderActionCell(leave)}</div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {editingLeave && (
        <div
          className="myl-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEditModal();
          }}
        >
          <div
            className="myl-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="myl-edit-title"
          >
            <div className="myl-modal-head">
              <h2 id="myl-edit-title" className="myl-modal-title">
                ছুটির আবেদন এডিট করুন
              </h2>
              <button
                type="button"
                className="myl-guide-close"
                onClick={closeEditModal}
                aria-label="Close modal"
                disabled={editSaving}
              >
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            </div>

            <form className="myl-modal-body" onSubmit={handleEditSubmit}>
              {editError && (
                <div className="myl-modal-error" role="alert">
                  {editError}
                </div>
              )}

              <div className="myl-field">
                <label className="myl-label" htmlFor="myl-edit-type">
                  ছুটির ধরন
                </label>
                <select
                  id="myl-edit-type"
                  className="myl-input"
                  value={editForm.leave_type_id}
                  onChange={(e) => {
                    const nextTypeId = e.target.value;
                    setEditForm((prev) => ({
                      ...prev,
                      leave_type_id: nextTypeId,
                      end_date: isHalfDayType(nextTypeId) ? prev.start_date : prev.end_date,
                    }));
                  }}
                >
                  {editTypeOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="myl-field-row">
                <div className="myl-field">
                  <label className="myl-label" htmlFor="myl-edit-start">
                    শুরুর তারিখ
                  </label>
                  <input
                    id="myl-edit-start"
                    type="date"
                    className="myl-input"
                    value={editForm.start_date}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setEditForm((prev) => ({
                        ...prev,
                        start_date: nextStart,
                        end_date:
                          isHalfDayType(prev.leave_type_id) || !prev.end_date || prev.end_date < nextStart
                            ? nextStart
                            : prev.end_date,
                      }));
                    }}
                    required
                  />
                </div>

                {!isHalfDayType(editForm.leave_type_id) ? (
                  <div className="myl-field">
                    <label className="myl-label" htmlFor="myl-edit-end">
                      শেষের তারিখ
                    </label>
                    <input
                      id="myl-edit-end"
                      type="date"
                      className="myl-input"
                      min={editForm.start_date || undefined}
                      value={editForm.end_date}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, end_date: e.target.value }))
                      }
                      required
                    />
                  </div>
                ) : (
                  <div className="myl-field">
                    <label className="myl-label" htmlFor="myl-edit-half">
                      কোন বেলা (Half Day)
                    </label>
                    <select
                      id="myl-edit-half"
                      className="myl-input"
                      value={editForm.half_day_period}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, half_day_period: e.target.value }))
                      }
                    >
                      <option value="Morning">Morning (প্রথম বেলা)</option>
                      <option value="Evening">Afternoon (দ্বিতীয় বেলা)</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="myl-field">
                <label className="myl-label" htmlFor="myl-edit-reason">
                  ছুটির কারণ
                </label>
                <textarea
                  id="myl-edit-reason"
                  className="myl-input myl-textarea"
                  rows={3}
                  maxLength={1000}
                  value={editForm.reason}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, reason: e.target.value }))
                  }
                  placeholder="ছুটির কারণ সংক্ষেপে লিখুন..."
                  required
                />
              </div>

              <div className="myl-modal-footer">
                <button
                  type="button"
                  className="myl-link-btn"
                  onClick={closeEditModal}
                  disabled={editSaving}
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  className="myl-link-btn is-primary"
                  disabled={editSaving}
                >
                  {editSaving ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MyLeaves;
