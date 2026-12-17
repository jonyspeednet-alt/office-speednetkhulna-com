import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  cancelBandwidthRequest,
  getBandwidthRequests,
  getResellers,
  submitBandwidthRequest,
} from '../../services/resellerService';
import EditBandwidthRequestModal from './EditBandwidthRequestModal';
import { confirmAction } from '../../utils/confirm';
import { notify } from '../../utils/notify';
import { t } from '../../i18n';
import {
  BW_CHANNELS,
  BW_COLUMNS_NO_NTTN,
  PARTNER_TABS,
  formatMoney,
  normalizeBwLabel,
  num,
} from '../../constants/partnerConstants';

const createEmptyBwData = () =>
  Object.fromEntries(BW_CHANNELS.map((c) => [c.short, { action: '', amount: '' }]));

const formatShortDate = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const BandwidthRequestModal = ({
  isOpen = true,
  inline = false,
  initialResellerId = '',
  resellers: providedResellers,
  canReview = false,
  currentUserId = null,
  refreshToken = 0,
  onClose,
  onSubmitted,
  onChanged,
}) => {
  const [localResellers, setLocalResellers] = useState([]);
  const [loadingResellers, setLoadingResellers] = useState(false);
  const [partnerSearch, setPartnerSearch] = useState('');
  const [selectedId, setSelectedId] = useState(String(initialResellerId || ''));
  const [bwData, setBwData] = useState(createEmptyBwData);
  const [effectiveDate, setEffectiveDate] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inline Recent Requests history state
  const [recentRows, setRecentRows] = useState([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [scopeMine, setScopeMine] = useState(!canReview);
  const [recentStatusFilter, setRecentStatusFilter] = useState('');
  const [editingRequest, setEditingRequest] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  const resellers = Array.isArray(providedResellers) && providedResellers.length > 0
    ? providedResellers
    : localResellers;

  useEffect(() => {
    if (initialResellerId) {
      setSelectedId(String(initialResellerId));
    }
  }, [initialResellerId]);

  useEffect(() => {
    setScopeMine(!canReview);
  }, [canReview]);

  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(providedResellers) && providedResellers.length > 0) return;
    let active = true;
    setLoadingResellers(true);
    getResellers('', { status: 'all', limit: 500 })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : Array.isArray(res?.rows) ? res.rows : [];
        setLocalResellers(list);
      })
      .catch(() => {
        if (active) setLocalResellers([]);
      })
      .finally(() => {
        if (active) setLoadingResellers(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, providedResellers]);

  const loadRecentRequests = useCallback(async () => {
    if (!inline || !isOpen) return;
    setLoadingRecent(true);
    try {
      const params = { limit: 50 };
      if (scopeMine) params.mine = '1';
      if (recentStatusFilter) params.status = recentStatusFilter;
      const data = await getBandwidthRequests(params);
      setRecentRows(Array.isArray(data) ? data : []);
    } catch {
      setRecentRows([]);
    } finally {
      setLoadingRecent(false);
    }
  }, [inline, isOpen, scopeMine, recentStatusFilter]);

  useEffect(() => {
    loadRecentRequests();
  }, [loadRecentRequests, refreshToken]);

  useEffect(() => {
    if (!isOpen || inline || !onClose) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, inline, onClose, submitting]);

  const filteredResellers = useMemo(() => {
    const q = partnerSearch.trim().toLowerCase();
    if (!q) return resellers;
    return resellers.filter((r) => {
      const hay = `${r.name || ''} ${r.company_name || ''} ${r.pop_location || ''} ${r.user_id || ''}`.toLowerCase();
      return hay.includes(q) || String(r.id) === String(selectedId);
    });
  }, [resellers, partnerSearch, selectedId]);

  const selected = useMemo(
    () => resellers.find((r) => String(r.id) === String(selectedId)),
    [resellers, selectedId],
  );

  const isMacPartner = String(selected?.partner_type || '').toLowerCase() === 'mac_partner';
  const visibleChannels = useMemo(
    () => (isMacPartner ? BW_CHANNELS.filter((c) => c.isNttn) : BW_CHANNELS),
    [isMacPartner],
  );

  const currentBaselineTotal = useMemo(() => {
    if (!selected) return 0;
    if (isMacPartner) return num(selected.nttn_capacity);
    return BW_COLUMNS_NO_NTTN.reduce((sum, col) => sum + num(selected[col.key]), 0);
  }, [selected, isMacPartner]);

  const maxChannelVal = useMemo(() => {
    if (!selected) return 100;
    const vals = visibleChannels.map((ch) => num(selected[ch.key]));
    return Math.max(100, ...vals);
  }, [selected, visibleChannels]);

  const liveImpact = useMemo(() => {
    let totalImpact = 0;
    let totalUpMbps = 0;
    let totalDownMbps = 0;
    let invalidDecrease = null;
    const stagedItems = [];

    for (const ch of visibleChannels) {
      const entry = bwData[ch.short] || {};
      const amt = num(entry.amount);
      if (!entry.action || amt <= 0) continue;

      const currentVal = selected ? num(selected[ch.key]) : 0;
      const rateVal = selected ? num(selected[ch.rateKey]) : 0;
      const isDecrease = entry.action === 'decrease';
      const deltaImpact = isDecrease ? -amt * rateVal : amt * rateVal;

      if (isDecrease) {
        totalDownMbps += amt;
        totalImpact -= amt * rateVal;
        if (selected && amt > currentVal && !invalidDecrease) {
          invalidDecrease = { channel: ch.short, current: currentVal };
        }
      } else if (entry.action === 'increase') {
        totalUpMbps += amt;
        totalImpact += amt * rateVal;
      }

      stagedItems.push({
        short: ch.short,
        action: entry.action,
        amount: amt,
        currentVal,
        nextVal: isDecrease ? currentVal - amt : currentVal + amt,
        impact: deltaImpact,
        exceeds: Boolean(selected && isDecrease && amt > currentVal),
      });
    }

    const netMbps = totalUpMbps - totalDownMbps;
    const projectedTotal = Math.max(0, currentBaselineTotal + netMbps);

    return {
      totalImpact,
      totalUpMbps,
      totalDownMbps,
      netMbps,
      projectedTotal,
      invalidDecrease,
      stagedItems,
    };
  }, [bwData, selected, visibleChannels, currentBaselineTotal]);

  if (!isOpen) return null;

  const setRow = (channelShort, field, value) => {
    setBwData((prev) => {
      const current = prev[channelShort] || { action: '', amount: '' };
      const next = { ...current, [field]: value };
      if (field === 'amount' && Number(value) > 0 && !current.action) {
        next.action = 'increase';
      }
      if (field === 'amount' && (value === '' || Number(value) <= 0) && current.action === 'increase') {
        next.action = '';
      }
      return { ...prev, [channelShort]: next };
    });
  };

  const toggleAction = (channelShort, action) => {
    setBwData((prev) => {
      const current = prev[channelShort] || { action: '', amount: '' };
      const nextAction = current.action === action && !current.amount ? '' : action;
      return { ...prev, [channelShort]: { ...current, action: nextAction } };
    });
  };

  const addQuickStep = (channelShort, delta) => {
    setBwData((prev) => {
      const current = prev[channelShort] || { action: '', amount: '' };
      const nextAmount = Math.min(100000, Math.max(0, num(current.amount) + delta));
      return {
        ...prev,
        [channelShort]: {
          action: current.action || 'increase',
          amount: String(nextAmount),
        },
      };
    });
  };

  const clearChannel = (channelShort) => {
    setBwData((prev) => ({
      ...prev,
      [channelShort]: { action: '', amount: '' },
    }));
  };

  const resetForm = () => {
    setBwData(createEmptyBwData());
    setEffectiveDate('');
    setAdminNote('');
  };

  const handlePartnerChange = (nextId) => {
    setSelectedId(nextId);
    setBwData(createEmptyBwData());
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedId) {
      notify.error(t('bwHub.selectPartnerError'));
      return;
    }

    const activePayload = {};
    const filled = [];
    for (const ch of visibleChannels) {
      const v = bwData[ch.short];
      if (v && (v.action === 'increase' || v.action === 'decrease') && Number(v.amount) > 0) {
        activePayload[ch.short] = v;
        filled.push([ch.short, v]);
      }
    }

    if (filled.length === 0) {
      notify.error(t('bwHub.selectChannelError'));
      return;
    }

    if (liveImpact.invalidDecrease) {
      notify.error(
        t('bwHub.exceedsCurrentBw', {
          channel: liveImpact.invalidDecrease.channel,
          current: liveImpact.invalidDecrease.current,
        }),
      );
      return;
    }

    const summary = filled
      .map(([k, v]) => `${k}: ${v.action === 'increase' ? '+' : '-'}${v.amount}M`)
      .join(', ');

    if (
      !(await confirmAction({
        title: t('bwHub.confirmSubmitTitle'),
        text: `${selected?.name || ''} — ${summary}`,
        danger: false,
      }))
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const resp = await submitBandwidthRequest({
        reseller_id: selectedId,
        bw_data: activePayload,
        effective_date: effectiveDate || undefined,
        admin_note: adminNote,
      });
      const count = Number(resp?.count || 0);
      if (count > 0) {
        notify.success(t('bwHub.submitSuccess', { count }));
        resetForm();
        if (inline) await loadRecentRequests();
        onSubmitted?.(resp);
        if (!inline && onClose) onClose();
      } else {
        notify.error(t('bwHub.selectChannelError'));
      }
    } catch (err) {
      notify.error(err?.response?.data?.message || t('bwHub.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRecent = async (row) => {
    const channelLabel = normalizeBwLabel(row.bw_type);
    const sign = String(row.change_type || '').toLowerCase() === 'decrease' ? '-' : '+';
    if (
      !(await confirmAction({
        title: t('bwHub.confirmCancelTitle'),
        text: `${row.reseller_name || ''} · ${channelLabel} ${sign}${num(row.requested_bw_mbps)} Mbps`,
        danger: true,
      }))
    ) {
      return;
    }

    setCancellingId(row.id);
    try {
      await cancelBandwidthRequest(row.id);
      notify.success(t('bwHub.cancelSuccess'));
      await loadRecentRequests();
      onChanged?.();
    } catch (err) {
      notify.error(err?.response?.data?.message || t('bwHub.submitFailed'));
    } finally {
      setCancellingId(null);
    }
  };

  const renderStatusLabel = (row) => {
    const adminSt = String(row.admin_status || 'pending').toLowerCase();
    const engSt = String(row.engineer_status || 'pending').toLowerCase();
    if (adminSt === 'rejected') {
      return (
        <span className="bw-tag bw-tag-down">
          <i className="fas fa-xmark" aria-hidden="true" />
          <span>{t('bwHub.statusRejected')}</span>
        </span>
      );
    }
    if (adminSt === 'approved' && (engSt === 'implemented' || engSt === 'approved')) {
      return (
        <span className="bw-tag bw-tag-up">
          <i className="fas fa-check-double" aria-hidden="true" />
          <span>{t('bwHub.appliedTag')}</span>
        </span>
      );
    }
    if (adminSt === 'approved') {
      return (
        <span className="bw-tag bw-tag-channel">
          <i className="fas fa-wrench" aria-hidden="true" />
          <span>{t('bwHub.queuedTag')}</span>
        </span>
      );
    }
    return (
      <span className="bw-tag bw-tag-warn">
        <i className="fas fa-clock" aria-hidden="true" />
        <span>{t('bwHub.statusPending')}</span>
      </span>
    );
  };

  const partnerTypeLabel =
    PARTNER_TABS[selected?.partner_type]?.label || selected?.partner_type || '';

  const renderChannelRow = (ch) => {
    const rowState = bwData[ch.short] || { action: '', amount: '' };
    const currentVal = selected ? num(selected[ch.key]) : 0;
    const rateVal = selected ? num(selected[ch.rateKey]) : 0;
    const amt = num(rowState.amount);
    const hasDelta = (rowState.action === 'increase' || rowState.action === 'decrease') && amt > 0;
    const isDec = rowState.action === 'decrease';
    const rowImpact = hasDelta ? (isDec ? -amt * rateVal : amt * rateVal) : 0;
    const nextBw = hasDelta ? (isDec ? currentVal - amt : currentVal + amt) : currentVal;
    const exceeds = Boolean(selected && isDec && amt > currentVal);

    const scaleBase = Math.max(maxChannelVal, nextBw, 1);
    const fillPct = Math.min(100, Math.max(0, Math.round((Math.max(0, nextBw) / scaleBase) * 100)));

    return (
      <div
        key={ch.short}
        className={`bw-channel-row ${exceeds ? 'is-error' : hasDelta ? 'is-active' : ''}`}
      >
        <div className="bw-ch-id">
          <span className="bw-ch-code">{ch.short}</span>
          <span className="bw-ch-rate">
            {rateVal > 0 ? `${formatMoney(rateVal)} ৳/M` : 'No rate'}
          </span>
        </div>

        <div className="bw-ch-meter">
          <div className="bw-ch-meter-text">
            <span>
              <strong>{currentVal}</strong>
              {hasDelta && (
                <>
                  {' → '}
                  <strong style={{ color: exceeds ? 'var(--bw-danger-fg)' : 'var(--brand)' }}>
                    {nextBw}
                  </strong>
                </>
              )}{' '}
              Mbps
            </span>
          </div>
          <div className="bw-cap-track" aria-hidden="true">
            <div
              className={`bw-cap-fill ${isDec ? 'is-down' : ''}`}
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>

        <div className="bw-dir-toggle" role="group" aria-label={`${ch.short} direction`}>
          <button
            type="button"
            className={`bw-dir-btn ${rowState.action === 'increase' ? 'is-inc' : ''}`}
            onClick={() => toggleAction(ch.short, 'increase')}
            disabled={submitting}
          >
            + Up
          </button>
          <button
            type="button"
            className={`bw-dir-btn ${rowState.action === 'decrease' ? 'is-dec' : ''}`}
            onClick={() => toggleAction(ch.short, 'decrease')}
            disabled={submitting}
          >
            - Down
          </button>
        </div>

        <div className="bw-amt-group">
          <input
            type="number"
            min="1"
            max="100000"
            className="bw-input bw-tabular text-end"
            style={{ minHeight: '34px', padding: '0.28rem 0.55rem', ...(exceeds ? { borderColor: 'var(--bw-danger-fg)' } : {}) }}
            placeholder="0 Mbps"
            value={rowState.amount}
            aria-label={`${ch.short} amount`}
            aria-invalid={exceeds}
            onChange={(e) => setRow(ch.short, 'amount', e.target.value)}
            disabled={submitting}
          />
          <div className="bw-quick-steps">
            {[50, 100, 500].map((step) => (
              <button
                key={step}
                type="button"
                className="bw-step-btn"
                onClick={() => addQuickStep(ch.short, step)}
                disabled={submitting}
              >
                +{step}
              </button>
            ))}
          </div>
        </div>

        <div className="bw-ch-impact">
          {hasDelta ? (
            <div style={{ fontWeight: 700, color: rowImpact >= 0 ? 'var(--bw-success-fg)' : 'var(--bw-danger-fg)', fontSize: '0.84rem' }}>
              {`${rowImpact >= 0 ? '+' : ''}${formatMoney(rowImpact)} ৳`}
            </div>
          ) : (
            <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>—</span>
          )}
        </div>
      </div>
    );
  };

  const partnerPickerBlock = (
    <div className="bw-partner-selector">
      <div className="row g-2 align-items-end">
        {resellers.length > 8 && (
          <div className="col-md-5">
            <div className="bw-field">
              <label className="bw-field-label" htmlFor="bwReqPartnerFilter">
                {t('bwHub.reportSearch')}
              </label>
              <input
                id="bwReqPartnerFilter"
                type="text"
                className="bw-input"
                placeholder={t('bwHub.searchPartnerPlaceholder')}
                value={partnerSearch}
                onChange={(e) => setPartnerSearch(e.target.value)}
                disabled={loadingResellers || submitting}
              />
            </div>
          </div>
        )}
        <div className={resellers.length > 8 ? 'col-md-7' : 'col-12'}>
          <div className="bw-field">
            <label className="bw-field-label" htmlFor="bwReqPartnerSelect">
              {t('bwHub.selectPartner')}
            </label>
            <select
              id="bwReqPartnerSelect"
              className="bw-select"
              value={selectedId}
              onChange={(e) => handlePartnerChange(e.target.value)}
              disabled={loadingResellers || submitting}
            >
              <option value="">{t('bwHub.selectPartnerPlaceholder')}</option>
              {filteredResellers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.company_name ? `(${r.company_name})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {selected && (
        <div className="bw-partner-summary-line">
          <span>
            <strong>{selected.name}</strong>
            {partnerTypeLabel && ` · ${partnerTypeLabel}`}
            {selected.pop_location && ` · ${selected.pop_location}`}
          </span>
          <span className="bw-tabular">
            {isMacPartner ? 'NTTN Capacity' : t('bwHub.currentTotalBw')}:{' '}
            <strong>{currentBaselineTotal} Mbps</strong>
          </span>
        </div>
      )}
    </div>
  );

  if (inline) {
    return (
      <div className="d-flex flex-column gap-4">
        <form onSubmit={handleSubmit} className="bw-workbench">
          {/* Left Pane: Partner Selection & Interactive Channel Allocator */}
          <section className="bw-workbench-main" aria-label={t('bwHub.newModalTitle')}>
            <div className="bw-pane-head">
              <div>
                <h2>{t('bwHub.newModalTitle')}</h2>
                <p>{t('bwHub.newModalSub')}</p>
              </div>
              {liveImpact.stagedItems.length > 0 && (
                <button
                  type="button"
                  className="bw-btn bw-btn-ghost bw-btn-sm"
                  onClick={resetForm}
                  disabled={submitting}
                >
                  <i className="fas fa-eraser" aria-hidden="true" />
                  <span>{t('bwHub.clearAll')}</span>
                </button>
              )}
            </div>

            {partnerPickerBlock}

            {isMacPartner && (
              <div className="bw-note-box m-3 mb-0" style={{ fontSize: '0.78rem' }}>
                <i className="fas fa-info-circle me-1" aria-hidden="true" />
                {t('bwHub.macNttnOnlyHint')}
              </div>
            )}

            <div className="bw-channel-list">
              {visibleChannels.map(renderChannelRow)}
            </div>
          </section>

          {/* Right Pane: Sticky Live Change Ticket */}
          <aside className="bw-ticket" aria-label={t('bwHub.ticketTitle')}>
            <div className="bw-pane-head">
              <div>
                <h3>{t('bwHub.ticketTitle')}</h3>
                <p>{t('bwHub.ticketSub')}</p>
              </div>
            </div>

            <div className="bw-ticket-body">
              <div className="bw-ticket-metrics">
                <div>
                  <div className="bw-ticket-metric-label">{t('bwHub.projectedTotalBw')}</div>
                  <div className="bw-ticket-metric-val">
                    {selected ? (
                      <>
                        {currentBaselineTotal} →{' '}
                        <span style={{ color: 'var(--brand)' }}>{liveImpact.projectedTotal}</span> M
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
                <div>
                  <div className="bw-ticket-metric-label">{t('bwHub.estBillImpact')}</div>
                  <div
                    className="bw-ticket-metric-val"
                    style={{
                      color:
                        liveImpact.stagedItems.length === 0
                          ? 'var(--text-muted)'
                          : liveImpact.totalImpact >= 0
                            ? 'var(--bw-success-fg)'
                            : 'var(--bw-danger-fg)',
                    }}
                  >
                    {liveImpact.stagedItems.length === 0
                      ? '0 ৳'
                      : `${liveImpact.totalImpact >= 0 ? '+' : ''}${formatMoney(liveImpact.totalImpact)} ৳`}
                  </div>
                </div>
              </div>

              {liveImpact.stagedItems.length === 0 ? (
                <div className="bw-note-box" style={{ textAlign: 'center', padding: '1.1rem' }}>
                  {t('bwHub.ticketEmpty')}
                </div>
              ) : (
                <div className="bw-ticket-items">
                  {liveImpact.stagedItems.map((item) => {
                    const isDec = item.action === 'decrease';
                    return (
                      <div key={item.short} className="bw-ticket-item">
                        <div>
                          <span className="bw-mono" style={{ color: 'var(--brand)', marginRight: '0.5rem' }}>
                            {item.short}
                          </span>
                          <span style={{ fontWeight: 700, color: isDec ? 'var(--bw-danger-fg)' : 'var(--bw-success-fg)' }}>
                            {`${isDec ? '-' : '+'}${item.amount} Mbps`}
                          </span>
                          <span style={{ color: 'var(--text-muted)', marginLeft: '0.4rem', fontSize: '0.76rem' }}>
                            ({item.currentVal} → {item.nextVal})
                          </span>
                        </div>
                        <div className="d-flex align-items-center gap-2">
                          <span style={{ fontWeight: 600, color: item.impact >= 0 ? 'var(--bw-success-fg)' : 'var(--bw-danger-fg)' }}>
                            {`${item.impact >= 0 ? '+' : ''}${formatMoney(item.impact)} ৳`}
                          </span>
                          <button
                            type="button"
                            className="bw-ticket-remove"
                            onClick={() => clearChannel(item.short)}
                            disabled={submitting}
                            title="Remove"
                            aria-label={`Remove ${item.short}`}
                          >
                            <i className="fas fa-times" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {liveImpact.invalidDecrease && (
                <div className="bw-alert" role="alert">
                  {t('bwHub.exceedsCurrentBw', {
                    channel: liveImpact.invalidDecrease.channel,
                    current: liveImpact.invalidDecrease.current,
                  })}
                </div>
              )}

              <div className="bw-field">
                <div className="d-flex justify-content-between align-items-center">
                  <label className="bw-field-label" htmlFor="bwReqEffectiveDate">
                    {t('bwHub.effectiveDate')}
                  </label>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {effectiveDate ? t('bwHub.effectiveScheduled') : t('bwHub.effectiveImmediate')}
                  </span>
                </div>
                <input
                  id="bwReqEffectiveDate"
                  type="date"
                  className="bw-input"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="bw-field">
                <label className="bw-field-label" htmlFor="bwReqAdminNote">
                  {t('bwHub.adminNote')}
                </label>
                <textarea
                  id="bwReqAdminNote"
                  rows={2}
                  className="bw-textarea"
                  placeholder={t('bwHub.adminNotePlaceholder')}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="bw-ticket-foot">
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }} className="bw-tabular">
                {liveImpact.stagedItems.length > 0 && (
                  <>
                    {t('bwHub.netBwDelta')}:{' '}
                    <strong style={{ color: 'var(--text)' }}>
                      {liveImpact.netMbps >= 0 ? `+${liveImpact.netMbps}` : liveImpact.netMbps} Mbps
                    </strong>
                  </>
                )}
              </div>
              <button
                type="submit"
                className="bw-btn bw-btn-primary"
                disabled={submitting || !selectedId || liveImpact.stagedItems.length === 0 || Boolean(liveImpact.invalidDecrease)}
              >
                <i className={`fas fa-${submitting ? 'spinner fa-spin' : 'paper-plane'}`} aria-hidden="true" />
                <span>{submitting ? t('bwHub.submitting') : t('bwHub.submitRequest')}</span>
              </button>
            </div>
          </aside>
        </form>

        {/* Full-width Activity Ledger Below */}
        <section className="bw-card" aria-label={t('bwHub.recentRequestsTitle')}>
          <div className="bw-card-head">
            <div>
              <h3>{t('bwHub.recentRequestsTitle')}</h3>
              <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {t('bwHub.recentRequestsSub')}
              </p>
            </div>
            <div className="d-flex flex-wrap align-items-center gap-2">
              <div className="bw-segmented" role="tablist" aria-label="Filter recent status">
                {[
                  { key: '', label: t('bwHub.recentFilterAll') },
                  { key: 'pending', label: t('bwHub.recentFilterPending') },
                  { key: 'approved', label: t('bwHub.recentFilterApproved') },
                ].map((opt) => (
                  <button
                    key={opt.key || 'all'}
                    type="button"
                    className={`bw-seg-btn ${recentStatusFilter === opt.key ? 'is-active' : ''}`}
                    onClick={() => setRecentStatusFilter(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {canReview && (
                <div className="bw-segmented">
                  <button
                    type="button"
                    className={`bw-seg-btn ${!scopeMine ? 'is-active' : ''}`}
                    onClick={() => setScopeMine(false)}
                  >
                    {t('bwHub.allSubmitted')}
                  </button>
                  <button
                    type="button"
                    className={`bw-seg-btn ${scopeMine ? 'is-active' : ''}`}
                    onClick={() => setScopeMine(true)}
                  >
                    {t('bwHub.myRequestsOnly')}
                  </button>
                </div>
              )}
              <button
                type="button"
                className="bw-btn bw-btn-ghost bw-btn-sm"
                onClick={loadRecentRequests}
                disabled={loadingRecent}
                title={t('bwHub.refresh')}
              >
                <i className={`fas fa-${loadingRecent ? 'spinner fa-spin' : 'sync-alt'}`} aria-hidden="true" />
              </button>
            </div>
          </div>

          {loadingRecent && recentRows.length === 0 ? (
            <div className="bw-empty" style={{ border: 'none', borderRadius: 0 }}>
              <i className="fas fa-spinner fa-spin" aria-hidden="true" />
              <strong>{t('app.loading')}</strong>
            </div>
          ) : recentRows.length === 0 ? (
            <div className="bw-empty" style={{ border: 'none', borderRadius: 0 }}>
              <i className="fas fa-inbox" aria-hidden="true" />
              <strong>{t('bwHub.emptyRecent')}</strong>
            </div>
          ) : (
            <div className="bw-table-wrap">
              <table className="bw-table">
                <thead>
                  <tr>
                    <th>Partner</th>
                    <th>{t('bwHub.colChannel')}</th>
                    <th>{t('bwHub.colChangeAction')}</th>
                    <th>{t('bwHub.effectiveDate')}</th>
                    <th>{t('bwHub.requestedBy')}</th>
                    <th>{t('bwHub.reportStatus')}</th>
                    <th className="bw-num-col">{t('bwHub.queueColActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRows.map((row) => {
                    const isDecrease = String(row.change_type || '').toLowerCase() === 'decrease';
                    const isPending = String(row.admin_status || 'pending').toLowerCase() === 'pending';
                    const canMutate =
                      isPending &&
                      (canReview ||
                        !currentUserId ||
                        Number(row.requested_by) === Number(currentUserId));

                    return (
                      <tr key={row.id}>
                        <td>
                          <Link
                            to={`/reseller-profile/${row.reseller_id}`}
                            style={{ fontWeight: 600, color: 'var(--text)', textDecoration: 'none' }}
                          >
                            {row.reseller_name || `Partner #${row.reseller_id}`}
                          </Link>
                          {(row.company_name || row.pop_location) && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {[row.company_name, row.pop_location].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="bw-tag bw-tag-channel">
                            {normalizeBwLabel(row.bw_type)}
                          </span>
                        </td>
                        <td>
                          <span className={`bw-tag ${isDecrease ? 'bw-tag-down' : 'bw-tag-up'}`}>
                            {`${isDecrease ? '-' : '+'}${num(row.requested_bw_mbps)} Mbps`}
                          </span>
                        </td>
                        <td>
                          <div className="bw-tabular" style={{ fontSize: '0.82rem' }}>
                            {formatShortDate(row.requested_effective_date || row.created_at)}
                          </div>
                          {(row.admin_note || row.reason) && (
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              {row.admin_note || row.reason}
                            </div>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          <div>{row.requested_by_name || '—'}</div>
                          <div className="bw-tabular" style={{ fontSize: '0.73rem' }}>
                            {formatShortDate(row.created_at)}
                          </div>
                        </td>
                        <td>{renderStatusLabel(row)}</td>
                        <td className="bw-num-col">
                          {canMutate ? (
                            <div className="d-inline-flex gap-1">
                              <button
                                type="button"
                                className="bw-btn bw-btn-ghost bw-btn-sm"
                                title={t('bwHub.editRequest')}
                                disabled={cancellingId === row.id}
                                onClick={() => setEditingRequest(row)}
                              >
                                <i className="fas fa-pen" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="bw-btn bw-btn-danger bw-btn-sm"
                                title={t('bwHub.cancelRequest')}
                                disabled={cancellingId === row.id}
                                onClick={() => handleCancelRecent(row)}
                              >
                                <i className="fas fa-trash" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <EditBandwidthRequestModal
          request={editingRequest}
          onClose={() => setEditingRequest(null)}
          onSaved={() => {
            loadRecentRequests();
            onChanged?.();
          }}
        />
      </div>
    );
  }

  // Modal presentation when triggered via "+ New Request" from other tabs
  return (
    <div
      className="bw-modal-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bwReqModalTitle"
      onClick={() => !submitting && onClose?.()}
    >
      <div className="bw-modal" onClick={(e) => e.stopPropagation()}>
        <div className="bw-modal-head">
          <div>
            <h3 id="bwReqModalTitle">{t('bwHub.newModalTitle')}</h3>
            <p>{t('bwHub.newModalSub')}</p>
          </div>
          <button
            type="button"
            className="bw-btn bw-btn-ghost bw-btn-sm"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
          >
            <i className="fas fa-times" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {partnerPickerBlock}

          <div className="bw-modal-body" style={{ padding: 0, gap: 0 }}>
            {isMacPartner && (
              <div className="bw-note-box m-3 mb-0" style={{ fontSize: '0.78rem' }}>
                <i className="fas fa-info-circle me-1" aria-hidden="true" />
                {t('bwHub.macNttnOnlyHint')}
              </div>
            )}

            <div className="bw-channel-list">
              {visibleChannels.map(renderChannelRow)}
            </div>

            {liveImpact.invalidDecrease && (
              <div className="bw-alert m-3 mb-0" role="alert">
                {t('bwHub.exceedsCurrentBw', {
                  channel: liveImpact.invalidDecrease.channel,
                  current: liveImpact.invalidDecrease.current,
                })}
              </div>
            )}

            <div className="p-3 border-top">
              <div className="row g-2">
                <div className="col-md-5">
                  <div className="bw-field">
                    <label className="bw-field-label" htmlFor="bwReqModalDate">
                      {t('bwHub.effectiveDate')}
                    </label>
                    <input
                      id="bwReqModalDate"
                      type="date"
                      className="bw-input"
                      value={effectiveDate}
                      onChange={(e) => setEffectiveDate(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>
                <div className="col-md-7">
                  <div className="bw-field">
                    <label className="bw-field-label" htmlFor="bwReqModalNote">
                      {t('bwHub.adminNote')}
                    </label>
                    <textarea
                      id="bwReqModalNote"
                      rows={2}
                      className="bw-textarea"
                      placeholder={t('bwHub.adminNotePlaceholder')}
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bw-modal-foot justify-content-between">
            <div style={{ fontSize: '0.84rem' }} className="bw-tabular">
              {liveImpact.stagedItems.length > 0 && (
                <span>
                  {t('bwHub.estBillImpact')}:{' '}
                  <strong style={{ color: liveImpact.totalImpact >= 0 ? 'var(--bw-success-fg)' : 'var(--bw-danger-fg)' }}>
                    {`${liveImpact.totalImpact >= 0 ? '+' : ''}${formatMoney(liveImpact.totalImpact)} ৳`}
                  </strong>
                </span>
              )}
            </div>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="bw-btn bw-btn-ghost"
                onClick={onClose}
                disabled={submitting}
              >
                {t('bwHub.cancel')}
              </button>
              <button
                type="submit"
                className="bw-btn bw-btn-primary"
                disabled={submitting || !selectedId || liveImpact.stagedItems.length === 0 || Boolean(liveImpact.invalidDecrease)}
              >
                <i className={`fas fa-${submitting ? 'spinner fa-spin' : 'paper-plane'}`} aria-hidden="true" />
                <span>{submitting ? t('bwHub.submitting') : t('bwHub.submitRequest')}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default BandwidthRequestModal;
