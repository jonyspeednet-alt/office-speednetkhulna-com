import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import {
  listPurchaseOrders,
  listProcurementVendors,
  getPurchaseOrderDetails,
  deletePurchaseOrder,
} from '../services/procurementService';
import PODetailModal from '../components/PODetailModal';
import { fmtDate, getDhakaDateYmd, toDhakaDateInputValue } from '../utils/formatters';
import '../styles/ViewPOs.css';

const STATUS_TABS = [
  { key: 'all', label: 'All', countKey: 'all_count' },
  { key: 'pending', label: 'Pending', countKey: 'pending_count' },
  { key: 'approved', label: 'Approved', countKey: 'approved_count' },
  { key: 'ordered', label: 'Ordered', countKey: 'ordered_count' },
  { key: 'received', label: 'Received', countKey: 'received_count' },
  { key: 'overdue', label: 'Overdue', countKey: 'overdue_count' },
  { key: 'cancelled', label: 'Cancelled', countKey: 'cancelled_count' },
  { key: 'rejected', label: 'Rejected', countKey: 'rejected_count' },
];

const readCanManagePO = () => {
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    if (!user) return false;
    const empId = String(user.employee_id || '').trim().toUpperCase();
    const role = String(user.role_name || user.role || '').trim().toLowerCase();
    if (user.is_super_admin || empId === 'SN-01') return true;
    if (!user.role_id && (role === 'super admin' || role === 'superadmin')) return true;
    const p = user.permissions || {};
    return Boolean(
      user.all_access ||
        p.all_access ||
        p['system.all_access'] ||
        p['procurement.manage'] ||
        p.p_manage_procurement
    );
  } catch {
    return false;
  }
};

const PAGE_SIZE = 20;

const ViewPOs = () => {
  const navigate = useNavigate();
  const [canManage, setCanManage] = useState(() => readCanManagePO());
  const [pos, setPos] = useState([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({});
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [exporting, setExporting] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [vendorId, setVendorId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('order_date');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);

  const [modalState, setModalState] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const isFirstSearchEffect = useRef(true);
  const abortRef = useRef(null);

  useEffect(() => {
    const syncPerm = () => setCanManage(readCanManagePO());
    window.addEventListener('auth-change', syncPerm);
    window.addEventListener('storage', syncPerm);
    return () => {
      window.removeEventListener('auth-change', syncPerm);
      window.removeEventListener('storage', syncPerm);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    listProcurementVendors()
      .then((list) => {
        if (mounted) setVendors(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (isFirstSearchEffect.current) {
      isFirstSearchEffect.current = false;
      return;
    }
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const buildFilterParams = useCallback(
    (override = {}) => {
      const params = {
        page,
        limit: PAGE_SIZE,
        sort_by: sortBy,
        sort_dir: sortDir,
        ...override,
      };
      if (debouncedSearch) params.search = debouncedSearch;
      if (status !== 'all') params.status = status;
      if (vendorId) params.vendor_id = vendorId;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      return params;
    },
    [page, sortBy, sortDir, debouncedSearch, status, vendorId, dateFrom, dateTo]
  );

  const fetchPOs = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setFetchError('');
    try {
      const params = buildFilterParams();
      const { rows, total: t, summary: sum } = await listPurchaseOrders(params, {
        signal: controller.signal,
      });
      setPos(rows);
      setTotal(t);
      setSummary(sum || {});
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
      const msg = err?.response?.data?.message || 'Failed to load purchase orders';
      setFetchError(msg);
      toast.error(msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [buildFilterParams]);

  useEffect(() => {
    fetchPOs();
    return () => abortRef.current?.abort();
  }, [fetchPOs]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !deleting) setDeleteTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, deleting]);

  const todayYmd = useMemo(() => getDhakaDateYmd(), []);

  const isOverduePO = (po) => {
    if (!po?.expected_delivery_date) return false;
    if (!['pending', 'approved', 'ordered'].includes(po.status)) return false;
    const dueYmd = toDhakaDateInputValue(po.expected_delivery_date);
    return Boolean(dueYmd && dueYmd < todayYmd);
  };

  const hasActiveFilters = Boolean(
    search || status !== 'all' || vendorId || dateFrom || dateTo || sortBy !== 'order_date' || sortDir !== 'desc'
  );

  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setStatus('all');
    setVendorId('');
    setDateFrom('');
    setDateTo('');
    setSortBy('order_date');
    setSortDir('desc');
    setPage(1);
  };

  const handleSortToggle = (column) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'po_number' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const handleExport = async (type) => {
    if (exporting) return;
    setExporting(true);
    try {
      const params = buildFilterParams({ page: 1, limit: 500 });
      const { rows } = await listPurchaseOrders(params);
      if (!rows.length) {
        toast.error('No orders to export with current filters');
        return;
      }
      if (type === 'xlsx') {
        const { exportPurchaseOrdersExcel } = await import('../utils/poExportExcel');
        await exportPurchaseOrdersExcel(rows, {
          status,
          search: debouncedSearch,
          dateFrom,
          dateTo,
        });
        toast.success(`Exported ${rows.length} order(s) to Excel`);
      } else {
        const { exportPurchaseOrdersCsv } = await import('../utils/poExportExcel');
        exportPurchaseOrdersCsv(rows);
        toast.success(`Exported ${rows.length} order(s) to CSV`);
      }
    } catch {
      toast.error('Failed to export purchase orders');
    } finally {
      setExporting(false);
    }
  };

  const handleDuplicate = async (e, po) => {
    e.stopPropagation();
    const tid = toast.loading(`Loading #${po.po_number}...`);
    try {
      const full = await getPurchaseOrderDetails(po.id);
      toast.dismiss(tid);
      navigate('/create-po', { state: { duplicateFrom: full } });
    } catch {
      toast.error('Could not load PO items to duplicate', { id: tid });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deletePurchaseOrder(deleteTarget.id);
      toast.success(`PO #${deleteTarget.po_number} deleted`);
      setDeleteTarget(null);
      fetchPOs();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to delete PO');
    } finally {
      setDeleting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const renderSortIcon = (col) => {
    if (sortBy !== col) return <i className="fa-solid fa-sort ms-1 opacity-50"></i>;
    return sortDir === 'asc'
      ? <i className="fa-solid fa-sort-up ms-1 text-primary"></i>
      : <i className="fa-solid fa-sort-down ms-1 text-primary"></i>;
  };

  const deleteConfirmModal = deleteTarget && (
    <div
      className="vpo-modal-backdrop"
      onClick={() => !deleting && setDeleteTarget(null)}
      role="dialog"
      aria-modal="true"
    >
      <div className="vpo-modal-card is-compact" onClick={(e) => e.stopPropagation()}>
        <div className="vpo-modal-head">
          <div className="vpo-modal-title-row">
            <h3 className="vpo-modal-title">Delete Purchase Order?</h3>
          </div>
          <button
            type="button"
            className="vpo-close-btn"
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
            aria-label="Close"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="vpo-modal-compact-body">
          <p className="mb-4" style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
            This will permanently remove <strong>#{deleteTarget.po_number}</strong> ({deleteTarget.vendor_name || 'N/A'}). Only pending or rejected orders can be deleted.
          </p>

          <div className="d-flex justify-content-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="vpo-btn"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="vpo-btn vpo-btn-danger"
            >
              {deleting ? 'Deleting...' : 'Delete PO'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="vpo-page">
      <div className="vpo-container">
        {/* Top Header */}
        <div className="vpo-header">
          <div className="vpo-header-left">
            <div className="vpo-header-icon">
              <i className="fa-solid fa-list-check"></i>
            </div>
            <div>
              <h1 className="vpo-title">Purchase Orders</h1>
              <p className="vpo-subtitle vpo-tabular">
                <span>Showing {pos.length} of {total} order{total === 1 ? '' : 's'}</span>
                <span aria-hidden="true">·</span>
                <span>Select any row to inspect, edit, or print</span>
              </p>
            </div>
          </div>

          <div className="vpo-header-actions">
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              disabled={exporting}
              className="vpo-btn vpo-btn-excel"
            >
              <i className="fa-solid fa-file-excel"></i>
              <span>{exporting ? 'Exporting...' : 'Export Excel'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('csv')}
              disabled={exporting}
              className="vpo-btn"
            >
              <i className="fa-solid fa-file-csv"></i>
              <span>CSV</span>
            </button>
            {canManage && (
              <Link to="/create-po" className="vpo-btn vpo-btn-primary">
                <i className="fa-solid fa-plus"></i>
                <span>Create PO</span>
              </Link>
            )}
          </div>
        </div>

        {/* KPI Metric Strip */}
        <div className="vpo-kpi-grid">
          <button
            type="button"
            onClick={() => { setStatus('all'); setPage(1); }}
            className={`vpo-kpi-card ${status === 'all' ? 'is-active' : ''}`}
          >
            <span className="vpo-kpi-label">Filtered Orders</span>
            <span className="vpo-kpi-value">{summary.all_count ?? total}</span>
            <span className="vpo-kpi-meta">৳{Number(summary.all_amount || 0).toLocaleString()}</span>
          </button>

          <button
            type="button"
            onClick={() => { setStatus('pending'); setPage(1); }}
            className={`vpo-kpi-card ${status === 'pending' ? 'is-active' : ''}`}
          >
            <span className="vpo-kpi-label">Pending Approval</span>
            <span className="vpo-kpi-value is-amber">{summary.pending_count ?? 0}</span>
            <span className="vpo-kpi-meta">৳{Number(summary.pending_amount || 0).toLocaleString()}</span>
          </button>

          <button
            type="button"
            onClick={() => { setStatus('ordered'); setPage(1); }}
            className={`vpo-kpi-card ${status === 'ordered' ? 'is-active' : ''}`}
          >
            <span className="vpo-kpi-label">Ordered / In-Transit</span>
            <span className="vpo-kpi-value is-purple">{summary.ordered_count ?? 0}</span>
            <span className="vpo-kpi-meta">{summary.approved_count ?? 0} approved</span>
          </button>

          <button
            type="button"
            onClick={() => { setStatus('overdue'); setPage(1); }}
            className={`vpo-kpi-card ${Number(summary.overdue_count || 0) > 0 ? 'is-alert' : ''} ${status === 'overdue' ? 'is-active' : ''}`}
          >
            <span className="vpo-kpi-label">Overdue Delivery</span>
            <span className="vpo-kpi-value is-rose">{summary.overdue_count ?? 0}</span>
            <span className="vpo-kpi-meta">Past expected date</span>
          </button>

          <div className="vpo-kpi-card is-static">
            <span className="vpo-kpi-label">This Month Spend</span>
            <span className="vpo-kpi-value is-emerald">৳{Number(summary.month_spend || 0).toLocaleString()}</span>
            <span className="vpo-kpi-meta">{summary.received_count ?? 0} received total</span>
          </div>
        </div>

        {/* Main Panel: Toolbar + Data Table + Pagination */}
        <div className="vpo-panel">
          <div className="vpo-toolbar">
            <div className="vpo-filter-row">
              <div className="vpo-search-wrap">
                <i className="fa-solid fa-magnifying-glass vpo-search-icon"></i>
                <input
                  type="text"
                  placeholder="Search PO #, vendor, item, challan..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="vpo-input"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => { setSearch(''); setDebouncedSearch(''); setPage(1); }}
                    className="vpo-search-clear"
                    title="Clear search"
                  >
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                )}
              </div>

              <select
                value={vendorId}
                onChange={(e) => { setVendorId(e.target.value); setPage(1); }}
                className="vpo-select"
                aria-label="Filter by vendor"
              >
                <option value="">All Vendors</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>

              <div className="vpo-date-pair">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                  className="vpo-input"
                  title="Order Date From"
                  aria-label="Order date from"
                />
                <span className="vpo-date-sep">to</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                  className="vpo-input"
                  title="Order Date To"
                  aria-label="Order date to"
                />
              </div>

              <div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="vpo-btn"
                    style={{ color: 'var(--danger-strong)', borderColor: 'var(--danger-border)' }}
                  >
                    <i className="fa-solid fa-rotate-left"></i>
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            <div className="vpo-tabs-bar" role="tablist" aria-label="Order status filter">
              {STATUS_TABS.map((tab) => {
                const countVal = summary?.[tab.countKey];
                const active = status === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => { setStatus(tab.key); setPage(1); }}
                    className={`vpo-tab-btn ${tab.key === 'overdue' ? 'is-overdue' : ''} ${active ? 'is-active' : ''}`}
                  >
                    <span>{tab.label}</span>
                    {typeof countVal === 'number' && (
                      <span className="vpo-tab-count">({countVal})</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {fetchError && (
            <div className="vpo-error-bar">
              <span>
                <i className="fa-solid fa-triangle-exclamation me-2"></i>
                {fetchError}
              </span>
              <button type="button" onClick={fetchPOs} className="vpo-btn vpo-btn-danger">
                Retry
              </button>
            </div>
          )}

          <div className="vpo-table-wrap">
            <table className="vpo-table">
              <thead>
                <tr>
                  <th onClick={() => handleSortToggle('po_number')} className="is-sortable">
                    PO Number {renderSortIcon('po_number')}
                  </th>
                  <th>Vendor</th>
                  <th onClick={() => handleSortToggle('order_date')} className="is-sortable">
                    Order / Delivery {renderSortIcon('order_date')}
                  </th>
                  <th className="is-center">Items</th>
                  <th onClick={() => handleSortToggle('total_amount')} className="is-sortable is-right">
                    Total Amount {renderSortIcon('total_amount')}
                  </th>
                  <th onClick={() => handleSortToggle('status')} className="is-sortable">
                    Status {renderSortIcon('status')}
                  </th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx}>
                      <td><div className="ui-skeleton ui-skeleton-line" style={{ width: '120px' }} /></td>
                      <td><div className="ui-skeleton ui-skeleton-line" style={{ width: '160px' }} /></td>
                      <td><div className="ui-skeleton ui-skeleton-line" style={{ width: '140px' }} /></td>
                      <td className="is-center"><div className="ui-skeleton ui-skeleton-line" style={{ width: '32px', margin: '0 auto' }} /></td>
                      <td className="is-right"><div className="ui-skeleton ui-skeleton-line" style={{ width: '90px', marginLeft: 'auto' }} /></td>
                      <td><div className="ui-skeleton ui-skeleton-line" style={{ width: '80px' }} /></td>
                      <td className="is-right"><div className="ui-skeleton ui-skeleton-line" style={{ width: '100px', marginLeft: 'auto' }} /></td>
                    </tr>
                  ))
                ) : pos.length === 0 ? (
                  <tr>
                    <td colSpan="7">
                      <div className="vpo-empty">
                        <div className="vpo-empty-icon">
                          <i className="fa-solid fa-inbox"></i>
                        </div>
                        <h3>{fetchError ? 'Could not display orders' : 'No purchase orders found'}</h3>
                        <p>
                          {hasActiveFilters
                            ? 'No purchase orders match your current search or filter criteria.'
                            : 'Create a purchase order to begin tracking vendor orders and deliveries.'}
                        </p>
                        {hasActiveFilters ? (
                          <button type="button" onClick={resetFilters} className="vpo-btn">
                            Clear Filters
                          </button>
                        ) : canManage ? (
                          <Link to="/create-po" className="vpo-btn vpo-btn-primary">
                            <i className="fa-solid fa-plus"></i>
                            <span>Create First PO</span>
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ) : (
                  pos.map((po) => {
                    const overdue = isOverduePO(po);
                    const canEditRow = canManage && po.status === 'pending';
                    const canDeleteRow = canManage && (po.status === 'pending' || po.status === 'rejected');
                    return (
                      <tr
                        key={po.id}
                        onClick={() => setModalState({ poId: po.id, initialEdit: false, autoPrint: false })}
                        className="vpo-row"
                      >
                        <td>
                          <div className="vpo-po-num">#{po.po_number}</div>
                          <div className="vpo-cell-sub">By {po.creator_name || '—'}</div>
                        </td>

                        <td>
                          <div className="vpo-vendor-name">{po.vendor_name || 'N/A'}</div>
                          {po.vendor_phone && <div className="vpo-cell-sub vpo-tabular">{po.vendor_phone}</div>}
                        </td>

                        <td className="vpo-tabular">
                          <div>{fmtDate(po.order_date)}</div>
                          <div className="vpo-cell-sub">
                            <span>Due {po.expected_delivery_date ? fmtDate(po.expected_delivery_date) : '—'}</span>
                            {overdue && <span className="vpo-overdue-tag">Overdue</span>}
                          </div>
                        </td>

                        <td className="is-center vpo-tabular">{po.item_count ?? '—'}</td>

                        <td className="is-right vpo-amount">
                          ৳{Number(po.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>

                        <td>
                          <span className={`vpo-status is-${po.status || 'pending'}`}>
                            {po.status}
                          </span>
                          {(po.challan_number || po.approver_name) && (
                            <div className="vpo-cell-sub">
                              {po.challan_number ? `Challan ${po.challan_number}` : `Approved by ${po.approver_name}`}
                            </div>
                          )}
                        </td>

                        <td className="is-right">
                          <div className="vpo-row-actions" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setModalState({ poId: po.id, initialEdit: false, autoPrint: false })}
                              className="vpo-icon-btn"
                              title="View details"
                            >
                              <i className="fa-solid fa-eye"></i>
                            </button>
                            <button
                              type="button"
                              onClick={() => setModalState({ poId: po.id, initialEdit: false, autoPrint: true })}
                              className="vpo-icon-btn"
                              title="Print PO"
                            >
                              <i className="fa-solid fa-print"></i>
                            </button>
                            {canEditRow && (
                              <button
                                type="button"
                                onClick={() => setModalState({ poId: po.id, initialEdit: true, autoPrint: false })}
                                className="vpo-icon-btn is-edit"
                                title="Edit pending PO"
                              >
                                <i className="fa-solid fa-pen-to-square"></i>
                              </button>
                            )}
                            {canManage && (
                              <button
                                type="button"
                                onClick={(e) => handleDuplicate(e, po)}
                                className="vpo-icon-btn"
                                title="Duplicate / Reorder PO"
                              >
                                <i className="fa-solid fa-copy"></i>
                              </button>
                            )}
                            {canDeleteRow && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(po)}
                                className="vpo-icon-btn is-delete"
                                title="Delete PO"
                              >
                                <i className="fa-solid fa-trash-can"></i>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="vpo-pagination vpo-tabular">
              <span>
                Page {page} of {totalPages} · {total} total
              </span>
              <div className="vpo-page-btns">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="vpo-btn"
                >
                  Prev
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="vpo-btn"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {modalState?.poId && (
        <PODetailModal
          poId={modalState.poId}
          initialEdit={modalState.initialEdit}
          autoPrint={modalState.autoPrint}
          canManage={canManage}
          vendors={vendors}
          onClose={() => setModalState(null)}
          onStatusChanged={fetchPOs}
        />
      )}

      {typeof document !== 'undefined' && deleteConfirmModal
        ? createPortal(deleteConfirmModal, document.body)
        : deleteConfirmModal}
    </div>
  );
};

export default ViewPOs;
