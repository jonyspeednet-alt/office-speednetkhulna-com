import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { 
  createSupportTicket, getSupportDashboard, getSupportTickets, searchSupportCustomers, 
  syncMikrotikCustomers, updateSupportTicket, deleteSupportTicket, getTicketComments, addTicketComment, getCustomerComments, saveVerificationCall, getSmsTemplates, 
  createSmsTemplate, updateSmsTemplate, deleteSmsTemplate, sendSmsPortal 
} from '../services/supportService';
import { notify } from '../utils/notify';
import { BRANCHES } from '../constants/branches';
import '../styles/SupportTickets.css';

// Support Office/Branch options — Head Office + 4 branches (from BRANCHES constant)
// Corporate Office = Head Office, displayed as "Head Office (Corporate Office)"
const SUPPORT_OFFICES = BRANCHES.map((b) => ({
  ...b,
  displayName: b.code === 'CO' ? 'Head Office (Corporate Office)' : b.name
}));

const DEFAULT_CATEGORIES = [
  { id: 1, name: 'camera_problem', name_bn: 'Camera Problem' },
  { id: 2, name: 'dhcp_connection', name_bn: 'DHCP Connection' },
  { id: 3, name: 'line_open', name_bn: 'Line open' },
  { id: 4, name: 'new_connection', name_bn: 'New Connection' },
  { id: 5, name: 'no_connection', name_bn: 'No Connection' },
  { id: 6, name: 'onu_loss', name_bn: 'ONU LOSS' },
  { id: 7, name: 'pon_blink_db_high', name_bn: 'PON Blink / DB High Issue' },
  { id: 8, name: 'frequently_disconnect', name_bn: 'Frequently Disconnect' },
  { id: 9, name: 'others', name_bn: 'Others' },
  { id: 10, name: 'pc_connect', name_bn: 'PC Connect' },
  { id: 11, name: 're_connect', name_bn: 'Re-Connect' },
  { id: 12, name: 'qc_support', name_bn: 'QC Support' },
  { id: 13, name: 'password_change', name_bn: 'Password Change' },
  { id: 14, name: 'router_configure', name_bn: 'Router Configure' },
  { id: 15, name: 'shifting_connection', name_bn: 'Shifting Connection' },
  { id: 16, name: 'tv_issue', name_bn: 'TV issue' },
  { id: 17, name: 'slow_connection', name_bn: 'Slow Connection' },
  { id: 18, name: 'on_call_support', name_bn: 'On Call Support' },
];

const STATUS = { 
  new: 'Pending', 
  assigned: 'Processing', 
  in_progress: 'Processing', 
  waiting_customer: 'Pending', 
  waiting_vendor: 'Vendor', 
  resolved: 'Solved', 
  verification_pending: 'Verification', 
  closed: 'Closed', 
  reopened: 'Reopened', 
  cancelled: 'Cancelled' 
};

const TERMINAL_STATUSES = ['closed','resolved','cancelled'];
const isTerminalStatus = (s) => TERMINAL_STATUSES.includes(s);

const getStatusBadge = (status) => {
  if (['closed','resolved'].includes(status)) return { label: 'Solved', cls: 'badge-status-solved' };
  if (['new','waiting_customer','reopened'].includes(status)) return { label: 'Pending', cls: 'badge-status-pending' };
  if (['assigned','in_progress','verification_pending','waiting_vendor'].includes(status)) return { label: 'Processing', cls: 'badge-status-processing' };
  return { label: STATUS[status] || status, cls: 'badge-status-processing' };
};


const fmt = (v) => v ? new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
const fmtDateOnly = (v) => v ? new Date(v).toISOString().split('T')[0] : '';
const getCustomerShortName = (pppoe) => {
  const raw = String(pppoe || '').trim();
  if (!raw) return 'Unknown';
  const beforeAt = raw.split('@')[0];
  const nameOnly = beforeAt.replace(/[0-9]+$/g, '').replace(/[^A-Za-z]+$/g, '');
  return nameOnly || beforeAt || 'Unknown';
};

const SupportTickets = () => {
  const qc = useQueryClient();

  const FILTER_KEY = 'supportFilters_v1';
  const loadFilters = () => {
    try { const s = JSON.parse(localStorage.getItem(FILTER_KEY) || 'null'); return s || {}; } catch { return {}; }
  };
  const initFilters = loadFilters();
  // Selected Tab Filter: 'all', 'pending', 'processing', 'solved', 'my', 'history', 'sms'
  const [activeTab, setActiveTab] = useState(initFilters.activeTab || 'all');

  // Filter Bar State (matching screenshot inputs) — persisted
  const [selectedCategory, setSelectedCategory] = useState(initFilters.selectedCategory || '');
  const [selectedZone, setSelectedZone] = useState(initFilters.selectedZone || '');
  const [selectedAssignee, setSelectedAssignee] = useState(initFilters.selectedAssignee || '');
  const [selectedCreator, setSelectedCreator] = useState(initFilters.selectedCreator || '');
  const [selectedStatus, setSelectedStatus] = useState(initFilters.selectedStatus || '');
  const [selectedPriority, setSelectedPriority] = useState(initFilters.selectedPriority || '');
  const [searchByOption, setSearchByOption] = useState(initFilters.searchByOption || 'username');
  const [fromDate, setFromDate] = useState(initFilters.fromDate || '');
  const [toDate, setToDate] = useState(initFilters.toDate || '');
  const [complaintNo, setComplaintNo] = useState(initFilters.complaintNo || '');
  const [searchQuery, setSearchQuery] = useState(initFilters.searchQuery || '');
  useEffect(() => {
    const data = { selectedCategory, selectedZone, selectedAssignee, selectedCreator, selectedStatus, selectedPriority, searchByOption, fromDate, toDate, complaintNo, searchQuery, activeTab };
    localStorage.setItem(FILTER_KEY, JSON.stringify(data));
  }, [selectedCategory, selectedZone, selectedAssignee, selectedCreator, selectedStatus, selectedPriority, searchByOption, fromDate, toDate, complaintNo, searchQuery, activeTab]);

  // Bulk action & Pagination
  const [bulkAction, setBulkAction] = useState('');
  const [selectedTickets, setSelectedTickets] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Modals
  const [showNewTicketModal, setShowNewTicketModal] = useState(false);
  const [editingTicket, setEditingTicket] = useState(null);
  const [verifyingTicket, setVerifyingTicket] = useState(null);

  // New Ticket State
  const [lookup, setLookup] = useState('');
  const [matches, setMatches] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [form, setForm] = useState({
    category_id: '', subject: '', description: '', priority: 'medium', 
    source: 'phone', connection_type: 'Fiber', office_name: 'Corporate Office', send_sms: true,
    complaint_no: ''
  });

  // Edit / Re-Assign State
  const [viewingTicket, setViewingTicket] = useState(null);
  const [commentTab, setCommentTab] = useState('ticket');
  const [newComment, setNewComment] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState('all');
  const [closingTicket, setClosingTicket] = useState(null);
  const [closingNote, setClosingNote] = useState('');
  const timelineRef = React.useRef(null);
  useEffect(() => {
    if (timelineRef.current && commentTab === 'ticket' && viewingTicket) {
      const el = timelineRef.current;
      // scroll to bottom to show recent changes
      setTimeout(() => { el.scrollTop = el.scrollHeight; }, 50);
    }
  }, [viewingTicket, commentTab, timelineFilter]);
  const [editForm, setEditForm] = useState({
    status: '', assigned_to: '', priority: '', category_id: '', description: '', note: '', send_sms: true
  });

  // Verification Form State
  const [verifyForm, setVerifyForm] = useState({
    q1_technical: true, q2_media: true, q3_customercare: true, q4_payment: true,
    q5_service_satisfaction: true, q6_time_satisfaction: true, q7_technician_behavior: true,
    feedback_remarks: ''
  });

  // SMS Portal & Template Creator State
  const [smsRecipient, setSmsRecipient] = useState('');
  const [smsSelectedTemplate, setSmsSelectedTemplate] = useState('');
  const [smsBody, setSmsBody] = useState('');
  const [newTemplate, setNewTemplate] = useState({ template_name: '', template_type: 'Custom', message_body: '' });
  const [showCreateTemplateModal, setShowCreateTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [viewingTemplate, setViewingTemplate] = useState(null);

  // Queries
  const dashboard = useQuery({
    queryKey: ['supportDashboard', selectedZone],
    queryFn: () => getSupportDashboard({ office: selectedZone })
  });

  const filterParams = useMemo(() => {
    let statusFilter = selectedStatus === 'closed' ? 'closed,resolved' : selectedStatus;
    if (activeTab === 'pending') statusFilter = 'new,waiting_customer,reopened';
    else if (activeTab === 'processing') statusFilter = 'assigned,in_progress,waiting_vendor,verification_pending';
    else if (activeTab === 'solved') statusFilter = 'closed,resolved';
    else if (activeTab === 'my') {
      try {
        const u = JSON.parse(localStorage.getItem('user') || 'null');
        const uid = u?.id || u?.userId || u?.user_id;
        const uname = u?.full_name || u?.name || '';
        // prefer exact id match via assignee numeric, fallback to name
        if (uid) statusFilter = statusFilter; // keep status, assignee handled below
      } catch {}
    }

    let assigneeFilter = selectedAssignee;
    let myUserId = '';
    if (activeTab === 'my') {
      try {
        const u = JSON.parse(localStorage.getItem('user') || 'null');
        const uid = String(u?.id || u?.userId || u?.user_id || '').trim();
        if (uid && /^\d+$/.test(uid)) myUserId = uid;
        else assigneeFilter = String(u?.full_name || u?.name || assigneeFilter || '').trim();
      } catch {}
      // for My Tickets: use myUserId (assigned OR created), ignore separate assignee/creator filters
      if (myUserId) assigneeFilter = '';
    }

    return {
      status: statusFilter,
      category_id: selectedCategory,
      office: selectedZone,
      zone: selectedZone,
      assignee: assigneeFilter,
      creator: activeTab === 'my' ? '' : selectedCreator,
      myUserId: myUserId,
      priority: selectedPriority,
      searchBy: searchByOption,
      q: searchQuery,
      complaintNo: complaintNo,
      complaint_no: complaintNo,
      fromDate,
      toDate,
    };
  }, [activeTab, selectedStatus, selectedCategory, selectedZone, selectedAssignee, selectedCreator, selectedPriority, searchByOption, searchQuery, complaintNo, fromDate, toDate]);

  const queryParams = useMemo(() => ({ ...filterParams, page: currentPage, limit: pageSize }), [filterParams, currentPage]);

  // reset to page 1 only when filters (not pagination) change
  const filterKey = JSON.stringify(filterParams);
  useEffect(() => { setCurrentPage(1); }, [filterKey]);

  const tickets = useQuery({
    queryKey: ['supportTickets', queryParams],
    queryFn: () => getSupportTickets(queryParams),
    keepPreviousData: true
  });

  const smsTemplates = useQuery({
    queryKey: ['smsTemplates'],
    queryFn: getSmsTemplates,
    enabled: activeTab === 'sms'
  });

  // Mutations
  const createMut = useMutation({
    mutationFn: createSupportTicket,
    onSuccess: () => {
      notify.success('Support ticket created successfully.');
      setShowNewTicketModal(false);
      setSelectedCustomer(null); setLookup(''); setMatches([]);
      setForm({ category_id: '', subject: '', description: '', priority: 'medium', source: 'phone', connection_type: 'Fiber', office_name: 'Corporate Office', send_sms: true, complaint_no: '' });
      qc.invalidateQueries({ queryKey: ['supportTickets'] });
      qc.invalidateQueries({ queryKey: ['supportDashboard'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to create ticket.')
  });

  const updateMut = useMutation({
    mutationFn: ({ id, data }) => updateSupportTicket(id, data),
    onSuccess: () => {
      notify.success('Ticket updated / Re-assigned successfully.');
      setEditingTicket(null);
      qc.invalidateQueries({ queryKey: ['supportTickets'] });
      qc.invalidateQueries({ queryKey: ['supportDashboard'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to update.')
  });

  const deleteMut = useMutation({
    mutationFn: deleteSupportTicket,
    onSuccess: () => {
      notify.success('Ticket deleted successfully.');
      qc.invalidateQueries({ queryKey: ['supportTickets'] });
      qc.invalidateQueries({ queryKey: ['supportDashboard'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to delete ticket.')
  });

  const verifyMut = useMutation({
    mutationFn: saveVerificationCall,
    onSuccess: () => {
      notify.success('Verification call saved successfully.');
      setVerifyingTicket(null);
      qc.invalidateQueries({ queryKey: ['supportTickets'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to save verification.')
  });

  const ticketCommentsQ = useQuery({
    queryKey: ['ticketComments', viewingTicket?.id],
    queryFn: () => getTicketComments(viewingTicket.id),
    enabled: !!viewingTicket?.id,
  });
  useEffect(() => {
    if (timelineRef.current && ticketCommentsQ.data?.timeline) {
      setTimeout(() => { timelineRef.current.scrollTop = timelineRef.current.scrollHeight; }, 80);
    }
  }, [ticketCommentsQ.data?.timeline]);
  const customerCommentsQ = useQuery({
    queryKey: ['customerComments', viewingTicket?.customer_id],
    queryFn: () => getCustomerComments(viewingTicket.customer_id),
    enabled: !!viewingTicket?.customer_id,
  });
  const addCommentMut = useMutation({
    mutationFn: ({ id, data }) => addTicketComment(id, data),
    onSuccess: () => {
      notify.success('Comment added.');
      setNewComment('');
      qc.invalidateQueries({ queryKey: ['ticketComments', viewingTicket?.id] });
      qc.invalidateQueries({ queryKey: ['customerComments', viewingTicket?.customer_id] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to add comment.')
  });

  const sendSmsMut = useMutation({
    mutationFn: sendSmsPortal,
    onSuccess: () => {
      notify.success('SMS sent successfully!');
      setSmsBody(''); setSmsRecipient('');
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to send SMS.')
  });

  const createTemplateMut = useMutation({
    mutationFn: createSmsTemplate,
    onSuccess: () => {
      notify.success('SMS Template created successfully!');
      setShowCreateTemplateModal(false);
      setNewTemplate({ template_name: '', template_type: 'Custom', message_body: '' });
      qc.invalidateQueries({ queryKey: ['smsTemplates'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to create template.')
  });

  const deleteTemplateMut = useMutation({
    mutationFn: deleteSmsTemplate,
    onSuccess: () => {
      notify.success('Template deleted.');
      qc.invalidateQueries({ queryKey: ['smsTemplates'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to delete.')
  });

  const updateTemplateMut = useMutation({
    mutationFn: ({ id, data }) => updateSmsTemplate(id, data),
    onSuccess: () => {
      notify.success('Template updated.');
      setEditingTemplate(null);
      qc.invalidateQueries({ queryKey: ['smsTemplates'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || 'Failed to update template.')
  });

  // Customer search debounce
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (lookup.trim().length < 2) return setMatches([]);
      try { setMatches(await searchSupportCustomers(lookup)); } catch { setMatches([]); }
    }, 350);
    return () => clearTimeout(timer);
  }, [lookup]);

  const categories = (dashboard.data?.categories && dashboard.data.categories.length > 0) 
    ? dashboard.data.categories 
    : DEFAULT_CATEGORIES;
  const technicians = dashboard.data?.technicians || [];

  // server pagination: support both legacy array and new {rows,total} shape
  const ticketsPayload = tickets.data;
  const isPaginated = ticketsPayload && typeof ticketsPayload === 'object' && Array.isArray(ticketsPayload.rows);
  const rawTicketsList = isPaginated ? ticketsPayload.rows : (Array.isArray(ticketsPayload) ? ticketsPayload : []);
  const serverTotal = isPaginated ? Number(ticketsPayload.total || 0) : rawTicketsList.length;
  const counts = dashboard.data?.counts || {};
  const totalTickets = Number(dashboard.data?.totalTickets) || serverTotal || 0;
  const pendingTickets = (Number(counts.new || 0) + Number(counts.waiting_customer || 0) + Number(counts.reopened || 0)) || rawTicketsList.filter(t => ['new','waiting_customer','reopened'].includes(t.status)).length;
  const processingTickets = (Number(counts.in_progress || 0) + Number(counts.assigned || 0) + Number(counts.verification_pending || 0) + Number(counts.waiting_vendor || 0)) || rawTicketsList.filter(t => ['in_progress','assigned','verification_pending','waiting_vendor'].includes(t.status)).length;
  const solvedTickets = (Number(counts.closed || 0) + Number(counts.resolved || 0)) || rawTicketsList.filter(t => ['closed','resolved'].includes(t.status)).length;

  const myTicketsCount = (() => {
    try {
      const userStr = localStorage.getItem('user') || '';
      const user = userStr ? JSON.parse(userStr) : null;
      const uid = user?.id || user?.userId || user?.user_id;
      if (uid) {
        // dashboard has no per-user count; count current page as hint, server should filter if activeTab==='my'
        const c = rawTicketsList.filter(t => String(t.assigned_to) === String(uid)).length;
        return isPaginated ? c + (serverTotal > rawTicketsList.length ? '+' : '') : c;
      }
    } catch {}
    return 0;
  })();

  const formatResponseTime = (seconds) => {
    const total = Number(seconds || 0);
    if (!total) return '-';
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
  };


  const handleResetFilters = () => {
    localStorage.removeItem(FILTER_KEY);
    setActiveTab('all');
    setSelectedCategory('');
    setSelectedZone('');
    setSelectedAssignee('');
    setSelectedCreator('');
    setSelectedStatus('');
    setSelectedPriority('');
    setSearchByOption('username');
    setFromDate('');
    setToDate('');
    setComplaintNo('');
    setSearchQuery('');
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    if (!selectedCustomer) return notify.error('Please select a customer first.');
    if (!form.office_name) return notify.error('Please select Office / Branch.');
    if (!form.category_id) return notify.error('Please select a problem category.');
    if (!String(form.subject || '').trim()) return notify.error('Please enter a subject.');
    createMut.mutate({ ...form, customer_id: selectedCustomer.id });
  };

  const openEditModal = (t) => {
    if (isTerminalStatus(t.status)) {
      notify.error(`Ticket ${t.ticket_no} is ${t.status} (Solved/Closed). Please Reopen first to edit/re-assign.`);
      return;
    }
    setEditingTicket(t);
    setEditForm({
      status: t.status,
      assigned_to: t.assigned_to || '',
      priority: t.priority || 'medium',
      category_id: t.category_id || '',
      description: t.description || '',
      note: '',
      send_sms: true
    });
  };

  const handleReopen = (t) => {
    if (!window.confirm(`Reopen ticket ${t.ticket_no}? It will become Pending and can be re-assigned.`)) return;
    updateMut.mutate({ id: t.id, data: { status: 'reopened', note: 'Reopened from UI' } });
  };

  const handleEditSubmit = () => {
    if (!editingTicket) return;
    updateMut.mutate({ id: editingTicket.id, data: editForm });
  };

  const exportToExcel = () => {
    // use server-paginated shape: rawTicketsList is current page, but export should warn if not full
    const dataList = rawTicketsList || [];
    if (!dataList.length) return notify.error('No data to export.');
    if (isPaginated && serverTotal > dataList.length) {
      notify.error(`Exporting current page only (${dataList.length}/${serverTotal}). Use filters to narrow or contact admin for full export.`);
    }

    let csvContent = "Ticket No,ID / Account,Customer Name,Mobile,Complaint Number,Office,Problem,Priority,Complaint Time,Created By,Status,Assign To\n";
    const esc = (v) => {
      const s = String(v ?? '').replace(/"/g, '""');
      return /[",\n]/.test(s) ? `"${s}"` : s;
    };
    dataList.forEach(row => {
      const tNo = row.ticket_no || '';
      const user = row.pppoe_username || '';
      const name = row.customer_snapshot?.name || row.customer_name || 'Customer';
      const phone = row.phone || '';
      const compNo = row.complaint_no || tNo;
      const zone = row.office_name || row.zone || 'Corporate Office';
      const prob = row.category_name || row.subject || '';
      const prio = row.priority || 'Normal';
      const time = fmt(row.created_at);
      const creator = row.created_by_name || 'admin';
      const stat = row.status;
      const assign = row.assigned_to_name || row.assigned_to || 'Unassigned';
      csvContent += [tNo,user,name,phone,compNo,zone,prob,prio,time,creator,stat,assign].map(esc).join(',') + '\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const encodedUri = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Support_Tickets_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(encodedUri), 1000);
  };

  // server-side pagination: current page is already server-filtered
  const paginatedList = rawTicketsList;
  const totalItems = serverTotal;
  const totalPages = isPaginated ? (ticketsPayload.totalPages || Math.ceil(totalItems / pageSize) || 1) : Math.ceil(totalItems / pageSize) || 1;

  return (
    <div className="support-page p-4">
      {/* 1. Header Section */}
      <div className="support-header-section">
        <div>
          <h2 className="support-main-title">
            <i className="fas fa-headset text-primary" /> Support & Ticket Management
          </h2>
          <p className="support-sub-title">Manage, assign and resolve customer support tickets</p>
        </div>
        <div className="support-breadcrumbs">
          <span>Dashboard</span> / <span className="text-dark fw-bold">Support & Ticketing</span>
        </div>
      </div>

      {/* 2. Top Filter Nav Pills & Action Button */}
      <div className="support-nav-pills-row">
        <div className="nav-pills-group">
          <button 
            className={`pill-btn ${activeTab === 'all' ? 'active' : ''}`}
            onClick={() => { setActiveTab('all'); handleResetFilters(); }}
          >
            <i className="fas fa-layer-group text-primary" /> All Tickets 
            <span className="pill-badge blue">{totalTickets}</span>
          </button>
          <button 
            className={`pill-btn ${activeTab === 'pending' ? 'active' : ''}`}
            onClick={() => setActiveTab('pending')}
          >
            <i className="fas fa-hourglass-half text-warning" /> Pending 
            <span className="pill-badge red">{pendingTickets}</span>
          </button>
          <button 
            className={`pill-btn ${activeTab === 'processing' ? 'active' : ''}`}
            onClick={() => setActiveTab('processing')}
          >
            <i className="fas fa-cog text-orange" /> Processing 
            <span className="pill-badge orange">{processingTickets}</span>
          </button>
          <button 
            className={`pill-btn ${activeTab === 'solved' ? 'active' : ''}`}
            onClick={() => setActiveTab('solved')}
          >
            <i className="fas fa-check-circle text-success" /> Solved 
            <span className="pill-badge green">{solvedTickets}</span>
          </button>
          <button 
            className={`pill-btn ${activeTab === 'my' ? 'active' : ''}`}
            onClick={() => setActiveTab('my')}
          >
            <i className="fas fa-user-check text-indigo" /> My Tickets 
            <span className="pill-badge indigo">{myTicketsCount}</span>
          </button>
          <button 
            className={`pill-btn ${activeTab === 'sms' ? 'active' : ''}`}
            onClick={() => setActiveTab('sms')}
          >
            <i className="fas fa-comment-sms text-info" /> SMS Portal
          </button>
        </div>

        <button className="btn-open-new-ticket" onClick={() => setShowNewTicketModal(true)}>
          <i className="fas fa-plus" /> Open New Ticket
        </button>
      </div>

      {/* 3. 5 Stats Cards Grid */}
      <div className="row g-3 mb-4">
        <div className="col-12 col-sm-6 col-lg">
          <div className="support-stat-card">
            <div className="stat-icon-wrapper blue">
              <i className="fas fa-file-lines" />
            </div>
            <div className="stat-info">
              <span className="stat-label">Total Tickets</span>
              <span className="stat-val">{totalTickets}</span>
              <span className="stat-subtext">This Month</span>
            </div>
          </div>
        </div>

        <div className="col-12 col-sm-6 col-lg">
          <div className="support-stat-card">
            <div className="stat-icon-wrapper orange">
              <i className="fas fa-hourglass-start" />
            </div>
            <div className="stat-info">
              <span className="stat-label">Pending Tickets</span>
              <span className="stat-val">{pendingTickets}</span>
              <span className="stat-subtext">Awaiting Response</span>
            </div>
          </div>
        </div>

        <div className="col-12 col-sm-6 col-lg">
          <div className="support-stat-card">
            <div className="stat-icon-wrapper amber">
              <i className="fas fa-gear" />
            </div>
            <div className="stat-info">
              <span className="stat-label">Processing Tickets</span>
              <span className="stat-val">{processingTickets}</span>
              <span className="stat-subtext">In Progress</span>
            </div>
          </div>
        </div>

        <div className="col-12 col-sm-6 col-lg">
          <div className="support-stat-card">
            <div className="stat-icon-wrapper green">
              <i className="fas fa-circle-check" />
            </div>
            <div className="stat-info">
              <span className="stat-label">Solved Tickets</span>
              <span className="stat-val">{solvedTickets}</span>
              <span className="stat-subtext">This Month</span>
            </div>
          </div>
        </div>

        <div className="col-12 col-sm-6 col-lg">
          <div className="support-stat-card">
            <div className="stat-icon-wrapper purple">
              <i className="fas fa-clock-rotate-left" />
            </div>
            <div className="stat-info">
              <span className="stat-label">Avg. Response Time</span>
              <span className="stat-val">{formatResponseTime(dashboard.data?.avgResponseSeconds)}</span>
              <span className="stat-subtext">This Month</span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Comprehensive Search & Filter Control Panel */}
      <div className="support-filters-panel">
        <div className="row g-3 align-items-end">
          {/* Row 1 */}
          <div className="col-12 col-md-3">
            <label className="filter-group-label">Support Category</label>
            <select className="form-select filter-select" value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)}>
              <option value="">Select Category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name_bn || c.name}</option>)}
            </select>
          </div>

          <div className="col-12 col-md-2">
            <label className="filter-group-label">Office / Branch</label>
            <select className="form-select filter-select" value={selectedZone} onChange={(e) => setSelectedZone(e.target.value)}>
              <option value="">Select Office</option>
              {SUPPORT_OFFICES.map((b) => (
                <option key={b.code} value={b.name}>{b.displayName}</option>
              ))}
            </select>
          </div>

          <div className="col-12 col-md-3">
            <label className="filter-group-label">Solved By (Assign To)</label>
            <select className="form-select filter-select" value={selectedAssignee} onChange={(e) => setSelectedAssignee(e.target.value)}>
              <option value="">Select Assignee</option>
              {technicians.map(t => (
                <option key={t.id} value={t.full_name || t.name}>{t.full_name || t.name}</option>
              ))}
            </select>
          </div>

          <div className="col-12 col-md-2">
            <label className="filter-group-label">Created By</label>
            <input className="form-control filter-input" placeholder="Creator name/ID" value={selectedCreator} onChange={(e) => setSelectedCreator(e.target.value)} />
          </div>

          <div className="col-12 col-md-2">
            <button className="btn-reset-filters" onClick={handleResetFilters}>
              Reset Filters <i className="fas fa-rotate-left" />
            </button>
          </div>

          {/* Row 2 */}
          <div className="col-12 col-md-3">
            <label className="filter-group-label">Status</label>
            <select className="form-select filter-select" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value)}>
              <option value="">Select Status</option>
              <option value="new">Pending (new / reopened / waiting_customer)</option>
              <option value="assigned">Processing (assigned / in_progress)</option>
              <option value="waiting_vendor">Waiting Vendor</option>
              <option value="verification_pending">Verification Pending</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Solved (closed)</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="col-12 col-md-2">
            <label className="filter-group-label">Priority</label>
            <select className="form-select filter-select" value={selectedPriority} onChange={(e) => setSelectedPriority(e.target.value)}>
              <option value="">Select Priority</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div className="col-12 col-md-3">
            <label className="filter-group-label">Search By</label>
            <select className="form-select filter-select" value={searchByOption} onChange={(e) => setSearchByOption(e.target.value)}>
              <option value="username">User Name / ID</option>
              <option value="phone">Mobile Number</option>
              <option value="customer_name">Customer Name</option>
            </select>
          </div>

          <div className="col-12 col-md-2">
            <label className="filter-group-label">From Date</label>
            <input type="date" className="form-control filter-input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>

          <div className="col-12 col-md-2">
            <label className="filter-group-label">To Date</label>
            <input type="date" className="form-control filter-input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>

          {/* Row 3 */}
          <div className="col-12 col-md-5">
            <label className="filter-group-label">Complaint Number</label>
            <input 
              type="text" 
              className="form-control filter-input" 
              placeholder="Type complaint number to filter"
              value={complaintNo}
              onChange={(e) => setComplaintNo(e.target.value)}
            />
          </div>

          <div className="col-12 col-md-5">
            <div className="search-input-group mt-auto">
              <input 
                type="text" 
                className="form-control filter-input" 
                placeholder="Type here..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button className="btn-filter-search" onClick={() => qc.invalidateQueries({ queryKey: ['supportTickets'] })}>
                <i className="fas fa-search" /> Search
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 5. Main Tickets Table with Bulk Actions & Export */}
      {activeTab !== 'sms' ? (
        <div className="support-table-card">
          <div className="bulk-export-bar">
            <div className="d-flex align-items-center gap-2">
              <span className="small fw-bold">Bulk Action:</span>
              <select className="form-select form-select-sm" style={{ width: '150px' }} value={bulkAction} onChange={(e) => setBulkAction(e.target.value)}>
                <option value="">Select Action</option>
                <option value="assign">Re-Assign</option>
                <option value="solve">Mark as Solved</option>
                <option value="close">Close Tickets</option>
              </select>
              <button className="btn btn-sm btn-primary" disabled={selectedTickets.length === 0 || !bulkAction} onClick={async () => {
                if (selectedTickets.length === 0) return notify.error('Select at least one ticket.');
                if (!bulkAction) return notify.error('Select a bulk action.');
                if (bulkAction === 'close' || bulkAction === 'solve') {
                  if (!window.confirm(`Close ${selectedTickets.length} ticket(s) as Solved?`)) return;
                  let ok=0, fail=0; const errs=[];
                  for (const id of selectedTickets) {
                    try { await updateSupportTicket(id, { status: 'closed' }); ok++; } catch(e){ fail++; errs.push(e?.response?.data?.message || e.message); }
                  }
                  if (fail) notify.error(`${fail} failed: ${errs[0] || 'check status transitions'}` );
                  if (ok) notify.success(`${ok} ticket(s) closed.`);
                  setSelectedTickets([]);
                  qc.invalidateQueries({ queryKey: ['supportTickets'] });
                  qc.invalidateQueries({ queryKey: ['supportDashboard'] });
                } else if (bulkAction === 'assign') {
                  notify.error('Bulk Re-Assign: select tickets then use Assign button per ticket or contact manager.');
                }
              }}>Apply</button>
            </div>
            <button className="btn-export ms-2" onClick={exportToExcel}>
              <i className="fas fa-download" /> Export
            </button>
          </div>

          <div className="table-responsive">
            <table className="ticket-management-table">
              <thead>
                <tr>
                  <th style={{ width: '40px' }}>
                    <input 
                      type="checkbox" 
                      onChange={(e) => setSelectedTickets(e.target.checked ? paginatedList.map(t => t.id) : [])}
                      checked={selectedTickets.length === paginatedList.length && paginatedList.length > 0}
                    />
                  </th>
                  <th>Ticket No.</th>
                  <th>ID / Account</th>
                  <th>Customer Name</th>
                  <th>Mobile (Existing)</th>
                  <th>Complaint Number</th>
                  <th>Office</th>
                  <th>Problem</th>
                  <th>Priority</th>
                  <th>Complaint Time</th>
                  <th>Created By</th>
                  <th>Status</th>
                  <th>Assign To</th>
                  <th>Solved Time</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tickets.isLoading ? (
                  <tr><td colSpan="15" className="text-center py-5">Loading tickets...</td></tr>
                ) : paginatedList.length === 0 ? (
                  <tr><td colSpan="15" className="text-center py-5 text-muted">No support tickets found matching current filters.</td></tr>
                ) : (
                  paginatedList.map((t) => (
                    <tr key={t.id} onClick={() => setViewingTicket(t)} style={{ cursor: 'pointer' }}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input 
                          type="checkbox" 
                          checked={selectedTickets.includes(t.id)}
                          onChange={() => setSelectedTickets(prev => prev.includes(t.id) ? prev.filter(x => x !== t.id) : [...prev, t.id])}
                        />
                      </td>
                      <td><strong>{t.ticket_no || '1322'}</strong></td>
                      <td><span className="fw-semibold">{t.pppoe_username || 'username'}</span></td>
                      <td>
                        <div className="d-flex align-items-center gap-1">
                          <span style={{ textTransform: 'capitalize' }}>{getCustomerShortName(t.pppoe_username || t.customer_snapshot?.pppoe_username)}</span>
                          <i className="fas fa-user-circle text-primary" style={{ fontSize: '11px' }} />
                        </div>
                      </td>
                      <td>{t.phone || '01700123456'}</td>
                      <td>{t.complaint_no || t.ticket_no || '0712655488'}</td>
                      <td>{t.office_name || t.zone || 'Corporate Office'}</td>
                      <td><span className="text-dark fw-medium">{t.category_name || t.subject || 'fiber cut'}</span></td>
                      <td>
                        <span className={`badge-priority-${t.priority || 'low'}`}>
                          {t.priority || 'Low'}
                        </span>
                      </td>
                      <td><small>{fmt(t.created_at)}</small></td>
                      <td><span className="badge bg-light text-dark border">{t.created_by_name || t.created_by_username || 'admin'}</span></td>
                      <td>
                        {(() => { const b = getStatusBadge(t.status); return <span className={b.cls}>{b.label}</span>; })()}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const isAssigned = !!(t.assigned_to_name || t.assigned_to);
                          const locked = isTerminalStatus(t.status);
                          return (
                            <button className="btn-reassign-tag" disabled={locked} title={locked ? 'Solved/Closed - Reopen required' : (isAssigned ? 'Re-Assign technician' : 'Assign technician')} style={locked ? { opacity: 0.5, cursor: 'not-allowed' } : {}} onClick={(e) => { e.stopPropagation(); if (locked) { notify.error(`Ticket ${t.ticket_no} is ${t.status}. Reopen first.`); return; } openEditModal(t); }}>
                              <span><i className="fas fa-user-plus me-1" /> {locked ? 'Locked' : (isAssigned ? 'Re-Assign' : 'Assign')}</span>
                              <span style={{ fontSize: '9px', opacity: 0.9 }}>{locked ? `${t.status} - Reopen` : (t.assigned_to_name || (t.assigned_to ? `ID:${t.assigned_to}` : 'Unassigned'))}</span>
                            </button>
                          );
                        })()}
                      </td>
                      <td>
                        {(() => {
                          const fmtDuration = (start, end) => {
                            const s = new Date(start), e = end ? new Date(end) : new Date();
                            const diff = Math.max(0, e - s);
                            const d = Math.floor(diff / 86400000);
                            const h = Math.floor((diff % 86400000) / 3600000);
                            const m = Math.floor((diff % 3600000) / 60000);
                            const sec = Math.floor((diff % 60000) / 1000);
                            return `${d}d ${h}h:${String(m).padStart(2,'0')}m:${String(sec).padStart(2,'0')}s`;
                          };
                          const end = t.closed_at || t.resolved_at;
                          const label = end ? 'Solved' : 'Duration';
                          const value = t.created_at ? fmtDuration(t.created_at, end) : '-';
                          return (
                            <div className="d-flex flex-column">
                              <span className="fw-bold" style={{ fontSize: '10.5px' }}>{label}</span>
                              <span className="text-muted" style={{ fontSize: '9.5px' }}>{value}</span>
                            </div>
                          );
                        })()}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="table-actions-group">
                          {isTerminalStatus(t.status) ? (
                            <button className="btn-table-action" title="Reopen ticket" style={{ color: '#fd7e14' }} onClick={(e) => { e.stopPropagation(); handleReopen(t); }}>
                              <i className="fas fa-undo" />
                            </button>
                          ) : (
                            <button className="btn-table-action" title="Verification call" onClick={(e) => { e.stopPropagation(); if (!['closed','resolved'].includes(t.status)) { notify.error('Verification only for Solved tickets.'); return; } setVerifyingTicket(t); }}>
                              <i className="fas fa-phone-volume" />
                            </button>
                          )}
                          {!isTerminalStatus(t.status) && (
                            <button className="btn-table-action" title="Solved / Close" style={{ color: '#198754' }} onClick={(e) => {
                              e.stopPropagation();
                              setClosingTicket(t);
                              setClosingNote('');
                            }}>
                              <i className="fas fa-check-circle" />
                            </button>
                          )}
                          <button className="btn-table-action" title={isTerminalStatus(t.status) ? 'Solved ticket cannot be deleted' : 'Delete ticket'} disabled={isTerminalStatus(t.status)} style={{ color: isTerminalStatus(t.status) ? '#adb5bd' : '#dc3545', cursor: isTerminalStatus(t.status) ? 'not-allowed' : 'pointer' }} onClick={(e) => {
                            e.stopPropagation();
                            if (isTerminalStatus(t.status)) { notify.error(`Solved/Closed ticket cannot be deleted. Reopen first.`); return; }
                            if (window.confirm(`Delete ticket ${t.ticket_no}? This cannot be undone.`)) {
                              deleteMut.mutate(t.id);
                            }
                          }}>
                            <i className="fas fa-trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Server-side Pagination */}
          <div className="table-pagination-row">
            <div>Showing {totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, totalItems)} of {totalItems} entries {isPaginated ? '' : '(local)'}</div>
            <div className="btn-group btn-group-sm">
              <button className="btn btn-light border" disabled={currentPage === 1} onClick={() => setCurrentPage(1)}>First</button>
              <button className="btn btn-light border" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}>Previous</button>
              <button className="btn btn-primary">{currentPage} / {totalPages}</button>
              <button className="btn btn-light border" disabled={currentPage >= totalPages} onClick={() => setCurrentPage(p => p + 1)}>Next</button>
              <button className="btn btn-light border" disabled={currentPage >= totalPages} onClick={() => setCurrentPage(totalPages)}>Last</button>
            </div>
          </div>
        </div>
      ) : (
        /* SMS Portal Section */
        <div className="row g-4">
          <div className="col-lg-5">
            <div className="support-table-card p-4">
              <h5 className="fw-bold mb-3"><i className="fas fa-paper-plane text-primary me-2" /> Individual SMS Portal</h5>
              <label className="form-label fw-bold small">SEND TO</label>
              <input className="form-control mb-3" placeholder="01970XXXXXX" value={smsRecipient} onChange={(e) => setSmsRecipient(e.target.value)} />
              
              <label className="form-label fw-bold small">SELECT TEMPLATE</label>
              <select 
                className="form-select mb-3" 
                value={smsSelectedTemplate}
                onChange={(e) => {
                  setSmsSelectedTemplate(e.target.value);
                  const found = (smsTemplates.data || []).find(tmpl => String(tmpl.id) === e.target.value);
                  if (found) setSmsBody(found.message_body);
                }}
              >
                <option value="">-- Choose Template --</option>
                {(smsTemplates.data || []).map(tmpl => (
                  <option key={tmpl.id} value={tmpl.id}>{tmpl.template_name}</option>
                ))}
              </select>

              <label className="form-label fw-bold small">SMS DESCRIPTION</label>
              <textarea className="form-control mb-3" rows="6" value={smsBody} onChange={(e) => setSmsBody(e.target.value)} placeholder="Type SMS text..." />

              <button className="btn btn-primary w-100" disabled={sendSmsMut.isPending} onClick={() => sendSmsMut.mutate({ send_to: smsRecipient, message_body: smsBody })}>
                {sendSmsMut.isPending ? 'Sending...' : 'Send SMS'}
              </button>
            </div>
          </div>

          <div className="col-lg-7">
            <div className="support-table-card p-4">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h5 className="fw-bold m-0"><i className="fas fa-list-alt text-success me-2" /> SMS Templates</h5>
                <button className="btn btn-sm btn-success text-white" onClick={() => setShowCreateTemplateModal(true)}>
                  <i className="fas fa-plus me-1" /> Add Template
                </button>
              </div>

              <div className="table-responsive">
                <table className="ticket-management-table">
                  <thead>
                    <tr>
                      <th>Template Name</th>
                      <th>Type</th>
                      <th>Message Body</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(smsTemplates.data || []).map(tmpl => (
                      <tr key={tmpl.id} style={{ cursor: 'pointer' }} onClick={() => setViewingTemplate(tmpl)} title="Click to view">
                        <td><strong>{tmpl.template_name}</strong></td>
                        <td><span className="badge bg-info">{tmpl.template_type}</span></td>
                        <td><small className="text-truncate d-inline-block" style={{ maxWidth: '300px' }}>{tmpl.message_body}</small></td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="d-flex gap-1">
                            <button className="btn btn-sm btn-outline-primary" title="Edit template" onClick={() => { setEditingTemplate(tmpl); setNewTemplate({ template_name: tmpl.template_name, template_type: tmpl.template_type, message_body: tmpl.message_body }); }}>
                              <i className="fas fa-edit" />
                            </button>
                            <button className="btn btn-sm btn-outline-danger" title="Delete template" onClick={() => { if (window.confirm(`Delete template "${tmpl.template_name}"?`)) deleteTemplateMut.mutate(tmpl.id); }}>
                              <i className="fas fa-trash" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 1: OPEN NEW SUPPORT TICKET (Page 3 of PDF) --- */}
      {showNewTicketModal && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(780px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => setShowNewTicketModal(false)}>×</button>
            <h5 className="fw-bold text-primary mb-3"><i className="fas fa-ticket me-2" /> New Support Ticket Entry</h5>

            <form onSubmit={handleCreateSubmit}>
              <div className="mb-3">
                <label className="form-label fw-bold small">USER NAME (ID)</label>
                <input 
                  className="form-control" 
                  value={lookup} 
                  onChange={(e) => { setLookup(e.target.value); setSelectedCustomer(null); }} 
                  placeholder="Type username / mobile to search..." 
                />
                {matches.length > 0 && (
                  <div className="customer-results mt-1">
                    {matches.map((c) => (
                      <button type="button" className="customer-result" key={c.id} onClick={() => { setSelectedCustomer(c); setMatches([]); setLookup(c.pppoe_username); }}>
                        <strong>{c.pppoe_username}</strong>
                        <span>{c.phone || 'Phone n/a'} · {c.address || c.comment_raw || 'No Address'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedCustomer && (
                <div className="p-3 bg-light border rounded mb-3">
                  <div className="row g-2 small">
                    <div className="col-md-4"><strong>Client Code:</strong> {selectedCustomer.id}</div>
                    <div className="col-md-4"><strong>Mobile:</strong> {selectedCustomer.phone || 'N/A'}</div>
                    <div className="col-md-4"><strong>Package:</strong> {selectedCustomer.package_profile || 'N/A'}</div>
                  </div>
                </div>
              )}

              <div className="row g-3 mb-3">
                <div className="col-md-3">
                  <label className="form-label fw-bold small">OFFICE / BRANCH *</label>
                  <select className="form-select" value={form.office_name} onChange={(e) => setForm({ ...form, office_name: e.target.value })} required>
                    <option value="">Select Office</option>
                    {SUPPORT_OFFICES.map((b) => <option key={b.code} value={b.name}>{b.displayName}</option>)}
                  </select>
                </div>
                <div className="col-md-3">
                  <label className="form-label fw-bold small">PROBLEM CATEGORY *</label>
                  <select className="form-select" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} required>
                    <option value="">Select Category</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name_bn || c.name}</option>)}
                  </select>
                </div>
                <div className="col-md-3">
                  <label className="form-label fw-bold small">PROBLEM PRIORITY *</label>
                  <select className="form-select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div className="col-md-3">
                  <label className="form-label fw-bold small">COMPLAINT NUMBER *</label>
                  <input className="form-control" value={form.complaint_no} onChange={(e) => setForm({ ...form, complaint_no: e.target.value })} placeholder="017..." />
                </div>
              </div>

              <div className="row g-3 mb-3">
                <div className="col-md-4">
                  <label className="form-label fw-bold small">Connection Type: Fiber / CAT / Console *</label>
                  <select className="form-select" value={form.connection_type} onChange={(e) => setForm({ ...form, connection_type: e.target.value })} required>
                    <option value="Fiber">Fiber</option>
                    <option value="CAT">CAT</option>
                    <option value="Console">Console</option>
                  </select>
                </div>
                <div className="col-md-8">
                  <label className="form-label fw-bold small">SUBJECT / TITLE *</label>
                  <input className="form-control" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="fiber cut / link down" required />
                </div>
              </div>

              <div className="mb-3">
                <label className="form-label fw-bold small">REMARKS / NOTE / COMMENTS</label>
                <textarea className="form-control" rows="3" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Details here..." />
              </div>

              <div className="form-check mb-3">
                <input className="form-check-input" type="checkbox" id="sendSmsModal" checked={form.send_sms} onChange={(e) => setForm({ ...form, send_sms: e.target.checked })} />
                <label className="form-check-label fw-bold small" htmlFor="sendSmsModal">Send SMS to Client?</label>
              </div>

              <div className="d-flex justify-content-end gap-2">
                <button type="button" className="btn btn-light border" onClick={() => setShowNewTicketModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary px-4" disabled={createMut.isPending}>
                  {createMut.isPending ? 'Submitting...' : 'Submit Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 2: EDIT & RE-ASSIGN SUPPORT TICKET (Page 4 of PDF) --- */}
      {editingTicket && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(620px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => setEditingTicket(null)}>×</button>
            {(() => {
              const isAssigned = !!(editingTicket.assigned_to || editingTicket.assigned_to_name);
              return <h5 className="fw-bold text-primary mb-1">{isAssigned ? 'Support Edit & Re-Assign Option' : 'Support Assign Option'}</h5>;
            })()}
            <p className="text-muted small mb-3">Ticket: {editingTicket.ticket_no} · {editingTicket.pppoe_username}</p>

            <div className="row g-3 mb-3">
              <div className="col-12">
                <label className="form-label fw-bold small">{editingTicket.assigned_to || editingTicket.assigned_to_name ? 'RE-ASSIGN (ASSIGN TO)' : 'ASSIGN TO'}</label>
                <select className="form-select" value={editForm.assigned_to} onChange={(e) => setEditForm({ ...editForm, assigned_to: e.target.value })}>
                  <option value="">Select Technician</option>
                  {technicians.map(t => (
                    <option key={t.id} value={t.full_name || t.name}>{t.full_name || t.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="row g-3 mb-3">
              <div className="col-md-6">
                <label className="form-label fw-bold small">PROBLEM CATEGORY</label>
                <select className="form-select" value={editForm.category_id} onChange={(e) => setEditForm({ ...editForm, category_id: e.target.value })}>
                  <option value="">Select Category</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name_bn || c.name}</option>)}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label fw-bold small">PRIORITY</label>
                <select className="form-select" value={editForm.priority} onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>

            <div className="mb-3">
              <label className="form-label fw-bold small">REMARK / NOTE / COMMENTS</label>
              <textarea className="form-control" rows="3" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
            </div>

            <div className="form-check mb-3">
              <input className="form-check-input" type="checkbox" id="reassignSms" checked={editForm.send_sms} onChange={(e) => setEditForm({ ...editForm, send_sms: e.target.checked })} />
              <label className="form-check-label fw-bold small" htmlFor="reassignSms">{editingTicket.assigned_to || editingTicket.assigned_to_name ? 'Send automatic SMS to technician on Re-Assign' : 'Send automatic SMS to technician on Assign'}</label>
            </div>

            <div className="d-flex justify-content-end gap-2">
              <button className="btn btn-light border" onClick={() => setEditingTicket(null)}>Cancel</button>
              <button className="btn btn-primary px-4" onClick={handleEditSubmit} disabled={updateMut.isPending}>
                {updateMut.isPending ? 'Saving...' : (editingTicket.assigned_to || editingTicket.assigned_to_name ? 'Update & Re-Assign' : 'Assign')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 3: TICKET VIEW (Ticket Format) --- */}
      {viewingTicket && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-0" style={{ width: 'min(680px, 95%)', overflow: 'hidden' }}>
            <button className="modal-close-btn" onClick={() => setViewingTicket(null)}>×</button>
            {/* Ticket Header */}
            <div className="p-4" style={{ background: 'linear-gradient(135deg, #0d6efd 0%, #0b5ed7 100%)', color: '#fff' }}>
              <div className="d-flex justify-content-between align-items-start">
                <div>
                  <h5 className="fw-bold mb-1"><i className="fas fa-ticket-alt me-2" />{viewingTicket.ticket_no}</h5>
                  <small style={{ opacity: 0.9 }}>{viewingTicket.complaint_no && viewingTicket.complaint_no !== viewingTicket.ticket_no ? `Complaint: ${viewingTicket.complaint_no} · ` : ''}{fmt(viewingTicket.created_at)}</small>
                </div>
                <div className="text-end">
                  <div className="mb-1">{(() => { const b = getStatusBadge(viewingTicket.status); return <span className={b.cls} style={{ fontSize: '11px' }}>{b.label}</span>; })()}</div>
                  <small style={{ opacity: 0.85, textTransform: 'capitalize' }}>{viewingTicket.priority || 'medium'} Priority</small>
                </div>
              </div>
            </div>
            {/* Ticket Body */}
            <div className="p-4">
              <div className="row g-3 mb-3">
                <div className="col-md-6">
                  <small className="text-muted fw-bold" style={{ fontSize: '10px' }}>CUSTOMER</small>
                  <div className="fw-semibold">{getCustomerShortName(viewingTicket.pppoe_username || viewingTicket.customer_snapshot?.pppoe_username)} <i className="fas fa-user-circle text-primary ms-1" style={{ fontSize: '11px' }} /></div>
                  <small className="text-muted">{viewingTicket.pppoe_username || '-'}</small><br />
                  <small><i className="fas fa-phone me-1 text-muted" />{viewingTicket.phone || '-'}</small>
                </div>
                <div className="col-md-6">
                  <small className="text-muted fw-bold" style={{ fontSize: '10px' }}>OFFICE / BRANCH</small>
                  <div className="fw-semibold">{viewingTicket.office_name || viewingTicket.zone || 'Corporate Office'}</div>
                  <small className="text-muted">{viewingTicket.address || viewingTicket.customer_snapshot?.address || ''}</small>
                </div>
              </div>
              <div className="row g-3 mb-3">
                <div className="col-md-6">
                  <small className="text-muted fw-bold" style={{ fontSize: '10px' }}>PROBLEM / SUBJECT</small>
                  <div className="fw-medium">{viewingTicket.category_name || viewingTicket.subject || '-'}</div>
                  <small className="text-muted">{viewingTicket.description || 'No description'}</small>
                </div>
                <div className="col-md-6">
                  <small className="text-muted fw-bold" style={{ fontSize: '10px' }}>ASSIGNMENT</small>
                  <div>{viewingTicket.assigned_to_name ? <span className="badge bg-primary">{viewingTicket.assigned_to_name}</span> : viewingTicket.assigned_to ? <span className="badge bg-secondary">ID:{viewingTicket.assigned_to}</span> : <span className="text-muted small">Unassigned</span>}</div>
                  <small className="text-muted">Created by: {viewingTicket.created_by_name || viewingTicket.created_by_username || 'NOC'}</small>
                </div>
              </div>
              <div className="row g-3 mb-3 p-2 rounded" style={{ background: '#f8f9fa' }}>
                <div className="col-4 text-center">
                  <small className="text-muted d-block" style={{ fontSize: '10px' }}>CREATED</small>
                  <small className="fw-semibold">{fmt(viewingTicket.created_at)}</small>
                </div>
                <div className="col-4 text-center border-start border-end">
                  <small className="text-muted d-block" style={{ fontSize: '10px' }}>RESOLVED</small>
                  <small className="fw-semibold">{viewingTicket.resolved_at ? fmt(viewingTicket.resolved_at) : '-'}</small>
                </div>
                <div className="col-4 text-center">
                  <small className="text-muted d-block" style={{ fontSize: '10px' }}>CLOSED</small>
                  <small className="fw-semibold">{viewingTicket.closed_at ? fmt(viewingTicket.closed_at) : '-'}</small>
                </div>
              </div>
              {viewingTicket.resolution_note && (
                <div className="p-2 rounded mb-3" style={{ background: '#e7f3ff', borderLeft: '3px solid #0d6efd' }}>
                  <small className="text-muted fw-bold" style={{ fontSize: '10px' }}>RESOLUTION NOTE</small>
                  <div className="small">{viewingTicket.resolution_note}</div>
                </div>
              )}
              {/* Unified Timeline — one per customer */}
              <div className="border rounded mb-2">
                <div className="d-flex border-bottom">
                  <button className="btn btn-sm flex-fill btn-primary" style={{ borderRadius: 0 }}><i className="fas fa-history me-1" />Customer Timeline — {viewingTicket.pppoe_username || viewingTicket.customer_snapshot?.pppoe_username || 'Customer'} ({(customerCommentsQ.data?.tickets?.length || 0)} tickets, {(customerCommentsQ.data?.comments?.length || 0) + (ticketCommentsQ.data?.timeline?.length || 0)} updates)</button>
                </div>
                <div className="d-flex gap-1 p-2 border-bottom" style={{ background: '#fafafa' }}>
                  {['all','comments','assignments','edits','status'].map(f => (
                    <button key={f} className={`btn btn-xs btn-sm ${timelineFilter===f?'btn-dark':'btn-outline-secondary'}`} style={{ fontSize: '10px', padding: '2px 6px' }} onClick={() => setTimelineFilter(f)}>{f}</button>
                  ))}
                </div>
                <div ref={timelineRef} style={{ maxHeight: '260px', overflowY: 'auto' }} className="p-2">
                  {ticketCommentsQ.isLoading || customerCommentsQ.isLoading ? <small className="text-muted">Loading history...</small> : (() => {
                    const ticketTimeline = ticketCommentsQ.data?.timeline || [];
                    const customerTickets = customerCommentsQ.data?.tickets || [];
                    const customerComments = customerCommentsQ.data?.comments || [];
                    const customerEvents = customerCommentsQ.data?.events || [];
                    const prevTickets = customerTickets.filter(t => Number(t.id) !== Number(viewingTicket.id)).map(t => ({
                      kind: 'event', event_type: 'ticket', id: `ct-${t.id}`, message: `${t.ticket_no} [${t.status}] — ${t.subject || t.description?.substring(0,50) || '-'}${t.resolution_note ? ` → Solved: ${t.resolution_note.substring(0,40)}` : ''}`, created_at: t.created_at, created_by_name: 'System', isPrevTicket: true
                    }));
                    const prevEvents = customerEvents.filter(e => String(e.ticket_id) !== String(viewingTicket.id)).map(e => ({ ...e, kind: 'event', isPrevEvent: true }));
                    // Deduplicate customerComments that are already in ticketTimeline (same id)
                    const timelineIds = new Set(ticketTimeline.map(x => `${x.kind}-${x.id}`));
                    const dedupedCustomerComments = customerComments.filter(c => !timelineIds.has(`comment-${c.id}`)).map(c => ({ ...c, kind: 'comment', isPrevComment: String(c.ticket_id) !== String(viewingTicket.id) }));
                    const all = [...ticketTimeline, ...prevTickets, ...prevEvents, ...dedupedCustomerComments].sort((a,b) => new Date(a.created_at) - new Date(b.created_at));
                    const filtered = all.filter(entry => {
                      if (timelineFilter === 'all') return true;
                      if (timelineFilter === 'comments') return entry.kind === 'comment';
                      if (timelineFilter === 'assignments') return ['assigned','reassigned'].includes(entry.event_type);
                      if (timelineFilter === 'edits') return entry.event_type === 'edited';
                      if (timelineFilter === 'status') return entry.event_type === 'status_changed' || entry.event_type === 'ticket';
                      return true;
                    });
                    if (filtered.length === 0) return <small className="text-muted">No history yet — Customer has {customerTickets.length} ticket(s) total. Edits, assigns and comments will appear here.</small>;
                    return filtered.map((entry, i) => {
                      const isComment = entry.kind === 'comment';
                      const icon = isComment ? 'fa-comment-dots' : entry.event_type === 'assigned' ? 'fa-user-plus' : entry.event_type === 'reassigned' ? 'fa-exchange-alt' : entry.event_type === 'edited' ? 'fa-edit' : entry.event_type === 'status_changed' ? 'fa-flag' : entry.event_type === 'ticket' ? 'fa-ticket-alt' : 'fa-sticky-note';
                      const bg = isComment ? (entry.is_internal ? '#fff3cd' : entry.isPrevComment ? '#e8f5e9' : '#fff') : entry.event_type === 'ticket' ? '#e3f2fd' : entry.event_type === 'assigned' || entry.event_type === 'reassigned' ? '#e7f3ff' : entry.event_type === 'edited' ? '#fff8e1' : '#f0f0f0';
                      return (
                        <div key={`${entry.kind}-${entry.id || i}`} className="small mb-1 p-2 border rounded d-flex gap-2" style={{ background: bg }}>
                          <i className={`fas ${icon} mt-1`} style={{ fontSize: '11px', minWidth: '14px', opacity: 0.8 }} />
                          <div className="flex-grow-1">
                            <div>{isComment ? entry.comment : entry.message} {isComment && entry.is_internal && <span className="badge bg-warning text-dark ms-1">Internal</span>} {entry.isPrevTicket && <span className="badge bg-success ms-1">Prev Ticket</span>} {entry.isPrevComment && <span className="badge bg-info ms-1">Prev</span>} {entry.metadata?.changes && Object.keys(entry.metadata.changes).length > 0 && <small className="text-muted"> ({Object.entries(entry.metadata.changes).map(([k,v]) => `${k}: ${v.from}→${v.to}`).join(', ')})</small>}</div>
                            <small className="text-muted">{entry.created_by_name || entry.ticket_no || 'System'} · {fmt(entry.created_at)}{entry.kind === 'event' && entry.event_type ? ` · ${entry.event_type}` : ''}</small>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
                <div className="p-2 border-top d-flex gap-2 align-items-end">
                  <div className="flex-grow-1">
                    <textarea className="form-control form-control-sm" rows="2" placeholder="Add a comment for this customer..." value={newComment} onChange={(e) => setNewComment(e.target.value)} />
                    <div className="form-check mt-1">
                      <input className="form-check-input" type="checkbox" id="internalCheck" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                      <label className="form-check-label small" htmlFor="internalCheck">Internal only</label>
                    </div>
                  </div>
                  <button className="btn btn-primary btn-sm" disabled={!newComment.trim() || addCommentMut.isPending} onClick={() => addCommentMut.mutate({ id: viewingTicket.id, data: { comment: newComment, is_internal: isInternal } })}>
                    {addCommentMut.isPending ? '...' : 'Add'}
                  </button>
                </div>
              </div>
            </div>
            <div className="d-flex justify-content-end gap-2 p-3 border-top" style={{ background: '#f8f9fa' }}>
              <button className="btn btn-light border btn-sm" onClick={() => window.print()}><i className="fas fa-print me-1" /> Print</button>
              {isTerminalStatus(viewingTicket.status) ? (
                <>
                  <span className="badge bg-secondary align-self-center">Locked — Solved/Closed</span>
                  <button className="btn btn-warning btn-sm" onClick={() => { const t = viewingTicket; setViewingTicket(null); handleReopen(t); }}><i className="fas fa-undo me-1" /> Reopen</button>
                </>
              ) : (
                <button className="btn btn-primary btn-sm" onClick={() => { setViewingTicket(null); openEditModal(viewingTicket); }}><i className="fas fa-edit me-1" /> Edit / Re-Assign</button>
              )}
              <button className="btn btn-secondary btn-sm" onClick={() => setViewingTicket(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Closing Report Modal */}
      {closingTicket && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(480px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => setClosingTicket(null)}>×</button>
            <h5 className="fw-bold mb-2"><i className="fas fa-check-circle text-success me-2" />Close Ticket — Report</h5>
            <p className="small text-muted">Ticket: {closingTicket.ticket_no} · {closingTicket.pppoe_username}</p>
            <label className="form-label fw-bold small">Closing report / comment (optional but recommended)</label>
            <textarea className="form-control mb-3" rows="3" placeholder="e.g. Fiber joint fixed, customer confirmed OK, speed restored..." value={closingNote} onChange={(e) => setClosingNote(e.target.value)} />
            <div className="d-flex justify-content-end gap-2">
              <button className="btn btn-light border btn-sm" onClick={() => setClosingTicket(null)}>Cancel</button>
              <button className="btn btn-success btn-sm" disabled={updateMut.isPending} onClick={() => {
                updateMut.mutate({ id: closingTicket.id, data: { status: 'closed', resolution_note: closingNote.trim() || undefined, note: closingNote.trim() || undefined } });
                setClosingTicket(null);
              }}>{updateMut.isPending ? 'Closing...' : 'Close as Solved'}</button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 3: VERIFICATION CALL AFTER SUPPORT (Page 6 of PDF) --- */}
      {verifyingTicket && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(640px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => setVerifyingTicket(null)}>×</button>
            <div className="text-center mb-3">
              <h5 className="fw-bold text-success mb-1">Support Verification Call After Support</h5>
              <p className="small text-muted m-0">Customer: {verifyingTicket.pppoe_username} ({verifyingTicket.phone})</p>
            </div>

            <div className="verification-questions mb-3">
              <p className="fw-bold small text-primary mb-2">Please answer the following questions:</p>

              {[
                { key: 'q1_technical', text: '1. Did you receive proper technical support?' },
                { key: 'q2_media', text: '2. Did you get FTP Server, YouTube, Facebook, Live TV Streaming properly?' },
                { key: 'q3_customercare', text: '3. Did you understand Customer Care Number, Payment System?' },
                { key: 'q4_payment', text: '4. Has payment for the service been made?' },
                { text: '5. Are you satisfied with our service?', key: 'q5_service_satisfaction' },
                { text: '6. Are you satisfied with service delivery time?', key: 'q6_time_satisfaction' },
                { text: '7. Are you satisfied with the behavior of the service man / technician?', key: 'q7_technician_behavior' }
              ].map((q) => (
                <div key={q.key} className="d-flex justify-content-between align-items-center py-2 border-bottom">
                  <span className="small fw-semibold">{q.text}</span>
                  <div className="btn-group btn-group-sm">
                    <button 
                      type="button" 
                      className={`btn ${verifyForm[q.key] ? 'btn-success' : 'btn-outline-secondary'}`}
                      onClick={() => setVerifyForm({ ...verifyForm, [q.key]: true })}
                    >
                      ✓ Yes
                    </button>
                    <button 
                      type="button" 
                      className={`btn ${!verifyForm[q.key] ? 'btn-danger' : 'btn-outline-secondary'}`}
                      onClick={() => setVerifyForm({ ...verifyForm, [q.key]: false })}
                    >
                      ✗ No
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <label className="form-label fw-bold small">Your feedback / suggestion (optional)</label>
            <textarea 
              className="form-control mb-3" 
              rows="2" 
              value={verifyForm.feedback_remarks} 
              onChange={(e) => setVerifyForm({ ...verifyForm, feedback_remarks: e.target.value })} 
              placeholder="Write here..." 
            />

            <button 
              className="btn btn-success w-100" 
              onClick={() => verifyMut.mutate({ ticket_id: verifyingTicket.id, ...verifyForm })}
              disabled={verifyMut.isPending}
            >
              {verifyMut.isPending ? 'Submitting...' : 'Submit Feedback'}
            </button>
          </div>
        </div>
      )}

      {/* --- MODAL 4: CREATE SMS TEMPLATE (Page 9 of PDF) --- */}
      {showCreateTemplateModal && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(480px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => setShowCreateTemplateModal(false)}>×</button>
            <h5 className="fw-bold mb-3">Add SMS Template</h5>

            <label className="form-label fw-bold small">TEMPLATE NAME</label>
            <input className="form-control mb-3" value={newTemplate.template_name} onChange={(e) => setNewTemplate({ ...newTemplate, template_name: e.target.value })} placeholder="e.g. bKash Payment" />

            <label className="form-label fw-bold small">MESSAGE BODY</label>
            <textarea className="form-control mb-3" rows="5" value={newTemplate.message_body} onChange={(e) => setNewTemplate({ ...newTemplate, message_body: e.target.value })} placeholder="Type template body..." />

            <button className="btn btn-primary w-100" onClick={() => createTemplateMut.mutate(newTemplate)} disabled={createTemplateMut.isPending}>
              {createTemplateMut.isPending ? 'Saving...' : 'Save Template'}
            </button>
          </div>
        </div>
      )}

      {/* View Template Modal — click row to show */}
      {viewingTemplate && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(520px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => setViewingTemplate(null)}>×</button>
            <h5 className="fw-bold text-primary mb-2"><i className="fas fa-eye me-2" />{viewingTemplate.template_name}</h5>
            <span className="badge bg-info mb-3">{viewingTemplate.template_type}</span>
            <div className="p-3 bg-light border rounded mb-3" style={{ whiteSpace: 'pre-wrap' }}>{viewingTemplate.message_body}</div>
            <div className="d-flex justify-content-end gap-2">
              <button className="btn btn-light border btn-sm" onClick={() => setViewingTemplate(null)}>Close</button>
              <button className="btn btn-primary btn-sm" onClick={() => { setEditingTemplate(viewingTemplate); setNewTemplate({ template_name: viewingTemplate.template_name, template_type: viewingTemplate.template_type, message_body: viewingTemplate.message_body }); setViewingTemplate(null); }}><i className="fas fa-edit me-1" /> Edit</button>
              <button className="btn btn-outline-primary btn-sm" onClick={() => { setSmsBody(viewingTemplate.message_body); setViewingTemplate(null); }}><i className="fas fa-paper-plane me-1" /> Use in SMS</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Template Modal */}
      {editingTemplate && (
        <div className="support-modal-backdrop">
          <div className="support-modal p-4" style={{ width: 'min(480px, 95%)' }}>
            <button className="modal-close-btn" onClick={() => { setEditingTemplate(null); setNewTemplate({ template_name: '', template_type: 'Custom', message_body: '' }); }}>×</button>
            <h5 className="fw-bold mb-3"><i className="fas fa-edit me-2" />Edit SMS Template</h5>
            <label className="form-label fw-bold small">TEMPLATE NAME</label>
            <input className="form-control mb-3" value={newTemplate.template_name} onChange={(e) => setNewTemplate({ ...newTemplate, template_name: e.target.value })} />
            <label className="form-label fw-bold small">TYPE</label>
            <select className="form-select mb-3" value={newTemplate.template_type} onChange={(e) => setNewTemplate({ ...newTemplate, template_type: e.target.value })}>
              <option value="Custom">Custom</option>
              <option value="Reminder">Reminder</option>
              <option value="Payment">Payment</option>
              <option value="Support">Support</option>
            </select>
            <label className="form-label fw-bold small">MESSAGE BODY</label>
            <textarea className="form-control mb-3" rows="5" value={newTemplate.message_body} onChange={(e) => setNewTemplate({ ...newTemplate, message_body: e.target.value })} />
            <div className="d-flex gap-2">
              <button className="btn btn-light border flex-fill" onClick={() => { setEditingTemplate(null); setNewTemplate({ template_name: '', template_type: 'Custom', message_body: '' }); }}>Cancel</button>
              <button className="btn btn-primary flex-fill" disabled={updateTemplateMut.isPending} onClick={() => updateTemplateMut.mutate({ id: editingTemplate.id, data: newTemplate })}>
                {updateTemplateMut.isPending ? 'Updating...' : 'Update Template'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SupportTickets;
