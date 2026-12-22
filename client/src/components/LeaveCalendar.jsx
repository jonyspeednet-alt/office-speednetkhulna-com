import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import moment from 'moment';
import Swal from 'sweetalert2';
import { getLeaveCalendarBundle } from '../services/calendarService';
import { updateLeaveStatus } from '../services/leaveService';
import TimeLeaveNav from './TimeLeaveNav';
import '../styles/LeaveCalendar.css';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toIsoDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const addDaysIso = (isoDate, delta) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

const formatDisplayDate = (isoDate) => {
  if (!isoDate) return '-';
  const parsed = moment(isoDate, 'YYYY-MM-DD', true);
  return parsed.isValid() ? parsed.format('DD MMM, YYYY') : moment(isoDate).format('DD MMM, YYYY');
};

const formatShortRange = (startIso, endIso) => {
  if (!startIso) return '-';
  const start = moment(startIso, 'YYYY-MM-DD', true);
  const end = moment(endIso || startIso, 'YYYY-MM-DD', true);
  if (!start.isValid()) return startIso;
  if (!end.isValid() || startIso === endIso) {
    return start.format('DD MMM, YYYY');
  }
  if (start.year() === end.year() && start.month() === end.month()) {
    return `${start.format('DD')} – ${end.format('DD MMM, YYYY')}`;
  }
  if (start.year() === end.year()) {
    return `${start.format('DD MMM')} – ${end.format('DD MMM, YYYY')}`;
  }
  return `${start.format('DD MMM, YYYY')} – ${end.format('DD MMM, YYYY')}`;
};

const formatDaysText = (days) => {
  const num = Number(days || 0);
  if (num === 0.5) return '0.5 day';
  return num === 1 ? '1 day' : `${num} days`;
};

const getLeaveTypeCategory = (event) => {
  const props = event.extendedProps || {};
  const idNum = Number(props.leave_type_id);
  const nameLower = String(props.leave_type_name || '').toLowerCase();
  if (idNum === 1 || nameLower.includes('holiday') || nameLower.includes('general')) return 'Holiday';
  if (idNum === 2 || nameLower.includes('festival')) return 'Festival';
  if (idNum === 3 || nameLower.includes('half')) return 'Half Day';
  if (nameLower.includes('weekend')) return 'Weekend Leave';
  if (idNum === 4 || nameLower.includes('unpaid')) return 'Unpaid';
  return 'Other';
};

const escapeCsv = (value) => {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const LEGEND_ITEMS = [
  { key: 'Holiday', label: 'General Leave', color: '#2563eb' },
  { key: 'Festival', label: 'Festival Leave', color: '#059669' },
  { key: 'Weekend Leave', label: 'Weekend Leave', color: '#0f766e' },
  { key: 'Half Day', label: 'Half Day', color: '#d97706' },
  { key: 'Unpaid', label: 'Unpaid Leave', color: '#dc2626' },
  { key: 'Pending', label: 'Pending Review', color: '#64748b' },
];

const LeaveCalendar = () => {
  const queryClient = useQueryClient();
  const calendarRef = useRef(null);
  const todayIso = useMemo(() => toIsoDate(new Date()), []);

  const [activeMonth, setActiveMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [viewMode, setViewMode] = useState('calendar'); // 'calendar' | 'agenda'
  const [statusFilter, setStatusFilter] = useState('Approved'); // 'Approved' | 'Pending' | 'All'
  const [typeFilter, setTypeFilter] = useState('All');
  const [deptFilter, setDeptFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeEvent, setActiveEvent] = useState(null);

  const monthBounds = useMemo(() => {
    const year = activeMonth.getFullYear();
    const month = activeMonth.getMonth();
    const monthStart = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 0);

    const fetchStart = new Date(year, month, 1 - 7);
    const fetchEnd = new Date(year, month + 1, 10);

    return {
      monthStartIso: toIsoDate(monthStart),
      monthEndIso: toIsoDate(monthEnd),
      fetchStartIso: toIsoDate(fetchStart),
      fetchEndIso: toIsoDate(fetchEnd),
      monthLabel: moment(monthStart).format('MMMM YYYY'),
      fileSlug: moment(monthStart).format('YYYY-MM'),
    };
  }, [activeMonth]);

  const {
    data: bundle,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['leaveCalendarEvents', monthBounds.fetchStartIso, monthBounds.fetchEndIso, statusFilter],
    queryFn: () => getLeaveCalendarBundle(monthBounds.fetchStartIso, monthBounds.fetchEndIso, statusFilter),
    placeholderData: (prev) => prev,
    staleTime: 60 * 1000,
  });

  const rawEvents = useMemo(() => bundle?.events || [], [bundle?.events]);
  const viewerWeeklyOff = String(bundle?.meta?.weeklyOff || '').trim();

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => updateLeaveStatus(id, status),
    onSuccess: async (_res, variables) => {
      setActiveEvent(null);
      await queryClient.invalidateQueries({ queryKey: ['leaveCalendarEvents'] });
      await queryClient.invalidateQueries({ queryKey: ['leaveRequests'] });
      Swal.fire({
        icon: 'success',
        title: variables.status === 'Approved' ? 'Approved' : 'Rejected',
        text: `Leave request has been marked as ${variables.status}.`,
        timer: 1500,
        showConfirmButton: false,
      });
    },
    onError: (err) => {
      Swal.fire({
        icon: 'error',
        title: 'Action Failed',
        text: err?.response?.data?.message || err?.message || 'Could not update leave status.',
      });
    },
  });

  const handleInlineDecision = async (nextStatus) => {
    if (!activeEvent?.extendedProps?.leave_id || statusMutation.isPending) return;
    const props = activeEvent.extendedProps;
    const isApprove = nextStatus === 'Approved';
    const actionLabel = isApprove ? (props.approve_label || 'Approve') : 'Reject';

    const confirm = await Swal.fire({
      title: `${actionLabel} leave?`,
      text: `${props.employee_name} (${formatShortRange(props.start_date, props.original_end_date)})`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: actionLabel,
      cancelButtonText: 'Cancel',
      confirmButtonColor: isApprove ? '#059669' : '#dc2626',
    });

    if (confirm.isConfirmed) {
      statusMutation.mutate({ id: props.leave_id, status: nextStatus });
    }
  };

  useEffect(() => {
    if (viewMode === 'calendar' && calendarRef.current) {
      const api = calendarRef.current.getApi();
      const current = api.getDate();
      if (
        current.getFullYear() !== activeMonth.getFullYear() ||
        current.getMonth() !== activeMonth.getMonth()
      ) {
        api.gotoDate(activeMonth);
      }
    }
  }, [activeMonth, viewMode]);

  useEffect(() => {
    if (!activeEvent) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !statusMutation.isPending) setActiveEvent(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeEvent, statusMutation.isPending]);

  const availableDepartments = useMemo(() => {
    const depts = new Set();
    rawEvents.forEach((ev) => {
      const dept = String(ev.extendedProps?.department || '').trim();
      if (dept) depts.add(dept);
    });
    return Array.from(depts).sort((a, b) => a.localeCompare(b));
  }, [rawEvents]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawEvents.filter((ev) => {
      const props = ev.extendedProps || {};
      if (typeFilter !== 'All' && getLeaveTypeCategory(ev) !== typeFilter) {
        return false;
      }
      if (deptFilter !== 'All' && String(props.department || '').trim() !== deptFilter) {
        return false;
      }
      if (q) {
        const haystack = `${props.employee_name || ''} ${props.employee_id || ''} ${props.department || ''} ${props.leave_type_name || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [deptFilter, rawEvents, searchQuery, typeFilter]);

  // Detect days where 2+ unique people from the same department are on leave
  const conflictsByDate = useMemo(() => {
    const dayDeptPeople = {};
    const clampStart = monthBounds.fetchStartIso;
    const clampEnd = monthBounds.fetchEndIso;

    filteredEvents.forEach((ev) => {
      const props = ev.extendedProps || {};
      const dept = String(props.department || '').trim();
      if (!dept) return;
      const personKey = String(props.user_id || props.employee_name || ev.id);
      const startIso = props.start_date || ev.start;
      const endIso = props.original_end_date || startIso;
      if (!startIso || !endIso) return;

      let cursor = startIso < clampStart ? clampStart : startIso;
      const limit = endIso > clampEnd ? clampEnd : endIso;
      let guard = 0;

      while (cursor <= limit && guard < 62) {
        if (!dayDeptPeople[cursor]) dayDeptPeople[cursor] = {};
        if (!dayDeptPeople[cursor][dept]) dayDeptPeople[cursor][dept] = new Set();
        dayDeptPeople[cursor][dept].add(personKey);
        cursor = addDaysIso(cursor, 1);
        guard += 1;
      }
    });

    const conflicts = {};
    Object.entries(dayDeptPeople).forEach(([dateIso, deptMap]) => {
      const flagged = Object.entries(deptMap)
        .filter(([, peopleSet]) => peopleSet.size >= 2)
        .map(([department, peopleSet]) => ({ department, count: peopleSet.size }));
      if (flagged.length > 0) {
        conflicts[dateIso] = flagged;
      }
    });
    return conflicts;
  }, [filteredEvents, monthBounds.fetchEndIso, monthBounds.fetchStartIso]);

  const monthEvents = useMemo(() => {
    return filteredEvents.filter((ev) => {
      const props = ev.extendedProps || {};
      const startIso = props.start_date || ev.start;
      const endIso = props.original_end_date || startIso;
      return startIso <= monthBounds.monthEndIso && endIso >= monthBounds.monthStartIso;
    });
  }, [filteredEvents, monthBounds.monthEndIso, monthBounds.monthStartIso]);

  const selectedDayEvents = useMemo(() => {
    if (!selectedDate) return [];
    return filteredEvents.filter((ev) => {
      const props = ev.extendedProps || {};
      const startIso = props.start_date || ev.start;
      const endIso = props.original_end_date || startIso;
      return startIso <= selectedDate && selectedDate <= endIso;
    });
  }, [filteredEvents, selectedDate]);

  const selectedDayConflicts = conflictsByDate[selectedDate] || [];

  // Same-department overlapping colleagues for the currently open detail modal
  const activeEventOverlaps = useMemo(() => {
    if (!activeEvent?.extendedProps) return [];
    const target = activeEvent.extendedProps;
    const dept = String(target.department || '').trim();
    if (!dept) return [];
    const targetStart = target.start_date || activeEvent.start;
    const targetEnd = target.original_end_date || targetStart;
    if (!targetStart || !targetEnd) return [];

    const seen = new Set();
    const others = [];
    rawEvents.forEach((ev) => {
      const props = ev.extendedProps || {};
      if (String(props.user_id) === String(target.user_id)) return;
      if (String(props.department || '').trim() !== dept) return;
      const s = props.start_date || ev.start;
      const e = props.original_end_date || s;
      if (s <= targetEnd && e >= targetStart) {
        const key = String(props.user_id || props.employee_name);
        if (!seen.has(key)) {
          seen.add(key);
          others.push({
            name: props.employee_name,
            range: formatShortRange(s, e),
            status: props.status,
          });
        }
      }
    });
    return others;
  }, [activeEvent, rawEvents]);

  const kpis = useMemo(() => {
    const uniqueUsers = new Set();
    const selectedDayPeople = new Set();
    let totalDays = 0;

    monthEvents.forEach((ev) => {
      const props = ev.extendedProps || {};
      if (props.user_id) uniqueUsers.add(props.user_id);
      else if (props.employee_name) uniqueUsers.add(props.employee_name);
      totalDays += Number(props.actual_days || 0);
    });

    selectedDayEvents.forEach((ev) => {
      const props = ev.extendedProps || {};
      if (props.user_id) selectedDayPeople.add(props.user_id);
      else if (props.employee_name) selectedDayPeople.add(props.employee_name);
    });

    return {
      totalEntries: monthEvents.length,
      selectedDayCount: selectedDayPeople.size,
      uniquePeople: uniqueUsers.size,
      totalDays: Math.round(totalDays * 10) / 10,
    };
  }, [monthEvents, selectedDayEvents]);

  const handleShiftMonth = (delta) => {
    setActiveMonth((prev) => {
      const next = new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
      const now = new Date();
      if (next.getFullYear() === now.getFullYear() && next.getMonth() === now.getMonth()) {
        setSelectedDate(toIsoDate(now));
      } else {
        setSelectedDate(toIsoDate(next));
      }
      return next;
    });
  };

  const handleGoToday = () => {
    const now = new Date();
    setActiveMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(toIsoDate(now));
  };

  const handleExportCsv = () => {
    if (monthEvents.length === 0) {
      Swal.fire({ icon: 'info', title: 'Nothing to export', text: `No leaves found for ${monthBounds.monthLabel}.` });
      return;
    }

    const headers = [
      'Employee Name',
      'Employee ID',
      'Department',
      'Leave Type',
      'Half-Day Period',
      'Start Date',
      'End Date',
      'Working Days',
      'Status',
      'Reason',
    ];

    const rows = monthEvents.map((ev) => {
      const p = ev.extendedProps || {};
      return [
        p.employee_name || '',
        p.employee_id || '',
        p.department || '',
        p.leave_type_name || '',
        p.half_day_period === 'Evening' ? 'Afternoon' : p.half_day_period || '',
        p.start_date || ev.start || '',
        p.original_end_date || '',
        p.actual_days ?? '',
        p.status || '',
        p.reason || '',
      ]
        .map(escapeCsv)
        .join(',');
    });

    const csvContent = `\uFEFF${[headers.map(escapeCsv).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `leave-calendar-${monthBounds.fileSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCalendarEventClick = (info) => {
    const ev = info.event;
    setActiveEvent({
      id: ev.id,
      title: ev.title,
      backgroundColor: ev.backgroundColor,
      extendedProps: ev.extendedProps || {},
    });
  };

  const handleDateClick = (info) => {
    if (info?.dateStr) {
      setSelectedDate(info.dateStr);
    }
  };

  const calendarEventClassNames = (arg) => {
    const st = String(arg.event.extendedProps?.status || '').toLowerCase();
    if (st === 'pending' || st === 'primary approved') return ['lc-event-pending'];
    return [];
  };

  const dayCellClassNames = (arg) => {
    const classes = [];
    const cellIso = toIsoDate(arg.date);
    if (cellIso === selectedDate) classes.push('lc-day-selected');
    if (viewerWeeklyOff && WEEKDAY_NAMES[arg.date.getDay()].toLowerCase() === viewerWeeklyOff.toLowerCase()) {
      classes.push('lc-day-weekly-off');
    }
    if (conflictsByDate[cellIso]) {
      classes.push('lc-day-conflict');
    }
    return classes;
  };

  const errorMessage = error?.response?.data?.message || error?.message || '';
  const selectedDateLabel =
    selectedDate === todayIso ? `Today · ${formatDisplayDate(selectedDate)}` : formatDisplayDate(selectedDate);

  return (
    <div className="lc-shell">
      <TimeLeaveNav active="calendar" />

      <header className="lc-header">
        <div className="lc-header-copy">
          <h1 className="lc-title">Leave Calendar</h1>
          <p className="lc-subtitle">
            <span>{monthBounds.monthLabel}</span>
            <span className="lc-sep" aria-hidden="true">·</span>
            <span>Team &amp; personal leave schedule</span>
            {viewerWeeklyOff && (
              <>
                <span className="lc-sep" aria-hidden="true">·</span>
                <span>Your weekly off: {viewerWeeklyOff}</span>
              </>
            )}
          </p>
        </div>

        <div className="lc-header-actions">
          <Link to="/apply-leave" className="lc-link-btn is-primary">
            <i className="fas fa-plus" aria-hidden="true" />
            <span>Apply Leave</span>
          </Link>
        </div>
      </header>

      <section className="lc-kpi-strip" aria-label="Monthly leave statistics">
        <div className="lc-kpi-cell">
          <span className="lc-kpi-label">{selectedDate === todayIso ? 'Off Today' : 'Off Selected Day'}</span>
          <strong className={`lc-kpi-value ${kpis.selectedDayCount > 0 ? 'is-accent' : ''}`}>
            {kpis.selectedDayCount}
          </strong>
        </div>
        <div className="lc-kpi-cell">
          <span className="lc-kpi-label">Leaves in Month</span>
          <strong className="lc-kpi-value">{kpis.totalEntries}</strong>
        </div>
        <div className="lc-kpi-cell">
          <span className="lc-kpi-label">People on Leave</span>
          <strong className="lc-kpi-value">{kpis.uniquePeople}</strong>
        </div>
        <div className="lc-kpi-cell">
          <span className="lc-kpi-label">Working Days</span>
          <strong className="lc-kpi-value">{kpis.totalDays}</strong>
        </div>
      </section>

      <section className="lc-controls" aria-label="Calendar filters and view switcher">
        <div className="lc-controls-left">
          <div className="lc-search-box">
            <i className="fas fa-search" aria-hidden="true" />
            <input
              type="text"
              className="lc-input"
              placeholder="Search employee, ID, dept..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="lc-select"
            aria-label="Filter by leave status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="Approved">Approved Only</option>
            <option value="All">Approved &amp; Pending</option>
            <option value="Pending">Pending Only</option>
          </select>

          <select
            className="lc-select"
            aria-label="Filter by leave type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="All">All Types</option>
            <option value="Holiday">General Leave</option>
            <option value="Festival">Festival Leave</option>
            <option value="Weekend Leave">Weekend Leave</option>
            <option value="Half Day">Half Day</option>
            <option value="Unpaid">Unpaid Leave</option>
          </select>

          {availableDepartments.length > 1 && (
            <select
              className="lc-select"
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            >
              <option value="All">All Departments</option>
              {availableDepartments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="lc-segment" role="tablist" aria-label="Calendar display mode">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'calendar'}
            className={`lc-segment-btn ${viewMode === 'calendar' ? 'is-active' : ''}`}
            onClick={() => setViewMode('calendar')}
          >
            <i className="fas fa-calendar-days" aria-hidden="true" />
            <span>Calendar</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'agenda'}
            className={`lc-segment-btn ${viewMode === 'agenda' ? 'is-active' : ''}`}
            onClick={() => setViewMode('agenda')}
          >
            <i className="fas fa-bars" aria-hidden="true" />
            <span>Agenda</span>
          </button>
        </div>
      </section>

      <div className="lc-legend" aria-label="Leave type legend">
        {LEGEND_ITEMS.map((item) => (
          <span key={item.key} className="lc-legend-item">
            <span className="lc-legend-dot" style={{ backgroundColor: item.color }} aria-hidden="true" />
            <span>{item.label}</span>
          </span>
        ))}
        <span className="lc-legend-item">
          <span className="lc-legend-dot" style={{ backgroundColor: 'var(--warn)' }} aria-hidden="true" />
          <span>Dept Overlap (2+)</span>
        </span>
      </div>

      {errorMessage && (
        <div className="lc-alert" role="alert">
          <span className="lc-alert-body">
            <i className="fas fa-circle-exclamation" aria-hidden="true" />
            <span>{errorMessage}</span>
          </span>
          <button type="button" className="lc-retry-btn" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      )}

      <div className={`lc-workspace ${viewMode === 'agenda' ? 'is-agenda' : ''}`}>
        <section className="lc-panel" aria-label={viewMode === 'calendar' ? 'Monthly calendar grid' : 'Monthly agenda'}>
          <div className="lc-cal-nav">
            <div className="lc-cal-title-group">
              <h2 className="lc-cal-month">{monthBounds.monthLabel}</h2>
              {(isLoading || isFetching) && (
                <span className="lc-loading-indicator">
                  <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                  <span>Syncing</span>
                </span>
              )}
            </div>

            <div className="lc-cal-nav-btns">
              <button
                type="button"
                className="lc-nav-btn"
                onClick={handleExportCsv}
                title="Export visible month as CSV"
              >
                <i className="fas fa-download" aria-hidden="true" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                className="lc-nav-btn"
                onClick={() => handleShiftMonth(-1)}
                aria-label="Previous month"
              >
                <i className="fas fa-chevron-left" aria-hidden="true" />
              </button>
              <button type="button" className="lc-nav-btn" onClick={handleGoToday}>
                Today
              </button>
              <button
                type="button"
                className="lc-nav-btn"
                onClick={() => handleShiftMonth(1)}
                aria-label="Next month"
              >
                <i className="fas fa-chevron-right" aria-hidden="true" />
              </button>
            </div>
          </div>

          {viewMode === 'calendar' ? (
            <div className="lc-fc-wrap">
              <FullCalendar
                ref={calendarRef}
                plugins={[dayGridPlugin, interactionPlugin]}
                initialView="dayGridMonth"
                initialDate={activeMonth}
                headerToolbar={false}
                events={filteredEvents}
                eventClick={handleCalendarEventClick}
                dateClick={handleDateClick}
                eventClassNames={calendarEventClassNames}
                dayCellClassNames={dayCellClassNames}
                dayMaxEvents={3}
                fixedWeekCount={false}
                height="auto"
              />
            </div>
          ) : (
            <div>
              {monthEvents.length === 0 ? (
                <div className="lc-empty-side" style={{ padding: '2.5rem 1rem' }}>
                  <i className="fas fa-calendar-check" aria-hidden="true" />
                  <div>No matching leaves found for {monthBounds.monthLabel}.</div>
                </div>
              ) : (
                <div className="lc-agenda-list">
                  {monthEvents.map((ev) => {
                    const props = ev.extendedProps || {};
                    const isPending =
                      String(props.status || '').toLowerCase() === 'pending' ||
                      String(props.status || '').toLowerCase() === 'primary approved';

                    return (
                      <button
                        key={ev.id}
                        type="button"
                        className="lc-agenda-row"
                        onClick={() => setActiveEvent(ev)}
                      >
                        <span className="lc-agenda-date">
                          {formatShortRange(props.start_date || ev.start, props.original_end_date)}
                        </span>
                        <div className="lc-agenda-person">
                          <strong>{props.employee_name}</strong>
                          <span>
                            {props.employee_id || '-'}
                            {props.department ? ` · ${props.department}` : ''}
                          </span>
                        </div>
                        <span className="lc-agenda-type">
                          <span
                            className="lc-legend-dot"
                            style={{ backgroundColor: ev.backgroundColor }}
                            aria-hidden="true"
                          />
                          <span>
                            {props.leave_type_name}
                            {Number(props.leave_type_id) === 3 && props.half_day_period
                              ? ` (${props.half_day_period === 'Evening' ? 'Afternoon' : props.half_day_period})`
                              : ''}
                          </span>
                        </span>
                        <span className="lc-event-days">{formatDaysText(props.actual_days)}</span>
                        <span className={`lc-status-tag ${isPending ? 'is-pending' : 'is-approved'}`}>
                          {props.status}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {viewMode === 'calendar' && (
          <aside className="lc-side" aria-label="Selected day leave details">
            <section className="lc-panel">
              <div className="lc-side-head">
                <h2 className="lc-side-title">{selectedDateLabel}</h2>
                <span className="lc-side-count">
                  {selectedDayEvents.length} {selectedDayEvents.length === 1 ? 'leave' : 'leaves'}
                </span>
              </div>

              {selectedDayConflicts.length > 0 && (
                <div className="lc-conflict-banner" role="status">
                  <i className="fas fa-triangle-exclamation" aria-hidden="true" />
                  <div>
                    <strong>Department Overlap</strong>
                    <span>
                      {selectedDayConflicts
                        .map((c) => `${c.department} (${c.count} off)`)
                        .join(' · ')}
                    </span>
                  </div>
                </div>
              )}

              {selectedDayEvents.length === 0 ? (
                <div className="lc-empty-side">
                  <i className="fas fa-calendar-check" aria-hidden="true" />
                  <div>No leaves scheduled on this day.</div>
                </div>
              ) : (
                <div className="lc-side-list">
                  {selectedDayEvents.map((ev) => {
                    const props = ev.extendedProps || {};
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        className="lc-event-card"
                        onClick={() => setActiveEvent(ev)}
                      >
                        <div className="lc-event-card-top">
                          <span className="lc-event-person">
                            <span
                              className="lc-legend-dot"
                              style={{ backgroundColor: ev.backgroundColor }}
                              aria-hidden="true"
                            />
                            <span>{props.employee_name}</span>
                          </span>
                          <span className="lc-event-days">{formatDaysText(props.actual_days)}</span>
                        </div>
                        <div className="lc-event-meta">
                          <span>
                            {props.leave_type_name}
                            {Number(props.leave_type_id) === 3 && props.half_day_period
                              ? ` · ${props.half_day_period === 'Evening' ? 'Afternoon' : props.half_day_period}`
                              : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShortRange(props.start_date || ev.start, props.original_end_date)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <Link to={`/apply-leave?date=${selectedDate}`} className="lc-apply-day-btn">
                <i className="fas fa-plus" aria-hidden="true" />
                <span>Apply Leave for {formatDisplayDate(selectedDate)}</span>
              </Link>
            </section>

            <section className="lc-panel">
              <div className="lc-side-head">
                <h2 className="lc-side-title">Month Overview</h2>
                <span className="lc-side-count">{monthEvents.length} total</span>
              </div>

              {monthEvents.length === 0 ? (
                <div className="lc-empty-side">
                  <div>No leaves in {monthBounds.monthLabel}.</div>
                </div>
              ) : (
                <div className="lc-side-list">
                  {monthEvents.slice(0, 6).map((ev) => {
                    const props = ev.extendedProps || {};
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        className="lc-event-card"
                        onClick={() => setActiveEvent(ev)}
                      >
                        <div className="lc-event-card-top">
                          <span className="lc-event-person">
                            <span
                              className="lc-legend-dot"
                              style={{ backgroundColor: ev.backgroundColor }}
                              aria-hidden="true"
                            />
                            <span>{props.employee_name}</span>
                          </span>
                          <span className="lc-event-days">{formatDaysText(props.actual_days)}</span>
                        </div>
                        <div className="lc-event-meta">
                          <span>{formatShortRange(props.start_date || ev.start, props.original_end_date)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{props.leave_type_name}</span>
                        </div>
                      </button>
                    );
                  })}
                  {monthEvents.length > 6 && (
                    <button
                      type="button"
                      className="lc-nav-btn"
                      style={{ width: '100%', marginTop: '0.25rem' }}
                      onClick={() => setViewMode('agenda')}
                    >
                      View all {monthEvents.length} leaves in Agenda
                    </button>
                  )}
                </div>
              )}
            </section>
          </aside>
        )}
      </div>

      {activeEvent && (
        <div
          className="lc-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !statusMutation.isPending) setActiveEvent(null);
          }}
        >
          <div className="lc-modal" role="dialog" aria-modal="true" aria-label="Leave details">
            <div className="lc-modal-head">
              <div>
                <h3 className="lc-modal-title">{activeEvent.extendedProps?.employee_name || activeEvent.title}</h3>
                <p className="lc-modal-sub">
                  {[activeEvent.extendedProps?.employee_id, activeEvent.extendedProps?.department]
                    .filter(Boolean)
                    .join(' · ') || 'Leave record'}
                </p>
              </div>
              <button
                type="button"
                className="lc-modal-close"
                aria-label="Close dialog"
                disabled={statusMutation.isPending}
                onClick={() => setActiveEvent(null)}
              >
                ×
              </button>
            </div>

            {activeEventOverlaps.length > 0 && (
              <div className="lc-conflict-banner" role="status">
                <i className="fas fa-triangle-exclamation" aria-hidden="true" />
                <div>
                  <strong>
                    {activeEventOverlaps.length} other {activeEvent.extendedProps?.department} team member
                    {activeEventOverlaps.length === 1 ? '' : 's'} off on overlapping dates
                  </strong>
                  <span>
                    {activeEventOverlaps.map((o) => `${o.name} (${o.range})`).join(', ')}
                  </span>
                </div>
              </div>
            )}

            <div className="lc-detail-grid">
              <div className="lc-detail-item">
                <span className="lc-detail-label">Leave Type</span>
                <span className="lc-detail-val">
                  {activeEvent.extendedProps?.leave_type_name || '-'}
                  {Number(activeEvent.extendedProps?.leave_type_id) === 3 && activeEvent.extendedProps?.half_day_period
                    ? ` (${
                        activeEvent.extendedProps.half_day_period === 'Evening'
                          ? 'Afternoon'
                          : activeEvent.extendedProps.half_day_period
                      })`
                    : ''}
                </span>
              </div>

              <div className="lc-detail-item">
                <span className="lc-detail-label">Status</span>
                <span className="lc-detail-val">
                  <span
                    className={`lc-status-tag ${
                      String(activeEvent.extendedProps?.status || '').toLowerCase() === 'approved'
                        ? 'is-approved'
                        : 'is-pending'
                    }`}
                  >
                    {activeEvent.extendedProps?.status || 'Approved'}
                  </span>
                </span>
              </div>

              <div className="lc-detail-item">
                <span className="lc-detail-label">Start Date</span>
                <span className="lc-detail-val">
                  {formatDisplayDate(activeEvent.extendedProps?.start_date || activeEvent.start)}
                </span>
              </div>

              <div className="lc-detail-item">
                <span className="lc-detail-label">End Date</span>
                <span className="lc-detail-val">
                  {formatDisplayDate(activeEvent.extendedProps?.original_end_date)}
                </span>
              </div>

              <div className="lc-detail-item">
                <span className="lc-detail-label">Working Days</span>
                <span className="lc-detail-val">{formatDaysText(activeEvent.extendedProps?.actual_days)}</span>
              </div>

              {activeEvent.extendedProps?.weekly_off && (
                <div className="lc-detail-item">
                  <span className="lc-detail-label">Weekly Off</span>
                  <span className="lc-detail-val">{activeEvent.extendedProps.weekly_off}</span>
                </div>
              )}

              <div className="lc-detail-item is-full">
                <span className="lc-detail-label">Reason</span>
                <div className="lc-reason-box">
                  {activeEvent.extendedProps?.reason || 'No reason provided.'}
                </div>
              </div>
            </div>

            <div className="lc-modal-footer">
              {activeEvent.extendedProps?.can_act && (
                <div className="lc-modal-act-group">
                  <button
                    type="button"
                    className="lc-act-btn is-approve"
                    disabled={statusMutation.isPending}
                    onClick={() => handleInlineDecision('Approved')}
                  >
                    <i className="fas fa-check" aria-hidden="true" />
                    <span>{activeEvent.extendedProps.approve_label || 'Approve'}</span>
                  </button>
                  <button
                    type="button"
                    className="lc-act-btn is-reject"
                    disabled={statusMutation.isPending}
                    onClick={() => handleInlineDecision('Rejected')}
                  >
                    <i className="fas fa-xmark" aria-hidden="true" />
                    <span>Reject</span>
                  </button>
                </div>
              )}

              {activeEvent.extendedProps?.user_id && (
                <Link
                  to={`/profile/${activeEvent.extendedProps.user_id}`}
                  state={{ from: '/leave-calendar' }}
                  className="lc-link-btn"
                  onClick={() => setActiveEvent(null)}
                >
                  <i className="fas fa-user" aria-hidden="true" />
                  <span>Profile</span>
                </Link>
              )}
              <button
                type="button"
                className="lc-nav-btn"
                disabled={statusMutation.isPending}
                onClick={() => setActiveEvent(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LeaveCalendar;
