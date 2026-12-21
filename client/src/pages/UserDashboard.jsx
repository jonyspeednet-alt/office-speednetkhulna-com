import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { getUserDashboardData } from '../services/userDashboardService';
import { getSupportDashboard, getMyTicketSummary } from '../services/supportService';
import { getLatestMonthlyAward } from '../services/employeeOfTheMonthService';
import { getMyAttendance } from '../services/attendanceService';
import { getMyLeaves } from '../services/myLeavesService';
import { getWorkEntries } from '../services/officeWorkService';
import { getBandwidthRequests } from '../services/resellerService';
import { getVisits } from '../services/routeVisitService';
import { listPurchaseOrders } from '../services/procurementService';
import NoticeTicker from '../components/NoticeTicker';
import ImageWithFallback from '../components/ImageWithFallback';
import {
  ActionCenterStrip,
  OfficeWorkWidget,
  EngineerBwWidget,
  SalesVisitsWidget,
  ProcurementWidget,
} from '../components/UserDashboardRoleWidgets';
import '../styles/UserDashboard.css';

const readCachedUser = () => {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}');
  } catch {
    return {};
  }
};

const hasPerm = (user, ...keys) => {
  if (!user) return false;
  if (user.is_super_admin || user.all_access) return true;
  const p = user.permissions || {};
  if (p.all_access || p['system.all_access']) return true;
  return keys.some((k) => p[k] || user[k]);
};

const getDhakaDateParts = () => {
  const now = new Date();
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return {
    todayYmd: ymd,
    currentMonth: ymd.slice(0, 7),
    monthStart: `${ymd.slice(0, 7)}-01`,
  };
};

const formatShiftTime = (timeStr) => {
  if (!timeStr) return '--:--';
  const [h, m] = String(timeStr).split(':');
  const hour = parseInt(h, 10);
  if (Number.isNaN(hour) || !m) return timeStr;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${m} ${suffix}`;
};

const formatPunchTime = (isoValue) => {
  if (!isoValue) return '--';
  const d = new Date(isoValue);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
};

const formatWorkDuration = (minutes) => {
  const total = Number(minutes || 0);
  if (total <= 0) return '--';
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}h ${m}m`;
};

const formatResponseTime = (seconds) => {
  const total = Number(seconds || 0);
  if (!total) return '-';
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};

const countLeaveDays = (leave) => {
  if (parseInt(leave.leave_type_id, 10) === 3 || leave.leave_name === 'Half Day') {
    return 0.5;
  }
  const start = moment(leave.start_date);
  const end = moment(leave.end_date);
  if (!start.isValid() || !end.isValid()) return 1;
  return Math.max(1, end.diff(start, 'days') + 1);
};

const getStatusToneClass = (status) => {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'present' || s === 'approved' || s === 'resolved' || s === 'closed' || s === 'weekend duty') {
    return 'ud-tone-success';
  }
  if (s === 'late' || s === 'pending' || s === 'primary approved' || s === 'in_progress' || s === 'waiting' || s === 'half-day') {
    return 'ud-tone-warn';
  }
  if (s === 'absent' || s === 'rejected' || s === 'overdue') {
    return 'ud-tone-danger';
  }
  if (s === 'leave' || s === 'open' || s === 'assigned') {
    return 'ud-tone-brand';
  }
  return 'ud-tone-muted';
};

const QUOTA_CONFIG = [
  { key: 'Holiday', label: 'Annual / Holiday', icon: 'fa-sun', tone: 'blue', barColor: '#2563eb', defaultLimit: 12 },
  { key: 'Festival', label: 'Festival Leave', icon: 'fa-calendar-check', tone: 'teal', barColor: '#0d9488', defaultLimit: 8 },
  { key: 'Half Day', label: 'Half Day', icon: 'fa-clock', tone: 'amber', barColor: '#d97706', defaultLimit: 0 },
  { key: 'Unpaid', label: 'Unpaid Leave', icon: 'fa-calendar-minus', tone: 'rose', barColor: '#dc2626', defaultLimit: 0 },
];

const UserDashboard = () => {
  const [user, setUser] = useState(readCachedUser);
  const [supportTab, setSupportTab] = useState('my');
  const [leaveFilter, setLeaveFilter] = useState('all');
  const [leaveSearch, setLeaveSearch] = useState('');

  useEffect(() => {
    const sync = () => setUser(readCachedUser());
    window.addEventListener('auth-change', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('auth-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const { todayYmd, currentMonth, monthStart } = useMemo(() => getDhakaDateParts(), []);

  // Role & capability flags
  const canSupport = hasPerm(user, 'support.ticket.view', 'p_support_view');
  const canCreateTicket = hasPerm(user, 'support.ticket.create', 'p_support_create');
  const canNocView = hasPerm(user, 'reseller.status_noc.view', 'p_noc_view');
  const canTechTask = hasPerm(user, 'reseller.tasks.manage', 'p_tech_task');
  const canReviewBw = hasPerm(user, 'reseller.requests.review', 'p_requests_admin');
  const canRequestBw = hasPerm(user, 'reseller.requests.create', 'p_request_bw');
  const canRouteVisit = hasPerm(user, 'route_visit.manage', 'p_route_visit');
  const canVerifyRouteVisit = hasPerm(user, 'route_visit.verify', 'p_route_visit_verify');
  const canProcurement = hasPerm(user, 'procurement.manage', 'p_manage_procurement');
  const canBilling = hasPerm(user, 'billing.monthly_summary.view', 'p_monthly_summary', 'billing.invoice.view', 'p_invoice');
  const canAssets = hasPerm(user, 'assets.view', 'assets.manage', 'p_assets_view', 'p_assets_manage', 'asset_management.manage');
  const canHrDocs = hasPerm(user, 'appointment_letters.generate', 'p_appointment_letter', 'termination_letters.generate', 'p_termination_letter');
  const canManageAwards = hasPerm(
    user,
    'appointment_letters.generate',
    'termination_letters.generate',
    'employees.create_edit',
    'users.manage',
  );

  // 1. Primary user dashboard data (quotas, planner, team on leave, approver counts)
  const { data, isLoading: loading, isError: dashboardError } = useQuery({
    queryKey: ['userDashboard'],
    queryFn: getUserDashboardData,
  });

  // 2. Employee of the Month spotlight
  const { data: latestAward } = useQuery({
    queryKey: ['latestEmployeeOfTheMonth'],
    queryFn: getLatestMonthlyAward,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  // 3. Personal attendance for current month
  const { data: attendanceData, isLoading: attendanceLoading } = useQuery({
    queryKey: ['userDashboardMyAttendance', currentMonth],
    queryFn: () => getMyAttendance({ month: currentMonth }),
    staleTime: 1000 * 60 * 2,
    retry: false,
  });

  // 4. Personal leave applications history
  const { data: myLeavesData, isLoading: leavesLoading } = useQuery({
    queryKey: ['userDashboardMyLeaves'],
    queryFn: getMyLeaves,
    staleTime: 1000 * 60 * 2,
    retry: false,
  });

  // 5. Personal Office Work Tracker entries (universal for all authenticated employees)
  const { data: officeWorkData, isLoading: officeWorkLoading } = useQuery({
    queryKey: ['userDashboardOfficeWork'],
    queryFn: getWorkEntries,
    staleTime: 1000 * 60,
    retry: false,
  });

  // 6. Role-specific queries (strictly permission-gated to prevent 403s)
  const { data: supportData } = useQuery({
    queryKey: ['userDashboardSupport'],
    queryFn: () => getSupportDashboard(),
    enabled: canSupport,
    staleTime: 1000 * 60,
    retry: false,
  });

  const { data: myWork } = useQuery({
    queryKey: ['userDashboardMyTickets'],
    queryFn: () => getMyTicketSummary(),
    enabled: canSupport,
    staleTime: 1000 * 60,
    retry: false,
  });

  const { data: bwRequestsData, isLoading: bwLoading } = useQuery({
    queryKey: ['userDashboardBwRequests'],
    queryFn: () => getBandwidthRequests(),
    enabled: canTechTask || canReviewBw,
    staleTime: 1000 * 60,
    retry: false,
  });

  const { data: visitsData, isLoading: visitsLoading } = useQuery({
    queryKey: ['userDashboardRouteVisits', currentMonth],
    queryFn: () => getVisits({ from: monthStart, to: todayYmd }),
    enabled: canRouteVisit || canVerifyRouteVisit,
    staleTime: 1000 * 60,
    retry: false,
  });

  const { data: poData, isLoading: poLoading } = useQuery({
    queryKey: ['userDashboardProcurement'],
    queryFn: () => listPurchaseOrders({ page: 1, limit: 20 }),
    enabled: canProcurement,
    staleTime: 1000 * 60 * 2,
    retry: false,
  });

  // Time-aware greeting (Asia/Dhaka)
  const greeting = useMemo(() => {
    let h = new Date().getHours();
    try {
      const raw = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Dhaka',
        hour: '2-digit',
        hour12: false,
      }).format(new Date());
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) h = parsed % 24;
    } catch {
      /* fallback to local hour */
    }
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }, []);

  // Derive attendance metrics + today's record
  const attendanceSummary = useMemo(() => {
    const records = Array.isArray(attendanceData?.records) ? attendanceData.records : [];
    const emp = attendanceData?.employee || {};
    const todayRecord = records.find((r) => r.date_str === todayYmd) || null;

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
    const dailyShiftMin = endMins > startMins ? endMins - startMins : (24 * 60 - startMins + endMins) || 600;

    for (const r of records) {
      const worked = Number(r.work_minutes || 0);
      if (r.late_approval_status === 'Pending') pendingLate += 1;
      if (r.status === 'Present' || r.status === 'Late' || r.status === 'Weekend Duty') {
        present += 1;
      } else if (r.status === 'Half-Day') {
        halfDay += 1;
        present += 0.5;
      } else if (r.status === 'Leave') {
        leave += 1;
      } else if (r.status === 'Absent') {
        absent += 1;
      }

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
    let diffLabel = '--';
    if (totalWorkMin > 0 || totalExpectedMin > 0) {
      diffLabel = diffMin === 0 ? 'On target' : `${diffMin > 0 ? '+' : '-'}${diffH}h${diffM > 0 ? ` ${diffM}m` : ''}`;
    }

    const recentRecords = [...records]
      .filter((r) => r.date_str <= todayYmd)
      .sort((a, b) => String(b.date_str).localeCompare(String(a.date_str)))
      .slice(0, 5);

    return {
      emp,
      todayRecord,
      present,
      halfDay,
      absent,
      pendingLate,
      leave,
      totalHours: (totalWorkMin / 60).toFixed(1),
      diffMin,
      diffLabel,
      recentRecords,
    };
  }, [attendanceData, todayYmd]);

  // Support stats
  const myRecentTickets = Array.isArray(myWork?.recent) ? myWork.recent : [];
  const myQueueStats = [
    { label: 'Open', value: Number(myWork?.open || 0), tone: 'ud-tone-brand' },
    { label: 'In progress', value: Number(myWork?.inProgress || 0), tone: 'ud-tone-warn' },
    { label: 'Waiting', value: Number(myWork?.waiting || 0), tone: 'ud-tone-muted' },
    { label: 'Overdue', value: Number(myWork?.overdue || 0), tone: Number(myWork?.overdue || 0) > 0 ? 'ud-tone-danger' : 'ud-tone-muted' },
  ];

  const supportCounts = supportData?.counts || {};
  const num = (k) => Number(supportCounts[k] || 0);
  const pendingTickets = num('new') + num('waiting_customer') + num('reopened');
  const processingTickets = num('in_progress') + num('assigned') + num('verification_pending') + num('waiting_vendor');
  const solvedTickets = num('closed') + num('resolved');
  const totalTickets = Number(supportData?.totalTickets || 0);
  const teamSupportStats = [
    { label: 'Total', sub: 'All tickets', value: totalTickets, tone: 'ud-tone-brand' },
    { label: 'Pending', sub: 'Awaiting reply', value: pendingTickets, tone: pendingTickets > 0 ? 'ud-tone-danger' : 'ud-tone-muted' },
    { label: 'Processing', sub: 'Active work', value: processingTickets, tone: 'ud-tone-warn' },
    { label: 'Solved', sub: 'Resolved + closed', value: solvedTickets, tone: 'ud-tone-success' },
    { label: 'Avg. response', sub: 'First reply', value: formatResponseTime(supportData?.avgResponseSeconds), tone: 'ud-tone-brand' },
  ];

  // Unified Action Center items (aggregated across all permitted modules)
  const isApprover = Boolean(data?.isLeaveApprover || hasPerm(user, 'leave.manage', 'p_manage_leaves'));
  const pendingApprovals = Number(data?.pendingApprovalsCount || 0);

  const priorityActions = useMemo(() => {
    const items = [];

    if (isApprover && pendingApprovals > 0) {
      items.push({
        id: 'leave-approvals',
        icon: 'fa-clipboard-check',
        tone: 'warn',
        label: `${pendingApprovals} pending leave or late approval${pendingApprovals === 1 ? '' : 's'}`,
        sub: 'Team requests waiting for your decision',
        to: '/manage-leaves',
        cta: 'Review',
      });
    }

    if (!attendanceLoading && attendanceSummary.pendingLate > 0) {
      items.push({
        id: 'own-late',
        icon: 'fa-clock',
        tone: 'warn',
        label: `${attendanceSummary.pendingLate} late arrival${attendanceSummary.pendingLate === 1 ? '' : 's'} awaiting approval`,
        sub: 'My Attendance → «দেরির কারণ জানান» বাটনে কারণ পাঠান',
        to: '/my-attendance',
        cta: 'Open',
      });
    }

    if (canSupport && Number(myWork?.overdue || 0) > 0) {
      items.push({
        id: 'overdue-tickets',
        icon: 'fa-triangle-exclamation',
        tone: 'danger',
        label: `${myWork.overdue} overdue assigned ticket${Number(myWork.overdue) === 1 ? '' : 's'}`,
        sub: 'Past target resolution time in your queue',
        to: '/support?tab=my',
        cta: 'Open queue',
      });
    }

    if (canSupport && Number(myWork?.pendingReports || 0) > 0) {
      items.push({
        id: 'ticket-reports',
        icon: 'fa-file-circle-check',
        tone: 'brand',
        label: `${myWork.pendingReports} support report${Number(myWork.pendingReports) === 1 ? '' : 's'} pending verification`,
        sub: 'Field work reports waiting for sign-off',
        to: '/support/verification',
        cta: 'Verify',
      });
    }

    if (canTechTask && Array.isArray(bwRequestsData)) {
      const readyBw = bwRequestsData.filter(
        (r) =>
          (r.admin_status || '').toLowerCase() === 'approved' &&
          !['applied', 'completed'].includes((r.engineer_status || '').toLowerCase()),
      ).length;
      if (readyBw > 0) {
        items.push({
          id: 'eng-bw-tasks',
          icon: 'fa-network-wired',
          tone: 'brand',
          label: `${readyBw} approved bandwidth task${readyBw === 1 ? '' : 's'} to apply`,
          sub: 'Ready for NOC / engineering execution',
          to: '/requests-admin?tab=engineer',
          cta: 'Apply',
        });
      }
    }

    if (canReviewBw && Array.isArray(bwRequestsData)) {
      const pendingBw = bwRequestsData.filter((r) => (r.admin_status || 'pending').toLowerCase() === 'pending').length;
      if (pendingBw > 0) {
        items.push({
          id: 'review-bw',
          icon: 'fa-sliders',
          tone: 'warn',
          label: `${pendingBw} partner bandwidth request${pendingBw === 1 ? '' : 's'} pending review`,
          sub: 'Awaiting commercial / admin approval',
          to: '/requests-admin',
          cta: 'Review',
        });
      }
    }

    if (canVerifyRouteVisit && Array.isArray(visitsData)) {
      const pendingVisits = visitsData.filter((v) => String(v.status || 'pending').toLowerCase() === 'pending').length;
      if (pendingVisits > 0) {
        items.push({
          id: 'verify-visits',
          icon: 'fa-route',
          tone: 'warn',
          label: `${pendingVisits} field route visit${pendingVisits === 1 ? '' : 's'} awaiting verification`,
          sub: 'Logged this month by sales & marketing team',
          to: '/sales-marketing',
          cta: 'Verify',
        });
      }
    }

    if (Array.isArray(officeWorkData)) {
      const dueToday = officeWorkData.filter(
        (e) => !e.completed && String(e.work_date || '').slice(0, 10) === todayYmd,
      ).length;
      if (dueToday > 0) {
        items.push({
          id: 'work-due-today',
          icon: 'fa-list-check',
          tone: 'brand',
          label: `${dueToday} office task${dueToday === 1 ? '' : 's'} scheduled for today`,
          sub: 'Check them off in My Office Work below',
          to: '/office-work-tracker',
          cta: 'Open tracker',
        });
      }
    }

    return items;
  }, [
    isApprover,
    pendingApprovals,
    attendanceLoading,
    attendanceSummary.pendingLate,
    canSupport,
    myWork,
    canTechTask,
    canReviewBw,
    bwRequestsData,
    canVerifyRouteVisit,
    visitsData,
    officeWorkData,
    todayYmd,
  ]);

  // Permission-aware Quick Actions Launchpad
  const quickActions = useMemo(() => {
    const list = [
      {
        to: '/apply-leave',
        icon: 'fa-plus',
        tone: 'blue',
        title: 'Apply Leave',
        desc: 'Submit a leave request',
      },
      {
        to: '/my-attendance',
        icon: 'fa-fingerprint',
        tone: 'indigo',
        title: 'My Attendance',
        desc: 'Punch logs & hours',
      },
      {
        to: '/office-work-tracker',
        icon: 'fa-list-check',
        tone: 'teal',
        title: 'Office Work',
        desc: 'Daily task tracker',
      },
      {
        to: '/my-leaves',
        icon: 'fa-calendar-check',
        tone: 'green',
        title: 'My Leaves',
        desc: 'Status & letters',
      },
    ];

    if (isApprover) {
      list.push({
        to: '/manage-leaves',
        icon: 'fa-clipboard-check',
        tone: 'amber',
        title: 'Approvals',
        desc: 'Leave & late review',
        count: pendingApprovals > 0 ? `${pendingApprovals} pending` : null,
      });
    }

    if (canSupport || canCreateTicket) {
      list.push({
        to: '/support',
        icon: 'fa-headset',
        tone: 'blue',
        title: 'Support Desk',
        desc: 'Tickets & queues',
      });
    }

    if (canTechTask) {
      list.push({
        to: '/requests-admin?tab=engineer',
        icon: 'fa-microchip',
        tone: 'indigo',
        title: 'Engineer Tasks',
        desc: 'Apply BW changes',
      });
    } else if (canNocView) {
      list.push({
        to: '/reseller-list?view=noc',
        icon: 'fa-network-wired',
        tone: 'teal',
        title: 'NOC Status',
        desc: 'Partner link status',
      });
    }

    if (canRouteVisit || canVerifyRouteVisit) {
      list.push({
        to: '/sales-marketing',
        icon: 'fa-route',
        tone: 'green',
        title: 'Field Visits',
        desc: 'Log & track routes',
      });
    } else if (canRequestBw) {
      list.push({
        to: '/requests-admin?tab=new',
        icon: 'fa-gauge-high',
        tone: 'amber',
        title: 'Request BW',
        desc: 'Bandwidth upgrade',
      });
    }

    if (canBilling) {
      list.push({
        to: '/monthly-summary',
        icon: 'fa-file-invoice-dollar',
        tone: 'amber',
        title: 'Billing Summary',
        desc: 'Monthly partner bills',
      });
    }

    if (canProcurement) {
      list.push({
        to: '/view-pos',
        icon: 'fa-cart-shopping',
        tone: 'rose',
        title: 'Purchase Orders',
        desc: 'Procurement tracker',
      });
    }

    if (canAssets) {
      list.push({
        to: '/asset-management',
        icon: 'fa-boxes-stacked',
        tone: 'slate',
        title: 'Assets',
        desc: 'Devices & inventory',
      });
    }

    if (canHrDocs) {
      list.push({
        to: '/hr-documents',
        icon: 'fa-folder-open',
        tone: 'indigo',
        title: 'HR Documents',
        desc: 'Letters & certificates',
      });
    }

    // Always include Profile + Calendar or Directory if slots are light
    list.push({
      to: '/leave-calendar',
      icon: 'fa-calendar-days',
      tone: 'teal',
      title: 'Leave Calendar',
      desc: 'Team leave schedule',
    });
    list.push({
      to: '/profile',
      icon: 'fa-user',
      tone: 'slate',
      title: 'My Profile',
      desc: 'Personal & job info',
    });

    if (list.length % 2 !== 0) {
      list.push({
        to: '/phone-directory',
        icon: 'fa-address-book',
        tone: 'amber',
        title: 'Directory',
        desc: 'Colleague contacts',
      });
    }

    return list.slice(0, 8);
  }, [
    isApprover,
    pendingApprovals,
    canSupport,
    canCreateTicket,
    canTechTask,
    canNocView,
    canRouteVisit,
    canVerifyRouteVisit,
    canRequestBw,
    canBilling,
    canProcurement,
    canAssets,
    canHrDocs,
  ]);

  // Filterable recent leave requests
  const filteredLeaves = useMemo(() => {
    const list = Array.isArray(myLeavesData) ? myLeavesData : [];
    const matching = list.filter((item) => {
      if (leaveFilter === 'all') return true;
      const st = String(item.status || '').trim().toLowerCase();
      if (leaveFilter === 'pending') return st === 'pending' || st === 'primary approved';
      return st === leaveFilter;
    });
    return matching.slice(0, 5);
  }, [myLeavesData, leaveFilter]);

  // Filterable team on leave today
  const onLeaveList = useMemo(
    () => (Array.isArray(data?.onLeaveList) ? data.onLeaveList : []),
    [data?.onLeaveList],
  );
  const filteredOnLeave = useMemo(() => {
    const q = leaveSearch.trim().toLowerCase();
    if (!q) return onLeaveList;
    return onLeaveList.filter(
      (p) =>
        String(p.full_name || '').toLowerCase().includes(q) ||
        String(p.leave_type || '').toLowerCase().includes(q),
    );
  }, [onLeaveList, leaveSearch]);

  const employeeIdText = user.emp_id || user.employee_id || attendanceSummary.emp?.employee_id || '';
  const designationText = user.designation || attendanceSummary.emp?.designation || '';
  const departmentText = user.department || attendanceSummary.emp?.department || '';
  const shiftStart = attendanceSummary.emp?.office_start_time;
  const shiftEnd = attendanceSummary.emp?.office_end_time;
  const shiftText = shiftStart && shiftEnd ? `${formatShiftTime(shiftStart)} – ${formatShiftTime(shiftEnd)}` : '';

  const identityMetaParts = [
    employeeIdText,
    designationText,
    departmentText,
    moment().format('dddd, D MMMM YYYY'),
  ].filter(Boolean);

  const plannerSlots = useMemo(() => {
    const p = data?.plannerData;
    if (!p) return [];
    return [
      { key: 'prev', label: p.prev?.month_name, spent: Number(p.prev?.spent || 0), isCurrent: false },
      { key: 'curr', label: p.curr?.month_name, spent: Number(p.curr?.spent || 0), isCurrent: true },
      { key: 'next', label: p.next?.month_name, spent: Number(p.next?.spent || 0), isCurrent: false },
    ].filter((slot) => Boolean(slot.label));
  }, [data?.plannerData]);

  const todayRec = attendanceSummary.todayRecord;
  const todayStatusText = attendanceLoading
    ? 'Checking...'
    : todayRec?.status || 'Not punched yet';
  const todayStatusTone = todayRec?.status ? getStatusToneClass(todayRec.status) : 'ud-tone-muted';

  return (
    <div className="ud-shell">
      {/* 1. Personal Workspace Hero + Live Today Attendance Strip */}
      <section className="ud-hero" aria-label="Employee workspace summary">
        <div className="ud-hero-top">
          <div className="ud-identity">
            <div className="ud-avatar-wrap">
              <ImageWithFallback
                src={user.profile_pic && user.profile_pic !== 'default.png' ? `/uploads/${user.profile_pic}` : null}
                alt={user.full_name || 'Employee portrait'}
                fallbackName={user.full_name || 'User'}
                width={60}
                height={60}
              />
            </div>
            <div className="ud-greeting-copy">
              <h1 className="ud-greeting-title">
                {greeting}, {user.full_name || 'Team Member'}
              </h1>
              <p className="ud-greeting-meta">
                {identityMetaParts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="ud-sep" aria-hidden="true">·</span>}
                    <span className={idx === 0 && employeeIdText ? 'ud-tabular' : undefined}>{part}</span>
                  </React.Fragment>
                ))}
              </p>
            </div>
          </div>

          <div className="ud-hero-actions">
            <Link to="/apply-leave" className="ud-btn ud-btn-primary">
              <i className="fas fa-plus" aria-hidden="true"></i>
              Apply Leave
            </Link>
            <Link to="/office-work-tracker" className="ud-btn ud-btn-secondary">
              <i className="fas fa-list-check" aria-hidden="true"></i>
              Log Work
            </Link>
          </div>
        </div>

        <div className="ud-today-strip">
          <div className="ud-today-cell">
            <span className="ud-today-label">Today&apos;s Status</span>
            <span className={`ud-today-value ${todayStatusTone}`}>{todayStatusText}</span>
            <span className="ud-today-sub">
              {todayRec?.late_minutes > 0
                ? `-${todayRec.late_minutes}m late (after grace)`
                : shiftText || 'Standard office shift'}
            </span>
          </div>

          <div className="ud-today-cell">
            <span className="ud-today-label">Check-in</span>
            <span className="ud-today-value ud-tabular">
              {attendanceLoading ? '--' : formatPunchTime(todayRec?.first_in)}
            </span>
            <span className="ud-today-sub">First biometric punch</span>
          </div>

          <div className="ud-today-cell">
            <span className="ud-today-label">Check-out</span>
            <span className="ud-today-value ud-tabular">
              {attendanceLoading ? '--' : formatPunchTime(todayRec?.last_out)}
            </span>
            <span className="ud-today-sub">
              {todayRec?.work_minutes > 0 ? `Worked ${formatWorkDuration(todayRec.work_minutes)}` : 'Last recorded punch'}
            </span>
          </div>

          <div className="ud-today-cell">
            <span className="ud-today-label">{moment().format('MMMM')} Hours</span>
            <span className={`ud-today-value ud-tabular ${attendanceSummary.diffMin < 0 ? 'ud-tone-danger' : 'ud-tone-success'}`}>
              {attendanceLoading ? '--' : `${attendanceSummary.totalHours}h`}
            </span>
            <span className="ud-today-sub ud-tabular">
              {attendanceLoading ? 'Calculating' : `Balance: ${attendanceSummary.diffLabel}`}
            </span>
          </div>
        </div>
      </section>

      {/* 2. Unified Action Center (only visible when real items need attention) */}
      <ActionCenterStrip items={priorityActions} />

      {/* 3. Office Notice Board */}
      <NoticeTicker />

      {/* 4. Annual Leave Quota KPI Strip */}
      {dashboardError ? (
        <div className="ud-error-note" role="alert">
          Unable to load your leave quota summary right now. Please refresh or try again shortly.
        </div>
      ) : loading ? (
        <div className="ud-quota-grid" aria-label="Loading leave quotas">
          {[0, 1, 2, 3].map((idx) => (
            <div className="ud-quota-card" key={idx}>
              <div className="ud-sk-block" style={{ height: 18, width: '55%' }} />
              <div className="ud-sk-block" style={{ height: 30, width: '40%' }} />
              <div className="ud-sk-block" style={{ height: 6, width: '100%' }} />
              <div className="ud-sk-block" style={{ height: 14, width: '70%' }} />
            </div>
          ))}
        </div>
      ) : (
        <section className="ud-quota-grid" aria-label="Annual leave quotas">
          {QUOTA_CONFIG.map((cfg) => {
            const used = Number(data?.quotaUsage?.[cfg.key] || 0);
            const rawEntitlement = data?.entitlements?.[cfg.key];
            const hasLimit = rawEntitlement !== undefined ? rawEntitlement > 0 : cfg.defaultLimit > 0;
            const limit = rawEntitlement !== undefined ? rawEntitlement : cfg.defaultLimit;
            const remaining = hasLimit ? Math.max(0, limit - used) : null;
            const pct = hasLimit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

            let dynamicBarColor = cfg.barColor;
            if (hasLimit && pct >= 95) dynamicBarColor = '#dc2626';
            else if (hasLimit && pct >= 75) dynamicBarColor = '#d97706';

            return (
              <article className="ud-quota-card" key={cfg.key}>
                <div className="ud-quota-head">
                  <span className="ud-quota-label">{cfg.label}</span>
                  <span className={`ud-quota-icon tone-${cfg.tone}`} aria-hidden="true">
                    <i className={`fas ${cfg.icon}`}></i>
                  </span>
                </div>

                <div className="ud-quota-metric">
                  <span className="ud-quota-primary ud-tabular">
                    {hasLimit ? remaining : used}
                  </span>
                  <span className="ud-quota-unit">
                    {hasLimit ? 'days left' : 'days taken'}
                  </span>
                </div>

                {hasLimit ? (
                  <>
                    <div className="ud-quota-bar-track" aria-hidden="true">
                      <div
                        className="ud-quota-bar-fill"
                        style={{ width: `${pct}%`, backgroundColor: dynamicBarColor }}
                      />
                    </div>
                    <div className="ud-quota-foot ud-tabular">
                      <span>Used {used} of {limit} days</span>
                      <span>{pct}%</span>
                    </div>
                  </>
                ) : (
                  <div className="ud-quota-foot">
                    <span>{rawEntitlement === 0 ? 'Uncapped leave type' : 'Tracked yearly'}</span>
                    <span className="ud-tabular">{moment().format('YYYY')}</span>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      {/* 5. Main 2-Column Role-Aware Workspace */}
      <div className="ud-workspace">
        {/* Left Primary Column: Role Operations first, then Universal Personal Work & Records */}
        <div className="ud-col-main">
          {/* Role Widget A: Support & Ticket Operations */}
          {(canSupport || canNocView) && (
            <section className="ud-panel" aria-label="Support and ticket queue">
              <div className="ud-panel-head">
                <div className="ud-panel-title-wrap">
                  <h2 className="ud-panel-title">Support &amp; Ticket Operations</h2>
                  <p className="ud-panel-sub">
                    {supportTab === 'my'
                      ? 'Your personally assigned tickets and pending reports'
                      : 'Department-wide ticket pipeline and response speed'}
                  </p>
                </div>

                {canSupport && (
                  <div className="ud-segmented" role="tablist" aria-label="Support view switch">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={supportTab === 'my'}
                      className={`ud-seg-btn ${supportTab === 'my' ? 'is-active' : ''}`}
                      onClick={() => setSupportTab('my')}
                    >
                      My Queue
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={supportTab === 'team'}
                      className={`ud-seg-btn ${supportTab === 'team' ? 'is-active' : ''}`}
                      onClick={() => setSupportTab('team')}
                    >
                      Team Overview
                    </button>
                  </div>
                )}
              </div>

              {canSupport && supportTab === 'my' && (
                <>
                  <div className="ud-stat-strip">
                    {myQueueStats.map((item) => (
                      <div className="ud-stat-cell" key={item.label}>
                        <span className="ud-stat-cell-label">{item.label}</span>
                        <span className={`ud-stat-cell-val ud-tabular ${item.tone}`}>{item.value}</span>
                      </div>
                    ))}
                  </div>

                  {myRecentTickets.length > 0 ? (
                    <div className="ud-list">
                      {myRecentTickets.map((tk) => (
                        <Link
                          key={tk.id}
                          to={`/support?ticket=${tk.id}`}
                          className="ud-row"
                        >
                          <div className="ud-row-main">
                            <div className="ud-row-title">
                              <span className="ud-tone-brand ud-tabular">#{tk.ticket_no || tk.id}</span>
                              <span className="ud-row-title-text">{tk.subject || tk.customer || 'Support Ticket'}</span>
                            </div>
                          </div>
                          <div className="ud-row-end">
                            <span className={`ud-status-text ${getStatusToneClass(tk.status)}`}>
                              {String(tk.status || '').replace(/_/g, ' ')}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="ud-empty">
                      <i className="fas fa-inbox ud-empty-icon" aria-hidden="true"></i>
                      <span className="ud-empty-title">Queue is clear</span>
                      <span className="ud-empty-sub">No open tickets are assigned to you right now.</span>
                    </div>
                  )}
                </>
              )}

              {canSupport && supportTab === 'team' && (
                <div className="ud-stat-strip">
                  {teamSupportStats.map((item) => (
                    <div className="ud-stat-cell" key={item.label}>
                      <span className="ud-stat-cell-label">{item.label}</span>
                      <span className={`ud-stat-cell-val ud-tabular ${item.tone}`}>{item.value}</span>
                      <span className="ud-stat-cell-sub">{item.sub}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="ud-panel-actions">
                {canSupport && (
                  <Link to="/support?tab=my" className="ud-btn ud-btn-primary">
                    My Tickets
                    <i className="fas fa-arrow-right" aria-hidden="true"></i>
                  </Link>
                )}
                {canCreateTicket && (
                  <Link to="/support" className="ud-btn ud-btn-secondary">
                    <i className="fas fa-plus" aria-hidden="true"></i>
                    New Ticket
                  </Link>
                )}
                {canSupport && (
                  <Link to="/support/verification" className="ud-btn ud-btn-secondary">
                    Verification
                  </Link>
                )}
                {canNocView && (
                  <Link to="/reseller-status-noc" className="ud-btn ud-btn-secondary">
                    <i className="fas fa-network-wired" aria-hidden="true"></i>
                    NOC Status
                  </Link>
                )}
              </div>
            </section>
          )}

          {/* Role Widget B: NOC & Bandwidth Engineering Queue */}
          {(canTechTask || canReviewBw) && (
            <EngineerBwWidget
              requests={bwRequestsData}
              isLoading={bwLoading}
              canTechTask={canTechTask}
              canReviewBw={canReviewBw}
              canNocView={canNocView}
            />
          )}

          {/* Role Widget C: Sales & Field Route Visits */}
          {(canRouteVisit || canVerifyRouteVisit) && (
            <SalesVisitsWidget
              visits={visitsData}
              isLoading={visitsLoading}
              todayYmd={todayYmd}
              canVerify={canVerifyRouteVisit}
            />
          )}

          {/* Role Widget D: Procurement & Purchase Orders */}
          {canProcurement && (
            <ProcurementWidget poData={poData} isLoading={poLoading} />
          )}

          {/* Universal Personal Widget: Interactive Daily Office Work Tracker */}
          <OfficeWorkWidget
            entries={officeWorkData}
            isLoading={officeWorkLoading}
            todayYmd={todayYmd}
          />

          {/* Monthly Attendance Snapshot & Recent Punch Log */}
          <section className="ud-panel" aria-label="Monthly attendance snapshot">
            <div className="ud-panel-head">
              <div className="ud-panel-title-wrap">
                <h2 className="ud-panel-title">Attendance Snapshot</h2>
                <p className="ud-panel-sub">
                  {moment().format('MMMM YYYY')} · Daily punches and monthly totals
                </p>
              </div>
              <Link to="/my-attendance" className="ud-panel-link">
                Full sheet
                <i className="fas fa-arrow-right" aria-hidden="true"></i>
              </Link>
            </div>

            <div className="ud-stat-strip">
              <div className="ud-stat-cell">
                <span className="ud-stat-cell-label">Present</span>
                <span className="ud-stat-cell-val ud-tabular ud-tone-success">
                  {attendanceLoading ? '--' : attendanceSummary.present}
                </span>
              </div>
              <div className="ud-stat-cell">
                <span className="ud-stat-cell-label">Half-Day</span>
                <span className="ud-stat-cell-val ud-tabular ud-tone-brand">
                  {attendanceLoading ? '--' : attendanceSummary.halfDay}
                </span>
              </div>
              <div className="ud-stat-cell">
                <span className="ud-stat-cell-label">Leave</span>
                <span className="ud-stat-cell-val ud-tabular ud-tone-warn">
                  {attendanceLoading ? '--' : attendanceSummary.leave}
                </span>
              </div>
              <div className="ud-stat-cell">
                <span className="ud-stat-cell-label">Absent</span>
                <span className={`ud-stat-cell-val ud-tabular ${attendanceSummary.absent > 0 ? 'ud-tone-danger' : 'ud-tone-muted'}`}>
                  {attendanceLoading ? '--' : attendanceSummary.absent}
                </span>
              </div>
            </div>

            {attendanceLoading ? (
              <div className="d-grid gap-2">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="ud-sk-block" style={{ height: 34, width: '100%' }} />
                ))}
              </div>
            ) : attendanceSummary.recentRecords.length === 0 ? (
              <div className="ud-empty">
                <i className="fas fa-fingerprint ud-empty-icon" aria-hidden="true"></i>
                <span className="ud-empty-title">No attendance logs yet</span>
                <span className="ud-empty-sub">Your biometric check-ins for {moment().format('MMMM')} will appear here.</span>
              </div>
            ) : (
              <div className="ud-table-wrap">
                <table className="ud-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>In</th>
                      <th>Out</th>
                      <th className="is-right">Worked</th>
                      <th className="is-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendanceSummary.recentRecords.map((rec) => (
                      <tr key={rec.date_str}>
                        <td className="ud-tabular">
                          <strong>{moment(rec.date_str).format('DD MMM')}</strong>{' '}
                          <span className="ud-tone-muted">{moment(rec.date_str).format('ddd')}</span>
                        </td>
                        <td className="ud-tabular">
                          {formatPunchTime(rec.first_in)}
                          {rec.late_minutes > 0 && (
                            <span className="ud-tone-danger ms-1" style={{ fontSize: '0.75rem' }}>
                              -{rec.late_minutes}m
                            </span>
                          )}
                        </td>
                        <td className="ud-tabular">{formatPunchTime(rec.last_out)}</td>
                        <td className="is-right ud-tabular">{formatWorkDuration(rec.work_minutes)}</td>
                        <td className="is-right">
                          <span className={`ud-status-text ${getStatusToneClass(rec.status)}`}>
                            {rec.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Leave Planner & Recent Applications */}
          <section className="ud-panel" aria-label="Leave planner and recent applications">
            <div className="ud-panel-head">
              <div className="ud-panel-title-wrap">
                <h2 className="ud-panel-title">Leave Activity &amp; Planner</h2>
                <p className="ud-panel-sub">3-month approved leave cadence and your latest requests</p>
              </div>
              <div className="ud-segmented" role="tablist" aria-label="Filter leave requests">
                {[
                  { key: 'all', label: 'All' },
                  { key: 'pending', label: 'Pending' },
                  { key: 'approved', label: 'Approved' },
                  { key: 'rejected', label: 'Rejected' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={leaveFilter === tab.key}
                    className={`ud-seg-btn ${leaveFilter === tab.key ? 'is-active' : ''}`}
                    onClick={() => setLeaveFilter(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {plannerSlots.length > 0 && (
              <div className="ud-planner-strip">
                {plannerSlots.map((slot) => (
                  <div
                    key={slot.key}
                    className={`ud-planner-col ${slot.isCurrent ? 'is-current' : ''}`}
                  >
                    <span className="ud-planner-month">
                      {slot.label}
                      {slot.isCurrent ? ' · Current' : ''}
                    </span>
                    <span className="ud-planner-days ud-tabular">
                      {slot.spent} {slot.spent === 1 ? 'day' : 'days'} approved
                    </span>
                  </div>
                ))}
              </div>
            )}

            {leavesLoading ? (
              <div className="d-grid gap-2">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="ud-sk-block" style={{ height: 46, width: '100%' }} />
                ))}
              </div>
            ) : filteredLeaves.length === 0 ? (
              <div className="ud-empty">
                <i className="far fa-calendar-check ud-empty-icon" aria-hidden="true"></i>
                <span className="ud-empty-title">
                  {leaveFilter === 'all' ? 'No leave applications yet' : `No ${leaveFilter} applications`}
                </span>
                <span className="ud-empty-sub">
                  {leaveFilter === 'all'
                    ? 'When you apply for leave, your status updates and approval letters will show up here.'
                    : 'Try switching to another filter to see your full leave history.'}
                </span>
                {leaveFilter === 'all' && (
                  <Link to="/apply-leave" className="ud-btn ud-btn-secondary mt-2">
                    <i className="fas fa-plus" aria-hidden="true"></i>
                    New Leave Request
                  </Link>
                )}
              </div>
            ) : (
              <>
                <div className="ud-list">
                  {filteredLeaves.map((leave) => {
                    const days = countLeaveDays(leave);
                    const startStr = moment(leave.start_date).format('DD MMM');
                    const endStr = moment(leave.end_date).format('DD MMM YYYY');
                    const dateRange =
                      moment(leave.start_date).isSame(moment(leave.end_date), 'day')
                        ? endStr
                        : `${startStr} – ${endStr}`;
                    return (
                      <Link key={leave.id} to="/my-leaves" className="ud-row">
                        <div className="ud-row-main">
                          <div className="ud-row-title">
                            <span className="ud-row-title-text">{leave.leave_name || 'Leave Request'}</span>
                          </div>
                          <div className="ud-row-meta ud-tabular">
                            <span>{dateRange}</span>
                            <span className="ud-sep" aria-hidden="true">·</span>
                            <span>{days} {days === 1 ? 'day' : 'days'}</span>
                            {leave.applied_at && (
                              <>
                                <span className="ud-sep" aria-hidden="true">·</span>
                                <span>Applied {moment(leave.applied_at).format('DD MMM')}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="ud-row-end">
                          <span className={`ud-status-text ${getStatusToneClass(leave.status)}`}>
                            {leave.status || 'Pending'}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
                <div className="ud-panel-actions">
                  <Link to="/my-leaves" className="ud-panel-link">
                    View all applications
                    <i className="fas fa-arrow-right" aria-hidden="true"></i>
                  </Link>
                </div>
              </>
            )}
          </section>
        </div>

        {/* Right Companion Rail */}
        <aside className="ud-col-side" aria-label="Recognition, shortcuts, and team availability">
          {/* Employee of the Month Recognition */}
          {latestAward && (
            <section className="ud-award-panel" role="status" aria-label="Recent Employee of the Month">
              <div className="ud-award-accent" aria-hidden="true" />
              <div className="ud-award-top">
                <span className="ud-award-kicker">
                  <i className="fas fa-award" aria-hidden="true"></i>
                  Employee of the Month
                </span>
                {canManageAwards && (
                  <Link to="/employee-of-the-month-generator" className="ud-panel-link">
                    Update
                  </Link>
                )}
              </div>

              <div className="ud-award-body">
                <div className="ud-award-ring">
                  <ImageWithFallback
                    src={
                      latestAward.profile_pic && latestAward.profile_pic !== 'default.png'
                        ? `/uploads/${latestAward.profile_pic}`
                        : null
                    }
                    alt={latestAward.employee_name}
                    fallbackName={latestAward.employee_name}
                    width={68}
                    height={68}
                  />
                </div>
                <div className="ud-award-info">
                  <h3 className="ud-award-name">{latestAward.employee_name}</h3>
                  {(latestAward.designation || latestAward.department) && (
                    <p className="ud-award-role">
                      {[latestAward.designation, latestAward.department].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  <div className="ud-award-month">
                    {moment(latestAward.award_month, 'YYYY-MM').format('MMMM YYYY')}
                  </div>
                </div>
              </div>

              {latestAward.updated_at && (
                <div className="ud-award-footer">
                  <span>Celebrating our people</span>
                  <span className="ud-tabular">Updated {moment(latestAward.updated_at).format('D MMM YYYY')}</span>
                </div>
              )}
            </section>
          )}

          {/* Permission-Aware Quick Actions Launchpad */}
          <section className="ud-panel" aria-label="Quick actions">
            <div className="ud-panel-head">
              <div className="ud-panel-title-wrap">
                <h2 className="ud-panel-title">Quick Actions</h2>
                <p className="ud-panel-sub">Tailored shortcuts for your role</p>
              </div>
            </div>

            <div className="ud-actions-grid">
              {quickActions.map((act) => (
                <Link key={act.to} to={act.to} className="ud-action-tile">
                  <div className="ud-action-top">
                    <span className={`ud-action-icon ${act.tone}`} aria-hidden="true">
                      <i className={`fas ${act.icon}`}></i>
                    </span>
                    {act.count && (
                      <span className="ud-action-count ud-tabular">{act.count}</span>
                    )}
                  </div>
                  <span className="ud-action-title">{act.title}</span>
                  <span className="ud-action-desc">{act.desc}</span>
                </Link>
              ))}
            </div>
          </section>

          {/* Team Availability — Today on Leave */}
          <section className="ud-panel" aria-label="Colleagues on leave today">
            <div className="ud-panel-head">
              <div className="ud-panel-title-wrap">
                <h2 className="ud-panel-title">Out of Office Today</h2>
                <p className="ud-panel-sub ud-tabular">
                  {onLeaveList.length === 0
                    ? 'Full team is scheduled in today'
                    : `${onLeaveList.length} ${onLeaveList.length === 1 ? 'colleague' : 'colleagues'} on approved leave`}
                </p>
              </div>
              <Link to="/leave-calendar" className="ud-panel-link">
                Calendar
              </Link>
            </div>

            {onLeaveList.length > 4 && (
              <input
                type="search"
                className="ud-search-input"
                value={leaveSearch}
                onChange={(e) => setLeaveSearch(e.target.value)}
                placeholder="Search colleague or leave type..."
                aria-label="Search colleagues on leave today"
              />
            )}

            {loading ? (
              <div className="d-grid gap-2">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="ud-sk-block" style={{ height: 42, width: '100%' }} />
                ))}
              </div>
            ) : onLeaveList.length === 0 ? (
              <div className="ud-empty">
                <i className="fas fa-circle-check ud-empty-icon ud-tone-success" aria-hidden="true"></i>
                <span className="ud-empty-title">No one is on leave today</span>
                <span className="ud-empty-sub">Everyone on the team is available today.</span>
              </div>
            ) : filteredOnLeave.length === 0 ? (
              <div className="ud-empty">
                <span className="ud-empty-title">No matching colleagues</span>
                <span className="ud-empty-sub">Try a different name or leave type.</span>
              </div>
            ) : (
              <div className="ud-roster">
                {filteredOnLeave.map((person, idx) => {
                  const content = (
                    <>
                      <ImageWithFallback
                        src={
                          person.profile_pic && person.profile_pic !== 'default.png'
                            ? (/^https?:\/\//i.test(person.profile_pic) || person.profile_pic.startsWith('/')
                              ? person.profile_pic
                              : `/uploads/${person.profile_pic}`)
                            : null
                        }
                        fallbackName={person.full_name}
                        className="ud-roster-avatar"
                        alt={person.full_name}
                        width={38}
                        height={38}
                      />
                      <div className="ud-roster-copy">
                        <div className="ud-roster-name">{person.full_name}</div>
                        <div className="ud-roster-meta">{person.leave_type || 'Leave'}</div>
                      </div>
                    </>
                  );
                  if (person.user_id) {
                    return (
                      <Link
                        className="ud-roster-item text-decoration-none"
                        key={person.user_id || `${person.full_name}-${idx}`}
                        to={`/profile/${person.user_id}`}
                      >
                        {content}
                      </Link>
                    );
                  }
                  return (
                    <div className="ud-roster-item" key={`${person.full_name}-${idx}`}>
                      {content}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};

export default UserDashboard;
