import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Tooltip, Legend, Filler } from 'chart.js';
import html2canvas from 'html2canvas';
import * as XLSX from 'xlsx';
import { getPartnerReport, getPartnerTrends, getPartnerDetailReport } from '../services/resellerService';
import '../styles/PartnerReport.css';

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Tooltip, Legend, Filler);

const PARTNER_TYPES = {
  all: { label: 'সব', icon: 'fa-globe' },
  distribution_partner: { label: 'Distribution', icon: 'fa-network-wired' },
  channel_partner: { label: 'Channel', icon: 'fa-handshake' },
  mac_partner: { label: 'MAC', icon: 'fa-desktop' },
};

const BW_COLORS = {
  iig: '#4318ff',
  bdix: '#05cd99',
  ggc: '#ffb547',
  fna: '#0dcaf0',
  cdn: '#e31a1a',
  bcdn: '#6c757d',
  nttn: '#212529',
};

const money = (v) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const PartnerReport = () => {
  const navigate = useNavigate();
  const snapshotRef = useRef(null);
  const [reportData, setReportData] = useState(null);
  const [trendData, setTrendData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [partnerType, setPartnerType] = useState('all');
  const [search, setSearch] = useState('');
  const [sortConfig, setSortConfig] = useState({ key: 'projected', dir: 'desc' });
  const [selectedPartnerId, setSelectedPartnerId] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const params = partnerType !== 'all' ? { partner_type: partnerType } : {};
        const [report, trends] = await Promise.all([
          getPartnerReport(params),
          getPartnerTrends({ months: 12, ...params }),
        ]);
        setReportData(report);
        setTrendData(trends);
      } catch (err) {
        const msg = err?.response?.data?.message || err?.message || 'ডাটা লোড করতে সমস্যা হয়েছে';
        console.error('Failed to load partner report:', err);
        setError(msg);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [partnerType]);

  const loadPartnerDetail = async (partnerId) => {
    setSelectedPartnerId(partnerId);
    setDetailLoading(true);
    setDetailError('');
    setDetailData(null);
    try {
      const data = await getPartnerDetailReport(partnerId, { months: 12 });
      setDetailData(data);
    } catch (err) {
      setDetailError(err?.response?.data?.message || 'Partner data load failed');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setSelectedPartnerId(null);
    setDetailData(null);
    setDetailError('');
  };

  const summary = reportData?.summary;
  const partners = reportData?.partners || [];
  const trends = trendData?.trends || [];
  const bwByType = trendData?.bandwidth_by_type || [];

  const filteredPartners = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = q ? partners.filter((p) => `${p.name} ${p.company}`.toLowerCase().includes(q)) : [...partners];
    const { key, dir } = sortConfig;
    list.sort((a, b) => {
      const av = a[key] ?? 0;
      const bv = b[key] ?? 0;
      if (typeof av === 'string') return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      return dir === 'asc' ? av - bv : bv - av;
    });
    return list;
  }, [partners, search, sortConfig]);

  const handleSort = (key) => {
    setSortConfig((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' }));
  };

  // Chart: Bandwidth Allocation
  const bwChartData = useMemo(() => {
    const labels = [];
    const datasets = [];
    const types = ['distribution_partner', 'channel_partner', 'mac_partner'];
    const typeLabels = { distribution_partner: 'Distribution', channel_partner: 'Channel', mac_partner: 'MAC' };
    const bwKeys = ['iig', 'bdix', 'ggc', 'fna', 'cdn', 'bcdn'];
    const bwLabels = ['IIG', 'BDIX', 'GGC', 'FNA', 'CDN', 'Other'];

    const filtered = bwByType.length > 0 ? bwByType : [{ partner_type: 'all', iig: summary?.bandwidth?.iig || 0, bdix: summary?.bandwidth?.bdix || 0, ggc: summary?.bandwidth?.ggc || 0, fna: summary?.bandwidth?.fna || 0, cdn: summary?.bandwidth?.cdn || 0, bcdn: summary?.bandwidth?.bcdn || 0 }];

    filtered.forEach((bt) => {
      labels.push(typeLabels[bt.partner_type] || bt.partner_type);
    });

    bwKeys.forEach((k, i) => {
      datasets.push({
        label: bwLabels[i],
        data: filtered.map((bt) => Number(bt[k] || 0)),
        backgroundColor: BW_COLORS[k],
        borderRadius: 4,
        barPercentage: 0.7,
      });
    });

    return { labels, datasets };
  }, [bwByType, summary]);

  // Chart: 12-Month Revenue Trend
  const revenueTrendData = useMemo(() => {
    const labels = trends.map((t) => {
      const [y, m] = t.month.split('-');
      return new Date(y, m - 1).toLocaleString('en', { month: 'short', year: '2-digit' });
    });
    return {
      labels,
      datasets: [
        {
          label: 'Projected',
          data: trends.map((t) => t.projected),
          borderColor: '#7c3aed',
          backgroundColor: 'rgba(124,58,237,0.08)',
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          borderWidth: 2,
        },
        {
          label: 'Paid',
          data: trends.map((t) => t.paid),
          borderColor: '#059669',
          backgroundColor: 'rgba(5,150,105,0.08)',
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          borderWidth: 2,
        },
        {
          label: 'Due',
          data: trends.map((t) => t.due),
          borderColor: '#dc2626',
          backgroundColor: 'rgba(220,38,38,0.06)',
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          borderWidth: 2,
        },
      ],
    };
  }, [trends]);

  // Chart: Partner Type Distribution
  const partnerTypeDoughnut = useMemo(() => {
    const counts = summary?.partner_type_counts || {};
    return {
      labels: ['Distribution', 'Channel', 'MAC'],
      datasets: [{
        data: [counts.distribution_partner || 0, counts.channel_partner || 0, counts.mac_partner || 0],
        backgroundColor: ['#2563eb', '#059669', '#7c3aed'],
        borderWidth: 0,
      }],
    };
  }, [summary]);

  // Chart: Top 10 by Revenue
  const top10Data = useMemo(() => {
    const top = partners.slice(0, 10);
    return {
      labels: top.map((p) => p.name || 'Unknown'),
      datasets: [{
        label: 'Monthly Bill (৳)',
        data: top.map((p) => p.projected),
        backgroundColor: '#7c3aed',
        borderRadius: 4,
        barPercentage: 0.6,
      }],
    };
  }, [partners]);

  const chartOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, grid: { borderDash: [2, 2] } }, x: { grid: { display: false } } } };
  const lineOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { y: { beginAtZero: true, grid: { borderDash: [2, 2] } }, x: { grid: { display: false } } } };
  const doughnutOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { boxWidth: 10, font: { size: 11 } } } } };
  const hbarOptions = { responsive: true, maintainAspectRatio: false, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, grid: { borderDash: [2, 2] } }, y: { grid: { display: false } } } };

  const exportToExcel = () => {
    const wsData = [
      ['Partner Name', 'Company', 'Type', 'Total BW (Mbps)', 'IIG', 'BDIX', 'GGC', 'FNA', 'CDN', 'Other', 'NTTN', 'Monthly Bill (৳)', 'Paid (৳)', 'Due (৳)'],
      ...filteredPartners.map((p) => [
        p.name, p.company,
        p.partner_type === 'channel_partner' ? 'Channel' : p.partner_type === 'mac_partner' ? 'MAC' : 'Distribution',
        p.total_bw, p.iig_bw, p.bdix_bw, p.ggc_bw, p.fna_bw, p.cdn_bw, p.bcdn_bw, p.nttn_capacity,
        p.projected, p.paid, p.due,
      ]),
      [],
      ['', '', '', '', '', '', '', '', '', '', 'TOTAL', summary?.total_projected, summary?.total_paid, summary?.total_due],
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Partner Report');
    XLSX.writeFile(wb, `Partner_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const downloadSnapshot = async () => {
    if (!snapshotRef.current) return;
    try {
      const canvas = await html2canvas(snapshotRef.current, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const link = document.createElement('a');
      link.download = `Partner_Report_${new Date().toISOString().slice(0, 10)}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('Snapshot failed:', err);
    }
  };

  if (loading) {
    return (
      <div className="partner-report-page">
        <div className="pr-loading"><div className="pr-spinner" /></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="partner-report-page">
        <div className="pr-header">
          <div className="pr-header-brand">
            <div className="pr-title-icon"><i className="fas fa-chart-pie" /></div>
            <div>
              <h2>Partner Analytics Dashboard</h2>
              <p>ব্যান্ডউইথ, বিলিং ও কালেকশন রিপোর্ট</p>
            </div>
          </div>
        </div>
        <div className="pr-empty" style={{ background: '#fff', borderRadius: 14, padding: '60px 20px', marginTop: 24 }}>
          <i className="fas fa-exclamation-triangle" style={{ color: '#f59e0b' }} />
          <h4 style={{ color: '#1e293b', marginTop: 12 }}>ডাটা লোড করতে সমস্যা</h4>
          <p style={{ color: '#64748b', marginTop: 8 }}>{error}</p>
          <button className="pr-btn pr-btn-primary" style={{ marginTop: 16 }} onClick={() => window.location.reload()}>
            <i className="fas fa-refresh me-1" /> পুনরায় চেষ্টা করুন
          </button>
        </div>
      </div>
    );
  }

  const dueLevel = (due) => {
    if (!due || due <= 0) return 'zero';
    if (due < 50000) return 'low';
    return 'high';
  };

  const collectionClass = (rate) => rate >= 80 ? 'good' : rate >= 50 ? 'warning' : 'danger';

  return (
    <div className="partner-report-page">
      <div ref={snapshotRef}>
        {/* Header */}
        <div className="pr-header">
          <div className="pr-header-brand">
            <div className="pr-title-icon"><i className="fas fa-chart-pie" /></div>
            <div>
              <h2>Partner Analytics Dashboard</h2>
              <p>ব্যান্ডউইথ, বিলিং ও কালেকশন রিপোর্ট — সকল partner-এর সার্বিক দৃশ্য</p>
            </div>
          </div>
          <div className="pr-header-actions">
            <button type="button" className="pr-btn pr-btn-outline" onClick={() => window.print()}>
              <i className="fas fa-print" /> Print
            </button>
            <button type="button" className="pr-btn pr-btn-outline" onClick={exportToExcel}>
              <i className="fas fa-file-excel" /> Excel
            </button>
            <button type="button" className="pr-btn pr-btn-primary" onClick={downloadSnapshot}>
              <i className="fas fa-download" /> Snapshot
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="pr-filter-bar">
          <input
            type="text"
            className="pr-search-input"
            placeholder="Partner খুঁজুন..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="pr-type-filters">
            {Object.entries(PARTNER_TYPES).map(([key, val]) => (
              <button key={key} type="button" className={`pr-type-btn ${partnerType === key ? 'active' : ''}`} onClick={() => setPartnerType(key)}>
                <i className={`fas ${val.icon} me-1`} />{val.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary Cards */}
        {summary && (
          <div className="pr-summary-grid">
            <div className="pr-stat-card violet">
              <div className="pr-stat-icon violet"><i className="fas fa-users" /></div>
              <div className="pr-stat-value">{summary.total_partners}</div>
              <div className="pr-stat-label">মোট Active Partners</div>
              <div className="pr-stat-sub">
                {summary.partner_type_counts.distribution_partner || 0} Dist / {summary.partner_type_counts.channel_partner || 0} Channel / {summary.partner_type_counts.mac_partner || 0} MAC
              </div>
            </div>
            <div className="pr-stat-card blue">
              <div className="pr-stat-icon blue"><i className="fas fa-network-wired" /></div>
              <div className="pr-stat-value">{money(summary.bandwidth?.total)} <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>Mbps</span></div>
              <div className="pr-stat-label">মোট Bandwidth Allocated</div>
              <div className="pr-stat-sub">NTTN: {money(summary.bandwidth?.nttn)} Mbps</div>
            </div>
            <div className="pr-stat-card green">
              <div className="pr-stat-icon green"><i className="fas fa-coins" /></div>
              <div className="pr-stat-value">৳{money(summary.total_projected)}</div>
              <div className="pr-stat-label">মাসিক Revenue (Projected)</div>
              <div className="pr-stat-sub">Product charges included</div>
            </div>
            <div className="pr-stat-card cyan">
              <div className="pr-stat-icon cyan"><i className="fas fa-hand-holding-dollar" /></div>
              <div className="pr-stat-value">৳{money(summary.total_paid)}</div>
              <div className="pr-stat-label">মোট Collection</div>
              <div className="pr-stat-sub">
                {summary.collection_rate}% collection rate
                <div className="pr-collection-bar">
                  <div className={`pr-collection-fill ${collectionClass(summary.collection_rate)}`} style={{ width: `${Math.min(summary.collection_rate, 100)}%` }} />
                </div>
              </div>
            </div>
            <div className="pr-stat-card red">
              <div className="pr-stat-icon red"><i className="fas fa-triangle-exclamation" /></div>
              <div className="pr-stat-value">৳{money(summary.total_due)}</div>
              <div className="pr-stat-label">মোট Outstanding Due</div>
              <div className="pr-stat-sub">Discount: ৳{money(summary.total_discount)}</div>
            </div>
          </div>
        )}

        {/* Bandwidth Cards */}
        {summary && (
          <div className="pr-bw-grid">
            <div className="pr-bw-card iig"><div className="bw-label">IIG</div><div className="bw-value">{money(summary.bandwidth?.iig)}</div><div className="bw-unit">Mbps</div></div>
            <div className="pr-bw-card bdix"><div className="bw-label">BDIX</div><div className="bw-value">{money(summary.bandwidth?.bdix)}</div><div className="bw-unit">Mbps</div></div>
            <div className="pr-bw-card ggc"><div className="bw-label">GGC</div><div className="bw-value">{money(summary.bandwidth?.ggc)}</div><div className="bw-unit">Mbps</div></div>
            <div className="pr-bw-card fna"><div className="bw-label">FNA</div><div className="bw-value">{money(summary.bandwidth?.fna)}</div><div className="bw-unit">Mbps</div></div>
            <div className="pr-bw-card cdn"><div className="bw-label">CDN</div><div className="bw-value">{money(summary.bandwidth?.cdn)}</div><div className="bw-unit">Mbps</div></div>
            <div className="pr-bw-card other"><div className="bw-label">Other</div><div className="bw-value">{money(summary.bandwidth?.bcdn)}</div><div className="bw-unit">Mbps</div></div>
            <div className="pr-bw-card nttn"><div className="bw-label">NTTN</div><div className="bw-value">{money(summary.bandwidth?.nttn)}</div><div className="bw-unit">Mbps</div></div>
          </div>
        )}

        {/* Charts */}
        <div className="pr-charts-grid">
          <div className="pr-chart-card">
            <h5><i className="fas fa-chart-bar" /> Bandwidth by Partner Type</h5>
            <div className="pr-chart-container">
              <Bar data={bwChartData} options={chartOptions} />
            </div>
          </div>
          <div className="pr-chart-card">
            <h5><i className="fas fa-chart-pie" /> Partner Distribution</h5>
            <div className="pr-chart-container">
              <Doughnut data={partnerTypeDoughnut} options={doughnutOptions} />
            </div>
          </div>
          <div className="pr-chart-card full-width">
            <h5><i className="fas fa-chart-line" /> 12-Month Revenue Trend</h5>
            <div className="pr-chart-container">
              <Line data={revenueTrendData} options={lineOptions} />
            </div>
          </div>
          <div className="pr-chart-card full-width">
            <h5><i className="fas fa-ranking-star" /> Top 10 Partners by Revenue</h5>
            <div className="pr-chart-container">
              <Bar data={top10Data} options={hbarOptions} />
            </div>
          </div>
        </div>

        {/* Partner Table */}
        <div className="pr-table-card">
          <div className="pr-table-header">
            <h5><i className="fas fa-table" /> Partner-wise Detail</h5>
            <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>{filteredPartners.length} partners</span>
          </div>
          <div className="pr-table-scroll">
            <table className="pr-table">
              <thead>
                <tr>
                  <th onClick={() => handleSort('name')}>Partner {sortConfig.key === 'name' && <i className={`fas fa-sort-${sortConfig.dir === 'asc' ? 'up' : 'down'} sort-icon`} />}</th>
                  <th onClick={() => handleSort('partner_type')}>Type {sortConfig.key === 'partner_type' && <i className={`fas fa-sort-${sortConfig.dir === 'asc' ? 'up' : 'down'} sort-icon`} />}</th>
                  <th onClick={() => handleSort('total_bw')}>Total BW {sortConfig.key === 'total_bw' && <i className={`fas fa-sort-${sortConfig.dir === 'asc' ? 'up' : 'down'} sort-icon`} />}</th>
                  <th onClick={() => handleSort('projected')}>Bill (৳) {sortConfig.key === 'projected' && <i className={`fas fa-sort-${sortConfig.dir === 'asc' ? 'up' : 'down'} sort-icon`} />}</th>
                  <th onClick={() => handleSort('paid')}>Paid (৳) {sortConfig.key === 'paid' && <i className={`fas fa-sort-${sortConfig.dir === 'asc' ? 'up' : 'down'} sort-icon`} />}</th>
                  <th onClick={() => handleSort('due')}>Due (৳) {sortConfig.key === 'due' && <i className={`fas fa-sort-${sortConfig.dir === 'asc' ? 'up' : 'down'} sort-icon`} />}</th>
                </tr>
              </thead>
              <tbody>
                {filteredPartners.length === 0 ? (
                  <tr><td colSpan="6" style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>কোনো partner পাওয়া যায়নি</td></tr>
                ) : filteredPartners.map((p) => (
                  <tr key={p.id} onClick={() => loadPartnerDetail(p.id)} style={{ cursor: 'pointer' }}>
                    <td>
                      <div className="pr-partner-name">{p.name}</div>
                      {p.company && <div className="pr-partner-company">{p.company}</div>}
                    </td>
                    <td>
                      <span className={`pr-partner-type-badge ${p.partner_type === 'channel_partner' ? 'pr-type-channel' : p.partner_type === 'mac_partner' ? 'pr-type-mac' : 'pr-type-dist'}`}>
                        {p.partner_type === 'channel_partner' ? 'Channel' : p.partner_type === 'mac_partner' ? 'MAC' : 'Distribution'}
                      </span>
                    </td>
                    <td>{money(p.total_bw)} Mbps</td>
                    <td className="pr-money">৳{money(p.projected)}</td>
                    <td className="pr-money positive">৳{money(p.paid)}</td>
                    <td>
                      <span className={`pr-due-badge pr-due-${dueLevel(p.due)}`}>৳{money(p.due)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredPartners.length > 0 && (
            <div className="pr-table-footer">
              <span>Total: <strong>{filteredPartners.length}</strong> partners</span>
              <span>
                Bill: <strong>৳{money(filteredPartners.reduce((s, p) => s + p.projected, 0))}</strong> | Paid: <strong style={{ color: '#059669' }}>৳{money(filteredPartners.reduce((s, p) => s + p.paid, 0))}</strong> | Due: <strong style={{ color: '#dc2626' }}>৳{money(filteredPartners.reduce((s, p) => s + p.due, 0))}</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Detail Panel Overlay */}
      {selectedPartnerId && (
        <div className="pr-detail-overlay" onClick={closeDetail}>
          <div className="pr-detail-panel" onClick={(e) => e.stopPropagation()}>
            <div className="pr-detail-header">
              <div className="d-flex align-items-center gap-3">
                <button className="pr-btn pr-btn-outline" onClick={closeDetail} style={{ padding: '6px 12px' }}>
                  <i className="fas fa-arrow-left" />
                </button>
                <div>
                  <h3 style={{ margin: 0, fontWeight: 800 }}>
                    {detailData?.profile?.name || 'Loading...'}
                  </h3>
                  {detailData?.profile && (
                    <div className="d-flex gap-2 mt-1" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                      <span>{detailData.profile.company}</span>
                      <span>|</span>
                      <span className={`pr-partner-type-badge ${detailData.profile.partner_type === 'channel_partner' ? 'pr-type-channel' : detailData.profile.partner_type === 'mac_partner' ? 'pr-type-mac' : 'pr-type-dist'}`}>
                        {detailData.profile.partner_type === 'channel_partner' ? 'Channel' : detailData.profile.partner_type === 'mac_partner' ? 'MAC' : 'Distribution'}
                      </span>
                      <span>|</span>
                      <span>{detailData.profile.contact_no}</span>
                      <span>|</span>
                      <span>{detailData.profile.pop_location}</span>
                    </div>
                  )}
                </div>
              </div>
              <button className="pr-btn pr-btn-outline" onClick={() => navigate(`/reseller-profile/${selectedPartnerId}`)} title="Full Profile">
                <i className="fas fa-external-link-alt" /> Full Profile
              </button>
            </div>

            {detailLoading && <div className="pr-loading" style={{ minHeight: 300 }}><div className="pr-spinner" /></div>}
            {detailError && <div style={{ padding: 40, textAlign: 'center', color: '#dc2626' }}>{detailError}</div>}

            {detailData && !detailLoading && (
              <div className="pr-detail-body">
                {/* Current Month Billing */}
                <div className="pr-summary-grid" style={{ marginBottom: 20 }}>
                  <div className="pr-stat-card green">
                    <div className="pr-stat-icon green"><i className="fas fa-file-invoice-dollar" /></div>
                    <div className="pr-stat-value">৳{money(detailData.current_billing.projected)}</div>
                    <div className="pr-stat-label">{detailData.current_billing.month} — Projected Bill</div>
                  </div>
                  <div className="pr-stat-card blue">
                    <div className="pr-stat-icon blue"><i className="fas fa-hand-holding-dollar" /></div>
                    <div className="pr-stat-value">৳{money(detailData.current_billing.paid)}</div>
                    <div className="pr-stat-label">Paid This Month</div>
                  </div>
                  <div className="pr-stat-card red">
                    <div className="pr-stat-icon red"><i className="fas fa-exclamation-circle" /></div>
                    <div className="pr-stat-value">৳{money(detailData.current_billing.due)}</div>
                    <div className="pr-stat-label">Current Due</div>
                    {detailData.current_billing.prev_due > 0 && (
                      <div className="pr-stat-sub">Previous Due: ৳{money(detailData.current_billing.prev_due)}</div>
                    )}
                  </div>
                  <div className="pr-stat-card violet">
                    <div className="pr-stat-icon violet"><i className="fas fa-network-wired" /></div>
                    <div className="pr-stat-value">{detailData.profile.bandwidth.total} <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>Mbps</span></div>
                    <div className="pr-stat-label">Total Bandwidth</div>
                    <div className="pr-stat-sub">NTTN: {detailData.profile.bandwidth.nttn} Mbps</div>
                  </div>
                </div>

                {/* 12-Month Bandwidth Trend */}
                <div className="pr-chart-card" style={{ marginBottom: 20 }}>
                  <h5><i className="fas fa-chart-line" /> 12-Month Bandwidth Allocation Trend</h5>
                  <div className="pr-chart-container" style={{ height: 280 }}>
                    {detailData.bw_history && detailData.bw_history.length > 0 && (
                      <Line
                        data={{
                          labels: detailData.bw_history.map((h) => {
                            const [y, m] = h.month.split('-');
                            return new Date(y, m - 1).toLocaleString('en', { month: 'short', year: '2-digit' });
                          }),
                          datasets: [
                            { label: 'IIG', data: detailData.bw_history.map((h) => h.iig), borderColor: '#4318ff', backgroundColor: 'rgba(67,24,255,0.06)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                            { label: 'BDIX', data: detailData.bw_history.map((h) => h.bdix), borderColor: '#05cd99', backgroundColor: 'rgba(5,205,153,0.06)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                            { label: 'GGC', data: detailData.bw_history.map((h) => h.ggc), borderColor: '#ffb547', backgroundColor: 'rgba(255,181,71,0.06)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                            { label: 'FNA', data: detailData.bw_history.map((h) => h.fna), borderColor: '#0dcaf0', backgroundColor: 'rgba(13,202,240,0.06)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                            { label: 'CDN', data: detailData.bw_history.map((h) => h.cdn), borderColor: '#e31a1a', backgroundColor: 'rgba(227,26,26,0.06)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                            { label: 'Other', data: detailData.bw_history.map((h) => h.bcdn), borderColor: '#6c757d', backgroundColor: 'rgba(108,117,125,0.06)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                            { label: 'NTTN', data: detailData.bw_history.map((h) => h.nttn), borderColor: '#000000', backgroundColor: 'rgba(0,0,0,0.04)', fill: true, tension: 0.4, pointRadius: 2, borderWidth: 2 },
                          ],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          interaction: { mode: 'index', intersect: false },
                          plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10 } } } },
                          scales: { y: { beginAtZero: true, grid: { borderDash: [2, 2] } }, x: { grid: { display: false } } },
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* Bandwidth Breakdown + Billing Trend */}
                <div className="pr-charts-grid" style={{ gridTemplateColumns: '1fr 2fr' }}>
                  <div className="pr-chart-card">
                    <h5><i className="fas fa-chart-bar" /> Current Bandwidth</h5>
                    <div className="pr-chart-container" style={{ height: 220 }}>
                      <Bar
                        data={{
                          labels: ['IIG', 'BDIX', 'GGC', 'FNA', 'CDN', 'Other'],
                          datasets: [{
                            data: [
                              detailData.profile.bandwidth.iig,
                              detailData.profile.bandwidth.bdix,
                              detailData.profile.bandwidth.ggc,
                              detailData.profile.bandwidth.fna,
                              detailData.profile.bandwidth.cdn,
                              detailData.profile.bandwidth.bcdn,
                            ],
                            backgroundColor: ['#4318ff', '#05cd99', '#ffb547', '#0dcaf0', '#e31a1a', '#6c757d'],
                            borderRadius: 4,
                            barPercentage: 0.6,
                          }],
                        }}
                        options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true }, x: { grid: { display: false } } } }}
                      />
                    </div>
                  </div>
                  <div className="pr-chart-card">
                    <h5><i className="fas fa-chart-line" /> 12-Month Billing Trend</h5>
                    <div className="pr-chart-container" style={{ height: 220 }}>
                      <Line
                        data={{
                          labels: detailData.trend.map((t) => {
                            const [y, m] = t.month.split('-');
                            return new Date(y, m - 1).toLocaleString('en', { month: 'short', year: '2-digit' });
                          }),
                          datasets: [
                            { label: 'Projected', data: detailData.trend.map((t) => t.projected), borderColor: '#7c3aed', backgroundColor: 'rgba(124,58,237,0.08)', fill: true, tension: 0.4, pointRadius: 3, borderWidth: 2 },
                            { label: 'Paid', data: detailData.trend.map((t) => t.paid), borderColor: '#059669', backgroundColor: 'rgba(5,150,105,0.08)', fill: true, tension: 0.4, pointRadius: 3, borderWidth: 2 },
                          ],
                        }}
                        options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { y: { beginAtZero: true, grid: { borderDash: [2, 2] } }, x: { grid: { display: false } } } }}
                      />
                    </div>
                  </div>
                </div>

                {/* Rate Card */}
                <div className="pr-chart-card" style={{ marginTop: 20 }}>
                  <h5><i className="fas fa-tags" /> Rate Card (Tk/Mbps/Month)</h5>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12 }}>
                    {[
                      { label: 'IIG', rate: detailData.profile.rates.iig, bw: detailData.profile.bandwidth.iig, color: '#4318ff' },
                      { label: 'BDIX', rate: detailData.profile.rates.bdix, bw: detailData.profile.bandwidth.bdix, color: '#05cd99' },
                      { label: 'GGC', rate: detailData.profile.rates.ggc, bw: detailData.profile.bandwidth.ggc, color: '#ffb547' },
                      { label: 'FNA', rate: detailData.profile.rates.fna, bw: detailData.profile.bandwidth.fna, color: '#0dcaf0' },
                      { label: 'CDN', rate: detailData.profile.rates.cdn, bw: detailData.profile.bandwidth.cdn, color: '#e31a1a' },
                      { label: 'Other', rate: detailData.profile.rates.bcdn, bw: detailData.profile.bandwidth.bcdn, color: '#6c757d' },
                    ].filter((r) => r.bw > 0).map((r) => (
                      <div key={r.label} style={{ background: '#f8fafc', borderRadius: 10, padding: '10px 16px', border: `1px solid ${r.color}22`, minWidth: 120 }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: r.color, textTransform: 'uppercase' }}>{r.label}</div>
                        <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#1e293b' }}>{r.rate.toLocaleString()} <span style={{ fontSize: '0.65rem', color: '#94a3b8' }}>Tk/Mbps</span></div>
                        <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{r.bw} Mbps × {r.rate} = ৳{money(r.bw * r.rate)}/mo</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 12-Month Raw Data: Bandwidth + Billing */}
                {detailData.monthly_history && detailData.monthly_history.length > 0 && (
                  <div className="pr-table-card" style={{ marginTop: 20 }}>
                    <div className="pr-table-header">
                      <h5><i className="fas fa-table" /> 12-Month Bandwidth & Billing Overview</h5>
                    </div>
                    <div className="pr-table-scroll" style={{ overflowX: 'auto' }}>
                      <table className="pr-table" style={{ minWidth: 1050, fontSize: '0.78rem' }}>
                        <thead>
                          <tr>
                            <th rowSpan="2" style={{ position: 'sticky', left: 0, background: '#f8fafc', zIndex: 2 }}>Month</th>
                            <th colSpan="7" style={{ textAlign: 'center', background: '#f0f4ff', borderBottom: '2px solid #4318ff' }}>Bandwidth Allocation (Mbps)</th>
                            <th rowSpan="2" style={{ background: '#f0f4ff', borderBottom: '2px solid #4318ff' }}>BW Total</th>
                            <th colSpan="2" style={{ textAlign: 'center', background: '#f0fdf4', borderBottom: '2px solid #059669' }}>Billing (৳)</th>
                          </tr>
                          <tr>
                            <th style={{ color: '#4318ff' }}>IIG</th>
                            <th style={{ color: '#05cd99' }}>BDIX</th>
                            <th style={{ color: '#ffb547' }}>GGC</th>
                            <th style={{ color: '#0dcaf0' }}>FNA</th>
                            <th style={{ color: '#e31a1a' }}>CDN</th>
                            <th style={{ color: '#6c757d' }}>Other</th>
                            <th style={{ color: '#000' }}>NTTN</th>
                            <th style={{ color: '#7c3aed' }}>Projected</th>
                            <th style={{ color: '#059669' }}>Paid</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailData.monthly_history.slice().reverse().map((row) => {
                            const [y, m] = row.month.split('-');
                            const monthLabel = new Date(y, m - 1).toLocaleString('en', { month: 'short', year: 'numeric' });
                            return (
                              <tr key={row.month}>
                                <td style={{ fontWeight: 600, whiteSpace: 'nowrap', position: 'sticky', left: 0, background: '#fff', zIndex: 1 }}>{monthLabel}</td>
                                <td style={{ textAlign: 'right' }}>{row.iig}</td>
                                <td style={{ textAlign: 'right' }}>{row.bdix}</td>
                                <td style={{ textAlign: 'right' }}>{row.ggc}</td>
                                <td style={{ textAlign: 'right' }}>{row.fna}</td>
                                <td style={{ textAlign: 'right' }}>{row.cdn}</td>
                                <td style={{ textAlign: 'right' }}>{row.bcdn}</td>
                                <td style={{ textAlign: 'right' }}>{row.nttn}</td>
                                <td style={{ textAlign: 'right', fontWeight: 700 }}>{row.bw_total}</td>
                                <td style={{ textAlign: 'right', fontWeight: 600, color: '#7c3aed' }}>৳{Number(row.projected).toLocaleString()}</td>
                                <td style={{ textAlign: 'right', fontWeight: 600, color: '#059669' }}>৳{Number(row.paid).toLocaleString()}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                            <td style={{ position: 'sticky', left: 0, background: '#f8fafc', zIndex: 1 }}>Total</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.iig, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.bdix, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.ggc, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.fna, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.cdn, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.bcdn, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.nttn, 0)}</td>
                            <td style={{ textAlign: 'right' }}>{detailData.monthly_history.reduce((s, r) => s + r.bw_total, 0)}</td>
                            <td style={{ textAlign: 'right', color: '#7c3aed' }}>৳{detailData.monthly_history.reduce((s, r) => s + Number(r.projected), 0).toLocaleString()}</td>
                            <td style={{ textAlign: 'right', color: '#059669' }}>৳{detailData.monthly_history.reduce((s, r) => s + Number(r.paid), 0).toLocaleString()}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}

                {/* Recent Transactions */}
                <div className="pr-table-card" style={{ marginTop: 20 }}>
                  <div className="pr-table-header">
                    <h5><i className="fas fa-clock-rotate-left" /> Recent Transactions</h5>
                  </div>
                  <div className="pr-table-scroll">
                    <table className="pr-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Type</th>
                          <th>Amount</th>
                          <th>Description</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailData.recent_transactions.length === 0 ? (
                          <tr><td colSpan="4" style={{ textAlign: 'center', padding: 30, color: '#94a3b8' }}>No transactions yet</td></tr>
                        ) : detailData.recent_transactions.map((tx) => (
                          <tr key={tx.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>{new Date(tx.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                            <td>
                              <span className={`pr-due-badge ${tx.type === 'payment' ? 'pr-due-zero' : tx.type === 'discount' ? 'pr-due-low' : 'pr-due-high'}`}>
                                {tx.type}
                              </span>
                            </td>
                            <td className={`pr-money ${tx.type === 'payment' || tx.type === 'discount' ? 'positive' : ''}`}>৳{money(tx.amount)}</td>
                            <td style={{ color: '#64748b', maxWidth: 250, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tx.desc || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerReport;
