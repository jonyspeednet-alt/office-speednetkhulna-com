import React, { useState, useEffect } from 'react';
import {
  previewRetroactiveBandwidthCorrection,
  applyRetroactiveBandwidthCorrection,
} from '../../services/resellerService';
import { notify } from '../../utils/notify';
import { confirmAction } from '../../utils/confirm';

const BW_TYPES = [
  { label: 'NTTN Capacity', value: 'NTTN' },
  { label: 'IIG Bandwidth', value: 'IIG' },
  { label: 'BDIX Bandwidth', value: 'BDIX' },
  { label: 'CDN Bandwidth', value: 'CDN' },
  { label: 'BCDN Bandwidth', value: 'BCDN' },
  { label: 'GGC Bandwidth', value: 'GGC' },
  { label: 'FNA Bandwidth', value: 'FNA' },
];

const CORRECTION_TYPES = [
  { label: 'Bandwidth Quantity', value: 'bandwidth', icon: 'fa-tachometer-alt' },
  { label: 'Rate (Price/Mbps)', value: 'rate', icon: 'fa-tags' },
];

const fmtTk = (n) => {
  const num = Number(n || 0);
  return `${num.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} ৳`;
};

const emptyCorrection = () => ({
  correction_type: 'bandwidth',
  bw_type: 'NTTN',
  change_type: 'increase',
  amount: '',
  new_rate: '',
  effective_date: '',
});

const CorrectionRow = ({ item, idx, onChange, onRemove, disabled, canRemove }) => {
  const isBw = item.correction_type === 'bandwidth';
  const isRate = item.correction_type === 'rate';

  return (
    <div className={`inv-retro-row-card ${isBw ? 'is-bw' : 'is-rate'}`}>
      <div className="d-flex align-items-center justify-content-between mb-2">
        <div className="d-flex align-items-center gap-2">
          <span className="inv-retro-row-type">
            <i className={`fas ${isBw ? 'fa-tachometer-alt' : 'fa-tags'} me-1`} />
            {isBw ? 'Bandwidth Qty' : 'Rate Change'}
          </span>
          <span className="inv-muted-sm">· Correction #{idx + 1}</span>
        </div>
        {canRemove && (
          <button
            type="button"
            className="inv-action-btn inv-action-danger-ghost inv-btn-xs"
            onClick={() => onRemove(idx)}
            disabled={disabled}
            title="Remove this correction"
            aria-label={`Remove correction ${idx + 1}`}
          >
            <i className="fas fa-times" />
          </button>
        )}
      </div>

      <div className="row g-2">
        <div className="col-md-4">
          <label className="inv-field-label">Type</label>
          <select
            className="form-select form-select-sm inv-control"
            value={item.correction_type}
            onChange={(e) => onChange(idx, 'correction_type', e.target.value)}
            disabled={disabled}
          >
            {CORRECTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="col-md-4">
          <label className="inv-field-label">Bandwidth Type</label>
          <select
            className="form-select form-select-sm inv-control"
            value={item.bw_type}
            onChange={(e) => onChange(idx, 'bw_type', e.target.value)}
            disabled={disabled}
          >
            {BW_TYPES.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </div>

        <div className="col-md-4">
          <label className="inv-field-label">Effective Date</label>
          <input
            type="date"
            className="form-control form-control-sm inv-control"
            value={item.effective_date}
            onChange={(e) => onChange(idx, 'effective_date', e.target.value)}
            required
            disabled={disabled}
          />
        </div>

        {isBw && (
          <>
            <div className="col-md-6">
              <label className="inv-field-label">Action</label>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className={`inv-action-btn flex-fill justify-content-center ${
                    item.change_type === 'increase' ? 'inv-action-success' : 'inv-action-ghost'
                  }`}
                  onClick={() => onChange(idx, 'change_type', 'increase')}
                  disabled={disabled}
                >
                  <i className="fas fa-arrow-up" />
                  <span>Increase</span>
                </button>
                <button
                  type="button"
                  className={`inv-action-btn flex-fill justify-content-center ${
                    item.change_type === 'decrease' ? 'inv-action-danger' : 'inv-action-ghost'
                  }`}
                  onClick={() => onChange(idx, 'change_type', 'decrease')}
                  disabled={disabled}
                >
                  <i className="fas fa-arrow-down" />
                  <span>Decrease</span>
                </button>
              </div>
            </div>
            <div className="col-md-6">
              <label className="inv-field-label">Amount (Mbps)</label>
              <input
                type="number"
                min="1"
                step="1"
                className="form-control form-control-sm inv-control"
                placeholder="e.g. 500"
                value={item.amount}
                onChange={(e) => onChange(idx, 'amount', e.target.value)}
                required
                disabled={disabled}
              />
            </div>
          </>
        )}

        {isRate && (
          <div className="col-md-6">
            <label className="inv-field-label">New Rate (৳ / Mbps / month)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="form-control form-control-sm inv-control"
              placeholder="e.g. 800"
              value={item.new_rate}
              onChange={(e) => onChange(idx, 'new_rate', e.target.value)}
              required
              disabled={disabled}
            />
          </div>
        )}
      </div>
    </div>
  );
};

const RetroactiveCorrectionModal = ({ reseller, isOpen, onClose, onSuccess }) => {
  const [corrections, setCorrections] = useState([emptyCorrection()]);
  const [adminNote, setAdminNote] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [applying, setApplying] = useState(false);

  // Reset form & preview when closing or switching reseller
  useEffect(() => {
    if (!isOpen) {
      setCorrections([emptyCorrection()]);
      setAdminNote('');
      setPreviewData(null);
    }
  }, [isOpen, reseller?.id]);

  // Close on Escape when not applying
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !applying) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, applying, onClose]);

  if (!isOpen) return null;

  const handleChangeItem = (idx, field, value) => {
    setCorrections((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, [field]: value };
        if (field === 'correction_type') {
          updated.amount = '';
          updated.new_rate = '';
          updated.change_type = 'increase';
        }
        return updated;
      })
    );
    setPreviewData(null);
  };

  const handleAddCorrection = () => {
    setCorrections((prev) => [...prev, emptyCorrection()]);
    setPreviewData(null);
  };

  const handleRemoveCorrection = (idx) => {
    setCorrections((prev) => prev.filter((_, i) => i !== idx));
    setPreviewData(null);
  };

  const validateAll = () => {
    for (let i = 0; i < corrections.length; i++) {
      const c = corrections[i];
      if (!c.effective_date) {
        notify.error(`Correction #${i + 1}: effective date is required`);
        return false;
      }
      if (c.correction_type === 'bandwidth') {
        if (!c.amount || Number(c.amount) <= 0) {
          notify.error(`Correction #${i + 1}: bandwidth amount must be > 0`);
          return false;
        }
      } else if (c.new_rate === '' || c.new_rate === undefined || Number(c.new_rate) < 0) {
        notify.error(`Correction #${i + 1}: new rate must be ≥ 0`);
        return false;
      }
    }
    return true;
  };

  const buildPayload = () => ({
    corrections: corrections.map((c) => ({
      correction_type: c.correction_type,
      bw_type: c.bw_type,
      effective_date: c.effective_date,
      ...(c.correction_type === 'bandwidth'
        ? { change_type: c.change_type, amount: Number(c.amount) }
        : { new_rate: Number(c.new_rate) }),
    })),
    admin_note: adminNote.trim(),
  });

  const handlePreview = async (e) => {
    e?.preventDefault();
    if (!validateAll() || !reseller?.id) return;
    setLoadingPreview(true);
    try {
      const res = await previewRetroactiveBandwidthCorrection(reseller.id, buildPayload());
      setPreviewData(res);
      notify.info('Impact preview calculated successfully');
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to simulate retroactive correction');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleApply = async () => {
    if (!adminNote.trim()) {
      notify.error('Admin justification note is required');
      return;
    }

    const bwCorrSummary = corrections
      .filter((c) => c.correction_type === 'bandwidth')
      .map((c) => `${c.change_type === 'increase' ? '↑' : '↓'} ${c.amount} Mbps ${c.bw_type} from ${c.effective_date}`)
      .join(', ');
    const rateCorrSummary = corrections
      .filter((c) => c.correction_type === 'rate')
      .map((c) => `${c.bw_type} rate → ${c.new_rate}৳ from ${c.effective_date}`)
      .join(', ');
    const summary = [bwCorrSummary, rateCorrSummary].filter(Boolean).join(' | ');

    const confirmed = await confirmAction({
      title: 'Apply Retroactive Correction?',
      text: `Apply: ${summary}. This will permanently recalculate ${previewData?.affected_finalized_count || 0} finalized bill(s) and synchronize all ledger dues.`,
      confirmText: 'Yes, Apply & Recalculate',
      danger: true,
    });

    if (!confirmed) return;

    setApplying(true);
    try {
      const res = await applyRetroactiveBandwidthCorrection(reseller.id, buildPayload());
      notify.success(res.message || 'Correction applied successfully!');
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to apply retroactive correction');
    } finally {
      setApplying(false);
    }
  };

  const bwCount = corrections.filter((c) => c.correction_type === 'bandwidth').length;
  const rateCount = corrections.filter((c) => c.correction_type === 'rate').length;
  const metaSummary = [
    reseller?.name || reseller?.reseller_name || reseller?.company_name || `#${reseller?.id}`,
    `ID ${reseller?.id}`,
    bwCount > 0 ? `${bwCount} BW` : null,
    rateCount > 0 ? `${rateCount} Rate` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="inv-modal-overlay no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="retroModalTitle"
      onClick={() => !applying && onClose?.()}
    >
      <div className="inv-modal-card inv-modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-head">
          <div>
            <h5 id="retroModalTitle" className="m-0 fw-bold">
              Retroactive Correction
            </h5>
            <div className="inv-muted-sm mt-1">{metaSummary}</div>
          </div>
          <button
            type="button"
            className="inv-modal-close"
            onClick={onClose}
            disabled={applying}
            aria-label="Close"
          >
            <i className="fas fa-times" />
          </button>
        </div>

        <div className="inv-modal-body inv-modal-scroll">
          <form onSubmit={handlePreview}>
            <div className="d-flex align-items-center justify-content-between mb-3 gap-2 flex-wrap">
              <div className="inv-card-heading">
                <i className="fas fa-list-ul me-1" />
                Corrections{' '}
                <span className="inv-muted-sm fw-normal">
                  ({corrections.length} item{corrections.length !== 1 ? 's' : ''})
                </span>
              </div>
              <button
                type="button"
                className="inv-action-btn inv-action-outline"
                onClick={handleAddCorrection}
                disabled={applying}
              >
                <i className="fas fa-plus" />
                <span>Add Correction</span>
              </button>
            </div>

            {corrections.map((item, idx) => (
              <CorrectionRow
                key={idx}
                item={item}
                idx={idx}
                onChange={handleChangeItem}
                onRemove={handleRemoveCorrection}
                disabled={applying}
                canRemove={corrections.length > 1}
              />
            ))}

            <div className="d-flex justify-content-end mt-2">
              <button
                type="submit"
                className="inv-action-btn inv-action-primary"
                disabled={loadingPreview || applying}
              >
                {loadingPreview ? (
                  <>
                    <span className="spinner-border spinner-border-sm" />
                    <span>Calculating Impact...</span>
                  </>
                ) : (
                  <>
                    <i className="fas fa-calculator" />
                    <span>Preview Financial Impact</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {previewData && (
            <div className="inv-retro-preview">
              <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                <h6 className="fw-bold m-0">
                  <i className="fas fa-chart-line me-1 text-primary-custom" />
                  Cascading Impact Timeline
                </h6>
                <div className="inv-muted-sm fw-semibold inv-num">
                  <span>{previewData.affected_finalized_count} Bill(s) Affected</span>
                  <span className="mx-2">·</span>
                  <span className={previewData.total_financial_delta >= 0 ? 'text-danger' : 'text-success'}>
                    Net Δ {previewData.total_financial_delta >= 0 ? '+' : ''}
                    {fmtTk(previewData.total_financial_delta)}
                  </span>
                </div>
              </div>

              {Array.isArray(previewData.corrections) && previewData.corrections.length > 0 && (
                <div className="inv-muted-sm mb-3">
                  {previewData.corrections
                    .map((c) =>
                      c.correction_type === 'bandwidth'
                        ? `${c.change_type === 'increase' ? '↑' : '↓'} ${c.amount} Mbps ${c.bw_type} (from ${c.effective_date})`
                        : `${c.bw_type} rate → ${fmtTk(c.new_rate)} (from ${c.effective_date})`
                    )
                    .join(' · ')}
                </div>
              )}

              <div className="table-responsive inv-retro-timeline-wrap mb-3">
                <table className="table table-sm align-middle mb-0 text-center inv-rules-table">
                  <thead>
                    <tr>
                      <th className="text-start ps-3">Month</th>
                      <th className="text-end">Old Bill</th>
                      <th className="text-end">New Bill</th>
                      <th className="text-end">Old Prev Due</th>
                      <th className="text-end">New Prev Due</th>
                      <th className="text-end">Old Closing Due</th>
                      <th className="text-end pe-3">New Closing Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.timeline?.map((row) => {
                      const billDiff = row.new_amount - row.old_amount;
                      return (
                        <tr key={row.month}>
                          <td className="text-start ps-3 fw-bold inv-num">{row.month}</td>
                          <td className="text-end inv-muted-sm inv-num">{fmtTk(row.old_amount)}</td>
                          <td
                            className={`text-end fw-semibold inv-num ${
                              billDiff > 0 ? 'text-danger' : billDiff < 0 ? 'text-success' : ''
                            }`}
                          >
                            {fmtTk(row.new_amount)}
                            {billDiff !== 0 && (
                              <span className="ms-1 small opacity-75">
                                ({billDiff > 0 ? '+' : ''}
                                {fmtTk(billDiff)})
                              </span>
                            )}
                          </td>
                          <td className="text-end inv-muted-sm inv-num">{fmtTk(row.old_previous_due)}</td>
                          <td className="text-end fw-semibold inv-num">{fmtTk(row.new_previous_due)}</td>
                          <td className="text-end inv-muted-sm inv-num">{fmtTk(row.old_closing_due)}</td>
                          <td
                            className={`text-end pe-3 fw-bold inv-num ${
                              row.new_closing_due > row.old_closing_due
                                ? 'text-danger'
                                : row.new_closing_due < row.old_closing_due
                                  ? 'text-success'
                                  : ''
                            }`}
                          >
                            {fmtTk(row.new_closing_due)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {previewData.projected_month && (
                <div className="inv-retro-projected mb-3">
                  <div>
                    <strong className="me-2">Current Month ({previewData.projected_month.month})</strong>
                    <span className="inv-muted-sm">Will inherit updated Previous Due:</span>{' '}
                    <strong className="inv-num">{fmtTk(previewData.projected_month.new_previous_due)}</strong>
                  </div>
                  <div className="text-end">
                    <span className="inv-muted-sm">New Projected Total:</span>{' '}
                    <strong className="text-primary-custom inv-num">
                      {fmtTk(previewData.projected_month.new_projected_total)}
                    </strong>
                  </div>
                </div>
              )}

              <div className="inv-retro-justify">
                <label className="inv-field-label d-flex justify-content-between mb-2">
                  <span>
                    <i className="fas fa-sticky-note me-1 text-warning" />
                    Admin Justification (Mandatory)
                  </span>
                  <span className="text-danger">* Required for Audit Trail</span>
                </label>
                <textarea
                  className="form-control form-control-sm inv-control"
                  rows="2"
                  placeholder="e.g. Approved NTTN upgrade from 12 Aug 2026 was missed in portal entries. Rate correction for Sep per agreement."
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  disabled={applying}
                />
              </div>
            </div>
          )}
        </div>

        <div className="inv-modal-foot">
          <button
            type="button"
            className="inv-action-btn inv-action-ghost"
            onClick={onClose}
            disabled={applying}
          >
            Cancel
          </button>
          {previewData && (
            <button
              type="button"
              className="inv-action-btn inv-action-danger"
              onClick={handleApply}
              disabled={applying || !adminNote.trim()}
            >
              {applying ? (
                <>
                  <span className="spinner-border spinner-border-sm" />
                  <span>Recalculating & Synchronizing...</span>
                </>
              ) : (
                <>
                  <i className="fas fa-check-circle" />
                  <span>Confirm & Recalculate {previewData.affected_finalized_count} Bill(s)</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default RetroactiveCorrectionModal;
