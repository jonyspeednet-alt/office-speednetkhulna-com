import React, { lazy, Suspense, useMemo, useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import Swal from 'sweetalert2';
import ImageWithFallback from '../components/ImageWithFallback';
import QRCode from 'react-qr-code';
import { getLeaveRequests, updateLeaveStatus, updateLeaveEndDate } from '../services/leaveService';
import {
  getLateApprovals,
  approveLateArrival,
  getMissingOutRequests,
  reviewMissingOutRequest
} from '../services/attendanceService';
import '../styles/MissingOutPopup.css';
import { getWhatsAppSessions, reconnectWhatsAppSession, disconnectWhatsAppSession } from '../services/supportService';
import { formatDateTime } from '../utils/formatters';
import { currentUserFromStorage, hasAnyGrant } from '../utils/pageAccess';
import { t } from '../i18n';
import '../styles/ManageLeaves.css';

const ManageEntitlements = lazy(() => import('./ManageEntitlements'));
const ENTITLEMENT_PERMISSION_KEYS = [
  'leave.entitlements.manage',
  'p_entitlements',
  'leave.manage',
  'p_manage_leaves',
];

const STATUS_TABS = ['All', 'Pending', 'Primary Approved', 'Approved', 'Rejected'];
const LATE_STATUS_TABS = [
  { key: 'Pending', label: 'অপেক্ষমান (Pending)' },
  { key: 'Approved', label: 'অনুমোদিত (Approved)' },
  { key: 'All', label: 'সকল' },
];
const MISSING_OUT_STATUS_TABS = [
  { key: 'Pending', label: 'অপেক্ষমান (Pending)' },
  { key: 'Approved', label: 'অনুমোদিত (Approved)' },
  { key: 'Rejected', label: 'বাতিল (Rejected)' },
  { key: 'All', label: 'সকল' },
];

const extractDhakaHHMM = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === 'hour')?.value;
  const mm = parts.find((p) => p.type === 'minute')?.value;
  if (!hh || !mm) return '';
  return `${hh === '24' ? '00' : hh}:${mm}`;
};

const statusPriority = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'pending') return 0;
  if (s === 'primary approved') return 1;
  return 2;
};

const PAGE_SIZE = 20;
const now = new Date();
const DEFAULT_MONTH = String(now.getMonth() + 1);
const DEFAULT_YEAR = String(now.getFullYear());

const statusLabel = (status) => {
  if (status === 'Pending') return t('manageLeaves.statusPending');
  if (status === 'Primary Approved') return 'প্রাথমিক অনুমোদিত';
  if (status === 'Approved') return t('manageLeaves.statusApproved');
  if (status === 'Rejected') return t('manageLeaves.statusRejected');
  return t('manageLeaves.statusAll');
};

const getStatusClass = (status) => {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'approved') return 'is-approved';
  if (normalized === 'rejected') return 'is-rejected';
  return 'is-pending';
};

const formatClockTime = (value) => {
  if (!value) return '--';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '--';
  return parsed.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
};

const ManageLeaves = () => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentUser, setCurrentUser] = useState(() => currentUserFromStorage());
  useEffect(() => {
    const syncUser = () => setCurrentUser(currentUserFromStorage());
    window.addEventListener('auth-change', syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('auth-change', syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, []);

  const viewerId = currentUser?.id ?? null;
  const canManageEntitlements = useMemo(
    () => hasAnyGrant(currentUser, ENTITLEMENT_PERMISSION_KEYS),
    [currentUser],
  );

  const initialStatusParam = searchParams.get('status');
  const initialStatus = STATUS_TABS.includes(initialStatusParam) ? initialStatusParam : 'All';
  const initialTabParam = String(searchParams.get('tab') || '').toLowerCase();
  const initialSection =
    initialTabParam === 'entitlements' && canManageEntitlements
      ? 'entitlements'
      : initialTabParam === 'late' || initialTabParam === 'lateapprovals'
        ? 'lateApprovals'
        : initialTabParam === 'missingout' || initialTabParam === 'missing-out'
          ? 'missingOut'
          : 'leaves';

  const [activeSection, setActiveSection] = useState(initialSection);
  const [lateStatusFilter, setLateStatusFilter] = useState('Pending');
  const [lateSearch, setLateSearch] = useState('');
  const [missingOutFilter, setMissingOutFilter] = useState('Pending');
  const [missingOutSearch, setMissingOutSearch] = useState('');
  const [reviewingMissingOut, setReviewingMissingOut] = useState(null);
  const [reviewForm, setReviewForm] = useState({ outTime: '', nextDay: false, remark: '' });
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [activeStatus, setActiveStatus] = useState(initialStatus);
  const [expandedGroups, setExpandedGroups] = useState({});
  const [filters, setFilters] = useState({ search: '', month: DEFAULT_MONTH, year: DEFAULT_YEAR });
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  const [page, setPage] = useState(1);
  const [busyActionId, setBusyActionId] = useState(null);
  const [earlyReturn, setEarlyReturn] = useState(null);
  const [returnDate, setReturnDate] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [showWaModal, setShowWaModal] = useState(false);

  const switchSection = (section) => {
    const target = section === 'entitlements' && !canManageEntitlements ? 'leaves' : section;
    setActiveSection(target);
    const next = new URLSearchParams(searchParams);
    if (target === 'entitlements') {
      next.set('tab', 'entitlements');
      next.delete('status');
    } else if (target === 'lateApprovals') {
      next.set('tab', 'late');
      next.delete('status');
    } else if (target === 'missingOut') {
      next.set('tab', 'missing-out');
      next.delete('status');
    } else {
      next.delete('tab');
    }
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    const statusParam = searchParams.get('status');
    const tabParam = String(searchParams.get('tab') || '').toLowerCase();
    if (tabParam === 'entitlements') {
      setActiveSection(canManageEntitlements ? 'entitlements' : 'leaves');
      return;
    }
    if (tabParam === 'late' || tabParam === 'lateapprovals') {
      setActiveSection('lateApprovals');
      return;
    }
    if (tabParam === 'missingout' || tabParam === 'missing-out') {
      setActiveSection('missingOut');
      return;
    }
    if (statusParam && STATUS_TABS.includes(statusParam)) {
      setActiveStatus(statusParam);
      setActiveSection('leaves');
    }
  }, [searchParams, canManageEntitlements]);

  useEffect(() => {
    if (earlyReturn) {
      setReturnDate(earlyReturn.currentEnd);
      setReturnReason('');
    }
  }, [earlyReturn]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(filters.search), 400);
    return () => clearTimeout(handler);
  }, [filters.search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filters.month, filters.year, activeStatus]);

  const { data: lateData, isLoading: lateLoading } = useQuery({
    queryKey: ['lateApprovals', viewerId, lateStatusFilter],
    queryFn: () => getLateApprovals({ status: lateStatusFilter }),
    retry: false,
  });

  const lateItems = useMemo(() => lateData?.items || [], [lateData?.items]);
  const filteredLateItems = useMemo(() => {
    if (!lateSearch.trim()) return lateItems;
    const q = lateSearch.trim().toLowerCase();
    return lateItems.filter((i) =>
      `${i.full_name || ''} ${i.employee_id || ''} ${i.department || ''}`.toLowerCase().includes(q)
    );
  }, [lateItems, lateSearch]);

  const pendingLateCount =
    lateStatusFilter === 'Pending'
      ? lateItems.length
      : lateItems.filter((i) => i.late_approval_status === 'Pending').length;

  const { data: missingOutData, isLoading: missingOutLoading } = useQuery({
    queryKey: ['missingOutRequests', viewerId, missingOutFilter],
    queryFn: () => getMissingOutRequests({ status: missingOutFilter }),
    retry: false,
  });

  const missingOutItems = useMemo(() => missingOutData?.items || [], [missingOutData?.items]);
  const filteredMissingOutItems = useMemo(() => {
    if (!missingOutSearch.trim()) return missingOutItems;
    const q = missingOutSearch.trim().toLowerCase();
    return missingOutItems.filter((i) =>
      `${i.full_name || ''} ${i.employee_id || ''} ${i.department || ''} ${i.reason || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [missingOutItems, missingOutSearch]);

  const pendingMissingOutCount = Number(missingOutData?.pendingCount || 0);

  const openMissingOutReview = (item, mode) => {
    setReviewError('');
    setReviewingMissingOut({ item, mode });
    setReviewForm({
      outTime: extractDhakaHHMM(item.requested_out_time),
      nextDay: Boolean(item.is_night_shift),
      remark: '',
    });
  };

  const handleSubmitMissingOutReview = async (e) => {
    e.preventDefault();
    if (!reviewingMissingOut) return;
    const { item, mode } = reviewingMissingOut;
    const remark = String(reviewForm.remark || '').trim();
    if (mode === 'reject' && remark.length < 3) {
      setReviewError('বাতিল করার কারণ (কমপক্ষে ৩ অক্ষর) লেখা বাধ্যতামূলক।');
      return;
    }
    if (mode === 'approve' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(reviewForm.outTime || '').trim())) {
      setReviewError('সঠিক আউট-টাইম নির্বাচন করুন।');
      return;
    }

    setReviewBusy(true);
    setReviewError('');
    try {
      await reviewMissingOutRequest(item.id, {
        action: mode,
        remark,
        approvedOutTime: mode === 'approve' ? reviewForm.outTime : undefined,
        nextDay: mode === 'approve' ? Boolean(reviewForm.nextDay) : undefined,
      });
      setReviewingMissingOut(null);
      queryClient.invalidateQueries({ queryKey: ['missingOutRequests'] });
      queryClient.invalidateQueries({ queryKey: ['myMissingOut'] });
      Swal.fire({
        icon: 'success',
        title: mode === 'approve' ? 'অনুমোদিত!' : 'বাতিল হয়েছে',
        text:
          mode === 'approve'
            ? `${item.full_name} এর আউট-পাঞ্চ আপডেট হয়েছে।`
            : `${item.full_name} এর অনুরোধটি বাতিল করা হয়েছে।`,
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err) {
      setReviewError(err?.response?.data?.message || 'রিভিউ সংরক্ষণ করা যায়নি।');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleApproveLate = async (item) => {
    const res = await Swal.fire({
      title: 'দেরিতে উপস্থিতি অনুমোদন',
      html: `<div class="text-start small mb-2">
        <div><strong>এমপ্লয়ি:</strong> ${item.full_name} (${item.employee_id})</div>
        <div><strong>তারিখ:</strong> ${item.attendance_date}</div>
        <div><strong>ইন-টাইম:</strong> ${formatClockTime(item.first_in)} <span class="text-danger fw-bold">(-${item.late_minutes}মি. লেট)</span></div>
      </div>`,
      input: 'textarea',
      inputLabel: 'কারণ / রিমার্ক (বাধ্যতামূলক)',
      inputPlaceholder: 'যেমন: ট্রাফিক জ্যাম / ফিল্ড ভিজিট / ব্যক্তিগত জরুরি কাজ...',
      inputValidator: (val) => {
        if (!String(val || '').trim()) {
          return 'কারণ বা রিমার্ক লেখা বাধ্যতামূলক!';
        }
        return null;
      },
      showCancelButton: true,
      confirmButtonText: 'Accept (Present করুন)',
      cancelButtonText: 'বাতিল',
      confirmButtonColor: '#059669',
    });
    if (!res.isConfirmed) return;
    try {
      await approveLateArrival(item.id, res.value.trim());
      queryClient.invalidateQueries({ queryKey: ['lateApprovals'] });
      Swal.fire({
        icon: 'success',
        title: 'অনুমোদিত!',
        text: `${item.full_name} এর উপস্থিতি Present হিসেবে আপডেট হয়েছে।`,
        timer: 1600,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('ত্রুটি', err?.response?.data?.message || 'অনুমোদন করতে সমস্যা হয়েছে।', 'error');
    }
  };

  const { data, isLoading: loading, error: fetchError } = useQuery({
    queryKey: ['leaveRequests', viewerId, debouncedSearch, filters.month, filters.year, activeStatus, page],
    queryFn: () =>
      getLeaveRequests({
        search: debouncedSearch,
        month: filters.month,
        year: filters.year,
        status: activeStatus,
        page,
        limit: PAGE_SIZE,
      }),
    placeholderData: (prev, previousQuery) => (previousQuery?.queryKey[1] === viewerId ? prev : undefined),
  });

  const waLeaveQ = useQuery({
    queryKey: ['waLeaveSession'],
    queryFn: getWhatsAppSessions,
    refetchInterval: (query) => (query.state.data?.sessions?.leave?.connected ? 30000 : 5000),
    retry: false,
  });

  const waConnectAt = useRef(0);
  const waLeaveMut = useMutation({
    mutationFn: () => reconnectWhatsAppSession('leave'),
    onMutate: () => {
      waConnectAt.current = Date.now();
    },
    onError: (err) => {
      Swal.fire({
        title: 'WhatsApp',
        text: err?.response?.data?.message || err.message || 'Connect failed.',
        icon: 'error',
      });
    },
  });

  const waDisconnectMut = useMutation({
    mutationFn: () => disconnectWhatsAppSession('leave'),
    onSuccess: (res) => {
      Swal.fire({
        title: 'WhatsApp',
        text: res?.message || 'Disconnect queued — number will unlink shortly.',
        icon: 'success',
        timer: 2000,
        showConfirmButton: false,
      });
      setTimeout(() => waLeaveQ.refetch(), 4000);
    },
    onError: (err) => {
      Swal.fire({
        title: 'WhatsApp',
        text: err?.response?.data?.message || err.message || 'Disconnect failed.',
        icon: 'error',
      });
    },
  });

  const waLeave = waLeaveQ.data?.sessions?.leave || {};
  const waConnecting =
    waLeaveMut.isPending || (Date.now() - waConnectAt.current < 90000 && !waLeave.connected && !waLeave.hasQr);

  const confirmDisconnectLeave = async () => {
    const r = await Swal.fire({
      title: 'Disconnect WhatsApp?',
      text: `Unlink ${waLeave.account?.number || 'this number'} from the leave sender? Approval notifications will stop until you connect again.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Disconnect',
      cancelButtonText: 'Keep',
    });
    if (r.isConfirmed) waDisconnectMut.mutate();
  };

  const requests = useMemo(() => data?.items || [], [data?.items]);
  const pagination = data?.pagination || { page: 1, total_pages: 1, total_items: requests.length };

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => updateLeaveStatus(id, status),
    onMutate: async ({ id, status }) => {
      const previousQueries = queryClient.getQueriesData({ queryKey: ['leaveRequests', viewerId] });
      setBusyActionId(id);
      queryClient.setQueriesData({ queryKey: ['leaveRequests', viewerId] }, (oldData) => {
        if (!oldData || !Array.isArray(oldData.items)) return oldData;
        return {
          ...oldData,
          items: oldData.items.map((group) => {
            if (String(group.first_id) !== String(id)) return group;
            return {
              ...group,
              status,
              leaves: Array.isArray(group.leaves)
                ? group.leaves.map((leaf) => ({ ...leaf, status }))
                : group.leaves,
            };
          }),
        };
      });
      return { previousQueries };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['leaveRequests'], exact: false });
      await queryClient.refetchQueries({ queryKey: ['leaveRequests'], exact: false, type: 'active' });
      Swal.fire({
        title: t('manageLeaves.updateTitle'),
        text: t('manageLeaves.updateSuccess'),
        icon: 'success',
        timer: 1400,
        showConfirmButton: false,
      });
    },
    onError: (err, _variables, context) => {
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, prevData]) => {
          queryClient.setQueryData(queryKey, prevData);
        });
      }
      Swal.fire({
        title: t('manageLeaves.updateFailedTitle'),
        text: err.message || t('manageLeaves.updateFailed'),
        icon: 'error',
      });
    },
    onSettled: () => {
      setBusyActionId(null);
    },
  });

  const stats = useMemo(
    () =>
      requests.reduce(
        (acc, group) => {
          const currentStatus = String(group.status || '').toLowerCase();
          if (currentStatus === 'pending' || currentStatus === 'primary approved') acc.pending += 1;
          if (currentStatus === 'approved') acc.approved += 1;
          if (currentStatus === 'rejected') acc.rejected += 1;
          acc.total += 1;
          return acc;
        },
        { pending: 0, approved: 0, rejected: 0, total: 0 }
      ),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const base = Array.isArray(requests) ? [...requests] : [];
    base.sort((a, b) => {
      const byPending = statusPriority(a?.status) - statusPriority(b?.status);
      if (byPending !== 0) return byPending;
      return Number(b?.first_id || 0) - Number(a?.first_id || 0);
    });
    return base;
  }, [requests]);

  const handleFilterChange = (event) => {
    setFilters((prev) => ({ ...prev, [event.target.name]: event.target.value }));
  };

  const handleReset = () => {
    setFilters({ search: '', month: DEFAULT_MONTH, year: DEFAULT_YEAR });
    setActiveStatus('All');
    setPage(1);
  };

  const toggleGroup = (groupId) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const openReasonModal = (text) => {
    Swal.fire({
      title: t('manageLeaves.leaveReasonTitle'),
      text: text || t('manageLeaves.noReason'),
      icon: 'info',
      confirmButtonColor: '#2563eb',
    });
  };

  const handleEarlyReturn = async () => {
    if (!earlyReturn || !returnDate) return;
    try {
      setBusyActionId(earlyReturn.leaveId);
      await updateLeaveEndDate(earlyReturn.leaveId, returnDate, returnReason);
      setEarlyReturn(null);
      await queryClient.invalidateQueries({ queryKey: ['leaveRequests'], exact: false });
      await queryClient.refetchQueries({ queryKey: ['leaveRequests'], exact: false, type: 'active' });
      Swal.fire({
        title: 'Updated',
        text: `End date changed to ${returnDate}`,
        icon: 'success',
        timer: 1400,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire({ title: 'Failed', text: err.message, icon: 'error' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleStatusUpdate = async (id, status) => {
    if (statusMutation.isPending || busyActionId) return;

    const actionLabel =
      status === 'Approved'
        ? t('manageLeaves.actionApprove')
        : status === 'Rejected'
          ? t('manageLeaves.actionReject')
          : t('manageLeaves.actionPending');

    const confirmColor = status === 'Approved' ? '#059669' : status === 'Rejected' ? '#dc2626' : '#d97706';

    const result = await Swal.fire({
      title: t('manageLeaves.confirmTitle'),
      text: t('manageLeaves.confirmText', { action: actionLabel }),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: confirmColor,
      confirmButtonText: t('manageLeaves.confirmYes'),
      cancelButtonText: t('manageLeaves.cancel'),
    });

    if (result.isConfirmed) {
      statusMutation.mutate({ id, status });
    }
  };

  const error = fetchError?.response?.data?.message || fetchError?.message;
  const waTone = waLeave.connected ? 'is-online' : waLeave.hasQr ? 'is-qr' : 'is-offline';

  const renderEmployeeCell = (group) => {
    const profileUserId = group.user_info?.id ?? group.user_id;
    const inner = (
      <>
        <ImageWithFallback
          src={group.user_info?.profile_pic ? `/uploads/${group.user_info.profile_pic}` : null}
          fallbackName={group.user_info?.full_name || t('manageLeaves.employeeFallback')}
          className="mlv-avatar"
          width="40px"
          height="40px"
        />
        <div className="mlv-emp-meta">
          <span className="mlv-emp-name">{group.user_info?.full_name || t('manageLeaves.unknownEmployee')}</span>
          <span className="mlv-emp-sub">
            {t('manageLeaves.idLabel')}: {group.user_info?.employee_id || '-'}
          </span>
        </div>
      </>
    );

    if (profileUserId) {
      return (
        <Link
          to={`/profile/${profileUserId}`}
          state={{ from: '/manage-leaves' }}
          className="mlv-employee mlv-employee-link"
          onClick={(event) => event.stopPropagation()}
          title={t('employees.viewProfile', 'View profile')}
        >
          {inner}
        </Link>
      );
    }

    return <div className="mlv-employee">{inner}</div>;
  };

  const renderGroupActions = (group, leaves, hasMultipleRows, isMobile = false) => {
    const isBusy = statusMutation.isPending && busyActionId === group.first_id;
    const isPendingStage = group.status === 'Pending' || group.status === 'Primary Approved';

    if (isPendingStage) {
      return (
        <>
          <button
            type="button"
            className="mlv-act-btn ok"
            title={group.status === 'Primary Approved' ? 'Final Approve' : t('manageLeaves.approve')}
            disabled={isBusy}
            onClick={() => handleStatusUpdate(group.first_id, 'Approved')}
          >
            <i className="fas fa-check" aria-hidden="true" />
            {isMobile && <span>{group.status === 'Primary Approved' ? 'Final Approve' : t('manageLeaves.approve')}</span>}
          </button>
          <button
            type="button"
            className="mlv-act-btn danger"
            title={t('manageLeaves.reject')}
            disabled={isBusy}
            onClick={() => handleStatusUpdate(group.first_id, 'Rejected')}
          >
            <i className="fas fa-xmark" aria-hidden="true" />
            {isMobile && <span>{t('manageLeaves.reject')}</span>}
          </button>
        </>
      );
    }

    return (
      <>
        <button
          type="button"
          className="mlv-act-btn warn"
          title={t('manageLeaves.movePending')}
          disabled={isBusy}
          onClick={() => handleStatusUpdate(group.first_id, 'Pending')}
        >
          <i className="fas fa-rotate-left" aria-hidden="true" />
          {isMobile && <span>{t('manageLeaves.movePending')}</span>}
        </button>
        {group.status === 'Approved' && !hasMultipleRows && (
          <button
            type="button"
            className="mlv-act-btn info"
            title="Short Return"
            disabled={busyActionId === group.first_id}
            onClick={() => {
              const leaf = leaves[0];
              setEarlyReturn({ leaveId: leaf.id, startDate: leaf.start_date, currentEnd: leaf.end_date });
            }}
          >
            <i className="fas fa-calendar-minus" aria-hidden="true" />
            {isMobile && <span>Short Return</span>}
          </button>
        )}
        {group.status === 'Approved' && (
          <a
            href={`/approval/${group.first_id}`}
            target="_blank"
            rel="noreferrer"
            className="mlv-act-btn info"
            title={t('manageLeaves.printApproval')}
          >
            <i className="fas fa-print" aria-hidden="true" />
            {isMobile && <span>Print</span>}
          </a>
        )}
      </>
    );
  };

  return (
    <div className="mlv-shell">
      <header className="mlv-header">
        <div className="mlv-header-copy">
          <h1 className="mlv-title">{t('manageLeaves.heroTitle')}</h1>
          <p className="mlv-subtitle">
            <span>Speed Net Khulna</span>
            <span className="mlv-sep" aria-hidden="true">·</span>
            <span>{moment().format('DD MMMM, YYYY')}</span>
          </p>
        </div>

        <div className="mlv-header-right">
          {!waLeaveQ.isError && waLeave.connected && (
            <button
              type="button"
              className="mlv-wa-chip"
              onClick={() => setShowWaModal(true)}
              title={`Leave WhatsApp connected (${waLeave.account?.number || 'Active'}) — click to manage`}
            >
              <span className="mlv-wa-dot is-online" aria-hidden="true" />
              <span>WhatsApp</span>
              {waLeave.account?.number && (
                <span className="mlv-wa-chip-num">{waLeave.account.number}</span>
              )}
            </button>
          )}

          <div className="mlv-mode-tabs" role="tablist" aria-label="Approval queues">
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'leaves'}
              className={`mlv-mode-tab ${activeSection === 'leaves' ? 'is-active' : ''}`}
              onClick={() => switchSection('leaves')}
            >
              <i className="fas fa-calendar-check" aria-hidden="true" />
              <span>ছুটির আবেদন</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'lateApprovals'}
              className={`mlv-mode-tab ${activeSection === 'lateApprovals' ? 'is-active' : ''}`}
              onClick={() => switchSection('lateApprovals')}
            >
              <i className="fas fa-user-clock" aria-hidden="true" />
              <span>দেরিতে উপস্থিতি</span>
              {pendingLateCount > 0 && <span className="mlv-count-dot">{pendingLateCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'missingOut'}
              className={`mlv-mode-tab ${activeSection === 'missingOut' ? 'is-active' : ''}`}
              onClick={() => switchSection('missingOut')}
            >
              <i className="fas fa-clock-rotate-left" aria-hidden="true" />
              <span>মিসিং আউট-পাঞ্চ</span>
              {pendingMissingOutCount > 0 && <span className="mlv-count-dot">{pendingMissingOutCount}</span>}
            </button>
            {canManageEntitlements && (
              <button
                type="button"
                role="tab"
                aria-selected={activeSection === 'entitlements'}
                className={`mlv-mode-tab ${activeSection === 'entitlements' ? 'is-active' : ''}`}
                onClick={() => switchSection('entitlements')}
              >
                <i className="fas fa-layer-group" aria-hidden="true" />
                <span>ছুটির কোটা</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {activeSection !== 'entitlements' && (
        <section className="mlv-kpi-strip" aria-label="Leave summary">
          <button
            type="button"
            className={`mlv-kpi-btn ${activeSection === 'leaves' && activeStatus === 'All' ? 'is-active' : ''}`}
            onClick={() => {
              switchSection('leaves');
              setActiveStatus('All');
            }}
          >
            <span className="mlv-kpi-label">{t('manageLeaves.total')}</span>
            <strong className="mlv-kpi-value">{stats.total}</strong>
          </button>
          <button
            type="button"
            className={`mlv-kpi-btn ${activeSection === 'leaves' && activeStatus === 'Pending' ? 'is-active' : ''}`}
            onClick={() => {
              switchSection('leaves');
              setActiveStatus('Pending');
            }}
          >
            <span className="mlv-kpi-label">{t('manageLeaves.pending')}</span>
            <strong className="mlv-kpi-value tone-pending">{stats.pending}</strong>
          </button>
          <button
            type="button"
            className={`mlv-kpi-btn ${activeSection === 'leaves' && activeStatus === 'Approved' ? 'is-active' : ''}`}
            onClick={() => {
              switchSection('leaves');
              setActiveStatus('Approved');
            }}
          >
            <span className="mlv-kpi-label">{t('manageLeaves.approved')}</span>
            <strong className="mlv-kpi-value tone-approved">{stats.approved}</strong>
          </button>
          <button
            type="button"
            className={`mlv-kpi-btn ${activeSection === 'leaves' && activeStatus === 'Rejected' ? 'is-active' : ''}`}
            onClick={() => {
              switchSection('leaves');
              setActiveStatus('Rejected');
            }}
          >
            <span className="mlv-kpi-label">{t('manageLeaves.rejected')}</span>
            <strong className="mlv-kpi-value tone-rejected">{stats.rejected}</strong>
          </button>
        </section>
      )}

      {activeSection !== 'entitlements' && !waLeaveQ.isLoading && (!waLeave.connected || waLeave.hasQr || waConnecting) && (
        <section className="mlv-wa-strip" aria-label="Leave WhatsApp notification sender">
          <div className="mlv-wa-left">
            <span className={`mlv-wa-dot ${waTone}`} aria-hidden="true" />
            <div className="mlv-wa-info">
              <strong>Leave WhatsApp</strong>
              <span className={`mlv-wa-state ${waTone}`}>
                {waLeaveQ.isError
                  ? 'Unavailable'
                  : waLeave.state === 'qr' || waLeave.hasQr
                    ? 'Scan QR'
                    : waLeave.state || 'Disconnected'}
              </span>
              {waConnecting && !waLeaveQ.isError && (
                <span className="mlv-wa-note">Starting secure session — QR appears shortly…</span>
              )}
            </div>
            {!waLeave.connected && waLeave.hasQr && waLeave.qr && !waLeaveQ.isError && (
              <div className="mlv-wa-mini-qr">
                <QRCode value={waLeave.qr} size={56} level="M" aria-label="Leave WhatsApp QR" />
              </div>
            )}
          </div>

          <div className="mlv-wa-right">
            {!waLeaveQ.isError && (
              <button
                type="button"
                className="mlv-btn secondary compact"
                disabled={waLeaveMut.isPending || waConnecting}
                onClick={() => waLeaveMut.mutate()}
              >
                <i className={`fas ${waConnecting ? 'fa-spinner fa-spin' : 'fa-sync'}`} aria-hidden="true" />
                <span>{waConnecting ? 'Connecting…' : 'Connect'}</span>
              </button>
            )}
            <button
              type="button"
              className="mlv-btn secondary compact icon-only"
              onClick={() => setShowWaModal(true)}
              title="Open QR details"
              aria-label="Open WhatsApp QR details"
            >
              <i className="fas fa-expand" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {activeSection === 'entitlements' && canManageEntitlements ? (
        <Suspense
          fallback={
            <div className="mlv-empty">
              <i className="fas fa-spinner fa-spin" aria-hidden="true" />
              <p>{t('app.loading', 'Loading...')}</p>
            </div>
          }
        >
          <ManageEntitlements embedded />
        </Suspense>
      ) : activeSection === 'lateApprovals' ? (
        <section className="mlv-panel" aria-label="Late attendance approvals">
          <div className="mlv-toolbar">
            <div className="mlv-toolbar-top">
              <div className="mlv-panel-heading">
                <h2>দেরিতে উপস্থিতি অনুমোদন (Late Approvals)</h2>
                <p>দেরিতে পাঞ্চ করা এমপ্লয়িদের কারণ লিখে অনুমোদন করলে উপস্থিতি Present হবে</p>
              </div>
              <div className="mlv-late-controls">
                <div className="mlv-search-box mlv-late-search">
                  <i className="fas fa-search" aria-hidden="true" />
                  <input
                    type="text"
                    className="mlv-input"
                    placeholder="নাম বা আইডি খুঁজুন..."
                    value={lateSearch}
                    onChange={(e) => setLateSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mlv-status-bar" role="tablist" aria-label="Late approval status filter">
            {LATE_STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={lateStatusFilter === tab.key}
                className={`mlv-status-tab ${lateStatusFilter === tab.key ? 'is-active' : ''}`}
                onClick={() => setLateStatusFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {lateLoading ? (
            <div style={{ padding: '0.5rem 0' }}>
              {[1, 2, 3].map((k) => (
                <div key={k} className="mlv-skeleton-row" />
              ))}
            </div>
          ) : filteredLateItems.length === 0 ? (
            <div className="mlv-empty">
              <i className="fas fa-user-clock" aria-hidden="true" />
              <p>কোনো পেন্ডিং বা দেরির রেকর্ড পাওয়া যায়নি।</p>
            </div>
          ) : (
            <>
              <div className="mlv-table-wrap">
                <table className="mlv-table">
                  <thead>
                    <tr>
                      <th>এমপ্লয়ি</th>
                      <th>তারিখ</th>
                      <th>শিফট ও ইন-টাইম</th>
                      <th>আউট-টাইম</th>
                      <th>স্ট্যাটাস / রিমার্ক</th>
                      <th className="is-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLateItems.map((item) => (
                      <tr key={item.id} className="mlv-main-row">
                        <td>
                          {item.user_id ? (
                            <Link
                              to={`/profile/${item.user_id}`}
                              state={{ from: '/manage-leaves' }}
                              className="mlv-employee mlv-employee-link"
                              title={t('employees.viewProfile', 'View profile')}
                            >
                              <div className="mlv-emp-meta">
                                <span className="mlv-emp-name">{item.full_name}</span>
                                <span className="mlv-emp-sub">
                                  {item.employee_id} · {item.department}
                                </span>
                              </div>
                            </Link>
                          ) : (
                            <div className="mlv-emp-meta">
                              <span className="mlv-emp-name">{item.full_name}</span>
                              <span className="mlv-emp-sub">
                                {item.employee_id} · {item.department}
                              </span>
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="mlv-date-main">{item.attendance_date}</span>
                        </td>
                        <td>
                          <div className="mlv-late-time">{formatClockTime(item.first_in)}</div>
                          <span className="mlv-late-delta">-{item.late_minutes}মি. লেট</span>
                        </td>
                        <td>
                          <span className="mlv-date-main">{formatClockTime(item.last_out)}</span>
                        </td>
                        <td>
                          {item.late_approval_status === 'Approved' ? (
                            <div>
                              <span className="mlv-status is-approved">Present (অনুমোদিত)</span>
                              {item.late_approval_remark && (
                                <div className="mlv-remark-text">{item.late_approval_remark}</div>
                              )}
                              {item.late_approved_by_name && (
                                <div className="mlv-approver-meta">by {item.late_approved_by_name}</div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <span className="mlv-status is-rejected">Absent (অনুমোদন বাকি)</span>
                              {item.late_reason && (
                                <div className="mlv-remark-text">
                                  <strong>এমপ্লয়ির কারণ:</strong> {item.late_reason}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {item.late_approval_status === 'Pending' ? (
                            <button
                              type="button"
                              className="mlv-btn success compact"
                              onClick={() => handleApproveLate(item)}
                            >
                              <i className="fas fa-check" aria-hidden="true" />
                              <span>Accept (Present)</span>
                            </button>
                          ) : (
                            <span className="mlv-status is-approved">Done</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mlv-mobile-list">
                {filteredLateItems.map((item) => (
                  <article key={item.id} className="mlv-mcard">
                    <div className="mlv-mcard-top">
                      <div className="mlv-emp-meta">
                        {item.user_id ? (
                          <Link
                            to={`/profile/${item.user_id}`}
                            state={{ from: '/manage-leaves' }}
                            className="mlv-employee-link"
                          >
                            <span className="mlv-emp-name">{item.full_name}</span>
                          </Link>
                        ) : (
                          <span className="mlv-emp-name">{item.full_name}</span>
                        )}
                        <span className="mlv-emp-sub">
                          {item.employee_id} · {item.department}
                        </span>
                      </div>
                      <span
                        className={`mlv-status ${
                          item.late_approval_status === 'Approved' ? 'is-approved' : 'is-rejected'
                        }`}
                      >
                        {item.late_approval_status === 'Approved' ? 'Present' : 'Absent'}
                      </span>
                    </div>

                    <div className="mlv-mcard-grid">
                      <div className="mlv-mcard-kv">
                        <span className="mlv-mcard-k">তারিখ</span>
                        <span className="mlv-mcard-v">{item.attendance_date}</span>
                      </div>
                      <div className="mlv-mcard-kv">
                        <span className="mlv-mcard-k">ইন-টাইম</span>
                        <span className="mlv-mcard-v">
                          {formatClockTime(item.first_in)}{' '}
                          <span className="mlv-late-delta">(-{item.late_minutes}মি.)</span>
                        </span>
                      </div>
                      <div className="mlv-mcard-kv">
                        <span className="mlv-mcard-k">আউট-টাইম</span>
                        <span className="mlv-mcard-v">{formatClockTime(item.last_out)}</span>
                      </div>
                      {(item.late_reason || item.late_approval_remark) && (
                        <div className="mlv-mcard-kv is-full">
                          <span className="mlv-mcard-k">
                            {item.late_approval_status === 'Approved' ? 'অনুমোদন রিমার্ক' : 'এমপ্লয়ির কারণ'}
                          </span>
                          <span className="mlv-mcard-v">
                            {item.late_approval_status === 'Approved' ? item.late_approval_remark : item.late_reason}
                          </span>
                        </div>
                      )}
                    </div>

                    {item.late_approval_status === 'Pending' && (
                      <div className="mlv-mcard-actions">
                        <button
                          type="button"
                          className="mlv-btn success"
                          onClick={() => handleApproveLate(item)}
                        >
                          <i className="fas fa-check" aria-hidden="true" />
                          <span>Accept (Present করুন)</span>
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      ) : activeSection === 'missingOut' ? (
        <section className="mlv-panel" aria-label="Missing out-punch requests">
          <div className="mlv-toolbar">
            <div className="mlv-toolbar-top">
              <div className="mlv-panel-heading">
                <h2>মিসিং আউট-পাঞ্চ অনুমোদন (Missing Out Requests)</h2>
                <p>অনুমোদন করলে আউট-টাইম ও কর্মঘণ্টা স্বয়ংক্রিয়ভাবে আপডেট হয়ে যাবে</p>
              </div>
              <div className="mlv-late-controls">
                <div className="mlv-search-box mlv-late-search">
                  <i className="fas fa-search" aria-hidden="true" />
                  <input
                    type="text"
                    className="mlv-input"
                    placeholder="নাম, আইডি বা কারণ খুঁজুন..."
                    value={missingOutSearch}
                    onChange={(e) => setMissingOutSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mlv-status-bar" role="tablist" aria-label="Missing out status filter">
            {MISSING_OUT_STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={missingOutFilter === tab.key}
                className={`mlv-status-tab ${missingOutFilter === tab.key ? 'is-active' : ''}`}
                onClick={() => setMissingOutFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {missingOutLoading ? (
            <div style={{ padding: '0.5rem 0' }}>
              {[1, 2, 3].map((k) => (
                <div key={k} className="mlv-skeleton-row" />
              ))}
            </div>
          ) : filteredMissingOutItems.length === 0 ? (
            <div className="mlv-empty">
              <i className="fas fa-clock-rotate-left" aria-hidden="true" />
              <p>কোনো মিসিং আউট-পাঞ্চ অনুরোধ পাওয়া যায়নি।</p>
            </div>
          ) : (
            <>
              <div className="mlv-table-wrap">
                <table className="mlv-table">
                  <thead>
                    <tr>
                      <th>এমপ্লয়ি</th>
                      <th>তারিখ</th>
                      <th>ইন-টাইম</th>
                      <th>আবেদিত আউট</th>
                      <th>কারণ / স্ট্যাটাস</th>
                      <th className="is-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMissingOutItems.map((item) => (
                      <tr key={item.id} className="mlv-main-row">
                        <td>
                          <div className="mlv-emp-meta">
                            <span className="mlv-emp-name">{item.full_name}</span>
                            <span className="mlv-emp-sub">
                              {item.employee_id} · {item.department}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="mlv-date-main">{item.attendance_date}</span>
                        </td>
                        <td>
                          <span className="mlv-late-time">{formatClockTime(item.first_in)}</span>
                        </td>
                        <td>
                          <span className="mlv-date-main">{formatClockTime(item.requested_out_time)}</span>
                        </td>
                        <td>
                          <div className="mlv-remark-text">
                            <strong>কারণ:</strong> {item.reason}
                          </div>
                          {item.status !== 'Pending' && (
                            <div style={{ marginTop: '0.25rem' }}>
                              <span
                                className={`mlv-status ${
                                  item.status === 'Approved' ? 'is-approved' : 'is-rejected'
                                }`}
                              >
                                {item.status}
                              </span>
                              {item.review_remark && (
                                <span className="mlv-remark-text" style={{ marginLeft: '0.4rem' }}>
                                  {item.review_remark}
                                </span>
                              )}
                              {item.reviewed_by_name && (
                                <div className="mlv-approver-meta">by {item.reviewed_by_name}</div>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {item.status === 'Pending' ? (
                            <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                              <button
                                type="button"
                                className="mlv-btn success compact"
                                onClick={() => openMissingOutReview(item, 'approve')}
                              >
                                <i className="fas fa-check" aria-hidden="true" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                className="mlv-btn danger compact"
                                onClick={() => openMissingOutReview(item, 'reject')}
                              >
                                <i className="fas fa-xmark" aria-hidden="true" />
                                <span>Reject</span>
                              </button>
                            </div>
                          ) : (
                            <span className={`mlv-status ${item.status === 'Approved' ? 'is-approved' : 'is-rejected'}`}>
                              {item.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mlv-mobile-list">
                {filteredMissingOutItems.map((item) => (
                  <article key={item.id} className="mlv-mcard">
                    <div className="mlv-mcard-top">
                      <div className="mlv-emp-meta">
                        <span className="mlv-emp-name">{item.full_name}</span>
                        <span className="mlv-emp-sub">
                          {item.employee_id} · {item.department}
                        </span>
                      </div>
                      <span
                        className={`mlv-status ${
                          item.status === 'Approved'
                            ? 'is-approved'
                            : item.status === 'Rejected'
                              ? 'is-rejected'
                              : 'is-pending'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="mlv-mcard-grid">
                      <div className="mlv-mcard-kv">
                        <span className="mlv-mcard-k">তারিখ</span>
                        <span className="mlv-mcard-v">{item.attendance_date}</span>
                      </div>
                      <div className="mlv-mcard-kv">
                        <span className="mlv-mcard-k">ইন-টাইম</span>
                        <span className="mlv-mcard-v">{formatClockTime(item.first_in)}</span>
                      </div>
                      <div className="mlv-mcard-kv">
                        <span className="mlv-mcard-k">আবেদিত আউট</span>
                        <span className="mlv-mcard-v">{formatClockTime(item.requested_out_time)}</span>
                      </div>
                      <div className="mlv-mcard-kv is-full">
                        <span className="mlv-mcard-k">কারণ</span>
                        <span className="mlv-mcard-v">{item.reason}</span>
                      </div>
                      {item.review_remark && (
                        <div className="mlv-mcard-kv is-full">
                          <span className="mlv-mcard-k">রিভিউ রিমার্ক</span>
                          <span className="mlv-mcard-v">{item.review_remark}</span>
                        </div>
                      )}
                    </div>
                    {item.status === 'Pending' && (
                      <div className="mlv-mcard-actions">
                        <button
                          type="button"
                          className="mlv-btn success"
                          onClick={() => openMissingOutReview(item, 'approve')}
                        >
                          <i className="fas fa-check" aria-hidden="true" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          className="mlv-btn danger"
                          onClick={() => openMissingOutReview(item, 'reject')}
                        >
                          <i className="fas fa-xmark" aria-hidden="true" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}

          {reviewingMissingOut && (
            <div
              className="mop-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Review missing out-punch request"
              onClick={(e) => {
                if (e.target === e.currentTarget && !reviewBusy) setReviewingMissingOut(null);
              }}
            >
              <form className="mop-dialog" onSubmit={handleSubmitMissingOutReview}>
                <div className="mop-head">
                  <div className="mop-head-copy">
                    <span className="mop-head-icon" aria-hidden="true">
                      <i className={`fas ${reviewingMissingOut.mode === 'approve' ? 'fa-check' : 'fa-xmark'}`} />
                    </span>
                    <div>
                      <h2 className="mop-title">
                        {reviewingMissingOut.mode === 'approve'
                          ? 'মিসিং আউট-পাঞ্চ অনুমোদন'
                          : 'মিসিং আউট-পাঞ্চ বাতিল'}
                      </h2>
                      <p className="mop-sub">
                        {reviewingMissingOut.item.full_name} ({reviewingMissingOut.item.employee_id}) ·{' '}
                        {reviewingMissingOut.item.attendance_date}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="mop-close"
                    aria-label="Close"
                    disabled={reviewBusy}
                    onClick={() => setReviewingMissingOut(null)}
                  >
                    ×
                  </button>
                </div>

                <div className="mop-body">
                  <div className="mop-card">
                    <div className="mop-meta">
                      <span>ইন-টাইম: <strong>{formatClockTime(reviewingMissingOut.item.first_in)}</strong></span>
                      <span>আবেদিত আউট: <strong>{formatClockTime(reviewingMissingOut.item.requested_out_time)}</strong></span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text)' }}>
                      <strong>এমপ্লয়ির কারণ:</strong> {reviewingMissingOut.item.reason}
                    </div>
                  </div>

                  {reviewingMissingOut.mode === 'approve' && (
                    <div className="mop-form-row">
                      <div className="mop-field">
                        <label className="mop-label" htmlFor="hr-approve-out-time">
                          অনুমোদিত আউট-টাইম (Dhaka)
                        </label>
                        <input
                          id="hr-approve-out-time"
                          type="time"
                          className="mop-input"
                          value={reviewForm.outTime}
                          onChange={(e) => setReviewForm((prev) => ({ ...prev, outTime: e.target.value }))}
                          required
                        />
                      </div>
                      <label className="mop-check">
                        <input
                          type="checkbox"
                          checked={Boolean(reviewForm.nextDay)}
                          onChange={(e) => setReviewForm((prev) => ({ ...prev, nextDay: e.target.checked }))}
                        />
                        <span>পরদিন আউট (নাইট শিফট)</span>
                      </label>
                    </div>
                  )}

                  <div className="mop-field">
                    <label className="mop-label" htmlFor="hr-missing-out-remark">
                      {reviewingMissingOut.mode === 'reject'
                        ? 'বাতিল করার কারণ (বাধ্যতামূলক)'
                        : 'রিমার্ক (ঐচ্ছিক)'}
                    </label>
                    <textarea
                      id="hr-missing-out-remark"
                      className="mop-textarea"
                      maxLength={500}
                      placeholder={
                        reviewingMissingOut.mode === 'reject'
                          ? 'কেন বাতিল করা হলো লিখুন...'
                          : 'যেমন: সুপারভাইজার নিশ্চিত করেছেন'
                      }
                      value={reviewForm.remark}
                      onChange={(e) => setReviewForm((prev) => ({ ...prev, remark: e.target.value }))}
                      required={reviewingMissingOut.mode === 'reject'}
                    />
                  </div>

                  {reviewError && <div className="mop-error">{reviewError}</div>}
                </div>

                <div className="mop-foot">
                  <button
                    type="button"
                    className="mop-btn"
                    disabled={reviewBusy}
                    onClick={() => setReviewingMissingOut(null)}
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    className="mop-btn is-primary"
                    disabled={reviewBusy}
                  >
                    <i className={`fas ${reviewBusy ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true" />
                    <span>
                      {reviewBusy
                        ? 'সংরক্ষণ হচ্ছে...'
                        : reviewingMissingOut.mode === 'approve'
                          ? 'অনুমোদন করুন'
                          : 'বাতিল নিশ্চিত করুন'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      ) : (
        <>
          {error && (
            <div className="mlv-alert" role="alert">
              <i className="fas fa-circle-exclamation" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <section className="mlv-panel" aria-label="Leave requests list">
            <div className="mlv-toolbar">
              <div className="mlv-toolbar-top">
                <div className="mlv-panel-heading">
                  <h2>{t('manageLeaves.listTitle')}</h2>
                  <p>
                    {loading
                      ? t('manageLeaves.loadingData')
                      : `${t('manageLeaves.groupFound', { count: filteredRequests.length })} · Total: ${pagination.total_items}`}
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => e.preventDefault()} className="mlv-filter-row">
                <div className="mlv-search-box">
                  <i className="fas fa-search" aria-hidden="true" />
                  <input
                    type="text"
                    name="search"
                    className="mlv-input"
                    placeholder={t('manageLeaves.searchPlaceholder')}
                    value={filters.search}
                    onChange={handleFilterChange}
                  />
                </div>
                <select name="month" className="mlv-select" value={filters.month} onChange={handleFilterChange}>
                  {Array.from({ length: 12 }, (_, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {moment(idx + 1, 'M').format('MMMM')}
                    </option>
                  ))}
                </select>
                <select name="year" className="mlv-select" value={filters.year} onChange={handleFilterChange}>
                  {Array.from({ length: 6 }, (_, idx) => {
                    const year = new Date().getFullYear() - 3 + idx;
                    return (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    );
                  })}
                </select>
                <button type="button" className="mlv-btn secondary" onClick={handleReset}>
                  <i className="fas fa-rotate" aria-hidden="true" />
                  <span>{t('manageLeaves.reset')}</span>
                </button>
              </form>
            </div>

            <div className="mlv-status-bar" role="tablist" aria-label={t('manageLeaves.errorAria')}>
              {STATUS_TABS.map((status) => (
                <button
                  key={status}
                  type="button"
                  role="tab"
                  aria-selected={activeStatus === status}
                  className={`mlv-status-tab ${activeStatus === status ? 'is-active' : ''}`}
                  onClick={() => setActiveStatus(status)}
                >
                  {statusLabel(status)}
                </button>
              ))}
            </div>

            {loading ? (
              <div style={{ padding: '0.5rem 0' }} aria-busy="true">
                {[1, 2, 3, 4].map((k) => (
                  <div key={k} className="mlv-skeleton-row" />
                ))}
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="mlv-empty">
                <i className="fas fa-folder-open" aria-hidden="true" />
                <p>{t('manageLeaves.noRecords')}</p>
              </div>
            ) : (
              <>
                <div className="mlv-table-wrap">
                  <table className="mlv-table">
                    <thead>
                      <tr>
                        <th className="mlv-expand-cell" />
                        <th>{t('manageLeaves.employee')}</th>
                        <th>{t('manageLeaves.leaveDetails')}</th>
                        <th>{t('manageLeaves.dateRange')}</th>
                        <th>{t('manageLeaves.days')}</th>
                        <th>{t('manageLeaves.status')}</th>
                        <th className="is-right">{t('manageLeaves.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRequests.map((group, index) => {
                        const leaves = Array.isArray(group.leaves) ? group.leaves : [];
                        if (leaves.length === 0) return null;

                        const groupId = `group_${group.first_id || index}`;
                        const isExpanded = Boolean(expandedGroups[groupId]);
                        const hasMultipleRows = leaves.length > 1;
                        const totalDays = leaves.reduce((sum, item) => sum + Number(item.actual_days || 0), 0);
                        const minStart = leaves.reduce(
                          (minDate, current) =>
                            !minDate || new Date(current.start_date) < new Date(minDate) ? current.start_date : minDate,
                          null
                        );
                        const maxEnd = leaves.reduce(
                          (maxDate, current) =>
                            !maxDate || new Date(current.end_date) > new Date(maxDate) ? current.end_date : maxDate,
                          null
                        );
                        const statusClass = getStatusClass(group.status);

                        return (
                          <React.Fragment key={groupId}>
                            <tr
                              className={`mlv-main-row ${hasMultipleRows ? 'is-expandable' : ''} ${
                                isExpanded ? 'is-expanded' : ''
                              }`}
                              onClick={() => hasMultipleRows && toggleGroup(groupId)}
                            >
                              <td className="mlv-expand-cell">
                                {hasMultipleRows ? (
                                  <i
                                    className={`fas fa-chevron-right mlv-expand-icon ${isExpanded ? 'is-open' : ''}`}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <span className="mlv-single-dot" aria-hidden="true" />
                                )}
                              </td>
                              <td>{renderEmployeeCell(group)}</td>
                              <td>
                                <span className="mlv-detail-title">
                                  {hasMultipleRows
                                    ? t('manageLeaves.segments', { count: leaves.length })
                                    : leaves[0].leave_type_name}
                                </span>
                                <button
                                  type="button"
                                  className="mlv-reason-link"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openReasonModal(group.reason);
                                  }}
                                >
                                  {t('manageLeaves.viewReason')}
                                </button>
                              </td>
                              <td>
                                <span className="mlv-date-main">
                                  {moment(minStart).format('DD MMM')} – {moment(maxEnd).format('DD MMM, YYYY')}
                                </span>
                                {hasMultipleRows && (
                                  <span className="mlv-date-sub">
                                    {t('manageLeaves.groupedLines', { count: leaves.length })}
                                  </span>
                                )}
                              </td>
                              <td>
                                <span className="mlv-days-num">{totalDays}</span>
                              </td>
                              <td>
                                <span className={`mlv-status ${statusClass}`}>{statusLabel(group.status)}</span>
                                {(group.primary_approver_name || group.approver_name) && (
                                  <div className="mlv-approver-meta">
                                    {group.primary_approver_name && <div>প্রাথমিক: {group.primary_approver_name}</div>}
                                    {group.approver_name && (
                                      <div>
                                        {group.status === 'Rejected' ? 'বাতিলকারী' : 'চূড়ান্ত'}: {group.approver_name}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }} onClick={(event) => event.stopPropagation()}>
                                <div className="mlv-actions">
                                  {renderGroupActions(group, leaves, hasMultipleRows, false)}
                                </div>
                              </td>
                            </tr>

                            {isExpanded &&
                              leaves.map((leaf) => (
                                <tr key={leaf.id} className="mlv-sub-row">
                                  <td />
                                  <td />
                                  <td>
                                    <div className="mlv-sub-detail">
                                      <span className="mlv-sub-mark" aria-hidden="true" />
                                      <div>
                                        <span className="mlv-detail-title">{leaf.leave_type_name}</span>
                                        {Number(leaf.leave_type_id) === 3 && leaf.half_day_period && (
                                          <span className="mlv-date-sub">{leaf.half_day_period}</span>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td>
                                    <span className="mlv-date-main">
                                      {moment(leaf.start_date).format('DD MMM')} –{' '}
                                      {moment(leaf.end_date).format('DD MMM, YYYY')}
                                    </span>
                                  </td>
                                  <td>
                                    <span className="mlv-days-num">{leaf.actual_days}</span>
                                  </td>
                                  <td />
                                  <td style={{ textAlign: 'right' }}>
                                    {leaf.status === 'Approved' && (
                                      <button
                                        type="button"
                                        className="mlv-act-btn info"
                                        title="Short Return"
                                        disabled={busyActionId === leaf.id}
                                        onClick={() =>
                                          setEarlyReturn({
                                            leaveId: leaf.id,
                                            startDate: leaf.start_date,
                                            currentEnd: leaf.end_date,
                                          })
                                        }
                                      >
                                        <i className="fas fa-calendar-minus" aria-hidden="true" />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mlv-mobile-list">
                  {filteredRequests.map((group, index) => {
                    const leaves = Array.isArray(group.leaves) ? group.leaves : [];
                    if (leaves.length === 0) return null;

                    const groupId = `group_${group.first_id || index}`;
                    const isExpanded = Boolean(expandedGroups[groupId]);
                    const hasMultipleRows = leaves.length > 1;
                    const totalDays = leaves.reduce((sum, item) => sum + Number(item.actual_days || 0), 0);
                    const minStart = leaves.reduce(
                      (minDate, current) =>
                        !minDate || new Date(current.start_date) < new Date(minDate) ? current.start_date : minDate,
                      null
                    );
                    const maxEnd = leaves.reduce(
                      (maxDate, current) =>
                        !maxDate || new Date(current.end_date) > new Date(maxDate) ? current.end_date : maxDate,
                      null
                    );
                    const statusClass = getStatusClass(group.status);

                    return (
                      <article key={groupId} className="mlv-mcard">
                        <div className="mlv-mcard-top">
                          {renderEmployeeCell(group)}
                          <span className={`mlv-status ${statusClass}`}>{statusLabel(group.status)}</span>
                        </div>

                        <div className="mlv-mcard-grid">
                          <div className="mlv-mcard-kv">
                            <span className="mlv-mcard-k">{t('manageLeaves.leaveDetails')}</span>
                            <span className="mlv-mcard-v">
                              {hasMultipleRows
                                ? t('manageLeaves.segments', { count: leaves.length })
                                : leaves[0].leave_type_name}
                            </span>
                            <button
                              type="button"
                              className="mlv-reason-link"
                              onClick={() => openReasonModal(group.reason)}
                            >
                              {t('manageLeaves.viewReason')}
                            </button>
                          </div>

                          <div className="mlv-mcard-kv">
                            <span className="mlv-mcard-k">{t('manageLeaves.days')}</span>
                            <span className="mlv-mcard-v">{totalDays}</span>
                          </div>

                          <div className="mlv-mcard-kv is-full">
                            <span className="mlv-mcard-k">{t('manageLeaves.dateRange')}</span>
                            <span className="mlv-mcard-v">
                              {moment(minStart).format('DD MMM')} – {moment(maxEnd).format('DD MMM, YYYY')}
                            </span>
                          </div>

                          {(group.primary_approver_name || group.approver_name) && (
                            <div className="mlv-mcard-kv is-full">
                              <span className="mlv-mcard-k">অনুমোদন তথ্য</span>
                              <div className="mlv-approver-meta" style={{ marginTop: 0 }}>
                                {group.primary_approver_name && <div>প্রাথমিক: {group.primary_approver_name}</div>}
                                {group.approver_name && (
                                  <div>
                                    {group.status === 'Rejected' ? 'বাতিলকারী' : 'চূড়ান্ত'}: {group.approver_name}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {hasMultipleRows && (
                          <div>
                            <button
                              type="button"
                              className="mlv-mcard-expand"
                              onClick={() => toggleGroup(groupId)}
                              aria-expanded={isExpanded}
                            >
                              <span>{t('manageLeaves.groupedLines', { count: leaves.length })}</span>
                              <i
                                className={`fas fa-chevron-right mlv-expand-icon ${isExpanded ? 'is-open' : ''}`}
                                aria-hidden="true"
                              />
                            </button>

                            {isExpanded && (
                              <div className="mlv-mcard-sublist">
                                {leaves.map((leaf) => (
                                  <div key={leaf.id} className="mlv-mcard-subitem">
                                    <div className="mlv-mcard-submeta">
                                      <strong>
                                        {leaf.leave_type_name}
                                        {Number(leaf.leave_type_id) === 3 && leaf.half_day_period
                                          ? ` (${leaf.half_day_period})`
                                          : ''}
                                      </strong>
                                      <span>
                                        {moment(leaf.start_date).format('DD MMM')} –{' '}
                                        {moment(leaf.end_date).format('DD MMM, YYYY')} · {leaf.actual_days}d
                                      </span>
                                    </div>
                                    {leaf.status === 'Approved' && (
                                      <button
                                        type="button"
                                        className="mlv-act-btn info"
                                        title="Short Return"
                                        disabled={busyActionId === leaf.id}
                                        onClick={() =>
                                          setEarlyReturn({
                                            leaveId: leaf.id,
                                            startDate: leaf.start_date,
                                            currentEnd: leaf.end_date,
                                          })
                                        }
                                      >
                                        <i className="fas fa-calendar-minus" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="mlv-mcard-actions">
                          {renderGroupActions(group, leaves, hasMultipleRows, true)}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {!loading && pagination.total_pages > 1 && (
              <div className="mlv-pagination">
                <span className="mlv-page-info">
                  Page {pagination.page} of {pagination.total_pages}
                </span>
                <div className="mlv-page-btns">
                  <button
                    type="button"
                    className="mlv-btn secondary compact"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="mlv-btn secondary compact"
                    disabled={pagination.page >= pagination.total_pages}
                    onClick={() => setPage((p) => Math.min(pagination.total_pages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {showWaModal && (
        <div
          className="mlv-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowWaModal(false);
          }}
        >
          <div className="mlv-modal is-centered" role="dialog" aria-modal="true" aria-label="Leave WhatsApp connection">
            <button
              type="button"
              className="mlv-modal-close is-corner"
              aria-label="Close dialog"
              onClick={() => setShowWaModal(false)}
            >
              ×
            </button>
            <h3 className="mlv-modal-title">
              <i className="fab fa-whatsapp" style={{ color: '#16a34a' }} aria-hidden="true" />
              <span>Leave WhatsApp Number</span>
            </h3>
            <p className="mlv-modal-sub">HR leave approval sender</p>

            <div className="mlv-modal-status">
              <span className={`mlv-wa-dot ${waTone}`} aria-hidden="true" />
              <strong className={`mlv-wa-state ${waTone}`}>
                {waLeave.connected
                  ? 'Connected'
                  : waLeave.state === 'qr' || waLeave.hasQr
                    ? 'Scan QR to connect'
                    : waLeave.state || 'Disconnected'}
              </strong>
            </div>

            <div className="mlv-modal-account">
              {waLeave.account?.number ? (
                <span>
                  Number: <strong>{waLeave.account.number}</strong>
                  {waLeave.account?.name ? ` (${waLeave.account.name})` : ''}
                </span>
              ) : (
                <span>Number will appear after login</span>
              )}
              {waLeave.lastSeenAt && <span> · last seen {formatDateTime(waLeave.lastSeenAt)}</span>}
            </div>

            {waLeave.error && (
              <div className="mlv-alert" style={{ textAlign: 'left', marginBottom: '1rem' }}>
                <i className="fas fa-circle-exclamation" aria-hidden="true" />
                <span>{waLeave.error}</span>
              </div>
            )}

            {!waLeave.connected && waLeave.hasQr && waLeave.qr ? (
              <div className="mlv-modal-qr">
                <QRCode value={waLeave.qr} size={220} level="M" aria-label="Leave WhatsApp QR" />
                <small>Scan with the office WhatsApp account</small>
              </div>
            ) : !waLeave.connected ? (
              <p className="mlv-modal-sub" style={{ marginBottom: '1rem' }}>
                {waConnecting
                  ? 'Starting secure session — the browser is opening WhatsApp Web, QR appears in about a minute…'
                  : 'Press Connect to generate a fresh QR.'}
              </p>
            ) : null}

            <div className="mlv-modal-actions">
              <button type="button" className="mlv-btn secondary" onClick={() => setShowWaModal(false)}>
                Close
              </button>
              {waLeave.connected && (
                <button
                  type="button"
                  className="mlv-btn secondary"
                  disabled={waDisconnectMut.isPending}
                  onClick={confirmDisconnectLeave}
                >
                  <i className="fas fa-unlink" aria-hidden="true" />
                  <span>Disconnect</span>
                </button>
              )}
              <button
                type="button"
                className="mlv-btn primary"
                disabled={waLeaveMut.isPending || waConnecting}
                onClick={() => waLeaveMut.mutate()}
              >
                <i className={`fas ${waConnecting ? 'fa-spinner fa-spin' : 'fa-sync'}`} aria-hidden="true" />
                <span>{waConnecting ? 'Connecting…' : waLeave.connected ? 'Reconnect' : 'Connect'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {earlyReturn && (
        <div
          className="mlv-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && busyActionId !== earlyReturn?.leaveId) {
              setEarlyReturn(null);
            }
          }}
        >
          <div className="mlv-modal" role="dialog" aria-modal="true" aria-label="Short return">
            <div className="mlv-modal-head">
              <div>
                <h3 className="mlv-modal-title">
                  <i className="fas fa-calendar-minus" style={{ color: 'var(--brand)' }} aria-hidden="true" />
                  <span>{t('manageLeaves.shortReturnTitle', 'Short Return')}</span>
                </h3>
                <p className="mlv-modal-sub">
                  {t('manageLeaves.shortReturnSubtitle', 'Set the actual return date for this leave.')}
                </p>
              </div>
              <button
                type="button"
                className="mlv-modal-close"
                aria-label="Close dialog"
                onClick={() => setEarlyReturn(null)}
                disabled={busyActionId === earlyReturn?.leaveId}
              >
                ×
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!returnDate) {
                  Swal.fire({ title: 'Error', text: 'Please select a return date', icon: 'warning' });
                  return;
                }
                handleEarlyReturn();
              }}
            >
              <div className="mlv-modal-field">
                <span className="mlv-modal-label">{t('manageLeaves.currentPeriod', 'Current Period')}</span>
                <div className="mlv-period-box">
                  {moment(earlyReturn.startDate).format('DD MMM')} – {moment(earlyReturn.currentEnd).format('DD MMM, YYYY')}
                </div>
              </div>

              <div className="mlv-modal-field">
                <label className="mlv-modal-label" htmlFor="mlv-return-date">
                  {t('manageLeaves.actualReturnDate', 'Actual Return Date')}
                </label>
                <input
                  id="mlv-return-date"
                  type="date"
                  className="mlv-input"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  min={earlyReturn.startDate}
                  max={earlyReturn.currentEnd}
                  required
                />
              </div>

              <div className="mlv-modal-field">
                <label className="mlv-modal-label" htmlFor="mlv-return-reason">
                  {t('manageLeaves.reasonOptional', 'Reason (optional)')}
                </label>
                <textarea
                  id="mlv-return-reason"
                  className="mlv-input"
                  rows="2"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder={t('manageLeaves.reasonPlaceholder', 'e.g. Employee returned early')}
                />
              </div>

              <div className="mlv-modal-actions">
                <button
                  type="button"
                  className="mlv-btn secondary"
                  onClick={() => setEarlyReturn(null)}
                  disabled={busyActionId === earlyReturn?.leaveId}
                >
                  {t('manageLeaves.cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="mlv-btn primary"
                  disabled={busyActionId === earlyReturn?.leaveId}
                >
                  {busyActionId === earlyReturn?.leaveId
                    ? t('manageLeaves.saving', 'Saving...')
                    : t('manageLeaves.confirm', 'Confirm')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManageLeaves;
