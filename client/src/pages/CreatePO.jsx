import React, { useState, useEffect, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import BrandLogo from '../components/BrandLogo';
import { createPurchaseOrder, listProcurementVendors } from '../services/procurementService';
import { getDhakaDateYmd, money, fmtDate } from '../utils/formatters';
import '../styles/CreatePO.css';

const DEFAULT_LINE_ITEM = {
  item_name: '',
  description: '',
  quantity: 1,
  unit_price: 0,
};

const CreatePO = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const duplicateFrom = location.state?.duplicateFrom || null;

  const [loading, setLoading] = useState(false);
  const [vendorsLoading, setVendorsLoading] = useState(true);
  const [vendors, setVendors] = useState([]);
  const [vendorSearch, setVendorSearch] = useState('');
  const [errors, setErrors] = useState({});
  const [lastCreatedPO, setLastCreatedPO] = useState(null);

  const [formData, setFormData] = useState(() => {
    if (duplicateFrom) {
      const clonedItems =
        Array.isArray(duplicateFrom.items) && duplicateFrom.items.length
          ? duplicateFrom.items.map((it) => ({
              item_name: it.item_name || '',
              description: it.description || '',
              quantity: Number(it.quantity) || 1,
              unit_price: Number(it.unit_price) || 0,
            }))
          : [{ ...DEFAULT_LINE_ITEM }];
      return {
        vendor_id: duplicateFrom.vendor_id ? String(duplicateFrom.vendor_id) : '',
        order_date: getDhakaDateYmd(),
        expected_delivery_date: '',
        notes: duplicateFrom.notes || '',
        items: clonedItems,
      };
    }
    return {
      vendor_id: '',
      order_date: getDhakaDateYmd(),
      expected_delivery_date: '',
      notes: '',
      items: [{ ...DEFAULT_LINE_ITEM }],
    };
  });

  useEffect(() => {
    if (duplicateFrom?.po_number) {
      toast.success(`Pre-filled from PO #${duplicateFrom.po_number}`);
    }
  }, [duplicateFrom?.po_number]);

  useEffect(() => {
    let isMounted = true;
    setVendorsLoading(true);
    listProcurementVendors()
      .then((list) => {
        if (isMounted) setVendors(list);
      })
      .catch(() => {
        if (isMounted) toast.error('Could not load vendor list');
      })
      .finally(() => {
        if (isMounted) setVendorsLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const filteredVendors = useMemo(() => {
    const term = vendorSearch.trim().toLowerCase();
    if (!term) return vendors;
    return vendors.filter((v) =>
      `${v.name || ''} ${v.phone || ''} ${v.contact_person || ''}`.toLowerCase().includes(term)
    );
  }, [vendors, vendorSearch]);

  const selectedVendor = useMemo(
    () => vendors.find((v) => String(v.id) === String(formData.vendor_id)),
    [vendors, formData.vendor_id]
  );

  const getSubtotal = (item) => (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);

  const grandTotal = useMemo(
    () => formData.items.reduce((sum, item) => sum + getSubtotal(item), 0),
    [formData.items]
  );

  const totalQuantity = useMemo(
    () => formData.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
    [formData.items]
  );

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const handleItemChange = (index, field, value) => {
    setFormData((prev) => {
      const items = [...prev.items];
      items[index] = { ...items[index], [field]: value };
      return { ...prev, items };
    });
    const errKey =
      field === 'item_name'
        ? `item_${index}_name`
        : field === 'quantity'
        ? `item_${index}_qty`
        : field === 'unit_price'
        ? `item_${index}_price`
        : '';
    if (errKey) {
      setErrors((prev) => ({ ...prev, [errKey]: undefined }));
    }
  };

  const handleAddItem = () => {
    setFormData((prev) => ({
      ...prev,
      items: [...prev.items, { ...DEFAULT_LINE_ITEM }],
    }));
  };

  const handleRemoveItem = (index) => {
    if (formData.items.length <= 1) {
      toast.error('At least one item is required');
      return;
    }
    setFormData((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }));
    setErrors({});
  };

  const handleReset = () => {
    setFormData({
      vendor_id: '',
      order_date: getDhakaDateYmd(),
      expected_delivery_date: '',
      notes: '',
      items: [{ ...DEFAULT_LINE_ITEM }],
    });
    setVendorSearch('');
    setErrors({});
  };

  const validateForm = () => {
    const errs = {};
    if (!formData.vendor_id) {
      errs.vendor_id = 'Select a vendor';
    }
    if (!formData.order_date) {
      errs.order_date = 'Provide the order date';
    }
    if (
      formData.order_date &&
      formData.expected_delivery_date &&
      formData.expected_delivery_date < formData.order_date
    ) {
      errs.expected_delivery_date = 'Expected delivery cannot be before order date';
    }

    formData.items.forEach((it, idx) => {
      if (!String(it.item_name || '').trim()) {
        errs[`item_${idx}_name`] = 'Item name is required';
      }
      if (!(Number(it.quantity) > 0)) {
        errs[`item_${idx}_qty`] = 'Quantity must be 1 or more';
      }
      if (Number(it.unit_price) < 0 || Number.isNaN(Number(it.unit_price))) {
        errs[`item_${idx}_price`] = 'Price must be 0 or more';
      }
    });

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) {
      toast.error('Please fix the highlighted errors');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        vendor_id: Number(formData.vendor_id),
        order_date: formData.order_date,
        expected_delivery_date: formData.expected_delivery_date || null,
        notes: formData.notes?.trim() || null,
        items: formData.items.map((it) => ({
          item_name: String(it.item_name).trim(),
          description: String(it.description || '').trim(),
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
        })),
      };

      const created = await createPurchaseOrder(payload);
      setLastCreatedPO(created);
      toast.success(`Purchase order #${created.po_number} created!`);
      handleReset();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create purchase order');
    } finally {
      setLoading(false);
    }
  };

  const handlePrint = () => window.print();

  return (
    <div className="po-page-container">
      <div className="po-shell">
        {/* Top Bar Header (hidden in print) */}
        <div className="po-top-bar po-no-print">
          <div className="po-top-bar-left">
            <div className="po-top-icon">
              <i className="fa-solid fa-file-invoice-dollar"></i>
            </div>
            <div className="po-title-block">
              <h1>Create Purchase Order</h1>
              <div className="po-subtitle">
                <span>Speed Net Khulna</span>
                <span aria-hidden="true">·</span>
                <span>Procurement Entry &amp; Live A4 Preview</span>
              </div>
            </div>
          </div>

          <div className="po-top-bar-actions">
            <Link to="/view-pos" className="po-btn">
              <i className="fa-solid fa-list-check"></i>
              <span>View POs</span>
            </Link>
            <button type="button" onClick={handlePrint} className="po-btn">
              <i className="fa-solid fa-print"></i>
              <span>Print Draft</span>
            </button>
            <button type="button" onClick={handleReset} className="po-btn po-btn-danger-outline">
              <i className="fa-solid fa-rotate-left"></i>
              <span>Reset</span>
            </button>
          </div>
        </div>

        {lastCreatedPO && (
          <div
            className="po-no-print d-flex flex-wrap align-items-center justify-content-between gap-2 px-3 py-2 rounded"
            style={{
              background: 'var(--success-soft)',
              border: '1px solid var(--success-border)',
              color: 'var(--success)',
              fontSize: '0.86rem',
            }}
          >
            <span>
              <i className="fa-solid fa-circle-check me-2"></i>
              Created PO <strong className="po-tabular">#{lastCreatedPO.po_number}</strong> successfully.
            </span>
            <div className="d-flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/view-pos')}
                className="po-btn"
                style={{ padding: '0.32rem 0.75rem', fontSize: '0.78rem' }}
              >
                Open Purchase Orders
              </button>
              <button
                type="button"
                onClick={() => setLastCreatedPO(null)}
                className="po-btn"
                style={{ padding: '0.32rem 0.6rem', fontSize: '0.78rem' }}
                aria-label="Dismiss"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
          </div>
        )}

        {/* Main 2-Column Workspace */}
        <div className="po-main-grid">
          {/* Left: Entry Form */}
          <form onSubmit={handleSubmit} className="po-form-card po-no-print">
            <div className="po-card-header">
              <h2>
                <i className="fa-solid fa-pen-to-square" style={{ color: 'var(--brand)' }}></i>
                <span>Purchase Order Details</span>
              </h2>
              <span className="po-card-header-meta po-tabular">
                {formData.items.length} item{formData.items.length === 1 ? '' : 's'} · {totalQuantity} pcs
              </span>
            </div>

            <div className="po-card-body">
              {/* 1. Vendor & Schedule */}
              <div className="po-section-block">
                <div className="po-section-heading">
                  <i className="fa-solid fa-store"></i>
                  <span>Vendor &amp; Delivery Schedule</span>
                </div>

                <div className="row g-3">
                  <div className="col-12 col-md-7">
                    <div className="po-field-group">
                      <label>
                        Vendor <span className="req">*</span>
                      </label>
                      <input
                        type="text"
                        className="po-input mb-1"
                        placeholder="Filter vendor by name, phone, or contact..."
                        value={vendorSearch}
                        onChange={(e) => setVendorSearch(e.target.value)}
                      />
                      <select
                        name="vendor_id"
                        value={formData.vendor_id}
                        onChange={handleInputChange}
                        disabled={vendorsLoading}
                        className={`po-select ${errors.vendor_id ? 'has-error' : ''}`}
                      >
                        <option value="">
                          {vendorsLoading
                            ? 'Loading vendors...'
                            : `-- Choose Vendor (${filteredVendors.length}) --`}
                        </option>
                        {filteredVendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} {v.phone ? `(${v.phone})` : ''}
                          </option>
                        ))}
                      </select>
                      {errors.vendor_id && <div className="po-error-msg">{errors.vendor_id}</div>}

                      {selectedVendor && (
                        <div className="po-vendor-summary">
                          <strong>{selectedVendor.name}</strong>
                          <div className="po-tabular">
                            {selectedVendor.contact_person && `Attn: ${selectedVendor.contact_person}`}
                            {selectedVendor.contact_person && selectedVendor.phone ? ' · ' : ''}
                            {selectedVendor.phone && `Phone: ${selectedVendor.phone}`}
                          </div>
                          {selectedVendor.email && <div>{selectedVendor.email}</div>}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="col-12 col-md-5 d-flex flex-column gap-3">
                    <div className="po-field-group">
                      <label>
                        Order Date <span className="req">*</span>
                      </label>
                      <input
                        type="date"
                        name="order_date"
                        value={formData.order_date}
                        onChange={handleInputChange}
                        className={`po-input ${errors.order_date ? 'has-error' : ''}`}
                      />
                      {errors.order_date && <div className="po-error-msg">{errors.order_date}</div>}
                    </div>

                    <div className="po-field-group">
                      <label>Expected Delivery Date</label>
                      <input
                        type="date"
                        name="expected_delivery_date"
                        min={formData.order_date || undefined}
                        value={formData.expected_delivery_date}
                        onChange={handleInputChange}
                        className={`po-input ${errors.expected_delivery_date ? 'has-error' : ''}`}
                      />
                      {errors.expected_delivery_date && (
                        <div className="po-error-msg">{errors.expected_delivery_date}</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Line Items */}
              <div className="po-section-block po-section-divider">
                <div className="d-flex justify-content-between align-items-center">
                  <div className="po-section-heading">
                    <i className="fa-solid fa-list-ol"></i>
                    <span>Line Items ({formData.items.length})</span>
                  </div>
                  <button type="button" onClick={handleAddItem} className="po-btn-add-item">
                    <i className="fa-solid fa-plus"></i>
                    <span>Add Line Item</span>
                  </button>
                </div>

                <div className="po-items-list">
                  {formData.items.map((item, idx) => {
                    const subtotal = getSubtotal(item);
                    return (
                      <div key={idx} className="po-item-row">
                        <div className="po-item-header">
                          <span className="po-item-index po-tabular">Item #{idx + 1}</span>
                          <div className="po-item-right">
                            <span className="po-item-subtotal po-tabular">
                              Subtotal: <span>{money(subtotal)}</span>
                            </span>
                            {formData.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(idx)}
                                className="po-del-btn"
                                title="Remove item"
                              >
                                <i className="fa-solid fa-trash-can"></i>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="po-item-fields">
                          <div className="po-field-group">
                            <label>
                              Item Name <span className="req">*</span>
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. ONU Device / Cat6 Cable / Router"
                              value={item.item_name}
                              onChange={(e) => handleItemChange(idx, 'item_name', e.target.value)}
                              className={`po-input ${errors[`item_${idx}_name`] ? 'has-error' : ''}`}
                            />
                            {errors[`item_${idx}_name`] && (
                              <div className="po-error-msg">{errors[`item_${idx}_name`]}</div>
                            )}
                            <input
                              type="text"
                              placeholder="Specification or model details (optional)"
                              value={item.description}
                              onChange={(e) => handleItemChange(idx, 'description', e.target.value)}
                              className="po-input mt-1"
                              style={{ height: '32px', fontSize: '0.8rem' }}
                            />
                          </div>

                          <div className="po-field-group">
                            <label>
                              Quantity <span className="req">*</span>
                            </label>
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={item.quantity}
                              onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                              className={`po-input po-tabular ${errors[`item_${idx}_qty`] ? 'has-error' : ''}`}
                            />
                            {errors[`item_${idx}_qty`] && (
                              <div className="po-error-msg">{errors[`item_${idx}_qty`]}</div>
                            )}
                          </div>

                          <div className="po-field-group">
                            <label>
                              Unit Price (৳) <span className="req">*</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.unit_price}
                              onChange={(e) => handleItemChange(idx, 'unit_price', e.target.value)}
                              className={`po-input text-end po-tabular ${errors[`item_${idx}_price`] ? 'has-error' : ''}`}
                            />
                            {errors[`item_${idx}_price`] && (
                              <div className="po-error-msg">{errors[`item_${idx}_price`]}</div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 3. Notes / Terms */}
              <div className="po-section-block po-section-divider">
                <div className="po-section-heading">
                  <i className="fa-solid fa-clipboard-check"></i>
                  <span>Remarks &amp; Procurement Terms</span>
                </div>
                <textarea
                  name="notes"
                  rows={3}
                  placeholder="Enter delivery instructions, billing conditions, or payment agreements..."
                  value={formData.notes}
                  onChange={handleInputChange}
                  className="po-textarea"
                />
              </div>
            </div>

            {/* Form Footer */}
            <div className="po-form-footer">
              <div className="po-total-display po-tabular">
                <div className="po-total-label">Total Payable</div>
                <div className="po-total-amount">{money(grandTotal)}</div>
                <div className="po-total-sub">
                  {totalQuantity} pcs across {formData.items.length} item{formData.items.length === 1 ? '' : 's'}
                </div>
              </div>

              <button type="submit" disabled={loading} className="po-submit-btn">
                {loading ? (
                  <>
                    <i className="fa-solid fa-spinner fa-spin"></i>
                    <span>Creating...</span>
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-circle-check"></i>
                    <span>Create Purchase Order</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Right: Live A4 Official Document Preview */}
          <div className="po-preview-sticky">
            <div className="po-preview-top-hint po-no-print">
              <span>Official Document Preview (A4)</span>
              <span>Live updates as you type</span>
            </div>

            <div className="po-a4-sheet">
              <div className="po-sheet-header">
                <div className="po-sheet-brand">
                  <BrandLogo className="po-sheet-logo" alt="Speed Net Khulna" />
                  <div>
                    <h3 className="po-company-name">Speed Net Khulna</h3>
                    <div className="po-company-tagline">Internet Service Provider (ISP)</div>
                  </div>
                </div>

                <div className="po-sheet-doc-meta">
                  <div className="po-sheet-badges">
                    <span className="po-doc-title-badge">Purchase Order</span>
                    <span className="po-draft-tag">Draft</span>
                  </div>
                  <div className="po-ref-code po-tabular">
                    REF: PO-DRAFT-{(formData.order_date || '').replace(/-/g, '') || 'NEW'}
                  </div>
                </div>
              </div>

              <div className="po-company-contact-strip">
                <span>
                  <strong>Head Office:</strong> 83/3, Gagan Babu Road, Khulna
                </span>
                <span className="po-tabular">billing@speednetkhulna.com · +880 1910365577</span>
              </div>

              <div className="po-meta-grid">
                <div>
                  <div className="po-meta-box-title">Vendor / Supplier</div>
                  <div className="po-vendor-name-lead">{selectedVendor?.name || '—'}</div>
                  {selectedVendor?.contact_person && (
                    <div className="po-vendor-detail">Attn: {selectedVendor.contact_person}</div>
                  )}
                  {selectedVendor?.phone && (
                    <div className="po-vendor-detail po-tabular">Phone: {selectedVendor.phone}</div>
                  )}
                  {selectedVendor?.email && (
                    <div className="po-vendor-detail">{selectedVendor.email}</div>
                  )}
                </div>

                <div className="po-tabular">
                  <div className="po-meta-box-title">Order Information</div>
                  <div className="po-meta-row">
                    <span className="po-meta-label">Order Date:</span>
                    <span className="po-meta-val">{fmtDate(formData.order_date)}</span>
                  </div>
                  <div className="po-meta-row">
                    <span className="po-meta-label">Delivery Date:</span>
                    <span className="po-meta-val">
                      {formData.expected_delivery_date ? fmtDate(formData.expected_delivery_date) : 'Standard / Open'}
                    </span>
                  </div>
                  <div className="po-meta-row">
                    <span className="po-meta-label">Status:</span>
                    <span className="po-meta-val" style={{ color: '#92400e' }}>Pending</span>
                  </div>
                </div>
              </div>

              <div className="po-sheet-table-wrap">
                <table className="po-sheet-table po-tabular">
                  <thead>
                    <tr>
                      <th style={{ width: '34px' }}>SL</th>
                      <th>Item Description</th>
                      <th style={{ width: '58px', textAlign: 'center' }}>Qty</th>
                      <th style={{ width: '92px', textAlign: 'right' }}>Rate (৳)</th>
                      <th style={{ width: '105px', textAlign: 'right' }}>Total (৳)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formData.items.map((it, idx) => (
                      <tr key={idx}>
                        <td style={{ color: '#64748b', fontWeight: 700 }}>{idx + 1}</td>
                        <td>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{it.item_name || '—'}</div>
                          {it.description && (
                            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{it.description}</div>
                          )}
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 600 }}>{it.quantity}</td>
                        <td style={{ textAlign: 'right', color: '#475569' }}>
                          {Number(it.unit_price || 0).toLocaleString()}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>
                          {getSubtotal(it).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan="4" style={{ textAlign: 'right' }}>Grand Total:</td>
                      <td style={{ textAlign: 'right', color: '#1d4ed8' }}>
                        ৳{grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {formData.notes && (
                <div className="po-sheet-notes">
                  <strong>Terms &amp; Instructions:</strong>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{formData.notes}</div>
                </div>
              )}

              <div className="po-signatures-grid">
                <div>
                  <div className="po-sig-line">Prepared By (Procurement)</div>
                </div>
                <div>
                  <div className="po-sig-line">Authorized Signatory</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreatePO;
