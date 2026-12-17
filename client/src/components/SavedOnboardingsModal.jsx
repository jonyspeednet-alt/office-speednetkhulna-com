import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n';
import { canDeleteOnboardingClient } from '../utils/partnerOnboardingFormUtils';

const STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  verified: 'Verified',
  approved: 'Approved',
  rejected: 'Rejected',
  converted: 'Converted',
};

const SavedOnboardingsModal = ({
  open,
  loading,
  rows,
  user,
  onClose,
  onLoadOne,
  onDeleteOne,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (Array.isArray(rows) ? rows : []).filter((row) => {
      const st = String(row.status || '').toLowerCase();
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        String(row.ref_number || '').toLowerCase().includes(q) ||
        String(row.partner_name || '').toLowerCase().includes(q) ||
        String(row.reseller_code || '').toLowerCase().includes(q) ||
        String(row.contact_number || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  if (!open) return null;

  return (
    <div className="po-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="po-modal-title">
      <div className="po-modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="po-modal-head">
          <h6 id="po-modal-title" style={{ margin: 0, fontWeight: 700, fontSize: '1rem' }}>
            {t('partnerOnboarding.modalTitle')}
          </h6>
          <button
            type="button"
            className="po-btn po-btn-secondary"
            style={{ minHeight: '36px', padding: '6px 12px' }}
            onClick={onClose}
            aria-label="Close"
          >
            <i className="fas fa-times" />
          </button>
        </div>

        <div className="po-modal-controls">
          <input
            type="search"
            className="po-input"
            style={{ flex: '1 1 220px', minHeight: '38px' }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('partnerOnboarding.modalSearchPlaceholder')}
          />
          <div className="po-seg-group" role="tablist" aria-label="Status filter">
            {[
              { key: 'all', label: t('partnerOnboarding.filterAll') },
              { key: 'draft', label: t('partnerOnboarding.filterDraft') },
              { key: 'submitted', label: t('partnerOnboarding.filterSubmitted') },
              { key: 'approved', label: t('partnerOnboarding.filterApproved') },
              { key: 'rejected', label: t('partnerOnboarding.filterRejected') },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.key}
                className={`po-seg-btn ${statusFilter === tab.key ? 'active' : ''}`}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="po-modal-list">
          {loading ? (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)' }}>
              <i className="fas fa-spinner fa-spin me-2" />
              {t('partnerOnboarding.loadingList')}
            </div>
          ) : filteredRows.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)' }}>
              {t('partnerOnboarding.emptyList')}
            </div>
          ) : (
            filteredRows.map((row) => {
              const st = String(row.status || 'draft').toLowerCase();
              const canDel = st !== 'converted' && canDeleteOnboardingClient(user, row);
              const dateText = row.onboarding_date
                ? new Date(row.onboarding_date).toLocaleDateString('en-GB')
                : row.created_at
                ? new Date(row.created_at).toLocaleDateString('en-GB')
                : '-';
              const typeLabel =
                row.partner_type === 'distribution'
                  ? 'Distribution'
                  : row.partner_type === 'channel'
                  ? 'Channel'
                  : 'MAC';

              return (
                <div key={row.id} className="po-modal-row">
                  <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text)' }}>
                      {row.partner_name}
                    </div>
                    <div className="po-modal-row-meta">
                      <span>{row.ref_number}</span>
                      <span aria-hidden="true">·</span>
                      <span>{typeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{STATUS_LABELS[st] || st}</span>
                      <span aria-hidden="true">·</span>
                      <span>{dateText}</span>
                      {row.reseller_code && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{row.reseller_code}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="po-btn po-btn-primary"
                      style={{ minHeight: '36px', padding: '6px 12px', fontSize: '0.8rem' }}
                      onClick={() => onLoadOne(row.id)}
                    >
                      <i className="fas fa-pen" />
                      {t('partnerOnboarding.loadBtn')}
                    </button>
                    {row.reseller_id && (
                      <Link
                        to={`/reseller-profile/${row.reseller_id}`}
                        className="po-btn po-btn-secondary"
                        style={{ minHeight: '36px', padding: '6px 12px', fontSize: '0.8rem' }}
                        onClick={onClose}
                      >
                        <i className="fas fa-external-link-alt" />
                      </Link>
                    )}
                    {canDel && (
                      <button
                        type="button"
                        className="po-btn po-btn-danger-outline"
                        style={{ minHeight: '36px', padding: '6px 10px', fontSize: '0.8rem' }}
                        onClick={() => onDeleteOne(row.id)}
                        aria-label={t('partnerOnboarding.deleteBtn')}
                        title={t('partnerOnboarding.deleteBtn')}
                      >
                        <i className="fas fa-trash" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default SavedOnboardingsModal;
