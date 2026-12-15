import React, { useState, useEffect } from 'react';
import { getPartnerLifetimeReport } from '../../../services/resellerService';

const money = (v) =>
  Number(v || 0).toLocaleString('en-BD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

const LifetimeReportTab = ({ resellerId }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeSection, setActiveSection] = useState('overview');

  useEffect(() => {
    if (!resellerId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getPartnerLifetimeReport(resellerId)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.response?.data?.message || 'রিপোর্ট লোড করা যায়নি');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [resellerId]);

  if (loading) {
    return (
      <div className="rp-loading-page">
        <div className="spinner-border text-primary" role="status" aria-hidden="true" />
        <span>লাইফটাইম রিপোর্ট লোড হচ্ছে...</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="rp-tab-body">
        <div className="rp-warning-banner rp-warning-banner--danger" role="alert">
          <i className="fas fa-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </div>
      </div>
    );
  }
  if (!data) return null;

  const {
    profile = {},
    current_bandwidth = {},
    bw_summary = [],
    bw_change_log = [],
    billing_summary = {},
    billing_history = [],
    rates = {},
  } = data;

  const totalCurrentBw = Object.values(current_bandwidth).reduce(
    (s, v) => s + Number(v || 0),
    0,
  );

  return (
    <div className="rp-tab-body">
      <div className="rp-section-head">
        <div>
          <h2 className="rp-section-title">
            লাইফটাইম রিপোর্ট — {profile.name || profile.company}
          </h2>
          <p className="rp-section-sub">
            {String(profile.partner_type || '').replace(/_/g, ' ')} · শুরু:{' '}
            {profile.joining_date
              ? new Date(profile.joining_date).toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })
              : 'N/A'}
          </p>
        </div>

        <div className="rp-seg-nav" role="tablist">
          {[
            { key: 'overview', label: 'সারসংক্ষেপ', icon: 'fa-chart-pie' },
            { key: 'bandwidth', label: 'ব্যান্ডউইথ পরিবর্তন', icon: 'fa-network-wired' },
            { key: 'billing', label: 'বিলিং ইতিহাস', icon: 'fa-file-invoice-dollar' },
          ].map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={activeSection === s.key}
              onClick={() => setActiveSection(s.key)}
              className={`rp-seg-btn ${activeSection === s.key ? 'is-active' : ''}`}
            >
              <i className={`fas ${s.icon}`} aria-hidden="true" />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {activeSection === 'overview' && (
        <>
          <div className="rp-stats-grid rp-stats-grid--3 mb-3">
            <div className="rp-stat-card">
              <span className="rp-stat-label">বর্তমান ব্যান্ডউইথ</span>
              <div className="rp-stat-value rp-stat-value--brand">
                {totalCurrentBw} Mbps
              </div>
            </div>
            <div className="rp-stat-card">
              <span className="rp-stat-label">মোট বৃদ্ধি / হ্রাস</span>
              <div className="rp-stat-value">
                <span className="rp-text-success">
                  +{bw_summary.reduce((s, b) => s + Number(b.increase || 0), 0)}
                </span>
                {' / '}
                <span className="rp-text-danger">
                  -{bw_summary.reduce((s, b) => s + Number(b.decrease || 0), 0)}
                </span>
              </div>
              <div className="rp-stat-sub">Mbps</div>
            </div>
            <div className="rp-stat-card">
              <span className="rp-stat-label">মোট বিল ({billing_summary.months_count || 0} মাস)</span>
              <div className="rp-stat-value">৳{money(billing_summary.total_billed)}</div>
              <div className="rp-stat-sub">
                অ্যাডজাস্টমেন্ট: ৳{money(billing_summary.total_adjustment)}
              </div>
            </div>
            <div className="rp-stat-card">
              <span className="rp-stat-label">মোট পরিশোধ</span>
              <div className="rp-stat-value rp-stat-value--success">
                ৳{money(billing_summary.total_paid)}
              </div>
              <div className="rp-stat-sub">
                মোট ডিসকাউন্ট: ৳{money(billing_summary.total_discount)}
              </div>
            </div>
            <div className="rp-stat-card">
              <span className="rp-stat-label">মোট বকেয়া</span>
              <div
                className={`rp-stat-value ${
                  Number(billing_summary.total_due || 0) > 0
                    ? 'rp-stat-value--danger'
                    : 'rp-stat-value--success'
                }`}
              >
                ৳{money(billing_summary.total_due)}
              </div>
            </div>
          </div>

          <div className="rp-info-panel">
            <div className="rp-panel-label">ক্যাটাগরি অনুযায়ী ব্যান্ডউইথ সারসংক্ষেপ</div>
            <div className="rp-table-scroll">
              <table className="rp-table">
                <thead>
                  <tr>
                    <th>ধরন</th>
                    <th className="rp-num-col">বর্তমান (Mbps)</th>
                    <th className="rp-num-col">মোট বৃদ্ধি</th>
                    <th className="rp-num-col">মোট হ্রাস</th>
                    <th className="rp-num-col">নিট পরিবর্তন</th>
                    <th className="rp-num-col">রেট (৳/Mbps)</th>
                    <th className="rp-num-col">মাসিক খরচ</th>
                  </tr>
                </thead>
                <tbody>
                  {bw_summary
                    .filter((b) => b.current > 0 || b.increase > 0 || b.decrease > 0)
                    .map((b) => (
                      <tr key={b.type}>
                        <td className="rp-bold-cell">{b.type}</td>
                        <td className="rp-num-col rp-bold-cell">{b.current}</td>
                        <td className="rp-num-col rp-text-success">+{b.increase}</td>
                        <td className="rp-num-col rp-text-danger">-{b.decrease}</td>
                        <td
                          className={`rp-num-col rp-bold-cell ${
                            b.net_change >= 0 ? 'rp-text-success' : 'rp-text-danger'
                          }`}
                        >
                          {b.net_change >= 0 ? '+' : ''}
                          {b.net_change}
                        </td>
                        <td className="rp-num-col rp-muted-cell">
                          {rates[b.type.toLowerCase()] || 0}
                        </td>
                        <td className="rp-num-col rp-bold-cell">
                          ৳{money(b.current * (rates[b.type.toLowerCase()] || 0))}
                        </td>
                      </tr>
                    ))}
                </tbody>
                <tfoot>
                  <tr className="rp-tfoot-row">
                    <td>মোট</td>
                    <td className="rp-num-col">{totalCurrentBw}</td>
                    <td className="rp-num-col rp-text-success">
                      +{bw_summary.reduce((s, b) => s + Number(b.increase || 0), 0)}
                    </td>
                    <td className="rp-num-col rp-text-danger">
                      -{bw_summary.reduce((s, b) => s + Number(b.decrease || 0), 0)}
                    </td>
                    <td className="rp-num-col">
                      {bw_summary.reduce((s, b) => s + Number(b.net_change || 0), 0)}
                    </td>
                    <td />
                    <td className="rp-num-col">
                      ৳
                      {money(
                        bw_summary.reduce(
                          (s, b) => s + b.current * (rates[b.type.toLowerCase()] || 0),
                          0,
                        ),
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}

      {activeSection === 'bandwidth' && (
        <div className="rp-info-panel">
          <div className="rp-panel-label">
            সকল ব্যান্ডউইথ পরিবর্তন ({bw_change_log.length})
          </div>
          <div className="rp-table-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>তারিখ</th>
                  <th>ধরন</th>
                  <th>পরিবর্তন</th>
                  <th className="rp-num-col">পরিমাণ (Mbps)</th>
                </tr>
              </thead>
              <tbody>
                {bw_change_log.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="rp-empty-inline">
                      কোনো ব্যান্ডউইথ পরিবর্তন রেকর্ড নেই।
                    </td>
                  </tr>
                ) : (
                  [...bw_change_log].reverse().map((r, i) => {
                    const isInc = r.change_type === 'increase';
                    return (
                      <tr key={r.id}>
                        <td className="rp-muted-cell rp-tabular">
                          {bw_change_log.length - i}
                        </td>
                        <td className="rp-tabular">
                          {r.impl_date
                            ? new Date(r.impl_date).toLocaleDateString('en-GB', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : '—'}
                        </td>
                        <td>
                          <span className="rp-code-tag">
                            {(r.bw_type || '').toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`rp-tag rp-tag--${isInc ? 'success' : 'danger'}`}
                          >
                            <i
                              className={`fas fa-arrow-${isInc ? 'up' : 'down'} me-1`}
                              aria-hidden="true"
                            />
                            {isInc ? 'বৃদ্ধি' : 'হ্রাস'}
                          </span>
                        </td>
                        <td
                          className={`rp-num-col rp-bold-cell ${
                            isInc ? 'rp-text-success' : 'rp-text-danger'
                          }`}
                        >
                          {isInc ? '+' : '-'}
                          {r.amount}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSection === 'billing' && (
        <div className="rp-info-panel">
          <div className="rp-panel-label">
            মাসিক বিলিং ইতিহাস ({billing_history.length} মাস)
          </div>
          <div className="rp-table-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>মাস</th>
                  <th className="rp-num-col">বিল (৳)</th>
                  <th className="rp-num-col">অ্যাডজাস্টমেন্ট (৳)</th>
                  <th className="rp-num-col">পরিশোধ (৳)</th>
                  <th className="rp-num-col">ডিসকাউন্ট (৳)</th>
                  <th className="rp-num-col">বকেয়া (৳)</th>
                </tr>
              </thead>
              <tbody>
                {billing_history.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="rp-empty-inline">
                      কোনো বিলিং ইতিহাস পাওয়া যায়নি।
                    </td>
                  </tr>
                ) : (
                  [...billing_history].reverse().map((row) => {
                    const [y, m] = String(row.month || '').split('-');
                    const monthLabel =
                      y && m
                        ? new Date(Number(y), Number(m) - 1, 1).toLocaleString('en', {
                            month: 'short',
                            year: 'numeric',
                          })
                        : row.month;
                    return (
                      <tr key={row.month}>
                        <td className="rp-bold-cell">{monthLabel}</td>
                        <td className="rp-num-col">৳{money(row.billed)}</td>
                        <td
                          className={`rp-num-col ${
                            row.adjustment !== 0 ? 'rp-text-danger' : 'rp-muted-cell'
                          }`}
                        >
                          {row.adjustment !== 0 ? `৳${money(row.adjustment)}` : '—'}
                        </td>
                        <td className="rp-num-col rp-text-success rp-bold-cell">
                          ৳{money(row.paid)}
                        </td>
                        <td className="rp-num-col rp-text-success">
                          {row.discount > 0 ? `৳${money(row.discount)}` : '—'}
                        </td>
                        <td
                          className={`rp-num-col rp-bold-cell ${
                            row.due > 0 ? 'rp-text-danger' : 'rp-text-success'
                          }`}
                        >
                          ৳{money(row.due)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="rp-tfoot-row">
                  <td>মোট</td>
                  <td className="rp-num-col">৳{money(billing_summary.total_billed)}</td>
                  <td className="rp-num-col rp-text-danger">
                    ৳{money(billing_summary.total_adjustment)}
                  </td>
                  <td className="rp-num-col rp-text-success">
                    ৳{money(billing_summary.total_paid)}
                  </td>
                  <td className="rp-num-col rp-text-success">
                    ৳{money(billing_summary.total_discount)}
                  </td>
                  <td
                    className={`rp-num-col ${
                      Number(billing_summary.total_due || 0) > 0
                        ? 'rp-text-danger'
                        : 'rp-text-success'
                    }`}
                  >
                    ৳{money(billing_summary.total_due)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default LifetimeReportTab;
