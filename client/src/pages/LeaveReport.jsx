import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Button } from 'react-bootstrap';
import moment from 'moment';
import { getLeaveSummaryReport } from '../services/reportService';
import { exportLeaveReportExcel } from '../utils/leaveReportExportExcel';
import '../styles/LeaveReport.css';

const DHAKA_TZ = 'Asia/Dhaka';

const getDhakaParts = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((p) => p.type === 'year')?.value),
    month: Number(parts.find((p) => p.type === 'month')?.value),
  };
};

const pad2 = (n) => String(n).padStart(2, '0');
const monthEndDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

const getMonthRange = (year, month) => ({
  start_date: `${year}-${pad2(month)}-01`,
  end_date: `${year}-${pad2(month)}-${pad2(monthEndDay(year, month))}`,
});

const getDhakaCurrentMonth = () => {
  const { year, month } = getDhakaParts();
  return `${year}-${pad2(month)}`;
};

const monthInputToRange = (ym) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  if (!match) {
    const { year, month } = getDhakaParts();
    return getMonthRange(year, month);
  }
  return getMonthRange(Number(match[1]), Number(match[2]));
};

const formatDays = (value) => {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

const formatSignedDays = (value) => {
  const n = Math.round((Number(value) || 0) * 2) / 2;
  if (n === 0) return '0';
  const abs = Number.isInteger(n) ? String(Math.abs(n)) : Math.abs(n).toFixed(1);
  return n > 0 ? `+${abs}` : `-${abs}`;
};

const getSignedClass = (value) => {
  const n = Number(value) || 0;
  if (n > 0) return 'is-teal sr-bold';
  if (n < 0) return 'is-bad sr-bold';
  return 'sr-muted';
};

const formatExtraHours = (minutes) => {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m === 0) return '-';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `+${h}h` : `+${h}h ${rem}m`;
};

const formatTimeDhaka = (isoString) => {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const getStatusClass = (status = '') => {
  const s = String(status).trim().toLowerCase();
  if (s === 'present' || s === 'weekend duty' || s === 'overtime') return 'is-good';
  if (s === 'late' || s === 'half-day') return 'is-warn';
  if (s === 'absent' || s === 'missed duty') return 'is-bad';
  return 'is-info';
};

const EMPTY_DATA = {
  departments: [],
  leaveTypes: [],
  summaryReport: [],
  departmentBreakdown: [],
  grandTypeCounts: {},
  grandTotalDays: 0,
  summary: {
    scope_employee_count: 0,
    working_days: 0,
    physical_present_days: 0,
    holiday_days: 0,
    absent_days: 0,
    late_count: 0,
    approved_late_count: 0,
    unapproved_late_count: 0,
    pending_late_count: 0,
    total_late_minutes: 0,
    early_exit_count: 0,
    total_work_minutes: 0,
    total_extra_work_minutes: 0,
    avg_work_minutes: 0,
    weekend_duty_days: 0,
    roster_bonus_days: 0,
    approved_paid_leave_days: 0,
    approved_unpaid_leave_days: 0,
    paid_days: 0,
    unpaid_days: 0,
    deductible_days: 0,
    net_balance_days: 0,
    attendance_rate: 0,
    weekend_leave_earned: 0,
    weekend_leave_remaining: 0,
  },
};

const LeaveReport = ({ embedded = false }) => {
  const [selectedMonth, setSelectedMonth] = useState(getDhakaCurrentMonth);
  const [department, setDepartment] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortKey, setSortKey] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const [data, setData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [modalTab, setModalTab] = useState('attendance');

  const reqIdRef = useRef(0);

  const loadReport = useCallback(async (ym, dept) => {
    const reqId = ++reqIdRef.current;
    const range = monthInputToRange(ym);
    setLoading(true);
    setError('');
    try {
      const result = await getLeaveSummaryReport({
        ...range,
        department: dept,
        status: 'Approved',
      });
      if (reqId !== reqIdRef.current) return;
      setData({
        ...EMPTY_DATA,
        ...result,
        summary: { ...EMPTY_DATA.summary, ...(result.summary || {}) },
      });
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(err?.response?.data?.message || 'রিপোর্ট লোড করা যায়নি।');
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadReport(selectedMonth, department);
  }, [loadReport, selectedMonth, department]);

  const monthLabel = useMemo(() => {
    const range = monthInputToRange(selectedMonth);
    return moment.utc(range.start_date).format('MMMM YYYY');
  }, [selectedMonth]);

  const visibleRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = (data.summaryReport || []).filter((item) => {
      if (!q) return true;
      return [item.name, item.emp_id, item.department]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    const mult = sortDir === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => {
      if (sortKey === 'name') {
        return String(a.name || '').localeCompare(String(b.name || '')) * mult;
      }
      return ((Number(a[sortKey]) || 0) - (Number(b[sortKey]) || 0)) * mult;
    });
  }, [data.summaryReport, searchTerm, sortKey, sortDir]);

  const totals = useMemo(() => {
    const acc = {
      working_days: 0,
      physical_present_days: 0,
      holiday_days: 0,
      late_count: 0,
      approved_late_count: 0,
      unapproved_late_count: 0,
      absent_days: 0,
      total_days: 0,
      paid_days: 0,
      unpaid_days: 0,
      weekend_duty_days: 0,
      roster_bonus_days: 0,
      total_work_minutes: 0,
      total_extra_work_minutes: 0,
      approved_paid_leave_days: 0,
      approved_unpaid_leave_days: 0,
      deductible_days: 0,
      net_balance_days: 0,
      weekend_leave_earned: 0,
      weekend_leave_remaining: 0,
      typeTotals: {},
    };
    (data.leaveTypes || []).forEach((lt) => { acc.typeTotals[lt.id] = 0; });
    visibleRows.forEach((r) => {
      acc.working_days += Number(r.working_days) || 0;
      acc.physical_present_days += Number(r.physical_present_days) || 0;
      acc.holiday_days += Number(r.holiday_days) || 0;
      acc.late_count += Number(r.late_count) || 0;
      acc.approved_late_count += Number(r.approved_late_count) || 0;
      acc.unapproved_late_count += Number(r.unapproved_late_count ?? r.late_count) || 0;
      acc.absent_days += Number(r.absent_days) || 0;
      acc.total_days += Number(r.total_days) || 0;
      acc.paid_days += Number(r.paid_days) || 0;
      acc.unpaid_days += Number(r.unpaid_days) || 0;
      acc.weekend_duty_days += Number(r.weekend_duty_days) || 0;
      acc.roster_bonus_days += Number(r.roster_bonus_days) || 0;
      acc.total_work_minutes += Number(r.total_work_minutes) || 0;
      acc.total_extra_work_minutes += Number(r.total_extra_work_minutes) || 0;
      acc.approved_paid_leave_days += Number(r.approved_paid_leave_days) || 0;
      acc.approved_unpaid_leave_days += Number(r.approved_unpaid_leave_days) || 0;
      acc.deductible_days += Number(r.deductible_days) || 0;
      acc.net_balance_days += Number(r.net_balance_days) || 0;
      acc.weekend_leave_earned += Number(r.weekend_leave_earned) || 0;
      acc.weekend_leave_remaining += Number(r.weekend_leave_remaining) || 0;
      (data.leaveTypes || []).forEach((lt) => {
        acc.typeTotals[lt.id] += Number(r.type_counts?.[lt.id]) || 0;
      });
    });
    return acc;
  }, [data.leaveTypes, visibleRows]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const sortMark = (key) => {
    if (sortKey !== key) return '';
    return sortDir === 'asc' ? ' ↑' : ' ↓';
  };

  const handleExport = async () => {
    if (!visibleRows.length || exporting) return;
    setExporting(true);
    try {
      const range = monthInputToRange(selectedMonth);
      await exportLeaveReportExcel({
        rows: visibleRows,
        leaveTypes: data.leaveTypes,
        departmentBreakdown: data.departmentBreakdown || [],
        grandTypeCounts: totals.typeTotals,
        grandTotalDays: totals.total_days,
        summary: { ...data.summary, ...totals },
        filters: { ...range, department, status: 'Approved' },
      });
    } catch {
      setError('Excel ডাউনলোড করা যায়নি।');
    } finally {
      setExporting(false);
    }
  };

  const s = data.summary;

  return (
    <div className={`sr-page ${embedded ? 'sr-embedded' : ''}`}>
      {!embedded && (
        <header className="sr-header sr-no-print">
          <h1>মাসিক হাজিরা রিপোর্ট</h1>
          <span className="sr-header-sub">{monthLabel} · {s.scope_employee_count} জন কর্মী</span>
        </header>
      )}

      {/* Print-only title */}
      <div className="sr-print-header">
        <h2>মাসিক হাজিরা রিপোর্ট — {monthLabel}</h2>
        <p>বিভাগ: {department || 'সব'} · কর্মী: {visibleRows.length} জন</p>
      </div>

      {/* Simple Single-Row Filter Bar */}
      <section className="sr-toolbar sr-no-print">
        <div className="sr-filters">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="মাস নির্বাচন করুন"
            className="sr-input sr-month"
          />

          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            aria-label="বিভাগ"
            className="sr-input sr-select"
          >
            <option value="">সব বিভাগ</option>
            {(data.departments || []).map((dept) => (
              <option key={dept} value={dept}>{dept}</option>
            ))}
          </select>

          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="নাম বা আইডি খুঁজুন..."
            aria-label="কর্মী খুঁজুন"
            className="sr-input sr-search"
          />
        </div>

        <div className="sr-actions">
          <button
            type="button"
            className="sr-btn sr-btn-primary"
            onClick={handleExport}
            disabled={!visibleRows.length || exporting}
          >
            {exporting ? 'Export...' : 'Excel ডাউনলোড'}
          </button>
          <button
            type="button"
            className="sr-btn"
            onClick={() => window.print()}
            disabled={!visibleRows.length}
          >
            প্রিন্ট
          </button>
        </div>
      </section>

      {error && (
        <div className="sr-error" role="alert">{error}</div>
      )}

      {/* One Simple, Clean Table */}
      <section className="sr-table-card">
        <div className="table-responsive">
          <table className="sr-table">
            <thead>
              <tr>
                <th className="sr-col-sl">#</th>
                <th>
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('name')}>
                    কর্মী{sortMark('name')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('physical_present_days')}>
                    উপস্থিত{sortMark('physical_present_days')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('approved_late_count')}>
                    লেট (অনু.){sortMark('approved_late_count')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('unapproved_late_count')}>
                    লেট (অ-অনু.){sortMark('unapproved_late_count')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('absent_days')}>
                    অনুপস্থিত{sortMark('absent_days')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('total_days')}>
                    ছুটি{sortMark('total_days')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('weekend_duty_days')}>
                    ফ্রাইডে ডিউটি{sortMark('weekend_duty_days')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('net_balance_days')}>
                    নেট (+/-){sortMark('net_balance_days')}
                  </button>
                </th>
                <th className="num">
                  <button type="button" className="sr-th-btn" onClick={() => handleSort('total_extra_work_minutes')}>
                    অতিরিক্ত (+){sortMark('total_extra_work_minutes')}
                  </button>
                </th>
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr><td colSpan="10" className="sr-empty">লোড হচ্ছে...</td></tr>
              )}
              {!loading && visibleRows.length === 0 && (
                <tr><td colSpan="10" className="sr-empty">কোনো রেকর্ড পাওয়া যায়নি।</td></tr>
              )}
              {!loading && visibleRows.map((item, idx) => {
                const netVal = Number(item.net_balance_days) || 0;
                const netTitle = `ফ্রাইডে ডিউটি (+${formatDays(item.roster_bonus_days || (item.weekend_duty_days || 0) * 2)}) − অনুপস্থিত (${formatDays(item.absent_days)}) − আনপেইড ছুটি (${formatDays(item.approved_unpaid_leave_days)}) = ${formatSignedDays(netVal)}`;
                return (
                  <tr
                    key={item.user_id}
                    className="sr-row"
                    onClick={() => {
                      setModalTab('attendance');
                      setSelectedEmp(item);
                    }}
                  >
                    <td className="sr-col-sl sr-muted">{idx + 1}</td>
                    <td>
                      <div className="sr-name">{item.name}</div>
                      <div className="sr-sub">{item.department || '—'}</div>
                    </td>
                    <td className="num is-good">{formatDays(item.physical_present_days)}</td>
                    <td className={`num ${item.approved_late_count > 0 ? 'is-good' : 'sr-muted'}`}>
                      {item.approved_late_count > 0 ? item.approved_late_count : '-'}
                    </td>
                    <td className={`num ${(item.unapproved_late_count ?? item.late_count) > 0 ? 'is-warn sr-bold' : 'sr-muted'}`}>
                      {(item.unapproved_late_count ?? item.late_count) > 0 ? (item.unapproved_late_count ?? item.late_count) : '-'}
                    </td>
                    <td className={`num ${item.absent_days > 0 ? 'is-bad sr-bold' : 'sr-muted'}`}>
                      {item.absent_days > 0 ? formatDays(item.absent_days) : '-'}
                    </td>
                    <td className={`num ${item.total_days > 0 ? 'is-info' : 'sr-muted'}`}>
                      {item.total_days > 0 ? formatDays(item.total_days) : '-'}
                    </td>
                    <td className={`num ${item.weekend_duty_days > 0 ? 'is-teal sr-bold' : 'sr-muted'}`}>
                      {item.weekend_duty_days > 0 ? item.weekend_duty_days : '-'}
                    </td>
                    <td className={`num ${getSignedClass(netVal)}`} title={netTitle}>
                      {formatSignedDays(netVal)}
                    </td>
                    <td className={`num ${item.total_extra_work_minutes > 0 ? 'is-teal sr-bold' : 'sr-muted'}`}>
                      {formatExtraHours(item.total_extra_work_minutes)}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {!loading && visibleRows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan="2">মোট ({visibleRows.length} জন)</td>
                  <td className="num is-good">{formatDays(totals.physical_present_days)}</td>
                  <td className="num is-good">{totals.approved_late_count}</td>
                  <td className="num is-warn">{totals.unapproved_late_count}</td>
                  <td className="num is-bad">{formatDays(totals.absent_days)}</td>
                  <td className="num is-info">{formatDays(totals.total_days)}</td>
                  <td className="num is-teal">{totals.weekend_duty_days}</td>
                  <td className={`num ${getSignedClass(totals.net_balance_days)}`}>
                    {formatSignedDays(totals.net_balance_days)}
                  </td>
                  <td className="num is-teal">{formatExtraHours(totals.total_extra_work_minutes)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <p className="sr-hint sr-no-print">
          যেকোনো কর্মীর নামে ক্লিক করলে তার প্রতিদিনের হাজিরা ও ছুটির বিস্তারিত দেখা যাবে।
        </p>

        <footer className="sr-signatures">
          <div>Prepared By</div>
          <div>Checked By</div>
          <div>Approved By</div>
        </footer>
      </section>

      {/* Simple Employee Detail Modal */}
      <Modal
        show={Boolean(selectedEmp)}
        onHide={() => setSelectedEmp(null)}
        size="lg"
        centered
      >
        <Modal.Header closeButton>
          <Modal.Title className="sr-modal-title">
            {selectedEmp?.name || ''}
            <span className="sr-modal-sub">
              {selectedEmp?.department || '—'} · {monthLabel}
            </span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {selectedEmp && (
            <>
              <div className="sr-modal-stats">
                <div><span>উপস্থিত</span><strong className="is-good">{formatDays(selectedEmp.physical_present_days)} দিন</strong></div>
                <div>
                  <span>লেট (অনু. / অ-অনু.)</span>
                  <strong>
                    <span className="is-good">{selectedEmp.approved_late_count || 0}</span>
                    <span className="sr-slash">/</span>
                    <span className="is-warn">{selectedEmp.unapproved_late_count ?? selectedEmp.late_count}</span>
                  </strong>
                </div>
                <div><span>অনুপস্থিত</span><strong className="is-bad">{formatDays(selectedEmp.absent_days)} দিন</strong></div>
                <div><span>ছুটি</span><strong className="is-info">{formatDays(selectedEmp.total_days)} দিন</strong></div>
                <div><span>ফ্রাইডে ডিউটি</span><strong className="is-teal">{selectedEmp.weekend_duty_days} (+{formatDays(selectedEmp.roster_bonus_days || (selectedEmp.weekend_duty_days || 0) * 2)})</strong></div>
                <div><span>নেট (+/-)</span><strong className={getSignedClass(selectedEmp.net_balance_days)}>{formatSignedDays(selectedEmp.net_balance_days)} দিন</strong></div>
              </div>

              <div className="sr-modal-tabs">
                <button
                  type="button"
                  className={`sr-tab ${modalTab === 'attendance' ? 'is-active' : ''}`}
                  onClick={() => setModalTab('attendance')}
                >
                  হাজিরা ({selectedEmp.attendance_records?.length || 0})
                </button>
                <button
                  type="button"
                  className={`sr-tab ${modalTab === 'leave' ? 'is-active' : ''}`}
                  onClick={() => setModalTab('leave')}
                >
                  ছুটি ({selectedEmp.records?.length || 0})
                </button>
              </div>

              {modalTab === 'attendance' ? (
                <div className="table-responsive sr-modal-table">
                  <table className="sr-table">
                    <thead>
                      <tr>
                        <th>তারিখ</th>
                        <th>স্ট্যাটাস</th>
                        <th>ইন</th>
                        <th>আউট</th>
                        <th className="num">অতিরিক্ত (+)</th>
                        <th className="num">লেট</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedEmp.attendance_records || []).length === 0 ? (
                        <tr><td colSpan="6" className="sr-empty">কোনো রেকর্ড নেই।</td></tr>
                      ) : (
                        selectedEmp.attendance_records.map((rec) => {
                          const appStatus = String(rec.late_approval_status || '').trim().toLowerCase();
                          const isApp = appStatus === 'approved';
                          const isRej = appStatus === 'rejected';
                          const lateLabel = rec.late_minutes > 0
                            ? `${rec.late_minutes}m${isApp ? ' (অনু.)' : appStatus === 'pending' ? ' (অপে.)' : isRej ? ' (বাতিল)' : ''}`
                            : (isApp ? 'অনুমোদিত' : '-');
                          const lateCls = isApp ? 'is-good' : isRej ? 'is-bad' : rec.late_minutes > 0 ? 'is-warn' : 'sr-muted';
                          return (
                            <tr key={rec.date}>
                              <td className="num">{rec.date}</td>
                              <td className={`sr-bold ${getStatusClass(rec.status)}`}>{rec.status}</td>
                              <td className="num">{formatTimeDhaka(rec.first_in)}</td>
                              <td className="num">{formatTimeDhaka(rec.last_out)}</td>
                              <td className={`num ${rec.extra_work_minutes > 0 ? 'is-teal sr-bold' : 'sr-muted'}`}>
                                {formatExtraHours(rec.extra_work_minutes)}
                              </td>
                              <td className={`num ${lateCls}`}>{lateLabel}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-responsive sr-modal-table">
                  <table className="sr-table">
                    <thead>
                      <tr>
                        <th>তারিখ</th>
                        <th>ধরন</th>
                        <th className="num">দিন</th>
                        <th>কারণ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedEmp.records || []).length === 0 ? (
                        <tr><td colSpan="4" className="sr-empty">কোনো ছুটির রেকর্ড নেই।</td></tr>
                      ) : (
                        selectedEmp.records.map((rec) => (
                          <tr key={rec.id}>
                            <td className="num">
                              {rec.start_date}
                              {rec.end_date && rec.end_date !== rec.start_date ? ` → ${rec.end_date}` : ''}
                            </td>
                            <td>
                              {rec.leave_type_name}
                              <span className="sr-muted"> · {rec.is_paid ? 'Paid' : 'Unpaid'}</span>
                            </td>
                            <td className="num sr-bold">{formatDays(rec.days)}</td>
                            <td className="sr-muted">{rec.reason || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setSelectedEmp(null)}>বন্ধ করুন</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default LeaveReport;
