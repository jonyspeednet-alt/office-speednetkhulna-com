import React, { useMemo, useState } from 'react';
import { isSuperAdminUser } from '../utils/pageAccess';

const SavedOnboardingsModal = ({
  open,
  loading,
  rows = [],
  user,
  onClose,
  onLoadOne,
  onDeleteOne,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (Array.isArray(rows) ? rows : []).filter((r) => {
      if (statusFilter !== 'all' && String(r.status || '').toLowerCase() !== statusFilter) {
        return false;
      }
      if (!term) return true;
      return (
        String(r.ref_number || '').toLowerCase().includes(term) ||
        String(r.partner_name || '').toLowerCase().includes(term) ||
        String(r.reseller_code || '').toLowerCase().includes(term) ||
        String(r.contact_number || '').toLowerCase().includes(term)
      );
    });
  }, [rows, search, statusFilter]);

  if (!open) return null;

  const canDeleteRow = (row) => {
    if (!user || !row) return false;
    if (String(row.status || '').toLowerCase() === 'converted') return false;
    if (isSuperAdminUser(user)) return true;
    return Number(row.submitted_by) === Number(user.id);
  };

  return (
    <div
      className="po-modal-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Partner Onboardings"
      onClick={onClose}
    >
      <div className="po-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="po-modal-head">
          <h3>Saved Partner Onboardings</h3>
          <button type="button" className="po-btn po-btn-secondary" onClick={onClose}>
            <i className="fas fa-times" /> Close
          </button>
        </div>

        <div className="po-modal-filters">
          <input
            type="text"
            className="po-input"
            placeholder="Search by ref, partner name, code, or contact..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="po-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="submitted">Submitted</option>
            <option value="verified">Verified</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="converted">Converted</option>
          </select>
        </div>

        <div className="po-modal-body">
          {loading ? (
            <div className="po-modal-empty">
              <i className="fas fa-spinner fa-spin" /> Loading onboardings...
            </div>
          ) : filtered.length === 0 ? (
            <div className="po-modal-empty">No onboarding forms found.</div>
          ) : (
            <table className="po-modal-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Partner Name</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Contact</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td>{row.ref_number || `#${row.id}`}</td>
                    <td>
                      <strong>{row.partner_name || '—'}</strong>
                      {row.reseller_code ? <div className="text-muted small">{row.reseller_code}</div> : null}
                    </td>
                    <td style={{ textTransform: 'capitalize' }}>{row.partner_type || 'mac'}</td>
                    <td>
                      <span className={`po-status-badge po-status-${row.status || 'draft'}`}>
                        {row.status || 'draft'}
                      </span>
                    </td>
                    <td>{row.contact_number || '—'}</td>
                    <td>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="po-btn po-btn-primary"
                          style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                          onClick={() => onLoadOne(row.id)}
                        >
                          Load
                        </button>
                        {canDeleteRow(row) && (
                          <button
                            type="button"
                            className="po-btn po-btn-secondary"
                            style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                            onClick={() => onDeleteOne(row.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

export default SavedOnboardingsModal;
