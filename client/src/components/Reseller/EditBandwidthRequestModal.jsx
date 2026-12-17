import React, { useEffect, useMemo, useState } from 'react';
import { updateBandwidthRequest } from '../../services/resellerService';
import { notify } from '../../utils/notify';
import { t } from '../../i18n';
import {
  bwCurrentKey,
  normalizeBwLabel,
  num,
  toYmd,
} from '../../constants/partnerConstants';

const EditBandwidthRequestModal = ({ request, onClose, onSaved }) => {
  const [changeType, setChangeType] = useState('increase');
  const [amount, setAmount] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!request) return;
    setChangeType(
      String(request.change_type || '').toLowerCase() === 'decrease' ? 'decrease' : 'increase',
    );
    setAmount(String(num(request.requested_bw_mbps) || ''));
    setEffectiveDate(toYmd(request.requested_effective_date));
    setNote(request.admin_note ?? request.reason ?? '');
  }, [request]);

  useEffect(() => {
    if (!request) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, saving, onClose]);

  const channelLabel = normalizeBwLabel(request?.bw_type);
  const currentVal = request ? num(request[bwCurrentKey(request.bw_type)]) : 0;
  const parsedAmount = Math.round(num(amount));

  const exceedsDecrease = useMemo(() => {
    if (!request) return false;
    return changeType === 'decrease' && parsedAmount > currentVal;
  }, [request, changeType, parsedAmount, currentVal]);

  if (!request) return null;

  const resultingBw =
    parsedAmount > 0
      ? Math.max(0, changeType === 'decrease' ? currentVal - parsedAmount : currentVal + parsedAmount)
      : currentVal;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (parsedAmount <= 0) {
      notify.error(t('bwHub.selectChannelError'));
      return;
    }
    if (exceedsDecrease) {
      notify.error(
        t('bwHub.exceedsCurrentBw', {
          channel: channelLabel,
          current: currentVal,
        }),
      );
      return;
    }

    setSaving(true);
    try {
      const updated = await updateBandwidthRequest(request.id, {
        change_type: changeType,
        amount: parsedAmount,
        effective_date: effectiveDate || undefined,
        admin_note: note,
      });
      notify.success(t('bwHub.updateSuccess'));
      onSaved?.(updated);
      onClose?.();
    } catch (err) {
      notify.error(err?.response?.data?.message || t('bwHub.submitFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="bw-modal-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bwEditModalTitle"
      onClick={() => !saving && onClose?.()}
    >
      <div className="bw-modal bw-modal--sm" onClick={(e) => e.stopPropagation()}>
        <div className="bw-modal-head">
          <div>
            <h3 id="bwEditModalTitle">{t('bwHub.editModalTitle')}</h3>
            <p>
              {request.reseller_name || `Partner #${request.reseller_id}`} ·{' '}
              <span className="bw-tag bw-tag-channel">{channelLabel}</span>
            </p>
          </div>
          <button
            type="button"
            className="bw-btn bw-btn-ghost bw-btn-sm"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
          >
            <i className="fas fa-times" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="bw-modal-body">
            <div className="bw-note-box d-flex justify-content-between align-items-center bw-tabular">
              <span>
                {t('bwHub.colCurrent')}: <strong>{currentVal} Mbps</strong>
              </span>
              <span>
                {t('bwHub.colNewTotal')}: <strong>{resultingBw} Mbps</strong>
              </span>
            </div>

            <div className="row g-2">
              <div className="col-6">
                <div className="bw-field">
                  <label className="bw-field-label" htmlFor="bwEditAction">
                    {t('bwHub.colChangeAction')}
                  </label>
                  <select
                    id="bwEditAction"
                    className="bw-select"
                    value={changeType}
                    onChange={(e) => setChangeType(e.target.value)}
                    disabled={saving}
                  >
                    <option value="increase">{t('bwHub.actionIncrease')}</option>
                    <option value="decrease">{t('bwHub.actionDecrease')}</option>
                  </select>
                </div>
              </div>
              <div className="col-6">
                <div className="bw-field">
                  <label className="bw-field-label" htmlFor="bwEditAmount">
                    {t('bwHub.colAmount')}
                  </label>
                  <input
                    id="bwEditAmount"
                    type="number"
                    min="1"
                    max="100000"
                    className="bw-input bw-tabular text-end"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={saving}
                    required
                  />
                </div>
              </div>
            </div>

            {exceedsDecrease && (
              <div className="bw-alert" role="alert">
                {t('bwHub.exceedsCurrentBw', {
                  channel: channelLabel,
                  current: currentVal,
                })}
              </div>
            )}

            <div className="bw-field">
              <label className="bw-field-label" htmlFor="bwEditDate">
                {t('bwHub.effectiveDate')}
              </label>
              <input
                id="bwEditDate"
                type="date"
                className="bw-input"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="bw-field">
              <label className="bw-field-label" htmlFor="bwEditNote">
                {t('bwHub.adminNote')}
              </label>
              <textarea
                id="bwEditNote"
                rows={2}
                className="bw-textarea"
                placeholder={t('bwHub.adminNotePlaceholder')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={saving}
              />
            </div>
          </div>

          <div className="bw-modal-foot">
            <button
              type="button"
              className="bw-btn bw-btn-ghost"
              onClick={onClose}
              disabled={saving}
            >
              {t('bwHub.cancel')}
            </button>
            <button
              type="submit"
              className="bw-btn bw-btn-primary"
              disabled={saving || parsedAmount <= 0 || exceedsDecrease}
            >
              <i className={`fas fa-${saving ? 'spinner fa-spin' : 'save'}`} aria-hidden="true" />
              <span>{t('bwHub.saveChanges')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditBandwidthRequestModal;
