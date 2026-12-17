import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import BrandLogo from './BrandLogo';
import {
  getPurchaseOrderDetails,
  updatePurchaseOrder,
  updatePOStatus,
  listProcurementVendors,
  PO_STATUS_TRANSITIONS,
  isTerminalPOStatus,
} from '../services/procurementService';
import { fmtDate, formatDateTime, toDhakaDateInputValue } from '../utils/formatters';
import '../styles/ViewPOs.css';

const STATUS_LABEL = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  ordered: 'Ordered',
  received: 'Received',
  cancelled: 'Cancelled',
};

const PODetailModal = ({
  poId,
  initialEdit = false,
  autoPrint = false,
  canManage = false,
  vendors: initialVendors = [],
  onClose,
  onStatusChanged,
}) => {
  const navigate = useNavigate();
  const [po, setPo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [vendors, setVendors] = useState(initialVendors);
  const [editForm, setEditForm] = useState(null);

  const [confirmTransition, setConfirmTransition] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [challanNumber, setChallanNumber] = useState('');
  const [syncToStock, setSyncToStock] = useState(false);

  const printedOnceRef = useRef(false);

  const initEditForm = (data) => ({
    vendor_id: data.vendor_id ? String(data.vendor_id) : '',
    order_date: toDhakaDateInputValue(data.order_date),
    expected_delivery_date: toDhakaDateInputValue(data.expected_delivery_date),
    notes: data.notes || '',
    items: (data.items || []).map((it) => ({
      item_name: it.item_name || '',
      description: it.description || '',
      quantity: Number(it.quantity) || 1,
      unit_price: Number(it.unit_price) || 0,
    })),
  });

  useEffect(() => {
    if (Array.isArray(initialVendors) && initialVendors.length) {
      setVendors(initialVendors);
    }
  }, [initialVendors]);

  useEffect(() => {
    if (!poId) return;
    let active = true;
    const fetchDetails = async () => {
      setLoading(true);
      try {
        const data = await getPurchaseOrderDetails(poId);
        if (!active) return;
        setPo(data);
        setEditForm(initEditForm(data));
        setEditing(Boolean(initialEdit && canManage && data.status === 'pending'));
      } catch {
        if (active) {
          toast.error('Failed to load PO details');
          onClose();
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchDetails();
    return () => {
      active = false;
    };
  }, [poId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (editing && vendors.length === 0) {
      listProcurementVendors()
        .then(setVendors)
        .catch(() => {});
    }
  }, [editing, vendors.length]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !updating && !savingEdit) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, updating, savingEdit]);

  useEffect(() => {
    if (autoPrint && !loading && po && !editing && !printedOnceRef.current) {
      printedOnceRef.current = true;
      const timer = setTimeout(() => window.print(), 250);
      return () => clearTimeout(timer);
    }
  }, [autoPrint, loading, po, editing]);

  const startStatusConfirmation = (next) => {
    setConfirmTransition(next);
    setRemarks('');
    setChallanNumber(po?.challan_number || '');
    setSyncToStock(false);
  };

  const handleConfirmStatusChange = async () => {
    if (!po || !confirmTransition || updating) return;
    if ((confirmTransition === 'cancelled' || confirmTransition === 'rejected') && !remarks.trim()) {
      toast.error(`Please provide a reason before marking as ${STATUS_LABEL[confirmTransition]}`);
      return;
    }

    setUpdating(true);
    try {
      const updated = await updatePOStatus(po.id, {
        status: confirmTransition,
        remarks: remarks.trim() || undefined,
        challan_number: confirmTransition === 'received' ? challanNumber.trim() || undefined : undefined,
        sync_to_stock: confirmTransition === 'received' ? syncToStock : false,
      });
      setPo((prev) => ({ ...prev, ...updated }));
      const syncMsg =
        updated.stock_synced_count > 0
          ? ` & ${updated.stock_synced_count} item(s) synced to stock`
          : '';
      toast.success(`PO marked as ${STATUS_LABEL[confirmTransition]}${syncMsg}`);
      setConfirmTransition(null);
      onStatusChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update status');
    } finally {
      setUpdating(false);
    }
  };

  const handleEditItemChange = (index, field, value) => {
    setEditForm((prev) => {
      const nextItems = [...prev.items];
      nextItems[index] = { ...nextItems[index], [field]: value };
      return { ...prev, items: nextItems };
    });
  };

  const handleAddEditItem = () => {
    setEditForm((prev) => ({
      ...prev,
      items: [...prev.items, { item_name: '', description: '', quantity: 1, unit_price: 0 }],
    }));
  };

  const handleRemoveEditItem = (index) => {
    if (!editForm || editForm.items.length <= 1) {
      toast.error('At least one line item is required');
      return;
    }
    setEditForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index),
    }));
  };

  const editGrandTotal = (editForm?.items || []).reduce(
    (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0),
    0
  );

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!po || !editForm || savingEdit) return;
    if (!editForm.vendor_id) return toast.error('Select a vendor');
    if (!editForm.order_date) return toast.error('Order date is required');
    if (editForm.expected_delivery_date && editForm.expected_delivery_date < editForm.order_date) {
      return toast.error('Expected delivery date cannot be earlier than order date');
    }
    for (let i = 0; i < editForm.items.length; i++) {
      const it = editForm.items[i];
      if (!String(it.item_name || '').trim()) return toast.error(`Item #${i + 1}: name is required`);
      if (!(Number(it.quantity) > 0)) return toast.error(`Item #${i + 1}: quantity must be > 0`);
      if (Number(it.unit_price) < 0 || Number.isNaN(Number(it.unit_price))) {
        return toast.error(`Item #${i + 1}: unit price cannot be negative`);
      }
    }

    setSavingEdit(true);
    try {
      const updated = await updatePurchaseOrder(po.id, {
        vendor_id: Number(editForm.vendor_id),
        order_date: editForm.order_date,
        expected_delivery_date: editForm.expected_delivery_date || null,
        notes: editForm.notes?.trim() || null,
        items: editForm.items.map((it) => ({
          item_name: String(it.item_name).trim(),
          description: String(it.description || '').trim(),
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
        })),
      });
      setPo(updated);
      setEditForm(initEditForm(updated));
      setEditing(false);
      toast.success(`PO #${updated.po_number} updated`);
      onStatusChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update PO');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDuplicate = () => {
    if (!po) return;
    onClose();
    navigate('/create-po', { state: { duplicateFrom: po } });
  };

  const handlePrint = () => window.print();

  const nextActions = po ? PO_STATUS_TRANSITIONS[po.status] || [] : [];
  const locked = po ? isTerminalPOStatus(po.status) && nextActions.length === 0 : false;

  const modalContent = (
    <div
      className="po-modal-portal vpo-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div className="vpo-modal-card" onClick={(e) => e.stopPropagation()}>
        {loading ? (
          <div className="text-center py-5" style={{ color: 'var(--text-muted)' }}>
            <i className="fa-solid fa-spinner fa-spin fa-2x mb-2 text-primary"></i>
            <p className="mb-0">Loading PO details...</p>
          </div>
        ) : po ? (
          <>
            {/* Top Modal Header */}
            <div className="po-no-print vpo-modal-head">
              <div>
                <div className="vpo-modal-title-row">
                  <h2 className="vpo-modal-title vpo-tabular">#{po.po_number}</h2>
                  <span className={`vpo-status is-${po.status || 'pending'}`}>
                    {STATUS_LABEL[po.status] || po.status}
                  </span>
                </div>
                <p className="vpo-cell-sub vpo-tabular mb-0">
                  Created by {po.creator_name || '—'}
                  {po.created_at ? ` · ${formatDateTime(po.created_at)}` : ''}
                </p>
              </div>

              <div className="vpo-modal-head-actions">
                {canManage && po.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (editing) {
                        setEditForm(initEditForm(po));
                        setEditing(false);
                      } else {
                        setConfirmTransition(null);
                        setEditing(true);
                      }
                    }}
                    className="vpo-btn"
                  >
                    <i className={`fa-solid ${editing ? 'fa-xmark' : 'fa-pen-to-square'}`}></i>
                    <span>{editing ? 'Cancel Edit' : 'Edit PO'}</span>
                  </button>
                )}
                {canManage && !editing && (
                  <button type="button" onClick={handleDuplicate} className="vpo-btn">
                    <i className="fa-solid fa-copy"></i>
                    <span>Reorder / Duplicate</span>
                  </button>
                )}
                <button type="button" onClick={onClose} className="vpo-close-btn" title="Close">
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            </div>

            {editing && editForm ? (
              <form onSubmit={handleSaveEdit} className="po-no-print vpo-edit-form">
                <div className="vpo-modal-body">
                  <div className="vpo-edit-grid">
                    <div>
                      <label className="vpo-field-label">Vendor *</label>
                      <select
                        value={editForm.vendor_id}
                        onChange={(e) => setEditForm((p) => ({ ...p, vendor_id: e.target.value }))}
                        className="vpo-select"
                        required
                      >
                        <option value="">-- Select Vendor --</option>
                        {editForm.vendor_id &&
                          !vendors.some((v) => String(v.id) === String(editForm.vendor_id)) && (
                            <option value={editForm.vendor_id}>
                              {po.vendor_name || `Vendor #${editForm.vendor_id}`} (Inactive)
                            </option>
                          )}
                        {vendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} {v.phone ? `(${v.phone})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  <div>
                    <label className="vpo-field-label">Order Date *</label>
                    <input
                      type="date"
                      value={editForm.order_date}
                      onChange={(e) => setEditForm((p) => ({ ...p, order_date: e.target.value }))}
                      className="vpo-input"
                      required
                    />
                  </div>
                  <div>
                    <label className="vpo-field-label">Expected Delivery</label>
                    <input
                      type="date"
                      value={editForm.expected_delivery_date}
                      onChange={(e) => setEditForm((p) => ({ ...p, expected_delivery_date: e.target.value }))}
                      className="vpo-input"
                    />
                  </div>
                </div>

                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="vpo-field-label mb-0">Line Items ({editForm.items.length})</span>
                  <button type="button" onClick={handleAddEditItem} className="vpo-btn">
                    <i className="fa-solid fa-plus"></i>
                    <span>Add Item</span>
                  </button>
                </div>

                <div className="d-flex flex-column gap-2 mb-3">
                  {editForm.items.map((it, idx) => (
                    <div key={idx} className="vpo-edit-item">
                      <div className="d-flex flex-column gap-1">
                        <input
                          type="text"
                          placeholder="Item name *"
                          value={it.item_name}
                          onChange={(e) => handleEditItemChange(idx, 'item_name', e.target.value)}
                          className="vpo-input"
                          required
                        />
                        <input
                          type="text"
                          placeholder="Specs / description"
                          value={it.description}
                          onChange={(e) => handleEditItemChange(idx, 'description', e.target.value)}
                          className="vpo-input"
                          style={{ height: '32px', fontSize: '0.78rem' }}
                        />
                      </div>
                      <div>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={it.quantity}
                          onChange={(e) => handleEditItemChange(idx, 'quantity', e.target.value)}
                          className="vpo-input vpo-tabular"
                          aria-label="Quantity"
                          required
                        />
                      </div>
                      <div>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.unit_price}
                          onChange={(e) => handleEditItemChange(idx, 'unit_price', e.target.value)}
                          className="vpo-input text-end vpo-tabular"
                          aria-label="Unit Price"
                          required
                        />
                      </div>
                      <div className="d-flex align-items-center justify-content-end gap-2 pt-1">
                        <span className="vpo-amount vpo-tabular" style={{ fontSize: '0.84rem' }}>
                          ৳{((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)).toLocaleString()}
                        </span>
                        {editForm.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveEditItem(idx)}
                            className="vpo-icon-btn is-delete"
                            title="Remove item"
                          >
                            <i className="fa-solid fa-trash-can"></i>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                  <div className="mb-3">
                    <label className="vpo-field-label">Instructions / Notes</label>
                    <textarea
                      rows={2}
                      value={editForm.notes}
                      onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                      className="vpo-input"
                      style={{ height: 'auto', minHeight: '64px' }}
                    />
                  </div>
                </div>

                <div className="vpo-modal-footer justify-content-between">
                  <div className="fw-bold vpo-tabular">
                    Updated Total:{' '}
                    <span style={{ color: 'var(--brand)' }}>
                      ৳{editGrandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditForm(initEditForm(po));
                        setEditing(false);
                      }}
                      className="vpo-btn"
                    >
                      Cancel
                    </button>
                    <button type="submit" disabled={savingEdit} className="vpo-btn vpo-btn-primary">
                      {savingEdit ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <div className="vpo-modal-body">
                  {/* Printable A4 PO Document Sheet */}
                  <div className="vpo-sheet">
                  <div className="vpo-sheet-head">
                    <div className="vpo-sheet-brand">
                      <BrandLogo alt="Speed Net Khulna" className="vpo-sheet-logo" />
                      <div>
                        <h3 className="vpo-sheet-company">Speed Net Khulna</h3>
                        <div className="vpo-sheet-tagline">Internet Service Provider (ISP)</div>
                      </div>
                    </div>
                    <div className="vpo-sheet-docmeta">
                      <span className="vpo-sheet-tag">Purchase Order</span>
                      <div className="vpo-sheet-ref vpo-tabular">#{po.po_number}</div>
                    </div>
                  </div>

                  <div className="vpo-sheet-strip">
                    <span><strong>Head Office:</strong> 83/3, Gagan Babu Road, Khulna</span>
                    <span>billing@speednetkhulna.com · +880 1910365577</span>
                  </div>

                  <div className="vpo-sheet-infogrid">
                    <div>
                      <div className="vpo-sheet-boxlabel">Vendor</div>
                      <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a' }}>
                        {po.vendor_name || 'N/A'}
                      </div>
                      {po.vendor_contact && <div className="text-muted">Attn: {po.vendor_contact}</div>}
                      {po.vendor_phone && <div className="text-muted vpo-tabular">Phone: {po.vendor_phone}</div>}
                      {po.vendor_email && <div className="text-muted">{po.vendor_email}</div>}
                    </div>

                    <div className="text-md-end vpo-tabular">
                      <div className="vpo-sheet-boxlabel">PO Status &amp; Dates</div>
                      <div>Order Date: <strong>{fmtDate(po.order_date)}</strong></div>
                      <div>Delivery: <strong>{po.expected_delivery_date ? fmtDate(po.expected_delivery_date) : '—'}</strong></div>
                      {po.challan_number && (
                        <div>Challan / Inv: <strong style={{ color: '#047857' }}>{po.challan_number}</strong></div>
                      )}
                      <div>
                        Status:{' '}
                        <span className={`vpo-status is-${po.status || 'pending'}`} style={{ marginLeft: '4px' }}>
                          {STATUS_LABEL[po.status] || po.status}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="vpo-sheet-tablewrap">
                    <table className="vpo-sheet-table vpo-tabular">
                      <thead>
                        <tr>
                          <th style={{ width: '36px' }}>#</th>
                          <th>Item Description</th>
                          <th style={{ width: '64px', textAlign: 'right' }}>Qty</th>
                          <th style={{ width: '105px', textAlign: 'right' }}>Unit Price</th>
                          <th style={{ width: '120px', textAlign: 'right' }}>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(po.items || []).length === 0 ? (
                          <tr>
                            <td colSpan="5" style={{ textAlign: 'center', color: '#64748b', padding: '1rem' }}>
                              No line items recorded on this purchase order.
                            </td>
                          </tr>
                        ) : (
                          (po.items || []).map((item, i) => (
                            <tr key={item.id || i}>
                              <td style={{ color: '#64748b' }}>{i + 1}</td>
                              <td>
                                <div style={{ fontWeight: 700 }}>{item.item_name}</div>
                                {item.description && (
                                  <div style={{ fontSize: '0.73rem', color: '#64748b' }}>{item.description}</div>
                                )}
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>{item.quantity}</td>
                              <td style={{ textAlign: 'right', color: '#475569' }}>৳{Number(item.unit_price).toLocaleString()}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700 }}>৳{Number(item.total_price).toLocaleString()}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan="4" style={{ textAlign: 'right' }}>Grand Total:</td>
                          <td style={{ textAlign: 'right', color: '#1d4ed8', fontSize: '0.94rem' }}>
                            ৳{Number(po.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {po.notes && (
                    <div className="vpo-sheet-notes">
                      <strong>Instructions / Notes:</strong>
                      <div style={{ whiteSpace: 'pre-wrap', marginTop: '0.2rem' }}>{po.notes}</div>
                    </div>
                  )}

                  {po.status_remarks && (
                    <div className="vpo-sheet-remarks">
                      <strong>Status Remarks:</strong>
                      <div style={{ whiteSpace: 'pre-wrap', marginTop: '0.2rem' }}>{po.status_remarks}</div>
                    </div>
                  )}

                  {(po.approved_at || po.ordered_at || po.received_at || po.cancelled_at) && (
                    <div className="vpo-sheet-trail vpo-tabular">
                      {po.approved_at && (
                        <span><strong>Approved:</strong> {po.approver_name || '—'} ({formatDateTime(po.approved_at)})</span>
                      )}
                      {po.ordered_at && (
                        <span><strong>Ordered:</strong> {formatDateTime(po.ordered_at)}</span>
                      )}
                      {po.received_at && (
                        <span>
                          <strong>Received:</strong> {po.receiver_name || '—'} ({formatDateTime(po.received_at)})
                          {po.received_to_stock ? ' · Stock synced' : ''}
                        </span>
                      )}
                      {po.cancelled_at && (
                        <span>
                          <strong>{po.status === 'rejected' ? 'Rejected' : 'Cancelled'}:</strong>{' '}
                          {po.canceller_name || '—'} ({formatDateTime(po.cancelled_at)})
                        </span>
                      )}
                    </div>
                  )}

                  <div className="vpo-sheet-sigs">
                    <div>
                      <div className="vpo-sheet-sigline">Prepared By ({po.creator_name || 'Speed Net'})</div>
                    </div>
                    <div>
                      <div className="vpo-sheet-sigline">
                        {po.approver_name ? `Approved By (${po.approver_name})` : 'Approved Authority'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Inline Status Transition Confirmation Box */}
                {canManage && confirmTransition && (
                  <div className="po-no-print vpo-confirm-box">
                    <div className="d-flex justify-content-between align-items-center">
                      <strong style={{ fontSize: '0.88rem' }}>
                        Confirm: Mark PO as {STATUS_LABEL[confirmTransition]}
                      </strong>
                      <button
                        type="button"
                        onClick={() => setConfirmTransition(null)}
                        className="vpo-btn"
                        style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
                      >
                        Cancel
                      </button>
                    </div>

                    {confirmTransition === 'received' && (
                      <div className="row g-2 align-items-end">
                        <div className="col-12 col-md-6">
                          <label className="vpo-field-label">Challan / Vendor Invoice No. (optional)</label>
                          <input
                            type="text"
                            placeholder="e.g. CH-2026-0412"
                            value={challanNumber}
                            onChange={(e) => setChallanNumber(e.target.value)}
                            className="vpo-input"
                          />
                        </div>
                        <div className="col-12 col-md-6">
                          <label className="d-flex align-items-center gap-2 mb-2" style={{ fontSize: '0.82rem', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={syncToStock}
                              onChange={(e) => setSyncToStock(e.target.checked)}
                              disabled={Boolean(po.received_to_stock)}
                            />
                            <span>
                              {po.received_to_stock
                                ? 'Already synced to Asset Stock'
                                : 'Add received items into Asset Stock Inventory'}
                            </span>
                          </label>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="vpo-field-label">
                        Remarks / Reason{' '}
                        {confirmTransition === 'cancelled' || confirmTransition === 'rejected' ? '*' : '(optional)'}
                      </label>
                      <input
                        type="text"
                        placeholder={
                          confirmTransition === 'cancelled' || confirmTransition === 'rejected'
                            ? 'Enter reason for cancelling/rejecting this order...'
                            : 'Optional approval or delivery note...'
                        }
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        className="vpo-input"
                      />
                    </div>

                      <div className="d-flex justify-content-end gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmTransition(null)}
                          disabled={updating}
                          className="vpo-btn"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmStatusChange}
                          disabled={updating}
                          className={`vpo-btn vpo-action-${confirmTransition}`}
                        >
                          {updating ? 'Updating...' : `Confirm ${STATUS_LABEL[confirmTransition]}`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="po-no-print vpo-modal-footer">
                  {!canManage ? (
                    <span className="vpo-cell-sub">
                      <i className="fa-solid fa-eye me-1"></i>
                      View-only access · management permission required to update status
                    </span>
                  ) : locked ? (
                    <span className="vpo-cell-sub">
                      <i className="fa-solid fa-lock me-1"></i>
                      This PO is {po.status} and locked from further changes.
                    </span>
                  ) : (
                    nextActions.map((next) => (
                      <button
                        key={next}
                        type="button"
                        onClick={() => startStatusConfirmation(next)}
                        disabled={updating}
                        className={`vpo-btn vpo-action-${next}`}
                      >
                        Mark as {STATUS_LABEL[next]}
                      </button>
                    ))
                  )}

                  <button type="button" onClick={handlePrint} className="vpo-btn ms-auto">
                    <i className="fa-solid fa-print"></i>
                    <span>Print</span>
                  </button>
                </div>
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default PODetailModal;
