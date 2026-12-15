import React, { useMemo, useState, useEffect } from 'react';
import { Bar, Doughnut } from 'react-chartjs-2';
import { bw, formatDateTime, fmtDate } from '../../../utils/formatters';

const useIsDarkTheme = () => {
  const readDark = () =>
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'dark';

  const [isDark, setIsDark] = useState(readDark);

  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined;
    const obs = new MutationObserver(() => setIsDark(readDark()));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  return isDark;
};

const REQ_STATUS_META = {
  pending: { label: 'পেন্ডিং', tone: 'warn' },
  approved: { label: 'অনুমোদিত', tone: 'success' },
  applied: { label: 'প্রয়োগকৃত', tone: 'success' },
  rejected: { label: 'বাতিল', tone: 'danger' },
};

const BandwidthTab = ({
  reseller,
  can,
  rateChangeLogs = [],
  recentRequests = [],
  onRateChangeClick,
}) => {
  const isDark = useIsDarkTheme();

  const activePackages = useMemo(() => {
    const arr = [
      { label: 'IIG', bw: reseller.iig_bw, rate: reseller.rate_iig, icon: 'fa-globe-americas' },
      { label: 'BDIX', bw: reseller.bdix_bw, rate: reseller.rate_bdix, icon: 'fa-exchange-alt' },
      { label: 'GGC', bw: reseller.ggc_bw, rate: reseller.rate_ggc, icon: 'fa-server' },
      { label: 'FNA', bw: reseller.fna_bw, rate: reseller.rate_fna, icon: 'fa-network-wired' },
      { label: 'CDN', bw: reseller.cdn_bw, rate: reseller.rate_cdn, icon: 'fa-cloud' },
      { label: 'BCDN', bw: reseller.bcdn_bw, rate: reseller.rate_bcdn, icon: 'fa-hdd' },
      { label: 'NCDN', bw: reseller.ncdn_bw, rate: reseller.rate_ncdn, icon: 'fa-cloud' },
      { label: 'PNI', bw: reseller.pni_bw, rate: reseller.rate_pni, icon: 'fa-project-diagram' },
      {
        label: 'NTTN',
        bw: reseller.nttn_capacity,
        rate: reseller.rate_nttn,
        icon: 'fa-broadcast-tower',
        extra: reseller.nttn_type,
      },
    ];
    return arr.filter((x) => Number(x.bw || 0) > 0);
  }, [reseller]);

  const bwBarData = useMemo(
    () => ({
      labels: ['IIG', 'BDIX', 'GGC', 'FNA', 'CDN', 'BCDN', 'NCDN', 'PNI', 'NTTN'],
      datasets: [
        {
          label: 'বরাদ্দ (Mbps)',
          data: [
            Number(reseller.iig_bw || 0),
            Number(reseller.bdix_bw || 0),
            Number(reseller.ggc_bw || 0),
            Number(reseller.fna_bw || 0),
            Number(reseller.cdn_bw || 0),
            Number(reseller.bcdn_bw || 0),
            Number(reseller.ncdn_bw || 0),
            Number(reseller.pni_bw || 0),
            Number(reseller.nttn_capacity || 0),
          ],
          backgroundColor: [
            '#2563eb',
            '#059669',
            '#d97706',
            '#0891b2',
            '#dc2626',
            '#64748b',
            '#7c3aed',
            '#0d9488',
            isDark ? '#94a3b8' : '#334155',
          ],
          borderRadius: 5,
          barPercentage: 0.6,
        },
      ],
    }),
    [reseller, isDark],
  );

  const bwPieData = useMemo(() => {
    const iig = Number(reseller.iig_bw || 0);
    const bdix = Number(reseller.bdix_bw || 0);
    const ggc = Number(reseller.ggc_bw || 0);
    const fna = Number(reseller.fna_bw || 0);
    const cdn = Number(reseller.cdn_bw || 0);
    const bcdn = Number(reseller.bcdn_bw || 0);
    const ncdn = Number(reseller.ncdn_bw || 0);
    const pni = Number(reseller.pni_bw || 0);
    const nttn = Number(reseller.nttn_capacity || 0);
    const used = iig + bdix + ggc + fna + cdn + bcdn + ncdn + pni;
    const free = Math.max(0, nttn - used);

    return {
      labels: ['IIG', 'BDIX', 'GGC', 'FNA', 'CDN', 'BCDN', 'NCDN', 'PNI', 'খালি'],
      datasets: [
        {
          data: [iig, bdix, ggc, fna, cdn, bcdn, ncdn, pni, free],
          backgroundColor: [
            '#2563eb',
            '#059669',
            '#d97706',
            '#0891b2',
            '#dc2626',
            '#64748b',
            '#7c3aed',
            '#0d9488',
            isDark ? '#1f2937' : '#e2e8f0',
          ],
          borderWidth: 0,
        },
      ],
    };
  }, [reseller, isDark]);

  const tickColor = isDark ? '#9ca3af' : '#64748b';
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';

  return (
    <div className="rp-tab-body">
      {/* Charts Overview */}
      <div className="rp-info-panel mb-3">
        <div className="rp-panel-label">ব্যান্ডউইথ বরাদ্দের চিত্র</div>
        <div className="rp-charts-grid">
          <div className="rp-chart-box">
            <Bar
              data={bwBarData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: {
                    beginAtZero: true,
                    ticks: { color: tickColor },
                    grid: { color: gridColor },
                  },
                  x: {
                    ticks: { color: tickColor },
                    grid: { display: false },
                  },
                },
              }}
            />
          </div>
          <div className="rp-chart-box">
            <Doughnut
              data={bwPieData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'right',
                    labels: {
                      color: tickColor,
                      boxWidth: 10,
                      font: { size: 11 },
                    },
                  },
                  title: {
                    display: true,
                    text: `NTTN ব্যবহার (${Number(reseller.nttn_capacity || 0)} Mbps)`,
                    color: tickColor,
                    font: { size: 12 },
                  },
                },
              }}
            />
          </div>
        </div>
      </div>

      {/* Active Packages */}
      <div className="rp-section-head">
        <div>
          <h2 className="rp-section-title">সক্রিয় ব্যান্ডউইথ প্যাকেজ</h2>
          <p className="rp-section-sub">বর্তমান বরাদ্দ ও মাসিক নির্ধারিত রেট</p>
        </div>
        {can.can_edit_profile && can.can_view_financials && (
          <button
            type="button"
            className="rp-btn rp-btn-warn"
            onClick={onRateChangeClick}
          >
            <i className="fas fa-tags" aria-hidden="true" />
            <span>রেট পরিবর্তন করুন</span>
          </button>
        )}
      </div>

      <div className="rp-info-panel mb-3">
        {activePackages.length === 0 ? (
          <div className="rp-empty-inline">কোনো সক্রিয় প্যাকেজ পাওয়া যায়নি।</div>
        ) : (
          <div className="rp-table-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>ক্যাটাগরি</th>
                  <th className="rp-num-col">বরাদ্দ (Mbps)</th>
                  {can.can_view_financials && (
                    <>
                      <th className="rp-num-col">রেট (৳/Mbps)</th>
                      <th className="rp-num-col">মাসিক আনুমানিক</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {activePackages.map((item) => {
                  const monthly = Number(item.bw || 0) * Number(item.rate || 0);
                  return (
                    <tr key={item.label}>
                      <td>
                        <div className="rp-pkg-label">
                          <i className={`fas ${item.icon}`} aria-hidden="true" />
                          <span className="rp-bold-cell">{item.label}</span>
                          {item.extra ? (
                            <span className="rp-code-tag">{item.extra}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="rp-num-col rp-bold-cell">{bw(item.bw)}</td>
                      {can.can_view_financials && (
                        <>
                          <td className="rp-num-col rp-muted-cell">
                            ৳{Number(item.rate || 0).toLocaleString('en-BD')}
                          </td>
                          <td className="rp-num-col rp-bold-cell">
                            ৳{monthly.toLocaleString('en-BD', { maximumFractionDigits: 2 })}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Bandwidth Requests */}
      {recentRequests.length > 0 && (
        <div className="rp-info-panel mb-3">
          <div className="rp-panel-label">সাম্প্রতিক ব্যান্ডউইথ রিকোয়েস্ট ({recentRequests.length})</div>
          <div className="rp-table-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>তারিখ</th>
                  <th>ক্যাটাগরি</th>
                  <th>ধরন</th>
                  <th className="rp-num-col">পরিমাণ</th>
                  <th>কার্যকর তারিখ</th>
                  <th>স্ট্যাটাস</th>
                </tr>
              </thead>
              <tbody>
                {recentRequests.map((req) => {
                  const statusKey = String(req.admin_status || 'pending').toLowerCase();
                  const st = REQ_STATUS_META[statusKey] || {
                    label: statusKey,
                    tone: 'muted',
                  };
                  const isIncrease = String(req.change_type || '').toLowerCase() === 'increase';
                  return (
                    <tr key={req.id}>
                      <td className="rp-tabular rp-muted-cell">
                        {fmtDate(req.created_at)}
                      </td>
                      <td className="rp-bold-cell">
                        {String(req.bw_type || '—').toUpperCase()}
                      </td>
                      <td>
                        <span
                          className={
                            isIncrease ? 'rp-text-success' : 'rp-text-danger'
                          }
                        >
                          <i
                            className={`fas fa-arrow-${isIncrease ? 'up' : 'down'} me-1`}
                            aria-hidden="true"
                          />
                          {isIncrease ? 'বৃদ্ধি' : 'হ্রাস'}
                        </span>
                      </td>
                      <td className="rp-num-col rp-bold-cell">
                        {Number(req.requested_bw_mbps || 0)} Mbps
                      </td>
                      <td className="rp-tabular">
                        {req.requested_effective_date
                          ? fmtDate(req.requested_effective_date)
                          : '—'}
                      </td>
                      <td>
                        <span className={`rp-tag rp-tag--${st.tone}`}>
                          {st.label}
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

      {/* Rate Change History */}
      {can.can_view_financials && rateChangeLogs.length > 0 && (
        <div className="rp-info-panel">
          <div className="rp-panel-label">রেট পরিবর্তনের ইতিহাস</div>
          <div className="rp-table-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>কার্যকর তারিখ</th>
                  <th className="rp-num-col">IIG</th>
                  <th className="rp-num-col">BDIX</th>
                  <th className="rp-num-col">GGC</th>
                  <th className="rp-num-col">FNA</th>
                  <th className="rp-num-col">CDN</th>
                  <th className="rp-num-col">BCDN</th>
                  <th className="rp-num-col">NCDN</th>
                  <th className="rp-num-col">PNI</th>
                  <th className="rp-num-col">NTTN</th>
                  <th>পরিবর্তনকারী</th>
                  <th>নোট</th>
                </tr>
              </thead>
              <tbody>
                {rateChangeLogs.map((log) => {
                  const rateKeys = [
                    'iig',
                    'bdix',
                    'ggc',
                    'fna',
                    'cdn',
                    'bcdn',
                    'ncdn',
                    'pni',
                    'nttn',
                  ];
                  return (
                    <tr key={log.id}>
                      <td className="rp-tabular text-nowrap">
                        <div className="rp-bold-cell">
                          {new Date(log.effective_date).toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="rp-sub-cell">
                          {formatDateTime(log.created_at)}
                        </div>
                      </td>
                      {rateKeys.map((key) => {
                        const cur = Number(log[`rate_${key}`] || 0);
                        const prev = Number(log[`prev_rate_${key}`] || 0);
                        const changed = cur !== prev;
                        return (
                          <td
                            key={key}
                            className={`rp-num-col ${changed ? 'rp-bold-cell' : 'rp-muted-cell'}`}
                          >
                            {cur > 0 ? cur.toLocaleString('en-BD') : '—'}
                            {changed && prev > 0 && (
                              <div
                                className={`rp-delta ${cur > prev ? 'rp-text-danger' : 'rp-text-success'}`}
                              >
                                {cur > prev ? '▲' : '▼'} {prev.toLocaleString('en-BD')}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td className="text-nowrap">
                        <span className="rp-code-tag">
                          {log.changed_by || 'System'}
                        </span>
                      </td>
                      <td className="rp-muted-cell rp-note-cell" title={log.note || ''}>
                        {log.note || '—'}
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
  );
};

export default BandwidthTab;
