import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Tooltip, Legend, Filler } from 'chart.js';
import html2canvas from 'html2canvas';
import * as XLSX from 'xlsx';
import { getPartnerReport, getPartnerTrends } from '../services/resellerService';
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
                  <tr key={p.id} onClick={() => navigate(`/reseller-profile/${p.id}`)}>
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
    </div>
  );
};

export default PartnerReport;
