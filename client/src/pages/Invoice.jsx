import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import html2canvas from 'html2canvas';
import {
  getInvoice,
  getInvoiceByBillId,
  getResellers,
  sendInvoiceEmail,
  sendInvoiceEmailByBillId,
  finalizeInvoice,
} from '../services/resellerService';
import { getCommissionSummary, getUserPayments } from '../services/channelPartnerService';
import BrandLogo from '../components/BrandLogo';
import CPCommissionTable from '../components/ResellerProfile/ChannelPartner/CPCommissionTable';
import RetroactiveCorrectionModal from '../components/Billing/RetroactiveCorrectionModal';
import BillingRulesPanel from '../components/Billing/BillingRulesPanel';
import PartnerSelect, { getPartnerTypeMeta } from '../components/Reseller/PartnerSelect';
import { confirmAction } from '../utils/confirm';
import { notify } from '../utils/notify';
import { formatDateTime } from '../utils/formatters';
import '../styles/Invoice.css';

const snapshotOptions = {
  scale: 2,
  useCORS: true,
  backgroundColor: '#ffffff',
  windowWidth: 1200,
  onclone: (documentClone) => {
    const invoice = documentClone.getElementById('invoiceContent');
    if (invoice) {
      invoice.style.width = '1000px';
      invoice.style.maxWidth = 'none';
      invoice.querySelectorAll('.table-responsive').forEach((table) => {
        table.style.overflow = 'visible';
      });
    }
  },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const fmt = (n, decimals = 2) => {
  const num = Number(n || 0);
  return num.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};
const fmtTk = (n, decimals = 2) => `${fmt(n, decimals)} ৳`;

const toMonthName = (monthStr) => {
  if (!monthStr) return '';
  const ym = String(monthStr).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
};

const formatDhakaDate = (longMonth = false) =>
  new Date().toLocaleDateString('en-US', {
    day: '2-digit',
    month: longMonth ? 'long' : 'short',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  });

const getDhakaMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return year && month ? `${year}-${month}` : new Date().toISOString().slice(0, 7);
};

// Parse YYYY-MM-DD without UTC midnight day-shift
const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const str = String(dateStr).trim();
  const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    const monIdx = Number(ymdMatch[2]) - 1;
    const dayNum = Number(ymdMatch[3]);
    if (monIdx >= 0 && monIdx < 12) return `${dayNum} ${MONTHS[monIdx]}`;
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' });
};

const parseStartDayNum = (item) => {
  if (item?.from_day_num != null && !isNaN(Number(item.from_day_num))) {
    return Number(item.from_day_num);
  }
  const dateRange = String(item?.date_range || '');
  const match = dateRange.match(/^\s*(\d{1,2})/);
  if (match) return parseInt(match[1], 10);
  return 0;
};

const Invoice = ({ embedded = false }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlResellerId = searchParams.get('resellerId') || '';
  const urlMonth = (searchParams.get('month') || '').slice(0, 7);
  const urlBillId = searchParams.get('id') || searchParams.get('billId') || searchParams.get('invoice_id') || '';

  const [resellers, setResellers] = useState([]);
  const [resellersLoaded, setResellersLoaded] = useState(false);
  const [resellerId, setResellerId] = useState(urlResellerId);
  const [month, setMonth] = useState(urlMonth || getDhakaMonth());
  const [billId, setBillId] = useState(urlBillId);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [emailError, setEmailError] = useState('');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [finalizing, setFinalizing] = useState(false);
  const [rulesRefetching, setRulesRefetching] = useState(false);
  const [showRetroactiveModal, setShowRetroactiveModal] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState(null);
  const [activeRulesCount, setActiveRulesCount] = useState(0);

  const invoiceRef = useRef(null);
  const emailInputRef = useRef(null);
  const requestSequence = useRef(0);

  // Keep local state in sync when URL changes via browser Back/Forward or external links
  useEffect(() => {
    setBillId(urlBillId);
    if (urlResellerId) setResellerId(urlResellerId);
    else if (!urlBillId) setResellerId('');
    if (urlMonth) setMonth(urlMonth);
  }, [urlResellerId, urlMonth, urlBillId]);

  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const monthDays = validMonth
    ? new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
    : 31;
  const validDay = (value) =>
    value === '' || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= monthDays);
  const periodError = !validMonth
    ? 'Choose a valid billing month.'
    : !validDay(fromDay) || !validDay(toDay)
      ? `Enter whole days between 1 and ${monthDays}.`
      : fromDay && toDay && Number(fromDay) > Number(toDay)
        ? 'The end day must be on or after the start day.'
        : '';

  const invoiceMonth = String(data?.month || month).slice(0, 7);
  const actionsDisabled = loading || rulesRefetching || Boolean(loadError) || Boolean(periodError) || finalizing;

  const resetInvoice = () => {
    requestSequence.current += 1;
    setData(null);
    setResellerId('');
    setBillId('');
    setFromDay('');
    setToDay('');
    setLoading(false);
    setLoadError('');
    setSearchParams({ month }, { replace: true });
  };

  useEffect(() => {
    if (resellersLoaded) return;
    getResellers()
      .then((list) => {
        setResellers(Array.isArray(list) ? list : []);
        setResellersLoaded(true);
      })
      .catch((e) => {
        setResellersLoaded(true);
        if (e?.response?.status !== 403) {
          console.error('[Invoice] getResellers:', e);
          notify.error('Failed to load resellers');
        }
      });
  }, [resellersLoaded]);

  useEffect(() => {
    if (!showEmailModal) return undefined;
    const timer = setTimeout(() => emailInputRef.current?.focus(), 40);
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !sendingEmail) setShowEmailModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showEmailModal, sendingEmail]);

  const loadInvoice = useCallback(async () => {
    const sequence = ++requestSequence.current;
    if (!billId && (!resellerId || periodError)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      if (billId) {
        const result = await getInvoiceByBillId(billId);
        if (sequence !== requestSequence.current) return;
        if (result?.reseller?.partner_type === 'channel_partner') {
          const cpMonthYm = String(result.month || '').slice(0, 7);
          const [cpSummary, cpUserPayments] = await Promise.all([
            getCommissionSummary(result.reseller.id, cpMonthYm),
            getUserPayments(result.reseller.id, cpMonthYm).catch(() => []),
          ]);
          if (sequence !== requestSequence.current) return;
          setData({
            reseller: result.reseller,
            isChannel: true,
            cpCommission: cpSummary,
            cpUserPayments,
            month: result.month,
            permissions: result.permissions,
          });
          setResellerId(String(result.reseller.id));
          if (result.month) setMonth(String(result.month).slice(0, 7));
          return;
        }
        setData(result);
        setResellerId(String(result?.reseller?.id || ''));
        if (result?.month) setMonth(String(result.month).slice(0, 7));
        return;
      }

      if (!resellerId) return;

      const params = { month: `${month}-01` };
      if (fromDay) params.from_day = fromDay;
      if (toDay) params.to_day = toDay;
      const result = await getInvoice(resellerId, params);
      if (sequence !== requestSequence.current) return;

      if (result?.reseller?.partner_type === 'channel_partner') {
        const cpMonthYm = String(result.month || `${month}-01`).slice(0, 7);
        const [cpSummary, cpUserPayments] = await Promise.all([
          getCommissionSummary(resellerId, cpMonthYm),
          getUserPayments(resellerId, cpMonthYm).catch(() => []),
        ]);
        if (sequence !== requestSequence.current) return;
        setData({
          reseller: result.reseller,
          isChannel: true,
          cpCommission: cpSummary,
          cpUserPayments,
          month: result.month || `${month}-01`,
          permissions: result.permissions,
        });
        return;
      }
      setData(result);
    } catch (e) {
      if (sequence !== requestSequence.current) return;
      console.error('[Invoice] getInvoice:', e);
      setLoadError(e?.response?.data?.message || 'Failed to load invoice. Please try again.');
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [resellerId, month, billId, fromDay, toDay, periodError]);

  useEffect(() => {
    loadInvoice();
    return () => {
      requestSequence.current += 1;
    };
  }, [loadInvoice]);

  const handleRulesChanged = useCallback(async () => {
    setRulesRefetching(true);
    try {
      await loadInvoice();
    } finally {
      setRulesRefetching(false);
    }
  }, [loadInvoice]);

  const downloadPNG = async () => {
    if (!invoiceRef.current || downloading || actionsDisabled) return;
    setDownloading(true);
    try {
      const canvas = await html2canvas(invoiceRef.current, snapshotOptions);
      const link = document.createElement('a');
      link.download = `Invoice_${data?.reseller?.name || 'reseller'}_${invoiceMonth}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (e) {
      console.error('[Invoice] html2canvas:', e);
      notify.error('Failed to download invoice image');
    } finally {
      setDownloading(false);
    }
  };

  const captureInvoiceDataUrl = async () => {
    if (!invoiceRef.current) throw new Error('Invoice content not ready');
    const canvas = await html2canvas(invoiceRef.current, snapshotOptions);
    return canvas.toDataURL('image/png');
  };

  const openEmailModal = () => {
    if (actionsDisabled || sendingEmail) return;
    setEmailError('');
    setShowEmailModal(true);
  };

  const handleSubmitEmail = async (e) => {
    e.preventDefault();
    if (actionsDisabled || sendingEmail) return;
    const toEmail = emailInput.trim();
    if (!EMAIL_RE.test(toEmail)) {
      setEmailError('Please enter a valid email address.');
      return;
    }

    setEmailError('');
    setSendingEmail(true);
    try {
      const snapshotDataUrl = await captureInvoiceDataUrl();
      const activeBillId = data?.bill?.id;
      const activeResellerId = resellerId || data?.reseller?.id;
      if (activeBillId) {
        await sendInvoiceEmailByBillId(activeBillId, { to_email: toEmail, snapshot_data_url: snapshotDataUrl });
      } else if (activeResellerId) {
        await sendInvoiceEmail(activeResellerId, {
          to_email: toEmail,
          month: invoiceMonth,
          snapshot_data_url: snapshotDataUrl,
        });
      } else {
        notify.error('Select a reseller first');
        return;
      }
      notify.success('Invoice email sent successfully.');
      setShowEmailModal(false);
      setEmailInput('');
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to send invoice email');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleShareWhatsApp = async () => {
    if (actionsDisabled) return;
    try {
      const snapshotDataUrl = await captureInvoiceDataUrl();
      const resName = data?.reseller?.name || data?.reseller?.reseller_name || `Reseller ${resellerId}`;
      let text = '';
      if (data?.isChannel) {
        const summary = data.cpCommission || {};
        const totalPayable = Number(summary.total_payable || 0);
        const closing = Number(summary.closing_balance || 0);
        const closingLabel = closing === 0 ? 'Settled' : closing > 0 ? 'Payable to Partner' : 'Due from Partner';
        text = `Speed Net Khulna - Commission Invoice\nPartner: ${resName}\nMonth: ${toMonthName(summary.month || invoiceMonth)}\nTotal Payable: ${totalPayable.toFixed(2)} ৳\n${closingLabel}: ${Math.abs(closing).toFixed(2)} ৳\nStatus: ${String(summary.commission_status || 'draft').toUpperCase()}`;
      } else {
        const activeBillId = data?.bill?.id;
        const directLink = activeBillId
          ? `${window.location.origin}/invoice?id=${activeBillId}`
          : `${window.location.origin}/invoice?resellerId=${encodeURIComponent(resellerId)}&month=${encodeURIComponent(invoiceMonth)}`;
        text = `Invoice: ${resName} (${invoiceMonth})\n${directLink}`;
      }

      const response = await fetch(snapshotDataUrl);
      const blob = await response.blob();
      const file = new File([blob], `invoice_${resellerId || 'reseller'}_${invoiceMonth}.png`, {
        type: 'image/png',
      });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text, title: 'Invoice Snapshot' });
        return;
      }

      const waLink = document.createElement('a');
      waLink.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
      waLink.target = '_blank';
      waLink.rel = 'noopener noreferrer';
      waLink.click();
      notify.info('Direct file share not supported here. Opened invoice details in WhatsApp.');
    } catch (e) {
      if (e?.name === 'AbortError') return;
      notify.error('WhatsApp share failed');
    }
  };

  const handleFinalize = async () => {
    if (actionsDisabled || !data || !data?.permissions?.can_finalize) return;
    const resellerName = data?.reseller?.name || data?.reseller?.reseller_name || `Reseller ${resellerId}`;
    const periodText =
      fromDay || toDay
        ? `${fromDay || '1'}-${toDay || monthDays} ${toMonthName(invoiceMonth)}`
        : toMonthName(invoiceMonth);
    const msg = `Are you sure you want to finalize the bill for ${resellerName} (${periodText})? This action cannot be undone.`;
    if (!(await confirmAction({ title: 'Finalize bill?', text: msg, confirmText: 'Finalize', danger: true }))) return;

    setFinalizing(true);
    try {
      const payload = { month: invoiceMonth };
      if (fromDay) payload.from_day = fromDay;
      if (toDay) payload.to_day = toDay;
      const result = await finalizeInvoice(resellerId, payload);
      notify.success(result.message || 'Bill finalized successfully.');
      const newBillId = String(result.bill_id);
      setBillId(newBillId);
      setSearchParams({ id: newBillId }, { replace: true });
    } catch (e) {
      notify.error(e?.response?.data?.message || 'Failed to finalize bill');
    } finally {
      setFinalizing(false);
    }
  };

  const fallbackResellerName = data?.reseller?.name || data?.reseller?.reseller_name || (resellerId ? `Partner #${resellerId}` : '');
  const fallbackResellerType = data?.reseller?.partner_type || '';
  const staticTypeMeta = fallbackResellerType ? getPartnerTypeMeta(fallbackResellerType) : null;

  const isStaticOnlyViewer = Boolean(billId) && resellersLoaded && resellers.length === 0;

  const selectorBar = isStaticOnlyViewer ? (
    <div className="inv-selector-group">
      <span className="inv-status-text is-final d-inline-flex align-items-center gap-2">
        <span>
          <i className="fas fa-file-invoice me-1" />
          Final Bill #{String(billId).padStart(5, '0')}
          {fallbackResellerName ? ` — ${fallbackResellerName}` : ''}
        </span>
        {staticTypeMeta && (
          <span className={`ps-type-tag ps-type-tag--${staticTypeMeta.tone}`}>
            {staticTypeMeta.label}
          </span>
        )}
      </span>
      {(data?.reseller?.id || resellerId) && (
        <Link
          to={`/reseller-profile/${data?.reseller?.id || resellerId}`}
          className="inv-action-btn inv-action-ghost"
          title="Open partner profile"
        >
          <i className="fas fa-user" />
          <span>Profile</span>
        </Link>
      )}
    </div>
  ) : (
    <div className="inv-selector-group">
      <PartnerSelect
        ariaLabel="Partner"
        partners={resellers}
        value={resellerId}
        fallbackName={fallbackResellerName}
        fallbackType={fallbackResellerType}
        placeholder="- Select Partner -"
        disabled={finalizing}
        onChange={(v) => {
          setResellerId(v);
          setBillId('');
          setFromDay('');
          setToDay('');
          setData(null);
          setSearchParams(v ? { resellerId: v, month } : { month }, { replace: true });
        }}
      />

      <input
        type="month"
        aria-label="Billing month"
        disabled={finalizing}
        className="form-control form-control-sm inv-control inv-month-input"
        value={month}
        onChange={(e) => {
          const v = e.target.value;
          setMonth(v);
          setBillId('');
          setFromDay('');
          setToDay('');
          setData(null);
          setSearchParams(resellerId ? { resellerId, month: v } : { month: v }, { replace: true });
        }}
      />

      {(data?.reseller?.id || resellerId) && (
        <Link
          to={`/reseller-profile/${data?.reseller?.id || resellerId}`}
          className="inv-action-btn inv-action-ghost"
          title="Open partner profile"
        >
          <i className="fas fa-user" />
          <span>Profile</span>
        </Link>
      )}
    </div>
  );

  const emailModal = showEmailModal ? (
    <div
      className="inv-modal-overlay no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invEmailModalTitle"
      onClick={() => !sendingEmail && setShowEmailModal(false)}
    >
      <div className="inv-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-head">
          <h6 id="invEmailModalTitle" className="m-0 fw-bold">
            Send Invoice by Email
          </h6>
          <button
            type="button"
            className="inv-modal-close"
            onClick={() => setShowEmailModal(false)}
            disabled={sendingEmail}
            aria-label="Close"
          >
            <i className="fas fa-times" />
          </button>
        </div>
        <form onSubmit={handleSubmitEmail}>
          <div className="inv-modal-body">
            <p className="inv-modal-hint">
              A full PNG snapshot and direct link for{' '}
              <strong>{data?.reseller?.name || 'this partner'}</strong> ({toMonthName(invoiceMonth)}) will be attached.
            </p>
            <label htmlFor="invRecipientEmail" className="inv-field-label">
              Recipient Email
            </label>
            <input
              id="invRecipientEmail"
              ref={emailInputRef}
              type="email"
              className={`form-control form-control-sm inv-control w-100 ${emailError ? 'is-invalid' : ''}`}
              placeholder="billing@partner.com"
              value={emailInput}
              onChange={(e) => {
                setEmailInput(e.target.value);
                if (emailError) setEmailError('');
              }}
              disabled={sendingEmail}
              required
            />
            {emailError && <div className="invalid-feedback d-block">{emailError}</div>}
          </div>
          <div className="inv-modal-foot">
            <button
              type="button"
              className="inv-action-btn inv-action-ghost"
              onClick={() => setShowEmailModal(false)}
              disabled={sendingEmail}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inv-action-btn inv-action-primary"
              disabled={sendingEmail || !emailInput.trim()}
            >
              {sendingEmail ? (
                <>
                  <span className="spinner-border spinner-border-sm" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <i className="fas fa-paper-plane" />
                  <span>Send Email</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (!data) {
    return (
      <div className={embedded ? 'reseller-page invoice-page p-0' : 'container-fluid py-3 reseller-page invoice-page'}>
        <div className="inv-empty-card">
          <div className="inv-empty-head">
            <h5 className="fw-bold m-0">Invoice</h5>
            <span className="inv-empty-sub">Select a partner and billing month to generate or inspect an invoice.</span>
          </div>
          {loading && (
            <div className="inv-status-inline" role="status">
              <span className="spinner-border spinner-border-sm" />
              <span>Loading invoice...</span>
            </div>
          )}
          {selectorBar}
          {periodError && (
            <p className="text-danger small mt-2 mb-0" role="alert">
              {periodError}
            </p>
          )}
          {loadError && (
            <div className="alert alert-danger mt-3 mb-0 d-flex align-items-center justify-content-between gap-2" role="alert">
              <span>{loadError}</span>
              <button type="button" className="btn btn-sm btn-outline-danger" onClick={loadInvoice}>
                Retry
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const {
    reseller,
    bill,
    items = [],
    total_paid = 0,
    total_discount = 0,
    total_product_charges = 0,
    discounts = [],
    retroactive_corrections = [],
    permissions = {},
  } = data;

  const canFinalize = Boolean(permissions?.can_finalize);
  const canManageRules = Boolean(permissions?.can_manage_rules);
  const canRetroactiveCorrect = Boolean(permissions?.can_retroactive_correct);

  const dynamicTotal = Array.isArray(items) ? items.reduce((sum, row) => sum + Number(row?.total || 0), 0) : 0;
  const totalAmount = parseFloat(bill?.final_amount ?? (dynamicTotal > 0 ? dynamicTotal : (reseller?.projected_bill ?? 0)));
  const otcItems = Array.isArray(items) ? items.filter((item) => item?.desc === 'OTC') : [];
  const displayItems = Array.isArray(items) ? items.filter((item) => item?.desc !== 'OTC') : [];
  const otcAmount = otcItems.reduce((sum, item) => sum + Number(item?.total || 0), 0);
  const runningBillAmount = Math.max(0, Number(totalAmount || 0) - otcAmount);
  const adj = parseFloat(bill?.adjustment ?? 0);
  const adjNote = bill?.adjustment_note ?? '';
  const prevDue = parseFloat(bill?.previous_due ?? reseller?.due_amount ?? 0);
  const netPayable =
    prevDue + totalAmount + adj + Number(total_product_charges) - Number(total_paid) - Number(total_discount);
  const netPayableRounded = Number(netPayable.toFixed(2));
  const hasLegacyAdjustment = Math.abs(adj) > 0.0001;

  if (data?.isChannel) {
    const summary = data.cpCommission || {};
    const net = Number(summary.net_commission || 0);
    const closing = Number(summary.closing_balance || 0);
    const closingRounded = Number(closing.toFixed(2));
    const profitPct = Number(summary.profit_share_percentage ?? reseller?.profit_share_percentage ?? 0);
    const status = summary.commission_status || 'draft';

    // Channel Partner accounting: closing === 0 (Settled), closing > 0 (Company owes Partner -> Payable), closing < 0 (Partner owes Company -> Due)
    const cpStatusClass =
      closingRounded === 0 ? 'status-paid' : closingRounded > 0 ? 'status-payable' : 'status-due';
    const cpWatermarkClass =
      closingRounded === 0 ? 'paid' : closingRounded > 0 ? 'payable' : '';
    const cpWatermarkLabel =
      closingRounded === 0 ? 'SETTLED' : closingRounded > 0 ? 'PAYABLE' : 'DUE';

    return (
      <div className={embedded ? 'reseller-page invoice-page p-0' : 'container-fluid py-3 reseller-page invoice-page'}>
        <div className="inv-toolbar no-print">
          {selectorBar}
          <div className="inv-toolbar-actions">
            <span className={`inv-status-text ${status === 'finalized' ? 'is-final' : 'is-draft'}`}>
              {status === 'finalized' ? 'Finalized' : 'Draft View'}
            </span>
            <button
              type="button"
              className="inv-action-btn inv-action-dark"
              onClick={() => window.print()}
              disabled={actionsDisabled}
            >
              <i className="fas fa-print" />
              <span>Print</span>
            </button>
            <button
              type="button"
              className="inv-action-btn inv-action-ghost"
              onClick={downloadPNG}
              disabled={downloading || actionsDisabled}
            >
              {downloading ? <span className="spinner-border spinner-border-sm" /> : <i className="fas fa-download" />}
              <span>PNG</span>
            </button>
            <button
              type="button"
              className="inv-action-btn inv-action-primary"
              onClick={openEmailModal}
              disabled={sendingEmail || actionsDisabled}
            >
              {sendingEmail ? <span className="spinner-border spinner-border-sm" /> : <i className="fas fa-envelope" />}
              <span>Email</span>
            </button>
            <button
              type="button"
              className="inv-action-btn inv-action-success"
              onClick={handleShareWhatsApp}
              disabled={actionsDisabled}
            >
              <i className="fab fa-whatsapp" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>

        {loadError && (
          <div className="inv-banner-wrap no-print">
            <div className="alert alert-danger d-flex align-items-center justify-content-between gap-2 mb-0" role="alert">
              <span>{loadError}</span>
              <button type="button" className="btn btn-sm btn-outline-danger" onClick={loadInvoice}>
                Retry
              </button>
            </div>
          </div>
        )}
        {loading && (
          <p className="inv-updating-text no-print" role="status">
            Updating invoice...
          </p>
        )}

        <div className={`inv-container ${cpStatusClass} p-0`} id="invoiceContent" ref={invoiceRef}>
          <div className={`inv-watermark ${cpWatermarkClass}`}>{cpWatermarkLabel}</div>

          <div className="inv-header d-flex justify-content-between align-items-center py-4 px-5">
            <div className="inv-brand">
              <BrandLogo className="inv-logo" alt="Speed Net Khulna" />
            </div>
            <div className="text-end">
              <div className="inv-label">Commission Month</div>
              <div className="inv-number text-primary-custom">{toMonthName(summary.month || invoiceMonth)}</div>
            </div>
          </div>

          <div className="inv-body p-5">
            <div className="row mb-4">
              <div className="col-6">
                <div className="inv-info-label">From</div>
                <div className="inv-info-text">
                  <strong>Speed Net Khulna</strong>
                  <br />
                  Khulna, Bangladesh
                  <br />
                  Phone: +880 1910365577
                  <br />
                  Email: billing@speednetkhulna.com
                </div>
              </div>
              <div className="col-6 text-end">
                <div className="inv-info-label">Partner</div>
                <div className="inv-info-text">
                  <strong>{reseller.name || reseller.reseller_name}</strong>
                  <br />
                  {reseller.company_name && (
                    <>
                      {reseller.company_name}
                      <br />
                    </>
                  )}
                  {reseller.pop_location && (
                    <>
                      {reseller.pop_location}
                      <br />
                    </>
                  )}
                  {reseller.phone && <>Phone: {reseller.phone}</>}
                </div>
              </div>
            </div>

            <div className="inv-meta row mb-4 mx-0 py-3">
              <div className="col-4 border-end">
                <small>Invoice Date</small>
                <div className="inv-meta-val">{formatDhakaDate(true)}</div>
              </div>
              <div className="col-4 border-end text-center">
                <small>Profit Share</small>
                <div className="inv-meta-val text-primary-custom inv-num">{profitPct}%</div>
              </div>
              <div className="col-4 text-end">
                <small>Net Commission</small>
                <div className="inv-meta-val text-success inv-num">{fmtTk(net)}</div>
              </div>
            </div>

            <CPCommissionTable summary={summary} reseller={reseller} fmtMoney={fmtTk} />

            {Array.isArray(data.cpUserPayments) && data.cpUserPayments.length > 0 && (
              <div className="mt-5">
                <h5 className="inv-cp-subheading">
                  <i className="fas fa-list-alt me-2 text-primary-custom" />
                  Detailed Customer Summary
                </h5>
                <div className="table-responsive">
                  <table className="table table-bordered table-striped align-middle text-center inv-cp-table">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col" className="text-start">
                          Customer
                        </th>
                        <th scope="col">ID</th>
                        <th scope="col">Package</th>
                        <th scope="col" className="text-end">
                          Monthly Bill
                        </th>
                        <th scope="col" className="text-end">
                          Collected
                        </th>
                        <th scope="col" className="text-end">
                          Deferred
                        </th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.cpUserPayments.map((u, idx) => {
                        const amountDue = Number(u.amount_due || 0);
                        const amountPaid = Number(u.amount_paid || 0);
                        const remaining = Math.max(0, amountDue - amountPaid);

                        let statusCls = 'text-danger';
                        let statusText = 'Deferred';
                        if (amountPaid >= amountDue && amountDue > 0) {
                          statusCls = 'text-success';
                          statusText = 'Paid';
                        } else if (amountPaid > 0) {
                          statusCls = 'text-warning';
                          statusText = 'Partial';
                        }

                        return (
                          <tr key={u.id || idx}>
                            <td className="inv-num">{idx + 1}</td>
                            <td className="text-start fw-semibold">{u.user_name}</td>
                            <td className="text-muted inv-num">{u.user_id_code || '-'}</td>
                            <td>{u.package_name || '-'}</td>
                            <td className="text-end fw-semibold inv-num">{fmtTk(amountDue)}</td>
                            <td className="text-end text-success fw-semibold inv-num">{fmtTk(amountPaid)}</td>
                            <td className="text-end text-danger fw-semibold inv-num">{fmtTk(remaining)}</td>
                            <td className={`fw-semibold ${statusCls}`}>{statusText}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="inv-footer text-center py-4 px-5">
            <p className="m-0 fw-semibold">
              For any commission or settlement related inquiries, contact Speed Net Billing Department.
            </p>
            <p className="m-0 mt-1 small text-muted">Speed Net Khulna - Prosperity through Partnership!</p>
          </div>
        </div>

        <div className="inv-bottom-bar no-print">
          <button type="button" className="inv-action-btn inv-action-ghost" onClick={resetInvoice}>
            <i className="fas fa-arrow-left" />
            <span>Choose another invoice</span>
          </button>
        </div>

        {emailModal}
      </div>
    );
  }

  return (
    <div className={embedded ? 'reseller-page invoice-page p-0' : 'container-fluid py-3 reseller-page invoice-page'}>
      {/* Unified Compact Workspace Bar */}
      <div className="inv-workspace-card no-print">
        <div className="inv-workspace-top">
          {selectorBar}
          <div className="inv-workspace-status">
            {bill ? (
              urlBillId ? (
                <span className="inv-status-text is-final">
                  <i className="fas fa-check-circle me-1" />
                  Finalized #{String(bill.id).padStart(5, '0')}
                </span>
              ) : (
                <Link to={`/invoice?id=${bill.id}`} className="inv-action-btn inv-action-success">
                  <i className="fas fa-check-circle" />
                  <span>View Final Bill</span>
                </Link>
              )
            ) : (
              <span className="inv-status-text is-draft">Projected</span>
            )}
            {!bill && canFinalize && (
              <button
                type="button"
                className="inv-action-btn inv-action-danger"
                onClick={handleFinalize}
                disabled={actionsDisabled}
              >
                {finalizing ? (
                  <span className="spinner-border spinner-border-sm" />
                ) : (
                  <i className="fas fa-check-circle" />
                )}
                <span>{finalizing ? 'Finalizing...' : 'Finalize Bill'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="inv-workspace-sub">
          <div className="inv-sub-left">
            {!bill && (() => {
              const dayCount =
                fromDay && toDay && parseInt(toDay, 10) >= parseInt(fromDay, 10)
                  ? parseInt(toDay, 10) - parseInt(fromDay, 10) + 1
                  : 0;
              const periodLabel = dayCount > 0 ? `${fromDay}–${toDay} (${dayCount}d)` : 'Full month';
              const isOpen = activeDrawer === 'period';
              return (
                <button
                  type="button"
                  className={`inv-drawer-toggle ${isOpen ? 'is-active' : ''} ${dayCount > 0 ? 'has-value' : ''}`}
                  aria-expanded={isOpen}
                  onClick={() => setActiveDrawer(isOpen ? null : 'period')}
                >
                  <i className="fas fa-calendar-alt" aria-hidden="true" />
                  <span>Period: {periodLabel}</span>
                  <i className={`fas fa-chevron-${isOpen ? 'up' : 'down'} inv-chevron`} aria-hidden="true" />
                </button>
              );
            })()}
            {!bill && data?.reseller?.partner_type !== 'channel_partner' && (
              <button
                type="button"
                className={`inv-drawer-toggle ${activeDrawer === 'rules' ? 'is-active' : ''} ${activeRulesCount > 0 ? 'has-value' : ''}`}
                aria-expanded={activeDrawer === 'rules'}
                onClick={() => setActiveDrawer(activeDrawer === 'rules' ? null : 'rules')}
              >
                <i className="fas fa-redo" aria-hidden="true" />
                <span>Rules</span>
                {activeRulesCount > 0 && <span className="inv-count-chip">{activeRulesCount}</span>}
                <i
                  className={`fas fa-chevron-${activeDrawer === 'rules' ? 'up' : 'down'} inv-chevron`}
                  aria-hidden="true"
                />
              </button>
            )}
            {canRetroactiveCorrect && data?.reseller?.partner_type !== 'channel_partner' && (
              <button
                type="button"
                className="inv-drawer-toggle"
                disabled={actionsDisabled}
                onClick={() => setShowRetroactiveModal(true)}
                title="Fix missed back-dated bandwidth or rate change and recalculate bills"
              >
                <i className="fas fa-history" aria-hidden="true" />
                <span>Correction</span>
              </button>
            )}
          </div>

          <div className="inv-sub-right">
            <button
              type="button"
              className="inv-action-btn inv-action-dark inv-btn-sm"
              onClick={() => window.print()}
              disabled={actionsDisabled}
            >
              <i className="fas fa-print" />
              <span>Print</span>
            </button>
            <button
              type="button"
              className="inv-action-btn inv-action-ghost inv-btn-sm"
              onClick={downloadPNG}
              disabled={downloading || actionsDisabled}
            >
              {downloading ? <span className="spinner-border spinner-border-sm" /> : <i className="fas fa-download" />}
              <span>PNG</span>
            </button>
            <button
              type="button"
              className="inv-action-btn inv-action-primary inv-btn-sm"
              onClick={openEmailModal}
              disabled={sendingEmail || actionsDisabled}
            >
              {sendingEmail ? <span className="spinner-border spinner-border-sm" /> : <i className="fas fa-envelope" />}
              <span>Email</span>
            </button>
            <button
              type="button"
              className="inv-action-btn inv-action-success inv-btn-sm"
              onClick={handleShareWhatsApp}
              disabled={actionsDisabled}
            >
              <i className="fab fa-whatsapp" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>

        {/* Collapsible Drawer: Billing Period */}
        {!bill && activeDrawer === 'period' && (() => {
          const daysInMonth = validMonth ? monthDays : 30;
          const dayCount =
            fromDay && toDay && parseInt(toDay, 10) >= parseInt(fromDay, 10)
              ? parseInt(toDay, 10) - parseInt(fromDay, 10) + 1
              : 0;
          const handleDayClick = (day) => {
            const dayStr = String(day);
            if (!fromDay) {
              setFromDay(dayStr);
            } else if (!toDay) {
              if (day >= parseInt(fromDay, 10)) setToDay(dayStr);
              else setFromDay(dayStr);
            } else {
              setFromDay(dayStr);
              setToDay('');
            }
          };
          return (
            <div className="inv-drawer-panel">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <span className="inv-card-heading">Billing Period</span>
                  <label className="d-flex align-items-center gap-1 m-0">
                    <span className="inv-muted-sm">From</span>
                    <input
                      type="number"
                      min="1"
                      max={daysInMonth}
                      className="form-control form-control-sm inv-control day-input"
                      value={fromDay}
                      placeholder="1"
                      disabled={finalizing}
                      aria-invalid={Boolean(periodError)}
                      onChange={(e) => setFromDay(e.target.value)}
                    />
                  </label>
                  <label className="d-flex align-items-center gap-1 m-0">
                    <span className="inv-muted-sm">To</span>
                    <input
                      type="number"
                      min="1"
                      max={daysInMonth}
                      className="form-control form-control-sm inv-control day-input"
                      value={toDay}
                      placeholder={String(daysInMonth)}
                      disabled={finalizing}
                      aria-invalid={Boolean(periodError)}
                      onChange={(e) => setToDay(e.target.value)}
                    />
                  </label>
                  {dayCount > 0 && (
                    <span className="inv-period-summary inv-num">
                      {dayCount} days · ≈ {fmtTk(dynamicTotal)}
                    </span>
                  )}
                </div>
                <div className="d-flex align-items-center gap-2">
                  {(fromDay || toDay) && (
                    <button
                      type="button"
                      className="inv-link-clear"
                      onClick={() => {
                        setFromDay('');
                        setToDay('');
                      }}
                      disabled={finalizing}
                    >
                      Reset full month
                    </button>
                  )}
                  <span className="inv-muted-xs">Leave blank for full month</span>
                </div>
              </div>
              <div className="day-strip d-flex flex-wrap gap-1">
                {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                  const from = parseInt(fromDay, 10);
                  const to = parseInt(toDay, 10);
                  const inRange = from && to && day >= from && day <= to;
                  const isEdge = day === from || day === to;
                  const isFromOnly = String(day) === fromDay && !toDay;
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`day-pill ${inRange ? 'in-range' : ''} ${isEdge && from !== to ? 'edge' : ''} ${isFromOnly ? 'selected' : ''}`}
                      onClick={() => handleDayClick(day)}
                      disabled={finalizing}
                      aria-pressed={Boolean(inRange || isEdge)}
                      aria-label={`Day ${day}`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Collapsible Drawer: Recurring Billing Rules (stays mounted so live rule count stays current) */}
        {!bill && (
          <div className={activeDrawer === 'rules' ? 'inv-drawer-panel' : 'd-none'}>
            <BillingRulesPanel
              embedded
              resellerId={resellerId || data?.reseller?.id}
              monthYm={invoiceMonth}
              partnerType={data?.reseller?.partner_type}
              canManage={canManageRules}
              onChanged={handleRulesChanged}
              onRulesCountChange={setActiveRulesCount}
            />
          </div>
        )}
      </div>

      {periodError && (
        <div className="inv-banner-wrap no-print">
          <div className="alert alert-warning mb-0" role="alert">
            {periodError}
          </div>
        </div>
      )}
      {loadError && (
        <div className="inv-banner-wrap no-print">
          <div className="alert alert-danger d-flex align-items-center justify-content-between gap-2 mb-0" role="alert">
            <span>{loadError}</span>
            <button type="button" className="btn btn-sm btn-outline-danger" onClick={loadInvoice}>
              Retry
            </button>
          </div>
        </div>
      )}
      {loading && data && (
        <div className="inv-updating-text no-print" role="status">
          <span className="spinner-border spinner-border-sm text-primary me-2" />
          <span>Recalculating...</span>
        </div>
      )}

      <div
        className={`inv-container ${netPayableRounded <= 0 ? 'status-paid' : 'status-due'}`}
        id="invoiceContent"
        ref={invoiceRef}
      >
        <div className={`inv-watermark ${!bill ? 'estimate' : netPayableRounded <= 0 ? 'paid' : ''}`}>
          {!bill ? 'ESTIMATE' : netPayableRounded < 0 ? 'CREDIT' : netPayableRounded === 0 ? 'PAID' : 'DUE'}
        </div>

        <div className="inv-header d-flex justify-content-between align-items-center">
          <div className="inv-brand">
            <BrandLogo className="inv-logo" alt="Speed Net Khulna" />
          </div>
          <div className="text-end">
            <div className="inv-label">{fromDay && toDay ? 'Billing Period' : 'Billing Month'}</div>
            <div className="inv-number">
              {fromDay && toDay ? `${fromDay} - ${toDay} ${toMonthName(invoiceMonth)}` : toMonthName(invoiceMonth)}
            </div>
            {bill?.id && (
              <div className="inv-ref-id inv-num">Bill #{String(bill.id).padStart(5, '0')}</div>
            )}
          </div>
        </div>

        <div className="inv-body">
          <div className="row mb-4">
            <div className="col-6">
              <div className="inv-info-label">From</div>
              <div className="inv-info-text">
                <strong>Speed Net Khulna</strong>
                <br />
                Khulna, Bangladesh
                <br />
                Phone: +880 1910365577
                <br />
                Email: billing@speednetkhulna.com
              </div>
            </div>
            <div className="col-6 text-end">
              <div className="inv-info-label">To</div>
              <div className="inv-info-text">
                <strong>{reseller.name || reseller.reseller_name}</strong>
                <br />
                {reseller.company_name && (
                  <>
                    {reseller.company_name}
                    <br />
                  </>
                )}
                {reseller.pop_location && (
                  <>
                    {reseller.pop_location}
                    <br />
                  </>
                )}
                {reseller.phone && <>Contact: {reseller.phone}</>}
              </div>
            </div>
          </div>

          <div className="inv-balance-overview">
            <div>
              <span className="inv-info-label">{!bill ? 'Estimated balance' : 'Invoice balance'}</span>
              <h2>
                {netPayableRounded < 0 ? 'Advance credit' : netPayableRounded === 0 ? 'Nothing due' : 'Amount due'}
              </h2>
              <p>
                {netPayableRounded < 0
                  ? 'Credit remains after the charges and payments below.'
                  : !bill
                    ? 'This is an estimate. Finalize the bill to confirm it.'
                    : 'Includes previous balance, charges, payments and discounts below.'}
              </p>
            </div>
            <strong className="inv-num">{fmtTk(Math.abs(netPayableRounded))}</strong>
          </div>

          <div className="inv-meta row mb-4 mx-0">
            <div className="col-4 border-end">
              <small>{bill?.created_at ? 'Invoice date' : 'Prepared on'}</small>
              <div className="inv-meta-val">
                {bill?.created_at
                  ? new Date(bill.created_at).toLocaleDateString('en-US', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      timeZone: 'Asia/Dhaka',
                    })
                  : formatDhakaDate(false)}
              </div>
            </div>
            <div className="col-4 border-end text-center">
              <small>{fromDay && toDay ? 'Billing Period' : 'Billing Month'}</small>
              <div className="inv-meta-val text-primary-custom">
                {fromDay && toDay ? `${fromDay} - ${toDay} ${toMonthName(invoiceMonth)}` : toMonthName(invoiceMonth)}
              </div>
            </div>
            <div className="col-4 text-end">
              <small>Total Bill</small>
              <div className="inv-meta-val inv-num">{fmtTk(totalAmount)}</div>
            </div>
          </div>

          <h3 className="inv-section-title">Bill breakdown</h3>
          <p className="inv-calculation-help">
            Each row covers one service period. Amount = quantity × monthly unit rate × billed days ÷ days in the month.
            Quantity is Mbps for bandwidth, or the number of IPs for Real IP.
          </p>
          <div
            className="table-responsive inv-breakdown-scroll"
            role="region"
            aria-label="Bill breakdown — scroll horizontally for all columns"
            tabIndex={0}
          >
            {displayItems.length > 0 ? (
              <table className="inv-table">
                <thead>
                  <tr>
                    <th scope="col">Description</th>
                    <th scope="col">Date Range</th>
                    <th scope="col" style={{ minWidth: 170 }}>
                      Change Details
                    </th>
                    <th scope="col" className="text-center">
                      Quantity
                    </th>
                    <th scope="col" className="text-center">
                      Monthly unit rate (Tk)
                    </th>
                    <th scope="col" className="text-center">
                      Days
                    </th>
                    <th scope="col" className="text-end">
                      Total (Tk)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const groups = Object.create(null);
                    displayItems.forEach((item) => {
                      if (!groups[item.desc]) groups[item.desc] = [];
                      groups[item.desc].push(item);
                    });

                    const rows = [];

                    const correctedMarks = new Map();
                    try {
                      (Array.isArray(retroactive_corrections) ? retroactive_corrections : []).forEach((rc) => {
                        let fc = {};
                        try {
                          fc =
                            typeof rc.field_changes === 'string'
                              ? JSON.parse(rc.field_changes)
                              : rc.field_changes || {};
                        } catch (_) {
                          fc = {};
                        }
                        if (fc.affected_month && fc.affected_month !== invoiceMonth) return;
                        (Array.isArray(fc.corrections) ? fc.corrections : []).forEach((c) => {
                          const eff = String(c.effective_date || '').slice(0, 10);
                          const day = Number(eff.slice(8, 10));
                          const bw = String(c.bw_type || '').toUpperCase();
                          if (!eff || !day || !bw) return;
                          if (!correctedMarks.has(bw)) correctedMarks.set(bw, []);
                          correctedMarks.get(bw).push(eff);
                        });
                      });
                    } catch (_) {
                      /* marker lookup is best-effort */
                    }

                    const correctedMarkFor = (item) => {
                      const bw = String(item.desc || '').toUpperCase();
                      const list = correctedMarks.get(bw);
                      if (!list || list.length === 0) return null;
                      const from = Number(item.from_day_num);
                      const to = Number(item.to_day_num);
                      if (!from || !to) return list[0];
                      const hit = list.find((eff) => {
                        const d = Number(String(eff).slice(8, 10));
                        return d >= from && d <= to;
                      });
                      return hit || null;
                    };

                    Object.entries(groups).forEach(([desc, segItems]) => {
                      const isMulti = segItems.length > 1;
                      const subtotal = segItems.reduce((s, i) => s + Number(i.total || 0), 0);

                      segItems.sort((a, b) => parseStartDayNum(a) - parseStartDayNum(b));

                      segItems.forEach((item, si) => {
                        const isFirst = si === 0;
                        const prevSeg = isMulti && si > 0 ? segItems[si - 1] : null;

                        const changeDetails = (() => {
                          const badges = [];

                          if (item.change_note) {
                            const noteParts = String(item.change_note).split(' | ');
                            noteParts.forEach((part, pIdx) => {
                              const isRate =
                                part.startsWith('Rate') || part.includes('Tk/Mo') || part.includes('Tk/Month');
                              const isUp = part.includes('increased') || part.includes('+') || part.includes('↑');
                              const cls = isRate ? 'note-rate' : isUp ? 'note-bw-up' : 'note-bw-down';
                              const arrowIcon = isRate ? '→' : isUp ? '↑' : '↓';

                              let displayNote = part;
                              const rateMatch = part.match(
                                /Rate(?: changed)? from ([\d,]+) → ([\d,]+) Tk\/(?:Month|Mo)/i
                              );
                              if (rateMatch) {
                                displayNote = `Rate: ${rateMatch[1]} → ${rateMatch[2]} Tk/Mo`;
                              }

                              const verboseMatch = part.match(
                                /BW\s+(increased|decreased)\s+from\s+(\d+)\s*→\s*(\d+)\s*Mbps(?:\s+on\s+([0-9a-zA-Z\s]+))?/i
                              );
                              if (verboseMatch) {
                                const action = verboseMatch[1].toLowerCase();
                                const fromBw = Number(verboseMatch[2]);
                                const toBw = Number(verboseMatch[3]);
                                const diff = Math.abs(toBw - fromBw);
                                const datePart = verboseMatch[4] ? ` (${verboseMatch[4].trim()})` : '';
                                const sign = action === 'increased' ? '+' : '-';
                                displayNote = `BW ${fromBw} ${sign} ${diff} = ${toBw} Mbps${datePart}`;
                              }

                              badges.push(
                                <span key={`note-${pIdx}`} className={`inv-change-note ${cls}`}>
                                  <span className="inv-arrow-icon me-1">{arrowIcon}</span>
                                  {displayNote}
                                </span>
                              );
                            });
                          }

                          if (
                            badges.length === 0 ||
                            !badges.some((b) => !String(b.props?.children?.[1] || '').includes('Tk/Mo'))
                          ) {
                            let prevBw = null;
                            if (prevSeg) {
                              prevBw = Number(prevSeg.bw);
                            } else if (item.prev_bw !== undefined) {
                              prevBw = Number(item.prev_bw);
                            }

                            const currBw = Number(item.bw);
                            if (prevBw !== null && !isNaN(prevBw) && !isNaN(currBw) && prevBw !== currBw) {
                              const isUp = currBw > prevBw;
                              const diff = Math.abs(currBw - prevBw);
                              const sign = isUp ? '+' : '-';
                              const arrow = isUp ? '↑' : '↓';
                              badges.unshift(
                                <span key="dyn-bw" className={`inv-change-note ${isUp ? 'note-bw-up' : 'note-bw-down'}`}>
                                  <span className="inv-arrow-icon me-1">{arrow}</span>
                                  BW {prevBw} {sign} {diff} = {currBw} Mbps
                                </span>
                              );
                            }
                          }

                          if (prevSeg) {
                            const prevRate = Number(prevSeg.rate);
                            const currRate = Number(item.rate);
                            if (
                              prevRate !== currRate &&
                              !badges.some((b) => String(b.props?.className || '').includes('note-rate'))
                            ) {
                              const isRateUp = currRate > prevRate;
                              const rateDiff = Math.abs(currRate - prevRate);
                              const rateSign = isRateUp ? '+' : '-';
                              badges.push(
                                <span key="dyn-rate" className="inv-change-note note-rate">
                                  <span className="inv-arrow-icon me-1">→</span>
                                  Rate: {fmt(prevRate, 0)} → {fmt(currRate, 0)} Tk/Mo ({rateSign}
                                  {fmt(rateDiff, 0)})
                                </span>
                              );
                            }
                          }

                          const correctedEff = correctedMarkFor(item);
                          if (correctedEff) {
                            badges.push(
                              <span key="corrected" className="inv-change-note note-corrected">
                                <span className="inv-arrow-icon me-1">✓</span>
                                Corrected (eff. {String(correctedEff).slice(0, 10)})
                              </span>
                            );
                          }

                          if (badges.length > 0) {
                            return <div className="d-flex flex-column gap-1 align-items-start">{badges}</div>;
                          }

                          return (
                            <span className="text-muted" style={{ fontSize: 11 }}>
                              —
                            </span>
                          );
                        })();

                        rows.push(
                          <tr key={`${desc}-${si}`} className={isMulti ? 'inv-segment-row' : ''}>
                            {isFirst && (
                              <td rowSpan={isMulti ? segItems.length + 1 : 1} className="fw-bold align-middle">
                                {desc}
                              </td>
                            )}
                            <td>
                              <small className="text-muted">{item.date_range}</small>
                            </td>
                            <td>{changeDetails}</td>
                            <td className="text-center fw-semibold inv-num">
                              {item.bw}
                              <small className="d-block text-muted">{item.desc === 'Real IP' ? 'IPs' : 'Mbps'}</small>
                            </td>
                            <td className="text-center inv-num">{fmt(item.rate)}</td>
                            <td className="text-center inv-num">{item.days}</td>
                            <td className="text-end fw-bold inv-num">{fmt(item.total)}</td>
                          </tr>
                        );
                      });

                      if (isMulti) {
                        rows.push(
                          <tr key={`${desc}-subtotal`} className="inv-subtotal-row">
                            <td colSpan={5} className="text-end text-muted inv-subtotal-label">
                              {desc} total · {segItems.length} periods
                            </td>
                            <td className="text-end fw-bold inv-num inv-subtotal-val">{fmt(subtotal)}</td>
                          </tr>
                        );
                      }
                    });

                    return rows;
                  })()}
                </tbody>
              </table>
            ) : (
              <table className="inv-table">
                <thead>
                  <tr>
                    <th scope="col">Description</th>
                    <th scope="col" className="text-end">
                      Amount (Tk)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="fw-bold">
                      {bill ? 'Monthly Bill' : 'Projected Bill'} - {toMonthName(invoiceMonth)}
                    </td>
                    <td className="text-end fw-bold inv-num">{fmt(totalAmount)}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>

          <div className="row mt-4">
            <div className="col-md-6" />
            <div className="col-md-6">
              <table className="table table-borderless inv-summary mb-0">
                <tbody>
                  <tr>
                    <td className="text-end text-muted">Previous Due</td>
                    <td className="text-end text-muted fw-semibold inv-num">{fmtTk(prevDue)}</td>
                  </tr>
                  <tr>
                    <td className="text-end">Current month Bill ({toMonthName(invoiceMonth)})</td>
                    <td className="text-end fw-bold inv-num">{fmtTk(runningBillAmount)}</td>
                  </tr>
                  {otcAmount > 0 && (
                    <tr>
                      <td className="text-end">One-time charge</td>
                      <td className="text-end fw-bold inv-num">{fmtTk(otcAmount)}</td>
                    </tr>
                  )}
                  {Number(total_product_charges) !== 0 && (
                    <tr>
                      <td className="text-end">Equipment / other charges</td>
                      <td className="text-end fw-bold inv-num">{fmtTk(total_product_charges)}</td>
                    </tr>
                  )}
                  <tr className="inv-subtotal-line">
                    <td className="text-end fw-bold">Subtotal</td>
                    <td className="text-end fw-bold inv-num">
                      {fmtTk(prevDue + totalAmount + Number(total_product_charges))}
                    </td>
                  </tr>
                  {hasLegacyAdjustment && (
                    <tr>
                      <td className="text-end text-muted">
                        Adjustment
                        {adjNote && (
                          <>
                            <br />
                            <small className="fst-italic">({adjNote})</small>
                          </>
                        )}
                      </td>
                      <td className="text-end text-muted inv-num">{fmtTk(adj)}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="text-end text-success fw-bold">Total Paid</td>
                    <td className="text-end fw-bold text-success inv-num">(-) {fmtTk(total_paid)}</td>
                  </tr>
                  {discounts.length > 0 ? (
                    discounts.map((disc, i) => (
                      <tr key={disc.id || `d-${i}`} className="inv-discount-row">
                        <td className="text-end">
                          Discount <span className="text-muted">{formatDate(disc.effective_date || disc.created_at)}</span>
                        </td>
                        <td className="text-end fw-bold inv-num">(-) {fmtTk(disc.amount)}</td>
                      </tr>
                    ))
                  ) : total_discount > 0 ? (
                    <tr className="inv-discount-row">
                      <td className="text-end">Discount</td>
                      <td className="text-end fw-bold inv-num">(-) {fmtTk(total_discount)}</td>
                    </tr>
                  ) : null}
                  <tr className="inv-total-row">
                    <td className="text-end">
                      {netPayableRounded < 0 ? 'Advance credit' : netPayableRounded === 0 ? 'Nothing due' : 'Amount due'}
                    </td>
                    <td className="text-end">
                      <span className="inv-summary-amount inv-num">{fmtTk(Math.abs(netPayableRounded))}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Retroactive Corrections Audit Panel */}
        {Array.isArray(retroactive_corrections) && retroactive_corrections.length > 0 && (
          <div className="inv-retro-panel">
            <div className="inv-retro-header">
              <i className="fas fa-history" />
              <span>Correction history for this bill</span>
              <span className="inv-retro-count inv-num">{retroactive_corrections.length}</span>
            </div>
            <div className="table-responsive" role="region" aria-label="Correction history" tabIndex={0}>
              <table className="inv-retro-table">
                <thead>
                  <tr>
                    <th scope="col">Applied On</th>
                    <th scope="col">Applied By</th>
                    <th scope="col">Details</th>
                    <th scope="col" className="text-end">
                      Bill Before
                    </th>
                    <th scope="col" className="text-end">
                      Bill After
                    </th>
                    <th scope="col" className="text-end">
                      Δ Change
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {retroactive_corrections.map((rc, i) => {
                    const appliedOn = formatDateTime(rc.created_at) || '—';
                    const delta = Number(rc.amount_delta || 0);
                    const fieldChanges = (() => {
                      try {
                        return typeof rc.field_changes === 'string'
                          ? JSON.parse(rc.field_changes)
                          : rc.field_changes || {};
                      } catch (_) {
                        return {};
                      }
                    })();
                    const noteText =
                      rc.note ||
                      (() => {
                        const list = Array.isArray(fieldChanges.corrections) ? fieldChanges.corrections : [];
                        if (list.length > 0) {
                          return list
                            .map((c) =>
                              c.correction_type === 'rate'
                                ? `Rate ${c.bw_type || ''} → ${c.new_rate} Tk/Mo${c.effective_date ? ` (eff. ${String(c.effective_date).slice(0, 10)})` : ''}`
                                : `BW ${c.change_type || ''} ${c.amount || ''} Mbps ${c.bw_type || ''}${c.effective_date ? ` (eff. ${String(c.effective_date).slice(0, 10)})` : ''}`
                            )
                            .join('; ');
                        }
                        return fieldChanges.correction_type
                          ? `${fieldChanges.correction_type} correction on ${fieldChanges.bw_type || ''}${fieldChanges.effective_date ? ` (eff. ${fieldChanges.effective_date})` : ''}`
                          : 'Retroactive correction';
                      })();
                    return (
                      <tr key={rc.id || i}>
                        <td className="inv-num">
                          <small>{appliedOn}</small>
                        </td>
                        <td>
                          <small>{rc.actor_user_name || '—'}</small>
                          {rc.actor_role && <small className="text-muted ms-1">({rc.actor_role})</small>}
                        </td>
                        <td>
                          <small className="inv-retro-note">{noteText}</small>
                        </td>
                        <td className="text-end inv-num">
                          <small>{rc.amount_before != null ? fmtTk(rc.amount_before) : '—'}</small>
                        </td>
                        <td className="text-end inv-num">
                          <small>{rc.amount_after != null ? fmtTk(rc.amount_after) : '—'}</small>
                        </td>
                        <td
                          className={`text-end fw-bold inv-num ${delta > 0 ? 'text-danger' : delta < 0 ? 'text-success' : 'text-muted'}`}
                        >
                          <small>{delta !== 0 ? `${delta > 0 ? '+' : ''}${fmtTk(delta)}` : '—'}</small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="inv-retro-footer">
              <i className="fas fa-info-circle me-1 text-primary-custom" />
              Bill amounts above have been recalculated to reflect back-dated changes. Each correction entry shows the
              net impact on this month&apos;s bill.
            </div>
          </div>
        )}

        <div className="inv-footer text-center">
          <p className="m-0">
            <strong>Terms:</strong> Pay your bill on time to avoid service interruption.
          </p>
          <p className="m-0 mt-1">Thank you for being with Speed Net Khulna.</p>
        </div>
      </div>

      <div className="inv-bottom-bar no-print">
        <button
          type="button"
          className="inv-action-btn inv-action-ghost"
          onClick={resetInvoice}
          disabled={finalizing}
        >
          <i className="fas fa-arrow-left" />
          <span>Choose another invoice</span>
        </button>
      </div>

      {canRetroactiveCorrect && (
        <RetroactiveCorrectionModal
          reseller={data?.reseller}
          isOpen={showRetroactiveModal}
          onClose={() => setShowRetroactiveModal(false)}
          onSuccess={() => {
            loadInvoice();
          }}
        />
      )}

      {emailModal}
    </div>
  );
};

export default Invoice;
