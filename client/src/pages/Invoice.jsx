import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import html2canvas from 'html2canvas';
import { getInvoice, getInvoiceByBillId, getResellers, sendInvoiceEmail, sendInvoiceEmailByBillId, getResellerRateChangeLogs, finalizeInvoice } from '../services/resellerService';
import { getCommissionSummary, getUserPayments } from '../services/channelPartnerService';
import BrandLogo from '../components/BrandLogo';
import CPCommissionTable from '../components/ResellerProfile/ChannelPartner/CPCommissionTable';
import { confirmAction } from '../utils/confirm';
import { notify } from '../utils/notify';
import '../styles/Invoice.css';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const fmt = (n, decimals = 2) => {
  const num = Number(n || 0);
  return num.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};
const fmtTk = (n, decimals = 2) => `${fmt(n, decimals)} ৳`;

const toMonthName = (monthStr) => {
  if (!monthStr) return '';
  const d = new Date(monthStr.slice(0, 7) + '-15');
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
};

const todayStr = () =>
  new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
const getDhakaMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return year && month ? `${year}-${month}` : new Date().toISOString().slice(0, 7);
};

const changeTypeDisplay = (type) => {
  if (!type) return '-';
  if (type === 'increase' || type === 'প্যাকেজ বৃদ্ধি') return 'Package Upgrade';
  if (type === 'decrease' || type === 'প্যাকেজ হ্রাস') return 'Package Downgrade';
  if (type === 'standard') return 'Current Package';
  if (type === 'rate_change') return 'Rate Change';
  return type;
};

const StatusBadge = ({ type }) => {
  if (type === 'increase' || type === 'প্যাকেজ বৃদ্ধি') return <span className="inv-badge badge-increase">Package Upgrade</span>;
  if (type === 'decrease' || type === 'প্যাকেজ হ্রাস') return <span className="inv-badge badge-decrease">Package Downgrade</span>;
  if (type === 'standard') return <span className="inv-badge badge-standard">Current Package</span>;
  if (type === 'rate_change') return <span className="inv-badge badge-rate-change">Rate Change</span>;
  return <span className="inv-badge badge-standard">{type || '-'}</span>;
};

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

const Invoice = () => {
  const [searchParams] = useSearchParams();
  const initialResellerId = searchParams.get('resellerId') || '';
  const initialMonth = (searchParams.get('month') || '').slice(0, 7);
  const initialBillId = searchParams.get('id') || searchParams.get('billId') || '';

  const [resellers, setResellers] = useState([]);
  const [resellersLoaded, setResellersLoaded] = useState(false);
  const [resellerId, setResellerId] = useState(initialResellerId);
  const [month, setMonth] = useState(initialMonth || getDhakaMonth());
  const [billId, setBillId] = useState(initialBillId);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [rateChangeLogs, setRateChangeLogs] = useState([]);
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [finalizing, setFinalizing] = useState(false);
  const invoiceRef = useRef(null);

  useEffect(() => {
    if (resellersLoaded) return;
    getResellers()
      .then((list) => {
        setResellers(Array.isArray(list) ? list : []);
        setResellersLoaded(true);
      })
      .catch((e) => console.error('[Invoice] getResellers:', e));
  }, [resellersLoaded]);

  const loadInvoice = useCallback(async () => {
    setLoading(true);
    try {
      if (billId) {
        const result = await getInvoiceByBillId(billId);
        if (result?.reseller?.partner_type === 'channel_partner') {
          const cpMonthYm = String(result.month || '').slice(0, 7);
          const [cpSummary, cpUserPayments] = await Promise.all([
            getCommissionSummary(result.reseller.id, cpMonthYm),
            getUserPayments(result.reseller.id, cpMonthYm).catch(() => [])
          ]);
          setData({
            reseller: result.reseller,
            isChannel: true,
            cpCommission: cpSummary,
            cpUserPayments,
            month: result.month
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

      const selectedReseller = resellers.find(r => String(r.id) === String(resellerId));
      if (selectedReseller?.partner_type === 'channel_partner') {
        const [cpSummary, cpUserPayments] = await Promise.all([
          getCommissionSummary(resellerId, month),
          getUserPayments(resellerId, month).catch(() => [])
        ]);
        let resellerDetail = selectedReseller;
        try {
          const resInvoice = await getInvoice(resellerId, `${month}-01`);
          if (resInvoice?.reseller) resellerDetail = resInvoice.reseller;
        } catch (err) {
          console.error("Error loading reseller details:", err);
        }
        setData({
          reseller: resellerDetail,
          isChannel: true,
          cpCommission: cpSummary,
          cpUserPayments,
          month: `${month}-01`
        });
        return;
      }

      const params = { month: `${month}-01` };
      if (fromDay) params.from_day = fromDay;
      if (toDay) params.to_day = toDay;
      const result = await getInvoice(resellerId, params);
      if (result?.reseller?.partner_type === 'channel_partner') {
        const [cpSummary, cpUserPayments] = await Promise.all([
          getCommissionSummary(resellerId, month),
          getUserPayments(resellerId, month).catch(() => [])
        ]);
        setData({
          reseller: result.reseller,
          isChannel: true,
          cpCommission: cpSummary,
          cpUserPayments,
          month: `${month}-01`
        });
        return;
      }
      setData(result);
    } catch (e) {
      console.error('[Invoice] getInvoice:', e);
    } finally {
      setLoading(false);
    }
  }, [resellerId, month, billId, resellers, fromDay, toDay]);

  useEffect(() => {
    if (billId) {
      loadInvoice();
      return;
    }
    if (resellerId && month) {
      loadInvoice();
    }
  }, [billId, resellerId, month, loadInvoice]);

  useEffect(() => {
    const rid = resellerId || data?.reseller?.id;
    if (!rid) return;
    getResellerRateChangeLogs(rid).then(setRateChangeLogs).catch(() => { });
  }, [resellerId, data?.reseller?.id]);

  const downloadPNG = async () => {
    if (!invoiceRef.current || downloading) return;
    setDownloading(true);
    try {
      const canvas = await html2canvas(invoiceRef.current, { scale: 2, useCORS: true });
      const link = document.createElement('a');
      link.download = `Invoice_${data?.reseller?.name || 'reseller'}_${month}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (e) {
      console.error('[Invoice] html2canvas:', e);
    } finally {
      setDownloading(false);
    }
  };

  const captureInvoiceDataUrl = async () => {
    if (!invoiceRef.current) throw new Error('Invoice content not ready');
    const canvas = await html2canvas(invoiceRef.current, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    return canvas.toDataURL('image/png');
  };

  const handleSendEmail = async () => {
    const target = window.prompt('Enter email address (to send invoice):');
    if (!target) return;
    const toEmail = target.trim();
    if (!toEmail) return;

    setSendingEmail(true);
    try {
      const snapshotDataUrl = await captureInvoiceDataUrl();
      if (bill?.id) {
        await sendInvoiceEmailByBillId(bill.id, { to_email: toEmail, snapshot_data_url: snapshotDataUrl });
      } else if (resellerId) {
        await sendInvoiceEmail(resellerId, { to_email: toEmail, month, snapshot_data_url: snapshotDataUrl });
      } else {
        notify.error('Select a reseller');
        return;
      }
      notify.success('Invoice email sent successfully.');
    } catch (e) {
      notify.error(e?.response?.data?.message || 'Failed to send invoice email');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleShareWhatsApp = async () => {
    try {
      const snapshotDataUrl = await captureInvoiceDataUrl();
      const resName = data?.reseller?.name || data?.reseller?.reseller_name || `Reseller ${resellerId}`;
      let text = '';
      if (data?.isChannel) {
        const summary = data.cpCommission;
        const totalPayable = Number(summary.total_payable || 0);
        const closing = Number(summary.closing_balance || 0);
        const formatMonthLabel = (ym) => {
          if (!ym || !/^\d{4}-\d{2}$/.test(String(ym))) return '';
          const [y, m] = String(ym).split('-');
          const d = new Date(Number(y), Number(m) - 1, 1);
          return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        };
        text = `Speed Net Khulna - Commission Invoice\nPartner: ${resName}\nMonth: ${formatMonthLabel(summary.month)}\nTotal Payable: ${totalPayable.toFixed(2)} ৳\nClosing Due: ${closing.toFixed(2)} ৳\nStatus: ${String(summary.commission_status || 'draft').toUpperCase()}`;
      } else {
        const directLink = bill?.id
          ? `${window.location.origin}/view-static-invoice?id=${bill.id}`
          : `${window.location.origin}/invoice?resellerId=${encodeURIComponent(resellerId)}&month=${encodeURIComponent(month)}`;
        text = `Invoice: ${resName} (${month})\n${directLink}`;
      }

      const response = await fetch(snapshotDataUrl);
      const blob = await response.blob();
      const file = new File([blob], `invoice_${resellerId || 'reseller'}_${month}.png`, { type: 'image/png' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text, title: 'Invoice Snapshot' });
        return;
      }

      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      notify.info('Direct file share not supported in your browser. Invoice details opened in WhatsApp.');
    } catch (e) {
      notify.error('WhatsApp share failed');
    }
  };

  const handleFinalize = async () => {
    const resellerName = data?.reseller?.name || data?.reseller?.reseller_name || `Reseller ${resellerId}`;
    const periodText = fromDay && toDay
      ? `${fromDay}-${toDay} ${toMonthName(month)}`
      : toMonthName(month);
    const msg = `Are you sure you want to finalize the bill for ${resellerName} (${periodText})? This action cannot be undone.`;
    if (!(await confirmAction({ title: 'Finalize bill?', text: msg, confirmText: 'Finalize', danger: true }))) return;

    setFinalizing(true);
    try {
      const payload = { month };
      if (fromDay) payload.from_day = fromDay;
      if (toDay) payload.to_day = toDay;
      const result = await finalizeInvoice(resellerId, payload);
      notify.success(result.message || 'Bill finalized successfully.');
      setBillId(String(result.bill_id));
      setData(null);
    } catch (e) {
      notify.error(e?.response?.data?.message || 'Failed to finalize bill');
    } finally {
      setFinalizing(false);
    }
  };

  const SelectorBar = () => (
    <div className="d-flex flex-wrap align-items-center gap-2">
      <select
        className="form-select form-select-sm shadow-sm border-0"
        style={{ width: 'auto', minWidth: 180 }}
        value={resellerId}
        onChange={(e) => { setResellerId(e.target.value); setBillId(''); setFromDay(''); setToDay(''); setData(null); }}
      >
        <option value="">{'- Select Reseller -'}</option>
        {resellers.map((r) => (
          <option key={r.id} value={r.id}>{r.name}</option>
        ))}
      </select>

      <input
        type="month"
        className="form-control form-control-sm shadow-sm border-0"
        style={{ width: 'auto' }}
        value={month}
        onChange={(e) => { setMonth(e.target.value); setBillId(''); setFromDay(''); setToDay(''); setData(null); }}
      />
    </div>
  );

  if (!data) {
    return (
      <div className="container-fluid py-3 reseller-page">
        <div className="card p-4">
          <h5 className="fw-bold mb-3">
            <i className="fas fa-file-invoice me-2 text-primary" />{'Invoice'}
          </h5>
          {loading && <div className="small text-muted mb-2"><span className="spinner-border spinner-border-sm me-1" />{'Loading...'}</div>}
          <SelectorBar />
        </div>
      </div>
    );
  }

  const { reseller, bill, items = [], total_paid = 0, total_discount = 0, total_product_charges = 0, payments = [], discounts = [] } = data;

  const dynamicTotal = Array.isArray(items) ? items.reduce((sum, row) => sum + Number(row?.total || 0), 0) : 0;
  const totalAmount = parseFloat(bill?.final_amount ?? (dynamicTotal > 0 ? dynamicTotal : (reseller?.projected_bill ?? 0)));
  const otcItems = Array.isArray(items) ? items.filter((item) => item?.desc === 'OTC') : [];
  const displayItems = Array.isArray(items) ? items.filter((item) => item?.desc !== 'OTC') : [];
  const otcAmount = otcItems.reduce((sum, item) => sum + Number(item?.total || 0), 0);
  const runningBillAmount = Math.max(0, Number(totalAmount || 0) - otcAmount);
  const adj = parseFloat(bill?.adjustment ?? 0);
  const adjNote = bill?.adjustment_note ?? '';
  const prevDue = parseFloat(bill?.previous_due ?? reseller?.due_amount ?? 0);
  const netPayable = prevDue + totalAmount + adj + total_product_charges - total_paid - total_discount;
  const netPayableRounded = Number(netPayable.toFixed(2));
  const hasLegacyAdjustment = Math.abs(adj) > 0.0001;

  if (data?.isChannel) {
    const reseller = data.reseller;
    const summary = data.cpCommission;
    const net          = Number(summary.net_commission     || 0);
    const closing      = Number(summary.closing_balance    || 0);
    const profitPct    = Number(summary.profit_share_percentage ?? reseller.profit_share_percentage ?? 0);
    const status       = summary.commission_status || 'draft';

    const formatMonthLabel = (ym) => {
      if (!ym || !/^\d{4}-\d{2}$/.test(String(ym))) return '';
      const [y, m] = String(ym).split('-');
      const d = new Date(Number(y), Number(m) - 1, 1);
      return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    };

    const getDhakaDateStr = () => {
      return new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'long', year: 'numeric' });
    };

    return (
      <div className="container-fluid py-3 reseller-page">
        <div className="d-flex justify-content-between align-items-center mb-3 no-print" style={{ maxWidth: 850, margin: '0 auto 16px' }}>
          <SelectorBar />

          <div className="d-flex gap-2 align-items-center">
            {status === 'finalized' ? (
              <span className="badge bg-success rounded-pill px-3 py-2">
                <i className="fas fa-check-circle me-1" />Finalized
              </span>
            ) : (
              <span className="badge bg-warning text-dark rounded-pill px-3 py-2">
                <i className="fas fa-clock me-1" />Draft View
              </span>
            )}

            <button className="btn btn-dark btn-sm rounded-pill shadow-sm" onClick={() => window.print()}>
              <i className="fas fa-print me-1" />Print
            </button>
            <button className="btn btn-outline-dark btn-sm rounded-pill shadow-sm" onClick={downloadPNG} disabled={downloading}>
              {downloading ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="fas fa-download me-1" />}
              PNG
            </button>
            <button className="btn btn-primary btn-sm rounded-pill shadow-sm" onClick={handleSendEmail} disabled={sendingEmail}>
              {sendingEmail ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="fas fa-envelope me-1" />}
              Email
            </button>
            <button className="btn btn-success btn-sm rounded-pill shadow-sm" onClick={handleShareWhatsApp}>
              <i className="fab fa-whatsapp me-1" />
              WhatsApp
            </button>
          </div>
        </div>

        <div className={`inv-container ${closing <= 0 ? 'status-paid' : 'status-due'} p-0`} id="invoiceContent" ref={invoiceRef} style={{ maxWidth: 850, margin: '0 auto', border: '1px solid #cbd5e1', fontFamily: '"Hind Siliguri","Noto Sans Bengali","Nirmala UI",Arial,Helvetica,sans-serif' }}>
          
          <div className={`inv-watermark ${closing <= 0 ? 'paid' : ''}`}>
            {closing <= 0 ? 'PAID' : 'DUE'}
          </div>

          <div className="inv-header d-flex justify-content-between align-items-center py-4 px-5">
            <div className="inv-brand">
              <BrandLogo className="inv-logo" alt="Speed Net Khulna" />
            </div>
            <div className="text-end">
              <div className="inv-label">Commission Month</div>
              <div className="inv-number text-primary">{formatMonthLabel(summary.month)}</div>
            </div>
          </div>

          <div className="inv-body p-5">
            <div className="row mb-4">
              <div className="col-6">
                <div className="inv-info-label">From</div>
                <div className="inv-info-text">
                  <strong className="text-dark">Speed Net Khulna</strong><br />
                  Khulna, Bangladesh<br />
                  Phone: +880 1910365577<br />
                  Email: billing@speednetkhulna.com
                </div>
              </div>
              <div className="col-6 text-end">
                <div className="inv-info-label">Partner</div>
                <div className="inv-info-text">
                  <strong>{reseller.name || reseller.reseller_name}</strong><br />
                  {reseller.company_name && <>{reseller.company_name}<br /></>}
                  {reseller.pop_location && <>{reseller.pop_location}<br /></>}
                  {reseller.phone && <>Phone: {reseller.phone}</>}
                </div>
              </div>
            </div>

            <div className="inv-meta row mb-4 mx-0 bg-light rounded py-3">
              <div className="col-4 border-end"><small>Invoice Date</small><div className="inv-meta-val">{getDhakaDateStr()}</div></div>
              <div className="col-4 border-end text-center"><small>Profit Share</small><div className="inv-meta-val text-primary-custom">{profitPct}%</div></div>
              <div className="col-4 text-end"><small>Net Commission</small><div className="inv-meta-val text-success">{fmtTk(net)}</div></div>
            </div>

            {/* ── Single Unified Commission Table ── */}
            <CPCommissionTable summary={summary} reseller={reseller} fmtMoney={fmtTk} />

            {/* Detailed Customer Summary Table */}
            {Array.isArray(data.cpUserPayments) && data.cpUserPayments.length > 0 && (
              <div className="mt-5">
                <h5 className="mb-3 text-dark fw-bold border-bottom pb-2 d-flex align-items-center" style={{ borderBottomColor: '#cbd5e1' }}>
                  <i className="fas fa-list-alt me-2 text-primary" />
                  Detailed Customer Summary
                </h5>
                <div className="table-responsive">
                  <table className="table table-bordered table-striped align-middle text-center" style={{ fontSize: '0.85rem' }}>
                    <thead className="table-light text-dark fw-semibold">
                      <tr>
                        <th className="py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>#</th>
                        <th className="text-start py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>Customer</th>
                        <th className="py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>ID</th>
                        <th className="py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>Package</th>
                        <th className="text-end py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>Monthly Bill</th>
                        <th className="text-end py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>Collected</th>
                        <th className="text-end py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>Deferred</th>
                        <th className="py-2" style={{ backgroundColor: '#f8fafc', color: '#1e293b' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.cpUserPayments.map((user, idx) => {
                        const amountDue = Number(user.amount_due || 0);
                        const amountPaid = Number(user.amount_paid || 0);
                        const remaining = Math.max(0, amountDue - amountPaid);
                        
                        let badgeClass = "bg-danger bg-opacity-10 text-danger border border-danger border-opacity-25";
                        let statusText = "Deferred";
                        if (amountPaid >= amountDue && amountDue > 0) {
                          badgeClass = "bg-success bg-opacity-10 text-success border border-success border-opacity-25";
                          statusText = "Paid";
                        } else if (amountPaid > 0) {
                          badgeClass = "bg-warning bg-opacity-10 text-warning border border-warning border-opacity-25";
                          statusText = "Partial";
                        }
                        
                        return (
                          <tr key={user.id || idx}>
                            <td className="py-2">{idx + 1}</td>
                            <td className="text-start fw-semibold text-dark py-2">{user.user_name}</td>
                            <td className="py-2 text-muted">{user.user_id_code || '-'}</td>
                            <td className="py-2">{user.package_name || '-'}</td>
                            <td className="text-end fw-semibold py-2">{fmtTk(amountDue)}</td>
                            <td className="text-end text-success fw-semibold py-2">{fmtTk(amountPaid)}</td>
                            <td className="text-end text-danger fw-semibold py-2">{fmtTk(remaining)}</td>
                            <td className="py-2">
                              <span className={`badge rounded-pill ${badgeClass} px-2 py-1`} style={{ fontSize: '0.75rem' }}>
                                {statusText}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
<div className="inv-footer text-center py-4 px-5 bg-light">
            <p className="m-0 fw-semibold">For any commission or settlement related inquiries, contact Speed Net Billing Department.</p>
            <p className="m-0 mt-1 small text-muted">Speed Net Khulna - Prosperity through Partnership!</p>
          </div>

        </div>

        <div className="text-center mt-4 mb-5 no-print">
          <button className="btn btn-light border px-4 rounded-pill" onClick={() => setData(null)}>
            <i className="fas fa-arrow-left me-1" />{'Go Back'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="container-fluid py-3 reseller-page">
      {/* Top toolbar: selector + action buttons */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 no-print" style={{ maxWidth: 850, margin: '0 auto 16px' }}>
        <SelectorBar />
        <div className="d-flex gap-2 align-items-center">
          {bill ? (
            <a href={`/view-static-invoice?id=${bill.id}`} target="_blank" rel="noreferrer" className="btn btn-success btn-sm rounded-pill shadow-sm">
              <i className="fas fa-check-circle me-1" />{'View Final Bill'}
            </a>
          ) : (
            <span className="badge bg-warning text-dark rounded-pill px-3 py-2"><i className="fas fa-clock me-1" />{'Projected'}</span>
          )}
          <button className="btn btn-dark btn-sm rounded-pill shadow-sm" onClick={() => window.print()}>
            <i className="fas fa-print me-1" />{'Print'}
          </button>
          <button className="btn btn-outline-dark btn-sm rounded-pill shadow-sm" onClick={downloadPNG} disabled={downloading}>
            {downloading ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="fas fa-download me-1" />}
            PNG
          </button>
          <button className="btn btn-primary btn-sm rounded-pill shadow-sm" onClick={handleSendEmail} disabled={sendingEmail}>
            {sendingEmail ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="fas fa-envelope me-1" />}
            Email
          </button>
          <button className="btn btn-success btn-sm rounded-pill shadow-sm" onClick={handleShareWhatsApp}>
            <i className="fab fa-whatsapp me-1" />
            WhatsApp
          </button>
        </div>
      </div>

      {/* Billing period row (only before finalization) */}
      {!bill && (() => {
        const daysInMonth = month ? new Date(parseInt(month.slice(0,4)), parseInt(month.slice(5,7)), 0).getDate() : 30;
        const dayCount = fromDay && toDay && parseInt(toDay) >= parseInt(fromDay) ? parseInt(toDay) - parseInt(fromDay) + 1 : 0;
        const handleDayClick = (day) => {
          const dayStr = String(day);
          if (!fromDay) { setFromDay(dayStr); }
          else if (!toDay) {
            if (day >= parseInt(fromDay)) setToDay(dayStr);
            else setFromDay(dayStr);
          } else {
            setFromDay(dayStr); setToDay('');
          }
        };
        return (
        <div className="billing-period-card no-print" style={{ maxWidth: 850, margin: '0 auto 16px' }}>
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <span className="fw-semibold" style={{ fontSize: '0.85rem', color: '#1e293b', whiteSpace: 'nowrap' }}>
              <i className="fas fa-calendar-alt me-1 text-primary" />Billing Period:
            </span>
            <label className="d-flex align-items-center gap-1">
              <span className="text-muted small">From</span>
              <input type="number" min="1" max={daysInMonth} className="form-control form-control-sm day-input"
                value={fromDay} placeholder="1"
                onChange={(e) => { setFromDay(e.target.value); }} />
            </label>
            <label className="d-flex align-items-center gap-1">
              <span className="text-muted small">To</span>
              <input type="number" min="1" max={daysInMonth} className="form-control form-control-sm day-input"
                value={toDay} placeholder={String(daysInMonth)}
                onChange={(e) => { setToDay(e.target.value); }} />
            </label>
            {dayCount > 0 && (
              <span className="badge bg-primary bg-opacity-10 text-primary rounded-pill px-2 py-1" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                {dayCount} days
              </span>
            )}
            {dayCount > 0 && data && (
              <span className="text-success fw-semibold small" style={{ whiteSpace: 'nowrap' }}>
                ≈ {fmtTk(dynamicTotal)}
              </span>
            )}
            <span className="text-muted" style={{ fontSize: '0.7rem' }}>(blank = full month)</span>
          </div>
          {/* Visual day strip */}
          <div className="day-strip d-flex flex-wrap gap-1 mb-2">
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => {
              const from = parseInt(fromDay);
              const to = parseInt(toDay);
              const inRange = from && to && day >= from && day <= to;
              const isEdge = day === from || day === to;
              const isFromOnly = String(day) === fromDay && !toDay;
              return (
                <button key={day} type="button"
                  className={`day-pill ${inRange ? 'in-range' : ''} ${isEdge && from !== to ? 'edge' : ''} ${isFromOnly ? 'selected' : ''}`}
                  onClick={() => handleDayClick(day)}>
                  {day}
                </button>
              );
            })}
          </div>
          <div className="d-flex justify-content-between align-items-center">
            <small className="text-muted">Click a day to set From, click another to set To</small>
            <button className="btn btn-danger btn-sm rounded-pill shadow-sm px-4" onClick={handleFinalize} disabled={finalizing}>
              {finalizing ? <span className="spinner-border spinner-border-sm me-1" /> : <i className="fas fa-check-circle me-1" />}
              {finalizing ? 'Finalizing...' : 'Finalize Bill'}
            </button>
          </div>
        </div>
        );
      })()}

      {loading && data && (
        <div className="text-center py-1 no-print" style={{ maxWidth: 850, margin: '0 auto' }}>
          <span className="spinner-border spinner-border-sm text-primary me-2" role="status" />
          <span className="small text-muted">Recalculating...</span>
        </div>
      )}
      <div className={`inv-container ${netPayableRounded <= 0 ? 'status-paid' : 'status-due'}`} id="invoiceContent" ref={invoiceRef} style={{ maxWidth: 850, margin: '0 auto', fontFamily: '"Hind Siliguri","Noto Sans Bengali","Nirmala UI",Arial,Helvetica,sans-serif' }}>
        <div className={`inv-watermark${netPayableRounded <= 0 ? ' paid' : ''}`}>{netPayableRounded <= 0 ? 'PAID' : 'DUE'}</div>

        <div className="inv-header d-flex justify-content-between align-items-center">
          <div className="inv-brand">
            <BrandLogo className="inv-logo" alt="Speed Net Khulna" />
          </div>
          <div className="text-end">
            <div className="inv-label">{fromDay && toDay ? 'Billing Period' : 'Billing Month'}</div>
            <div className="inv-number">{fromDay && toDay ? `${fromDay} - ${toDay} ${toMonthName(month)}` : toMonthName(month)}</div>
          </div>
        </div>

        <div className="inv-body">
          <div className="row mb-4">
            <div className="col-6">
              <div className="inv-info-label">{'From'}</div>
              <div className="inv-info-text">
                <strong className="text-dark">Speed Net Khulna</strong><br />
                Khulna, Bangladesh<br />
                Phone: +880 1910365577<br />
                Email: billing@speednetkhulna.com
              </div>
            </div>
            <div className="col-6 text-end">
              <div className="inv-info-label">{'To'}</div>
              <div className="inv-info-text">
                <strong>{reseller.name || reseller.reseller_name}</strong><br />
                {reseller.company_name && <>{reseller.company_name}<br /></>}
                {reseller.pop_location && <>{reseller.pop_location}<br /></>}
                {reseller.phone && <>{'Contact'}: {reseller.phone}</>}
              </div>
            </div>
          </div>

          <div className="inv-meta row mb-4">
            <div className="col-4 border-end"><small>{'Invoice Date'}</small><div className="inv-meta-val">{todayStr()}</div></div>
            <div className="col-4 border-end text-center"><small>{fromDay && toDay ? 'Billing Period' : 'Billing Month'}</small><div className="inv-meta-val text-primary-custom">{fromDay && toDay ? `${fromDay} - ${toDay} ${toMonthName(month)}` : toMonthName(month)}</div></div>
            <div className="col-4 text-end"><small>{'Total Bill'}</small><div className="inv-meta-val">{fmtTk(totalAmount)}</div></div>
          </div>

          <div className="table-responsive">
            {displayItems.length > 0 ? (
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>{'Description'}</th>
                    <th className="text-center">{'Status'}</th>
                    <th>{'Date Range'}</th>
                    <th className="text-center">{'Bandwidth (Mbps)'}</th>
                    <th className="text-center">{'Rate (Tk/Month)'}</th>
                    <th className="text-center">{'Days'}</th>
                    <th className="text-end">{'Total (Tk)'}</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const groups = {};
                    displayItems.forEach((item) => {
                      if (!groups[item.desc]) groups[item.desc] = [];
                      groups[item.desc].push(item);
                    });

                    const rows = [];
                    Object.entries(groups).forEach(([desc, segItems]) => {
                      const isMulti = segItems.length > 1;
                      const subtotal = segItems.reduce((s, i) => s + Number(i.total || 0), 0);

                      segItems.forEach((item, si) => {
                        const isFirst = si === 0;
                        rows.push(
                          <tr key={`${desc}-${si}`} className={isMulti ? 'inv-segment-row' : ''}>
                            {isFirst && (
                              <td
                                rowSpan={isMulti ? segItems.length + 1 : 1}
                                className="fw-bold align-middle"
                              >
                                {desc}
                              </td>
                            )}
                            <td className="text-center">
                              {item.change_type && (item.change_type.startsWith('প্যাকেজ') || item.change_type === 'increase' || item.change_type === 'decrease') ? (
                                <span className={`inv-badge ${item.change_type.includes('বৃদ্ধি') || item.change_type === 'increase' ? 'badge-increase' : 'badge-decrease'}`}>
                                  {changeTypeDisplay(item.change_type)}
                                </span>
                              ) : (
                                <StatusBadge type={item.change_type} />
                              )}
                            </td>
                            <td><small className="text-muted">{item.date_range}</small></td>
                            <td className="text-center">{item.bw}</td>
                            <td className="text-center">
                              {fmt(item.rate)}
                              {isMulti && si > 0 && (() => {
                                const prevRate = segItems[si - 1].rate;
                                if (Number(item.rate) !== Number(prevRate)) {
                                  return (
                                    <span className={`ms-1 small ${Number(item.rate) > Number(prevRate) ? 'text-danger' : 'text-success'}`}>
                                      {Number(item.rate) > Number(prevRate) ? '▲' : '▼'}
                                    </span>
                                  );
                                }
                                return null;
                              })()}
                            </td>
                            <td className="text-center">{item.days}</td>
                            <td className="text-end fw-bold">{fmt(item.total)}</td>
                          </tr>
                        );
                      });

                      if (isMulti) {
                        rows.push(
                          <tr key={`${desc}-subtotal`} className="inv-subtotal-row">
                            <td colSpan={5} className="text-end text-muted" style={{ fontSize: 11, paddingTop: 6, paddingBottom: 6 }}>
                              <i className="fas fa-equals me-1" />{desc} Total ({segItems.length} Segments)
                            </td>
                            <td className="text-end fw-bold" style={{ paddingTop: 6, paddingBottom: 6 }}>
                              {fmt(subtotal)}
                            </td>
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
                <thead><tr><th>{'Description'}</th><th className="text-end">{'Amount (Tk)'}</th></tr></thead>
                <tbody><tr><td className="fw-bold">{bill ? 'Monthly Bill' : 'Projected Bill'} - {toMonthName(month)}</td><td className="text-end fw-bold">{fmt(totalAmount)}</td></tr></tbody>
              </table>
            )}
          </div>

          <div className="row mt-4">
            <div className="col-md-6">
              {rateChangeLogs.length > 0 && (() => {
                const monthStart = month.slice(0, 7) + '-01';
                const monthEnd = month.slice(0, 7) + '-31';
                const logsThisMonth = rateChangeLogs.filter((l) => {
                  const d = String(l.effective_date).slice(0, 10);
                  return d >= monthStart && d <= monthEnd;
                });
                if (logsThisMonth.length === 0) return null;
                return (
                  <div className="no-print mb-3">
                    <div className="alert alert-warning border-0 py-2 small">
                      <strong><i className="fas fa-tags me-1" />Rate changes this month</strong>
                      {logsThisMonth.map((log) => (
                        <div key={log.id} className="mt-1 border-top pt-1">
                          <span className="badge bg-warning text-dark me-1">
                            {new Date(log.effective_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} from
                          </span>
                          {['iig', 'bdix', 'ggc', 'fna', 'cdn', 'bcdn', 'nttn'].map((k) => {
                            const cur = Number(log[`rate_${k}`] || 0);
                            const prev = Number(log[`prev_rate_${k}`] || 0);
                            if (cur === prev || (cur === 0 && prev === 0)) return null;
                            return (
                              <span key={k} className="me-2">
                                <strong>{k.toUpperCase()}:</strong> {prev.toLocaleString()} → {cur.toLocaleString()} Tk
                                <span className={cur > prev ? 'text-danger ms-1' : 'text-success ms-1'}>
                                  ({cur > prev ? '▲' : '▼'})
                                </span>
                              </span>
                            );
                          })}
                          {log.note && <div className="text-muted fst-italic mt-1">Note: {log.note}</div>}
                        </div>
                      ))}
                      <div className="mt-1 text-muted" style={{ fontSize: 10 }}>
                        * Pro-rata calculation: new rate applied from the date of change
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="col-md-6">
              <table className="table table-borderless inv-summary mb-0">
                <tbody>
                  <tr><td className="text-end text-muted">{'Previous Due'}</td><td className="text-end text-muted fw-semibold">{fmtTk(prevDue)}</td></tr>
                  <tr><td className="text-end">{'Current Bill'}</td><td className="text-end fw-bold">{fmtTk(runningBillAmount)}</td></tr>
                  {otcAmount > 0 && <tr><td className="text-end text-warning-emphasis">OTC Charge</td><td className="text-end fw-bold text-warning-emphasis">{fmtTk(otcAmount)}</td></tr>}
                  <tr><td className="text-end fw-bold" style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>{'Sub Total (Before Adj.)'}</td><td className="text-end fw-bold" style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>{fmtTk(prevDue + totalAmount)}</td></tr>
                  {hasLegacyAdjustment && (
                    <tr>
                      <td className="text-end text-muted">
                        {'Adjustment'}
                        {adjNote && <><br /><small className="fst-italic">({adjNote})</small></>}
                      </td>
                      <td className="text-end text-muted">{fmtTk(adj)}</td>
                    </tr>
                  )}
                  {payments.length > 0 ? (
                    <>
                      {payments.map((p, i) => {
                        const cleanNote = (p.note || 'Payment').replace(/:?\s*[\d,]+(?:\.\d+)?\s*(?:Tk\.?)?\s*$/i, '').trim();
                        return (
                        <tr key={p.id || `p-${i}`}>
                          <td className="text-end text-success" style={{ fontSize: '0.85rem' }}>
                            <span className="text-muted">{formatDate(p.effective_date || p.created_at)}</span>
                            <span> {cleanNote}</span>
                          </td>
                          <td className="text-end fw-bold text-success" style={{ fontSize: '0.85rem' }}>(-) {fmtTk(p.amount)}</td>
                        </tr>
                        );
                      })}
                      {payments.length > 1 && (
                        <tr style={{ borderTop: '1px dashed #ccc' }}>
                          <td className="text-end text-success fw-bold" style={{ fontSize: '0.85rem' }}>Total Paid</td>
                          <td className="text-end fw-bold text-success" style={{ fontSize: '0.85rem' }}>(-) {fmtTk(total_paid)}</td>
                        </tr>
                      )}
                    </>
                  ) : (
                    <tr><td className="text-end text-success">{'Paid (This Month)'}</td><td className="text-end fw-bold text-success">(-) {fmtTk(total_paid)}</td></tr>
                  )}
                  {discounts.length > 0 ? discounts.map((disc, i) => {
                    const cleanNote = (disc.note || 'Discount').replace(/:?\s*[\d,]+(?:\.\d+)?\s*(?:Tk\.?)?\s*$/i, '').trim();
                    return (
                    <tr key={disc.id || `d-${i}`}>
                      <td className="text-end text-info" style={{ fontSize: '0.85rem' }}>
                        <span className="text-muted">{formatDate(disc.effective_date || disc.created_at)}</span>
                        <span> {cleanNote}</span>
                      </td>
                      <td className="text-end fw-bold text-info" style={{ fontSize: '0.85rem' }}>(-) {fmtTk(disc.amount)}</td>
                    </tr>
                    );
                  }) : total_discount > 0 ? (
                    <tr><td className="text-end text-info">Discount</td><td className="text-end fw-bold text-info">(-) {fmtTk(total_discount)}</td></tr>
                  ) : null}
                  <tr className="inv-total-row"><td className="text-end">{netPayableRounded < 0 ? 'Net Payable (Advance Balance)' : 'Net Payable (Due)'}</td><td className="text-end">{fmtTk(Math.abs(netPayableRounded))}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="inv-footer text-center">
          <p className="m-0"><strong>{'Terms:'}</strong> {'Pay your bill on time to avoid service interruption.'}</p>
          <p className="m-0 mt-1">{'Thank you for being with Speed Net Khulna.'}</p>
        </div>
      </div>

      <div className="text-center mt-4 mb-5 no-print">
        <button className="btn btn-light border px-4 rounded-pill" onClick={() => setData(null)}>
          <i className="fas fa-arrow-left me-1" />{'Go Back'}
        </button>
      </div>
    </div>
  );
};

export default Invoice;
