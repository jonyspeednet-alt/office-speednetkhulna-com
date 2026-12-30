import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Swal from 'sweetalert2';
import { getLeaveFormData, submitLeaveRequest } from '../services/leaveSubmissionService';
import '../styles/ApplyLeave.css';

const parseLocalDate = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [year, month, day] = parts;
  const parsed = new Date(year, month - 1, day);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getOffsetIsoDate = (offsetDays = 0) => {
  const target = new Date();
  target.setDate(target.getDate() + offsetDays);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const buildQuotaWarningHtml = (warning) => {
  const requestedLabel = warning.requested === 1 ? 'day' : 'days';
  return [
    `<strong>${warning.year} Holiday quota:</strong> ${warning.used} used / ${warning.limit} allowed`,
    `<strong>Requested:</strong> ${warning.requested} ${requestedLabel}`,
    `<strong>Remaining:</strong> ${warning.remaining}`,
    '<strong>Result:</strong> The full application is rejected because all leave lines are submitted together.',
  ].join('<br>');
};

const QUOTA_TYPES = [
  { key: 'Holiday', label: 'General Leave', color: '#2563eb', defaultLimit: 12 },
  { key: 'Festival', label: 'Festival Leave', color: '#059669', defaultLimit: 8 },
  { key: 'Weekend Leave', label: 'Weekend Leave', color: '#0f766e', defaultLimit: 0, isWeekendLeave: true },
  { key: 'Marriage Leave', label: 'Marriage Leave (one-time)', color: '#7c3aed', defaultLimit: 4, isMarriageLeave: true },
  { key: 'Half Day', label: 'Half Day', color: '#d97706', defaultLimit: 0 },
  { key: 'Unpaid', label: 'Unpaid Leave', color: '#dc2626', defaultLimit: 0 },
];

const formatDayCount = (value) => {
  if (!value) return '0 days';
  return value === 1 ? '1 day' : `${value} days`;
};

const ApplyLeave = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialDateParam = searchParams.get('date');
  const prefillDate =
    initialDateParam && /^\d{4}-\d{2}-\d{2}$/.test(initialDateParam) && parseLocalDate(initialDateParam)
      ? initialDateParam
      : '';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState(null);
  const [selectedYear, setSelectedYear] = useState(null);

  const [reason, setReason] = useState('');
  const [items, setItems] = useState([
    { id: 1, leave_type_id: '', start_date: prefillDate, end_date: prefillDate, half_day_period: 'Morning' },
  ]);

  const fetchFormData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await getLeaveFormData();
      setData(result);
      if (result?.years?.current) {
        setSelectedYear(result.years.current);
      }
    } catch (error) {
      setLoadError(error?.message || 'Failed to load leave form data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFormData();
  }, [fetchFormData]);

  const calculateDays = useCallback(
    (startStr, endStr) => {
      if (!startStr || !endStr || !data) return { days: 0, hasOffDay: false, skippedOffDays: 0 };

      const start = parseLocalDate(startStr);
      const end = parseLocalDate(endStr);
      if (!start || !end) return { days: 0, hasOffDay: false, skippedOffDays: 0 };

      const offDay = data.weeklyOff;
      if (end < start) return { days: 0, hasOffDay: false, skippedOffDays: 0, error: 'End date cannot be before start date' };

      let days = 0;
      let skippedOffDays = 0;
      const current = new Date(start.getFullYear(), start.getMonth(), start.getDate());

      while (current <= end) {
        const dayName = current.toLocaleDateString('en-US', { weekday: 'long' });
        if (dayName !== offDay) {
          days += 1;
        } else {
          skippedOffDays += 1;
        }
        current.setDate(current.getDate() + 1);
      }

      return { days, hasOffDay: skippedOffDays > 0, skippedOffDays };
    },
    [data]
  );

  const handleItemChange = (id, field, value) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        const updated = { ...item, [field]: value };
        if (field === 'leave_type_id' && value === '3' && updated.start_date) {
          updated.end_date = updated.start_date;
        }
        if (field === 'start_date') {
          if (updated.leave_type_id === '3') {
            updated.end_date = value;
          } else if (!updated.end_date || updated.end_date < value) {
            updated.end_date = value;
          }
        }
        return updated;
      })
    );
  };

  const handleQuickDate = (id, offsetDays) => {
    const iso = getOffsetIsoDate(offsetDays);
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const shouldSyncEnd =
          item.leave_type_id === '3' || !item.end_date || item.end_date < iso;
        return {
          ...item,
          start_date: iso,
          end_date: shouldSyncEnd ? iso : item.end_date,
        };
      })
    );
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      { id: Date.now(), leave_type_id: '', start_date: '', end_date: '', half_day_period: 'Morning' },
    ]);
  };

  const removeItem = (id) => {
    if (items.length > 1) {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }
  };

  const holidayQuotaWarnings = useMemo(() => {
    if (!data) return [];

    const requestedByYear = {};
    items.forEach((item) => {
      if (item.leave_type_id !== '1' || !item.start_date || !item.end_date) return;
      const startDate = parseLocalDate(item.start_date);
      const year = startDate ? startDate.getFullYear() : 0;
      const { days } = calculateDays(item.start_date, item.end_date);
      if (year && days > 0) {
        requestedByYear[year] = (requestedByYear[year] || 0) + days;
      }
    });

    const halfDayCount = items.filter((item) => item.leave_type_id === '3').length;

    return Object.entries(requestedByYear)
      .map(([yearValue, requested]) => {
        const year = Number(yearValue);
        const limit = Number(data.holidayLimits?.[year]);
        const quota =
          year === data.years.current
            ? data.quotaThisYear
            : year === data.years.next
              ? data.quotaNextYear
              : null;
        const used = Number(quota?.Holiday || 0);

        if (!Number.isFinite(limit) || !quota) return null;

        const remaining = Math.max(0, limit - used);
        if (requested <= remaining) return null;

        return {
          year,
          used,
          requested,
          limit,
          remaining,
          halfDayCount,
        };
      })
      .filter(Boolean);
  }, [calculateDays, data, items]);

  const leaveTypeKeyById = useMemo(() => {
    const map = {};
    if (!data?.leaveTypes) return map;
    data.leaveTypes.forEach((type) => {
      const idStr = String(type.id);
      if (idStr === '1') map[idStr] = 'Holiday';
      else if (idStr === '3') map[idStr] = 'Half Day';
      else if (/festival/i.test(type.name)) map[idStr] = 'Festival';
      else if (/weekend\s*leave/i.test(type.name)) map[idStr] = 'Weekend Leave';
      else if (/marriage\s*leave/i.test(type.name)) map[idStr] = 'Marriage Leave';
      else if (/unpaid/i.test(type.name)) map[idStr] = 'Unpaid';
      else map[idStr] = type.name;
    });
    return map;
  }, [data]);

  const weekendLeaveWarnings = useMemo(() => {
    if (!data?.weekendLeave) return [];
    const requestedByYear = {};
    items.forEach((item) => {
      if (leaveTypeKeyById[item.leave_type_id] !== 'Weekend Leave' || !item.start_date || !item.end_date) return;
      const startDate = parseLocalDate(item.start_date);
      const year = startDate ? startDate.getFullYear() : 0;
      const { days } = calculateDays(item.start_date, item.end_date);
      if (year && days > 0) {
        requestedByYear[year] = (requestedByYear[year] || 0) + days;
      }
    });
    return Object.entries(requestedByYear)
      .map(([yearValue, requested]) => {
        const year = Number(yearValue);
        const bal = data.weekendLeave?.[year];
        if (!bal) return null;
        const available = Number(bal.available ?? 0);
        if (requested <= available) return null;
        return {
          year,
          earned: Number(bal.earned ?? 0),
          used: Number(bal.used ?? 0),
          pending: Number(bal.pending ?? 0),
          available,
          requested,
        };
      })
      .filter(Boolean);
  }, [calculateDays, data, items, leaveTypeKeyById]);

  const marriageLeaveWarnings = useMemo(() => {
    const marriageItems = items.filter(
      (item) => leaveTypeKeyById[item.leave_type_id] === 'Marriage Leave'
    );
    if (marriageItems.length === 0) return [];
    if (marriageItems.some((item) => !item.start_date || !item.end_date)) return [];

    if (!data?.marriageLeave?.available) {
      return ['Marriage Leave has already been used or is reserved by a pending application.'];
    }
    if (marriageItems.length !== 1) {
      return ['Marriage Leave must be one continuous leave line.'];
    }

    const { days } = calculateDays(marriageItems[0].start_date, marriageItems[0].end_date);
    if (days !== Number(data.marriageLeave.days || 4)) {
      return [`Marriage Leave must be exactly ${Number(data.marriageLeave.days || 4)} working days.`];
    }
    return [];
  }, [calculateDays, data, items, leaveTypeKeyById]);

  const requestedByYearAndType = useMemo(() => {
    const tally = {};
    if (!data) return tally;
    items.forEach((item) => {
      if (!item.leave_type_id || !item.start_date || !item.end_date) return;
      const startDate = parseLocalDate(item.start_date);
      if (!startDate) return;
      const year = startDate.getFullYear();
      const key = leaveTypeKeyById[item.leave_type_id];
      if (!key) return;

      let amount = 0;
      if (item.leave_type_id === '3') {
        amount = 1;
      } else {
        const { days } = calculateDays(item.start_date, item.end_date);
        amount = days;
      }

      if (amount > 0) {
        if (!tally[year]) tally[year] = {};
        tally[year][key] = (tally[year][key] || 0) + amount;
      }
    });
    return tally;
  }, [calculateDays, data, items, leaveTypeKeyById]);

  const applicationSummary = useMemo(() => {
    if (!data) return { totalDays: 0, fullDays: 0, halfDays: 0, hasInvalid: false };

    let fullDays = 0;
    let halfDays = 0;
    let hasInvalid = false;

    items.forEach((item) => {
      if (!item.start_date || !item.end_date) return;
      const { days, hasOffDay, error } = calculateDays(item.start_date, item.end_date);
      if (error || (item.leave_type_id !== '3' && days === 0 && hasOffDay)) {
        hasInvalid = true;
        return;
      }
      if (item.leave_type_id === '3') {
        halfDays += 1;
      } else if (days > 0) {
        fullDays += days;
      }
    });

    const totalDays = fullDays + halfDays * 0.5;
    return { totalDays, fullDays, halfDays, hasInvalid };
  }, [calculateDays, data, items]);

  const summarySections = useMemo(() => {
    if (!data) return [];
    return [
      {
        label: `${data.years.current}`,
        title: `Year ${data.years.current}`,
        year: data.years.current,
        quota: data.quotaThisYear || {},
        entitlements: data.entitlements?.[data.years.current] || {},
      },
      {
        label: `${data.years.next}`,
        title: `Year ${data.years.next}`,
        year: data.years.next,
        quota: data.quotaNextYear || {},
        entitlements: data.entitlements?.[data.years.next] || {},
      },
    ];
  }, [data]);

  const activeSection = useMemo(() => {
    if (!summarySections.length) return null;
    return summarySections.find((s) => s.year === selectedYear) || summarySections[0];
  }, [selectedYear, summarySections]);

  const handleSubmit = async (event) => {
    event.preventDefault();

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item.leave_type_id) {
        Swal.fire('Select Leave Type', `Please choose a leave type for Line #${i + 1}.`, 'warning');
        return;
      }
      if (!item.start_date || !item.end_date) {
        Swal.fire('Select Dates', `Please select start and end dates for Line #${i + 1}.`, 'warning');
        return;
      }
      const start = parseLocalDate(item.start_date);
      const end = parseLocalDate(item.end_date);
      if (!start || !end || end < start) {
        Swal.fire('Invalid Date Range', 'End date cannot be before start date.', 'error');
        return;
      }
      const { days, hasOffDay } = calculateDays(item.start_date, item.end_date);
      if (item.leave_type_id !== '3' && days === 0 && hasOffDay) {
        Swal.fire('Weekly Day Off', `Selected dates fall on your weekly day off (${data.weeklyOff}).`, 'error');
        return;
      }
    }

    if (!reason.trim()) {
      Swal.fire('Reason Required', 'Please provide a brief reason for your leave request.', 'warning');
      return;
    }

    if (holidayQuotaWarnings.length > 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'Holiday quota exceeded',
        html: holidayQuotaWarnings.map(buildQuotaWarningHtml).join('<hr>'),
        confirmButtonText: 'OK',
        confirmButtonColor: '#b42318',
      });
      return;
    }

    if (weekendLeaveWarnings.length > 0) {
      const html = weekendLeaveWarnings
        .map(
          (w) =>
            `<strong>${w.year} Weekend Leave:</strong> Earned ${w.earned}, used ${w.used}, pending ${w.pending}<br><strong>Available:</strong> ${w.available} | <strong>Requested:</strong> ${w.requested}`
        )
        .join('<hr>');
      await Swal.fire({
        icon: 'warning',
        title: 'Insufficient Weekend Leave balance',
        html,
        confirmButtonText: 'OK',
        confirmButtonColor: '#b42318',
      });
      return;
    }

    if (marriageLeaveWarnings.length > 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'Marriage Leave unavailable',
        text: marriageLeaveWarnings[0],
        confirmButtonText: 'OK',
        confirmButtonColor: '#b42318',
      });
      return;
    }

    setSubmitting(true);
    try {
      await submitLeaveRequest({ reason: reason.trim(), items });
      await Swal.fire({
        icon: 'success',
        title: 'Application Submitted',
        text: 'Your leave application has been submitted successfully.',
        confirmButtonColor: '#2563eb',
      });
      navigate('/my-leaves');
    } catch (error) {
      if (error.details?.code === 'HOLIDAY_QUOTA_EXCEEDED') {
        await Swal.fire({
          icon: 'warning',
          title: 'Holiday quota exceeded',
          html: buildQuotaWarningHtml(error.details),
          confirmButtonText: 'OK',
          confirmButtonColor: '#b42318',
        });
      } else {
        Swal.fire('Error', error.message || 'Could not submit leave request.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="al-shell" aria-busy="true" aria-label="Loading leave application">
        <div className="al-skeleton-block" style={{ height: 56, marginBottom: 20 }} />
        <div className="al-skeleton-block" style={{ height: 84, marginBottom: 20 }} />
        <div className="al-workspace">
          <div className="al-skeleton-block" style={{ height: 420 }} />
          <div className="al-skeleton-block" style={{ height: 320 }} />
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="al-shell">
        <div className="al-error-card" role="alert">
          <i className="fas fa-triangle-exclamation fa-lg" style={{ color: 'var(--danger)' }} aria-hidden="true" />
          <h2>Unable to load leave form</h2>
          <p>{loadError || 'Please check your connection and try again.'}</p>
          <button type="button" className="al-submit-btn" onClick={fetchFormData}>
            <i className="fas fa-rotate-right" aria-hidden="true" />
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const useButtonSelector = Array.isArray(data.leaveTypes) && data.leaveTypes.length > 0 && data.leaveTypes.length <= 6;
  const totalSummaryText =
    applicationSummary.totalDays > 0
      ? formatDayCount(applicationSummary.totalDays)
      : 'Select dates';
  const monthlyRemain = Number(data.holidayCap?.remain ?? 0);

  return (
    <div className="al-shell">
      <header className="al-header">
        <div className="al-header-copy">
          <h1 className="al-title">Apply for Leave</h1>
          <p className="al-subtitle">
            <span>Weekly off: {data.weeklyOff}</span>
            <span className="al-subtitle-sep" aria-hidden="true">·</span>
            <span>Real-time working day &amp; quota validation</span>
          </p>
        </div>
        <div className="al-header-actions">
          <Link to="/leave-calendar" className="al-ghost-link">
            <i className="fas fa-calendar-days" aria-hidden="true" />
            <span>Calendar</span>
          </Link>
          <Link to="/my-leaves" className="al-ghost-link">
            <i className="fas fa-list" aria-hidden="true" />
            <span>My Leaves</span>
          </Link>
        </div>
      </header>

      <section className="al-kpi-strip" aria-label="Monthly leave overview">
        <div className="al-kpi-cell">
          <span className="al-kpi-label">Weekly Day Off</span>
          <strong className="al-kpi-value">{data.weeklyOff}</strong>
        </div>
        <div className="al-kpi-cell">
          <span className="al-kpi-label">Monthly Limit</span>
          <strong className="al-kpi-value">
            {data.holidayCap?.cap ?? 0}
            <span className="al-kpi-unit">days</span>
          </strong>
        </div>
        <div className="al-kpi-cell">
          <span className="al-kpi-label">Used This Month</span>
          <strong className="al-kpi-value">
            {data.holidayCap?.used ?? 0}
            <span className="al-kpi-unit">days</span>
          </strong>
        </div>
        <div className="al-kpi-cell">
          <span className="al-kpi-label">Remaining</span>
          <strong className={`al-kpi-value ${monthlyRemain > 0 ? 'is-positive' : 'is-empty'}`}>
            {monthlyRemain}
            <span className="al-kpi-unit">days</span>
          </strong>
        </div>
      </section>

      <div className="al-workspace">
        <section className="al-panel" aria-label="Leave request form">
          <div className="al-panel-head">
            <h2 className="al-panel-title">Leave Details</h2>
            <span className="al-panel-meta">
              {items.length} {items.length === 1 ? 'line' : 'lines'}
            </span>
          </div>

          <form id="apply-leave-form" onSubmit={handleSubmit}>
            <div className="al-lines">
              {items.map((item, index) => {
                const { days, hasOffDay, skippedOffDays, error } = calculateDays(
                  item.start_date,
                  item.end_date
                );
                const isHalfDay = item.leave_type_id === '3';
                const isMarriageLeave = leaveTypeKeyById[item.leave_type_id] === 'Marriage Leave';
                const isOffDayOnly = !isHalfDay && item.start_date && item.end_date && days === 0 && hasOffDay;
                const lineHasError = Boolean(error || isOffDayOnly || (isMarriageLeave && marriageLeaveWarnings.length > 0));

                let durationLabel = '';
                if (item.start_date && item.end_date) {
                  if (error) {
                    durationLabel = 'Invalid range';
                  } else if (isHalfDay) {
                    durationLabel = `0.5 day · ${item.half_day_period === 'Morning' ? 'Morning' : 'Afternoon'}`;
                  } else if (isOffDayOnly) {
                    durationLabel = 'Weekly off';
                  } else {
                    durationLabel = `${days} working ${days === 1 ? 'day' : 'days'}`;
                  }
                }

                return (
                  <article key={item.id} className={`al-line ${lineHasError ? 'has-error' : ''}`}>
                    <header className="al-line-head">
                      <div className="al-line-heading">
                        <h3 className="al-line-title">Leave Line #{index + 1}</h3>
                        {durationLabel && (
                          <span className={`al-line-duration ${lineHasError ? 'is-error' : ''}`}>
                            {durationLabel}
                          </span>
                        )}
                      </div>
                      {items.length > 1 && (
                        <button
                          type="button"
                          className="al-remove-btn"
                          onClick={() => removeItem(item.id)}
                          aria-label={`Remove leave line ${index + 1}`}
                        >
                          <i className="fas fa-trash" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </header>

                    <div className="al-field">
                      <div className="al-label-row">
                        <label className="al-label" htmlFor={!useButtonSelector ? `leave-type-${item.id}` : undefined}>
                          Leave Type
                        </label>
                      </div>

                      {useButtonSelector ? (
                        <div className="al-type-grid" role="radiogroup" aria-label={`Leave type for line ${index + 1}`}>
                          {data.leaveTypes.map((type) => {
                            const typeId = String(type.id);
                            const isSelected = item.leave_type_id === typeId;
                            return (
                              <button
                                key={type.id}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                className={`al-type-btn ${isSelected ? 'is-active' : ''}`}
                                onClick={() => handleItemChange(item.id, 'leave_type_id', typeId)}
                              >
                                <span>{type.name}</span>
                                <i className="fas fa-check al-type-check" aria-hidden="true" />
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <select
                          id={`leave-type-${item.id}`}
                          className="al-input"
                          value={item.leave_type_id}
                          onChange={(e) => handleItemChange(item.id, 'leave_type_id', e.target.value)}
                          required
                        >
                          <option value="">Select leave type</option>
                          {data.leaveTypes.map((type) => (
                            <option key={type.id} value={String(type.id)}>
                              {type.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {isMarriageLeave && (
                      <div className={`al-line-status ${data.marriageLeave?.available ? 'is-ok' : 'is-error'}`}>
                        <i
                          className={`fas ${data.marriageLeave?.available ? 'fa-circle-info' : 'fa-triangle-exclamation'}`}
                          aria-hidden="true"
                        />
                        <span>
                          {data.marriageLeave?.available
                            ? `One-time lifetime leave: exactly ${data.marriageLeave.days || 4} working days. Rejected requests may be applied for again.`
                            : 'This one-time Marriage Leave is already used or reserved by a pending request.'}
                        </span>
                      </div>
                    )}

                    {isHalfDay && (
                      <div className="al-field">
                        <div className="al-label-row">
                          <span className="al-label">Half-Day Period</span>
                        </div>
                        <div className="al-segment" role="radiogroup" aria-label="Half-day period">
                          <button
                            type="button"
                            role="radio"
                            aria-checked={item.half_day_period === 'Morning'}
                            className={`al-segment-btn ${item.half_day_period === 'Morning' ? 'is-active' : ''}`}
                            onClick={() => handleItemChange(item.id, 'half_day_period', 'Morning')}
                          >
                            <i className="fas fa-sun" aria-hidden="true" />
                            <span>Morning</span>
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={item.half_day_period === 'Evening'}
                            className={`al-segment-btn ${item.half_day_period === 'Evening' ? 'is-active' : ''}`}
                            onClick={() => handleItemChange(item.id, 'half_day_period', 'Evening')}
                          >
                            <i className="fas fa-clock" aria-hidden="true" />
                            <span>Afternoon</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="al-field">
                      <div className="al-date-grid">
                        <div>
                          <div className="al-label-row">
                            <label className="al-label" htmlFor={`start-date-${item.id}`}>
                              Start Date
                            </label>
                            <div className="al-quick-dates">
                              <button
                                type="button"
                                className="al-quick-date-btn"
                                onClick={() => handleQuickDate(item.id, 0)}
                              >
                                Today
                              </button>
                              <button
                                type="button"
                                className="al-quick-date-btn"
                                onClick={() => handleQuickDate(item.id, 1)}
                              >
                                Tomorrow
                              </button>
                            </div>
                          </div>
                          <input
                            id={`start-date-${item.id}`}
                            type="date"
                            className="al-input"
                            value={item.start_date}
                            onChange={(e) => handleItemChange(item.id, 'start_date', e.target.value)}
                            required
                          />
                        </div>

                        <div>
                          <div className="al-label-row">
                            <label className="al-label" htmlFor={`end-date-${item.id}`}>
                              End Date {isHalfDay ? '(Auto)' : ''}
                            </label>
                          </div>
                          <input
                            id={`end-date-${item.id}`}
                            type="date"
                            className="al-input"
                            value={item.end_date}
                            min={item.start_date || undefined}
                            onChange={(e) => handleItemChange(item.id, 'end_date', e.target.value)}
                            readOnly={isHalfDay}
                            required
                          />
                        </div>
                      </div>
                    </div>

                    {item.start_date && item.end_date && (
                      <div className={`al-line-status ${lineHasError ? 'is-error' : 'is-ok'}`}>
                        <i
                          className={`fas ${lineHasError ? 'fa-triangle-exclamation' : 'fa-calendar-check'}`}
                          aria-hidden="true"
                        />
                        <span>
                          {error
                            ? error
                            : isHalfDay
                              ? `Half day (${item.half_day_period === 'Morning' ? 'Morning' : 'Afternoon'}) on ${item.start_date}`
                              : isOffDayOnly
                                ? `Selected dates fall on your weekly day off (${data.weeklyOff}).`
                                : skippedOffDays > 0
                                  ? `${days} working ${days === 1 ? 'day' : 'days'} (${skippedOffDays} ${data.weeklyOff} skipped automatically)`
                                  : `${days} working ${days === 1 ? 'day' : 'days'} counted`}
                        </span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {holidayQuotaWarnings.map((warning) => (
              <div key={warning.year} className="al-alert" role="alert">
                <i className="fas fa-triangle-exclamation" aria-hidden="true" />
                <div>
                  <strong>Holiday quota exceeded for {warning.year}</strong>
                  <span>
                    Used {warning.used} of {warning.limit} days; requested {warning.requested}; remaining{' '}
                    {warning.remaining}.
                    {warning.halfDayCount > 0
                      ? ` Your ${warning.halfDayCount} Half Day line(s) will also remain unsaved because the full application is submitted together.`
                      : ''}
                  </span>
                </div>
              </div>
            ))}

            {weekendLeaveWarnings.map((warning) => (
              <div key={`wl-${warning.year}`} className="al-alert" role="alert">
                <i className="fas fa-triangle-exclamation" aria-hidden="true" />
                <div>
                  <strong>Insufficient Weekend Leave balance for {warning.year}</strong>
                  <span>
                    Earned from Friday duty/roster: {warning.earned} day(s) (used {warning.used}, pending {warning.pending}, available {warning.available}). Requested {warning.requested} day(s).
                  </span>
                </div>
              </div>
            ))}

            {marriageLeaveWarnings.map((warning) => (
              <div key="marriage-leave-warning" className="al-alert" role="alert">
                <i className="fas fa-triangle-exclamation" aria-hidden="true" />
                <div>
                  <strong>Marriage Leave rule</strong>
                  <span>{warning}</span>
                </div>
              </div>
            ))}

            <button type="button" onClick={addItem} className="al-add-btn">
              <i className="fas fa-plus" aria-hidden="true" />
              <span>Add Another Leave Line</span>
            </button>

            <div className="al-reason-wrap">
              <div className="al-label-row">
                <label className="al-label" htmlFor="leave-reason-input">
                  Reason for Leave
                </label>
              </div>
              <textarea
                id="leave-reason-input"
                className="al-input al-textarea"
                rows="4"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly describe the reason for your leave..."
                required
              />
            </div>

            <div className="al-form-footer">
              <div className="al-summary-inline">
                <span className="al-summary-label">Total Requested</span>
                <strong className="al-summary-total">{totalSummaryText}</strong>
              </div>
              <button type="submit" className="al-submit-btn" disabled={submitting}>
                <i className={`fas ${submitting ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} aria-hidden="true" />
                <span>{submitting ? 'Submitting...' : 'Submit Leave Application'}</span>
              </button>
            </div>
          </form>
        </section>

        <aside className="al-sidebar" aria-label="Annual leave quota balance">
          {activeSection && (
            <section className="al-panel">
              <div className="al-panel-head">
                <h2 className="al-panel-title">Leave Balance</h2>
                <div className="al-year-tabs" role="tablist" aria-label="Quota year">
                  {summarySections.map((section) => (
                    <button
                      key={section.year}
                      type="button"
                      role="tab"
                      aria-selected={activeSection.year === section.year}
                      className={`al-year-tab ${activeSection.year === section.year ? 'is-active' : ''}`}
                      onClick={() => setSelectedYear(section.year)}
                    >
                      {section.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="al-quota-rows">
                {QUOTA_TYPES.map((type) => {
                  const wlBal = type.isWeekendLeave ? data.weekendLeave?.[activeSection.year] : null;
                  const marriageBal = type.isMarriageLeave ? data.marriageLeave : null;
                  const used = type.isWeekendLeave && wlBal
                    ? Number(wlBal.used || 0)
                    : type.isMarriageLeave
                      ? Number(marriageBal?.used || 0)
                      : Number(activeSection.quota[type.key] || 0);
                  const priorPending = type.isWeekendLeave && wlBal
                    ? Number(wlBal.pending || 0)
                    : type.isMarriageLeave
                      ? Number(marriageBal?.pending || 0)
                      : 0;
                  const entitled = activeSection.entitlements[type.key];
                  const limit =
                    type.isMarriageLeave
                      ? Number(marriageBal?.days || type.defaultLimit)
                      : entitled !== undefined && Number(entitled) > 0
                        ? Number(entitled)
                        : type.key === 'Holiday'
                          ? Number(data.holidayLimits?.[activeSection.year] ?? type.defaultLimit)
                          : type.defaultLimit;
                  const hasCap = type.isWeekendLeave || type.isMarriageLeave
                    ? true
                    : (Number.isFinite(limit) && limit > 0);
                  const effectiveLimit = wlBal ? Number(wlBal.earned || 0) : limit;
                  const pending = Number(requestedByYearAndType[activeSection.year]?.[type.key] || 0);
                  const remaining = type.isMarriageLeave
                    ? Math.max(Number(marriageBal?.remaining || 0) - pending, 0)
                    : hasCap
                      ? (wlBal ? Number(wlBal.available ?? Math.max(effectiveLimit - used - priorPending, 0)) : Math.max(effectiveLimit - used, 0))
                      : null;
                  const isExceeded = hasCap && (used + priorPending + pending > effectiveLimit);
                  const fillPercent = hasCap && effectiveLimit > 0 ? Math.min(100, Math.round(((used + priorPending + pending) / effectiveLimit) * 100)) : 0;

                  return (
                    <div key={type.key} className="al-quota-row">
                      <div className="al-quota-top">
                        <span className="al-quota-name">
                          <span className="al-quota-dot" style={{ backgroundColor: type.color }} aria-hidden="true" />
                          {type.label}
                        </span>
                        {hasCap ? (
                          <strong className={`al-quota-remain ${isExceeded ? 'is-over' : ''}`}>
                            {remaining} left
                          </strong>
                        ) : (
                          <span className="al-quota-remain is-muted">
                            {used} used
                          </span>
                        )}
                      </div>

                      <div className="al-quota-sub">
                        <span>
                          {type.isWeekendLeave
                            ? `Earned ${effectiveLimit} • Used ${used}${wlBal?.pending ? ` • Pending ${wlBal.pending}` : ''}`
                            : type.isMarriageLeave
                              ? `Lifetime limit ${effectiveLimit} • Used ${used}${priorPending ? ` • Pending ${priorPending}` : ''}`
                              : hasCap ? `Used ${used} of ${effectiveLimit}` : 'No annual limit'}
                        </span>
                        {pending > 0 && (
                          <span className={`al-quota-pending ${isExceeded ? 'is-over' : ''}`}>
                            +{pending} in form
                          </span>
                        )}
                      </div>

                      {hasCap && (
                        <div className="al-progress" aria-hidden="true">
                          <div
                            className="al-progress-fill"
                            style={{
                              width: `${fillPercent}%`,
                              backgroundColor: isExceeded ? 'var(--danger)' : type.color,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="al-policy-note">
                <i className="fas fa-circle-info" aria-hidden="true" />
                <span>
                  Your weekly off ({data.weeklyOff}) is automatically excluded from working-day totals. All leave lines are submitted together.
                </span>
              </p>
            </section>
          )}
        </aside>
      </div>

      <div className="al-mobile-bar" role="region" aria-label="Submit leave application">
        <div className="al-mobile-summary">
          <span className="al-summary-label">Total</span>
          <strong className="al-summary-total">{totalSummaryText}</strong>
        </div>
        <button
          type="submit"
          form="apply-leave-form"
          className="al-submit-btn"
          disabled={submitting}
        >
          <i className={`fas ${submitting ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} aria-hidden="true" />
          <span>{submitting ? 'Submitting...' : 'Submit Leave'}</span>
        </button>
      </div>
    </div>
  );
};

export default ApplyLeave;
