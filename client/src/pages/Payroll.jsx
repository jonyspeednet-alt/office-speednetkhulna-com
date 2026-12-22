import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Button } from 'react-bootstrap';
import Swal from 'sweetalert2';
import toast from 'react-hot-toast';
import {
  getPayrollSalaryList,
  savePayrollSalary,
  getPayrollPreview,
  calculatePayroll,
  finalizePayroll,
  getPayrollRuns,
  getPayrollRunDetails,
  getPayrollPayslip,
} from '../services/payrollService';
import { exportPayrollExcel } from '../utils/payrollExportExcel';
import { canManagePayroll, currentUserFromStorage } from '../utils/pageAccess';
import '../styles/Payroll.css';

const salaryFields = [
  ['basic_salary', 'Basic Salary'],
  ['house_rent', 'House Rent'],
  ['medical_allowance', 'Medical Allowance'],
  ['transport_allowance', 'Transport Allowance'],
  ['other_allowance', 'Other Allowance'],
  ['tax_deduction', 'Tax Deduction'],
  ['other_deduction', 'Other Deduction'],
];

const earningKeys = [
  'basic_salary',
  'house_rent',
  'medical_allowance',
  'transport_allowance',
  'other_allowance',
];

const deductionKeys = ['tax_deduction', 'other_deduction'];

const isValidMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || '').trim());

const shiftMonth = (monthStr, delta) => {
  if (!isValidMonth(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 15));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const getCurrentDhakaMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return `${year}-${month}`;
};

const extractRunMonth = (value) => {
  const str = String(value || '').trim();
  const match = /^(\d{4}-\d{2})/.exec(str);
  return match ? match[1] : '';
};

const formatMoney = (value) =>
  new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency: 'BDT',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const formatDays = (value) => {
  const num = Number(value) || 0;
  return Number.isInteger(num) ? String(num) : num.toFixed(1);
};

const roundTwo = (value) => Math.round((Number(value) || 0) * 100) / 100;

const getTotalDeduction = (item) =>
  (Number(item.unpaid_deduction) || 0) +
  (Number(item.tax_deduction) || 0) +
  (Number(item.other_deduction) || 0);

const getRosterDutyDays = (item) =>
  Number(item.weekend_duty_days ?? item.details?.weekend_duty_days) || 0;

const getRosterDutyBonus = (item) =>
  Number(item.weekend_duty_bonus ?? item.details?.weekend_duty_bonus) || 0;

const getRosterBonusDays = (item) => {
  const explicit = Number(item.details?.roster_duty_bonus_days);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const bonus = getRosterDutyBonus(item);
  if (bonus <= 0) return 0;
  const days = getRosterDutyDays(item);
  const mult = Number(item.details?.roster_duty_multiplier) || 2;
  return roundTwo(days * mult);
};

const getRosterDutyDates = (item) =>
  Array.isArray(item.details?.weekend_duty_dates) ? item.details.weekend_duty_dates : [];

const Payroll = () => {
  const currentUser = useMemo(() => currentUserFromStorage(), []);
  const canManage = useMemo(() => canManagePayroll(currentUser), [currentUser]);

  const [activeTab, setActiveTab] = useState('payroll'); // 'payroll' | 'salaries'
  const [month, setMonth] = useState(getCurrentDhakaMonth);
  const [viewMode, setViewMode] = useState('auto'); // 'auto' | 'live' | 'saved'
  const [employees, setEmployees] = useState([]);
  const [items, setItems] = useState([]);
  const [runs, setRuns] = useState([]);
  const [activeSource, setActiveSource] = useState('preview'); // 'preview' | 'draft' | 'finalized'
  const [isFutureMonth, setIsFutureMonth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [calculating, setCalculating] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [salaryEditor, setSalaryEditor] = useState(null);
  const [quickGross, setQuickGross] = useState('');
  const [payslip, setPayslip] = useState(null);
  const [payslipLoading, setPayslipLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'missing' | 'deducted' | 'roster'
  const [sortConfig, setSortConfig] = useState({ key: 'full_name', dir: 'asc' });
  const [showGuide, setShowGuide] = useState(true);

  const requestIdRef = useRef(0);

  const loadData = useCallback(async (selectedMonth, preferredMode = 'auto') => {
    if (!isValidMonth(selectedMonth)) return;
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const [salaryResult, runsResult] = await Promise.all([
        canManage ? getPayrollSalaryList() : Promise.resolve({ employees: [] }),
        getPayrollRuns(),
      ]);
      if (reqId !== requestIdRef.current) return;

      const loadedRuns = runsResult.runs || [];
      setEmployees(salaryResult.employees || []);
      setRuns(loadedRuns);

      const matchedRun = loadedRuns.find((run) => extractRunMonth(run.payroll_month) === selectedMonth);
      const shouldLoadSaved =
        matchedRun &&
        (matchedRun.status === 'Finalized' ||
          preferredMode === 'saved' ||
          (preferredMode === 'auto' && !canManage));

      if (shouldLoadSaved) {
        try {
          const runDetails = await getPayrollRunDetails(selectedMonth);
          if (reqId !== requestIdRef.current) return;
          setItems(runDetails.items || []);
          setActiveSource(matchedRun.status === 'Finalized' ? 'finalized' : 'draft');
          setIsFutureMonth(false);
          return;
        } catch (err) {
          if (err.response?.status !== 404) throw err;
        }
      }

      const previewResult = await getPayrollPreview(selectedMonth);
      if (reqId !== requestIdRef.current) return;
      setItems(previewResult.items || []);
      setActiveSource('preview');
      setIsFutureMonth(Boolean(previewResult.is_future_month));
    } catch (error) {
      if (reqId !== requestIdRef.current) return;
      Swal.fire('Error', error.response?.data?.message || 'Failed to load payroll', 'error');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [canManage]);

  useEffect(() => {
    if (isValidMonth(month)) {
      loadData(month, viewMode);
    }
  }, [loadData, month, viewMode]);

  const currentRun = useMemo(
    () => runs.find((run) => extractRunMonth(run.payroll_month) === month) || null,
    [runs, month]
  );

  const departments = useMemo(() => {
    const source = activeTab === 'salaries' ? employees : items;
    const set = new Set();
    for (const row of source) {
      const dept = String(row.department || '').trim();
      if (dept) set.add(dept);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeTab, employees, items]);

  const summary = useMemo(() => {
    const gross = items.reduce((sum, item) => sum + (Number(item.gross_salary) || 0), 0);
    const rosterBonus = items.reduce((sum, item) => sum + getRosterDutyBonus(item), 0);
    const rosterDutyDays = items.reduce((sum, item) => sum + getRosterDutyDays(item), 0);
    const rosterEmployees = items.filter((item) => getRosterDutyDays(item) > 0).length;
    const net = items.reduce((sum, item) => sum + (Number(item.net_salary) || 0), 0);
    const unpaidDeductions = items.reduce((sum, item) => sum + (Number(item.unpaid_deduction) || 0), 0);
    const fixedDeductions = items.reduce(
      (sum, item) => sum + (Number(item.tax_deduction) || 0) + (Number(item.other_deduction) || 0),
      0
    );
    const totalDeductions = unpaidDeductions + fixedDeductions;
    const missing = items.filter((item) => item.details?.missing_salary).length;
    const pendingLateEmployees = items.filter((item) => (Number(item.details?.pending_late_days) || 0) > 0).length;
    return {
      gross,
      rosterBonus,
      rosterDutyDays,
      rosterEmployees,
      net,
      unpaidDeductions,
      fixedDeductions,
      totalDeductions,
      missing,
      pendingLateEmployees,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (departmentFilter !== 'all' && String(item.department || '').trim() !== departmentFilter) {
        return false;
      }
      if (filterMode === 'missing' && !item.details?.missing_salary) return false;
      if (filterMode === 'deducted' && getTotalDeduction(item) <= 0) return false;
      if (filterMode === 'roster' && getRosterDutyDays(item) <= 0) return false;
      if (!query) return true;
      return [item.full_name, item.employee_id, item.department, item.designation]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(query));
    });

    const dir = sortConfig.dir === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => {
      switch (sortConfig.key) {
        case 'gross_salary':
        case 'absent_days':
        case 'net_salary':
          return ((Number(a[sortConfig.key]) || 0) - (Number(b[sortConfig.key]) || 0)) * dir;
        case 'roster_bonus':
          return (getRosterDutyBonus(a) - getRosterDutyBonus(b)) * dir;
        case 'deductions':
          return (getTotalDeduction(a) - getTotalDeduction(b)) * dir;
        case 'full_name':
        default:
          return String(a.full_name || '').localeCompare(String(b.full_name || '')) * dir;
      }
    });
  }, [items, search, departmentFilter, filterMode, sortConfig]);

  const tableTotals = useMemo(() => {
    return filteredItems.reduce(
      (acc, item) => {
        const unpaidDed = Number(item.unpaid_deduction) || 0;
        const fixedDed = (Number(item.tax_deduction) || 0) + (Number(item.other_deduction) || 0);
        acc.gross += Number(item.gross_salary) || 0;
        acc.rosterBonus += getRosterDutyBonus(item);
        acc.present += Number(item.present_days) || 0;
        acc.paidLeave += Number(item.paid_leave_days) || 0;
        acc.unpaidLeave += Number(item.unpaid_leave_days) || 0;
        acc.absent += Number(item.absent_days) || 0;
        acc.deductions += unpaidDed + fixedDed;
        acc.net += Number(item.net_salary) || 0;
        return acc;
      },
      { gross: 0, rosterBonus: 0, present: 0, paidLeave: 0, unpaidLeave: 0, absent: 0, deductions: 0, net: 0 }
    );
  }, [filteredItems]);

  const filteredSalaryRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (departmentFilter !== 'all' && String(emp.department || '').trim() !== departmentFilter) {
        return false;
      }
      if (filterMode === 'missing' && emp.salary_id) return false;
      if (!query) return true;
      return [emp.full_name, emp.employee_id, emp.department, emp.designation]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(query));
    });
  }, [employees, search, departmentFilter, filterMode]);

  const salaryMissingCount = useMemo(
    () => employees.filter((emp) => !emp.salary_id).length,
    [employees]
  );

  const editorTotals = useMemo(() => {
    if (!salaryEditor) return { gross: 0, fixedDeductions: 0 };
    const gross = earningKeys.reduce((sum, key) => sum + (Number(salaryEditor[key]) || 0), 0);
    const fixedDeductions = deductionKeys.reduce((sum, key) => sum + (Number(salaryEditor[key]) || 0), 0);
    return { gross, fixedDeductions };
  }, [salaryEditor]);

  const editorEffectiveInFinalizedMonth = useMemo(() => {
    if (!salaryEditor?.effective_from) return false;
    const effMonth = extractRunMonth(salaryEditor.effective_from);
    return runs.some((run) => extractRunMonth(run.payroll_month) === effMonth && run.status === 'Finalized');
  }, [salaryEditor, runs]);

  const toggleSort = (key) => {
    setSortConfig((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'full_name' ? 'asc' : 'desc' }
    );
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) return <span className="payroll-sort-icon muted">↕</span>;
    return <span className="payroll-sort-icon">{sortConfig.dir === 'asc' ? '↑' : '↓'}</span>;
  };

  const openSalaryEditor = (employee, fallbackDetails = {}) => {
    const existingEffective = employee.effective_from ? String(employee.effective_from).slice(0, 10) : '';
    const basic = employee.basic_salary ?? fallbackDetails.basic_salary ?? 0;
    const house = employee.house_rent ?? fallbackDetails.house_rent ?? 0;
    const medical = employee.medical_allowance ?? fallbackDetails.medical_allowance ?? 0;
    const transport = employee.transport_allowance ?? fallbackDetails.transport_allowance ?? 0;
    const other = employee.other_allowance ?? fallbackDetails.other_allowance ?? 0;
    const total = roundTwo(Number(basic) + Number(house) + Number(medical) + Number(transport) + Number(other));

    setQuickGross(total > 0 ? String(total) : '');
    setSalaryEditor({
      user_id: employee.id ?? employee.user_id,
      full_name: employee.full_name,
      effective_from: existingEffective || `${month}-01`,
      basic_salary: basic,
      house_rent: house,
      medical_allowance: medical,
      transport_allowance: transport,
      other_allowance: other,
      tax_deduction: employee.tax_deduction ?? 0,
      other_deduction: employee.other_deduction ?? 0,
    });
  };

  const applyQuickGrossSplit = () => {
    const gross = Number(quickGross);
    if (!Number.isFinite(gross) || gross <= 0) {
      toast.error('Valid positive Gross Salary din');
      return;
    }
    const house = roundTwo(gross * 0.25);
    const medical = roundTwo(gross * 0.1);
    const transport = roundTwo(gross * 0.1);
    const other = roundTwo(gross * 0.05);
    const basic = roundTwo(gross - house - medical - transport - other);
    setSalaryEditor((prev) => ({
      ...prev,
      basic_salary: basic,
      house_rent: house,
      medical_allowance: medical,
      transport_allowance: transport,
      other_allowance: other,
    }));
    toast.success('Gross auto-split applied (editable)');
  };

  const handleSaveSalary = async (event) => {
    event.preventDefault();
    if (!salaryEditor || saving) return;

    const payload = {
      effective_from: String(salaryEditor.effective_from || '').trim(),
    };
    for (const [key, label] of salaryFields) {
      const raw = salaryEditor[key];
      if (raw === '' || raw === null || raw === undefined) {
        Swal.fire('Invalid input', `${label} is required.`, 'warning');
        return;
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        Swal.fire('Invalid input', `${label} must be a non-negative number.`, 'warning');
        return;
      }
      payload[key] = num;
    }

    setSaving(true);
    try {
      await savePayrollSalary(salaryEditor.user_id, payload);
      toast.success('Salary master saved');
      setSalaryEditor(null);
      await loadData(month, viewMode);
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to save salary', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCalculate = async () => {
    if (!canManage || calculating || finalizing || !isValidMonth(month)) return;
    if (currentRun?.status === 'Finalized') return;
    setCalculating(true);
    try {
      await calculatePayroll(month);
      setViewMode('saved');
      await loadData(month, 'saved');
      toast.success('Draft payroll saved');
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to calculate payroll', 'error');
    } finally {
      setCalculating(false);
    }
  };

  const handleFinalize = async () => {
    if (!canManage || finalizing || calculating || !currentRun || currentRun.status === 'Finalized') return;
    const confirm = await Swal.fire({
      title: 'Finalize payroll?',
      text: `Finalize ${month}? Finalized payroll cannot be recalculated.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Finalize',
      cancelButtonText: 'Cancel',
    });
    if (!confirm.isConfirmed) return;
    setFinalizing(true);
    try {
      await finalizePayroll(month);
      setViewMode('saved');
      await loadData(month, 'saved');
      toast.success('Payroll finalized & locked');
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to finalize payroll', 'error');
    } finally {
      setFinalizing(false);
    }
  };

  const handleExportExcel = async () => {
    if (exporting || filteredItems.length === 0) return;
    setExporting(true);
    try {
      await exportPayrollExcel(filteredItems, {
        month,
        status: currentRun?.status || 'Preview',
      });
      toast.success(`Exported payroll-${month}.xlsx`);
    } catch (error) {
      Swal.fire('Error', 'Failed to export Excel file', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleOpenPayslip = async (item) => {
    if (!currentRun || activeSource === 'preview') {
      setPayslip({
        ...item,
        payroll_month: `${month}-01`,
        run_status: activeSource === 'preview' ? 'Preview' : (currentRun?.status || 'Preview'),
      });
      return;
    }
    setPayslipLoading(true);
    setPayslip({ loading: true, full_name: item.full_name, employee_id: item.employee_id });
    try {
      const result = await getPayrollPayslip(item.user_id, month);
      setPayslip(result.payslip);
    } catch (error) {
      setPayslip(null);
      Swal.fire('Error', error.response?.data?.message || 'Failed to load payslip', 'error');
    } finally {
      setPayslipLoading(false);
    }
  };

  const handleMonthChange = (nextMonth) => {
    if (!isValidMonth(nextMonth)) return;
    setMonth(nextMonth);
    setViewMode('auto');
  };

  const switchToMissingView = () => {
    setFilterMode('missing');
    setDepartmentFilter('all');
    setSearch('');
  };

  const statusLabel = currentRun?.status || 'Preview';
  const isFinalized = currentRun?.status === 'Finalized';

  return (
    <div className="payroll-page">
      <section className="payroll-hero">
        <div>
          <span className="payroll-eyebrow">Payroll</span>
          <h1>Monthly Payroll</h1>
          <p>Calculate salary from attendance, approved leave and employee salary master.</p>
        </div>
        <div className="payroll-controls">
          <div className="payroll-month-stepper">
            <button
              type="button"
              className="stepper-btn"
              onClick={() => handleMonthChange(shiftMonth(month, -1))}
              aria-label="Previous month"
              title="Previous month"
            >
              ‹
            </button>
            <input
              type="month"
              value={month}
              onChange={(event) => handleMonthChange(event.target.value)}
              aria-label="Payroll month"
            />
            <button
              type="button"
              className="stepper-btn"
              onClick={() => handleMonthChange(shiftMonth(month, 1))}
              aria-label="Next month"
              title="Next month"
            >
              ›
            </button>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={handleExportExcel}
            disabled={exporting || loading || filteredItems.length === 0}
            title="Export current view to Excel"
          >
            <i className="fas fa-file-excel"></i>
            {exporting ? 'Exporting...' : 'Excel'}
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={handleCalculate}
                disabled={calculating || finalizing || loading || isFinalized || !isValidMonth(month)}
                title={isFinalized ? 'Finalized payroll cannot be recalculated' : 'Save a Draft payroll run'}
              >
                <i className="fas fa-calculator"></i>
                {calculating ? 'Calculating...' : currentRun?.status === 'Draft' ? 'Recalculate Draft' : 'Calculate Draft'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={handleFinalize}
                disabled={finalizing || calculating || loading || !currentRun || isFinalized}
              >
                <i className="fas fa-lock"></i>
                {finalizing ? 'Finalizing...' : isFinalized ? 'Finalized' : 'Finalize'}
              </button>
            </>
          )}
        </div>
      </section>

      {canManage && (
        <div className="payroll-main-tabs" role="tablist" aria-label="Payroll sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'payroll'}
            className={activeTab === 'payroll' ? 'active' : ''}
            onClick={() => {
              setActiveTab('payroll');
              if (filterMode === 'deducted' || filterMode === 'roster') setFilterMode('all');
            }}
          >
            <i className="fas fa-receipt"></i>
            Monthly Payroll ({month})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'salaries'}
            className={activeTab === 'salaries' ? 'active' : ''}
            onClick={() => {
              setActiveTab('salaries');
              if (filterMode === 'deducted' || filterMode === 'roster') setFilterMode('all');
            }}
          >
            <i className="fas fa-sliders"></i>
            Salary Setup ({employees.length})
            {salaryMissingCount > 0 && <span className="payroll-tab-dot">{salaryMissingCount}</span>}
          </button>
        </div>
      )}

      {activeTab === 'payroll' && runs.length > 0 && (
        <section className="payroll-runs-strip" aria-label="Recent payroll runs">
          <span className="payroll-runs-label">Recent Runs:</span>
          {runs.slice(0, 8).map((run) => {
            const runMonth = extractRunMonth(run.payroll_month);
            const active = runMonth === month;
            return (
              <button
                key={run.id}
                type="button"
                className={`payroll-run-chip ${active ? 'active' : ''} ${run.status === 'Finalized' ? 'finalized' : ''}`}
                onClick={() => handleMonthChange(runMonth)}
              >
                <span>{runMonth}</span>
                <small>{run.status}</small>
              </button>
            );
          })}
        </section>
      )}

      {activeTab === 'payroll' && (
        <>
          <section className="payroll-summary">
            <article>
              <span>Employees</span>
              <strong>{items.length}</strong>
              <small>{items[0]?.calendar_days ? `${items[0].calendar_days} days • ÷30 fixed rate` : 'Fixed 30-day rate'}</small>
            </article>
            <article>
              <span>Gross Salary</span>
              <strong>{formatMoney(summary.gross)}</strong>
              <small>Total monthly earnings</small>
            </article>
            <article className="is-bonus">
              <span>Roster Duty Bonus</span>
              <strong>+{formatMoney(summary.rosterBonus)}</strong>
              <small>
                {summary.rosterEmployees > 0
                  ? `${formatDays(summary.rosterDutyDays)} duty • ${summary.rosterEmployees} staff (2×/day)`
                  : '1 duty = +2 days extra'}
              </small>
            </article>
            <article>
              <span>Total Deductions</span>
              <strong>{formatMoney(summary.totalDeductions)}</strong>
              <small>
                Unpaid: {formatMoney(summary.unpaidDeductions)} • Tax/Other: {formatMoney(summary.fixedDeductions)}
              </small>
            </article>
            <article className="is-net">
              <span>Net Salary</span>
              <strong>{formatMoney(summary.net)}</strong>
              <small>{activeSource === 'finalized' ? 'Locked snapshot' : activeSource === 'draft' ? 'Saved draft' : 'Live preview'}</small>
            </article>
          </section>

          <section className="payroll-guide" aria-label="হিসাবের সহজ নিয়ম">
            <div className="payroll-guide-head">
              <div>
                <strong><i className="fas fa-circle-question"></i> হিসাবের নিয়ম সহজে বুঝুন</strong>
                <span>প্রতিদিনের বেতন = Gross ÷ ৩০ (সব মাসের জন্য ফিক্সড — ২৯, ৩০ বা ৩১ দিন যাই হোক)</span>
              </div>
              <button type="button" onClick={() => setShowGuide((prev) => !prev)}>
                {showGuide ? 'লুকান' : 'বিস্তারিত দেখুন'}
              </button>
            </div>
            {showGuide && (
              <div className="payroll-guide-grid">
                <div className="payroll-guide-item">
                  <b>১. শুক্রবার ও রস্টার ডিউটি বোনাস (+২ দিন)</b>
                  <span>
                    শুক্রবার সবার সাপ্তাহিক ছুটি (Gross-এর মধ্যেই ধরা আছে)। কেউ রস্টার ডিউটি (Weekend Duty) করলে
                    <strong> ওই দিন + আরও ১ দিন = মোট ২ দিনের অতিরিক্ত বেতন</strong> যোগ হবে।
                  </span>
                  <small>উদাহরণ: Gross ৩,০০০ ÷ ৩০ = ১০০ টাকা/দিন → ২টি শুক্রবার ডিউটি (+৪ দিন) = +৪০০ টাকা বোনাস।</small>
                </div>
                <div className="payroll-guide-item">
                  <b>২. Weekend Leave (পরিবর্তিত ছুটি)</b>
                  <span>
                    শুক্রবার ডিউটি বা রস্টারে থাকলে অন্য দিনে <strong>১ দিন paid Weekend Leave</strong> নেওয়া যায় — এতে কোনো বেতন কাটা যাবে না।
                  </span>
                </div>
                <div className="payroll-guide-item">
                  <b>৩. নিট বেতনের সূত্র</b>
                  <span>
                    <strong>Net Salary = Gross + Roster Duty Bonus − (Absent/Unpaid + Tax/Other)</strong>
                  </span>
                  <small>কোনো কর্মীর পুরো হিসাব দেখতে ডানের <strong>Payslip / Breakdown</strong> বাটনে ক্লিক করুন।</small>
                </div>
              </div>
            )}
          </section>

          {isFutureMonth && (
            <div className="payroll-alert info" role="status">
              <i className="fas fa-circle-info"></i>
              <span>Selected month ({month}) has not started yet. Showing projected full salary before attendance data.</span>
            </div>
          )}

          {summary.missing > 0 && (
            <div className="payroll-alert" role="alert">
              <div className="payroll-alert-text">
                <i className="fas fa-triangle-exclamation"></i>
                <span>{summary.missing} employee(s) have no salary master. Their payroll is shown as zero.</span>
              </div>
              <button type="button" className="payroll-alert-btn" onClick={switchToMissingView}>
                View Missing Only
              </button>
            </div>
          )}

          {summary.pendingLateEmployees > 0 && (
            <div className="payroll-alert warn" role="status">
              <div className="payroll-alert-text">
                <i className="fas fa-clock"></i>
                <span>{summary.pendingLateEmployees} employee(s) have pending late approval day(s) currently counted as Absent. Review in Attendance before finalizing.</span>
              </div>
            </div>
          )}

          <section className="payroll-card">
            <header>
              <div>
                <h2>
                  {activeSource === 'finalized'
                    ? 'Finalized Payroll Snapshot'
                    : activeSource === 'draft'
                    ? 'Saved Draft Payroll'
                    : 'Payroll Preview'}
                </h2>
                <p>Fixed 30-day rate (Gross ÷ 30 regardless of 28/29/30/31-day month). Friday is weekly holiday; Friday Roster Duty pays +2 extra days (duty day + 1 extra day) and earns 1 paid Weekend Leave; Unpaid leave is deducted.</p>
              </div>
              <div className="payroll-header-actions">
                {currentRun?.status === 'Draft' && canManage && (
                  <div className="payroll-toggle" role="group" aria-label="Payroll view source">
                    <button
                      type="button"
                      className={activeSource === 'draft' ? 'active' : ''}
                      onClick={() => setViewMode('saved')}
                    >
                      Saved Draft
                    </button>
                    <button
                      type="button"
                      className={activeSource === 'preview' ? 'active' : ''}
                      onClick={() => setViewMode('live')}
                    >
                      Live Preview
                    </button>
                  </div>
                )}
                <span className={`payroll-status ${isFinalized ? 'finalized' : currentRun?.status === 'Draft' ? 'draft' : ''}`}>
                  {statusLabel}
                </span>
              </div>
            </header>

            <div className="payroll-toolbar">
              <div className="payroll-toolbar-left">
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name, ID, or department..."
                  aria-label="Search payroll employees"
                />
                <select
                  value={departmentFilter}
                  onChange={(event) => setDepartmentFilter(event.target.value)}
                  aria-label="Filter by department"
                >
                  <option value="all">All Departments</option>
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                </select>
              </div>
              <div className="payroll-filter-tabs" role="group" aria-label="Filter employees">
                <button
                  type="button"
                  className={filterMode === 'all' ? 'active' : ''}
                  onClick={() => setFilterMode('all')}
                >
                  All ({items.length})
                </button>
                <button
                  type="button"
                  className={filterMode === 'missing' ? 'active' : ''}
                  onClick={() => setFilterMode('missing')}
                >
                  Missing Salary ({summary.missing})
                </button>
                <button
                  type="button"
                  className={filterMode === 'deducted' ? 'active' : ''}
                  onClick={() => setFilterMode('deducted')}
                >
                  Has Deductions
                </button>
                <button
                  type="button"
                  className={filterMode === 'roster' ? 'active' : ''}
                  onClick={() => setFilterMode('roster')}
                >
                  Roster Duty ({summary.rosterEmployees})
                </button>
              </div>
            </div>

            <div className="payroll-table-wrap">
              <table className="payroll-table">
                <thead>
                  <tr>
                    <th>
                      <button type="button" className="payroll-sort-btn" onClick={() => toggleSort('full_name')}>
                        Employee {renderSortIcon('full_name')}
                      </button>
                    </th>
                    <th>
                      <button type="button" className="payroll-sort-btn" onClick={() => toggleSort('gross_salary')}>
                        Gross / Per Day {renderSortIcon('gross_salary')}
                      </button>
                    </th>
                    <th>Present</th>
                    <th>Paid Leave</th>
                    <th>Unpaid Leave</th>
                    <th>
                      <button type="button" className="payroll-sort-btn" onClick={() => toggleSort('absent_days')}>
                        Absent {renderSortIcon('absent_days')}
                      </button>
                    </th>
                    <th>
                      <button type="button" className="payroll-sort-btn" onClick={() => toggleSort('roster_bonus')}>
                        Roster Bonus {renderSortIcon('roster_bonus')}
                      </button>
                    </th>
                    <th>
                      <button type="button" className="payroll-sort-btn" onClick={() => toggleSort('deductions')}>
                        Deductions {renderSortIcon('deductions')}
                      </button>
                    </th>
                    <th>
                      <button type="button" className="payroll-sort-btn" onClick={() => toggleSort('net_salary')}>
                        Net Salary {renderSortIcon('net_salary')}
                      </button>
                    </th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan="10" className="payroll-empty">Loading...</td></tr>
                  ) : filteredItems.length === 0 ? (
                    <tr><td colSpan="10" className="payroll-empty">No matching payroll records.</td></tr>
                  ) : filteredItems.map((item) => {
                    const employee = employees.find((row) => row.id === item.user_id);
                    const fixedDed = (Number(item.tax_deduction) || 0) + (Number(item.other_deduction) || 0);
                    const unpaidDed = Number(item.unpaid_deduction) || 0;
                    const totalDed = unpaidDed + fixedDed;
                    const preJoinDays = Number(item.details?.pre_joining_days) || 0;
                    const pendingLateDays = Number(item.details?.pending_late_days) || 0;
                    const weekendDutyDays = getRosterDutyDays(item);
                    const rosterBonus = getRosterDutyBonus(item);
                    const rosterBonusDays = getRosterBonusDays(item);
                    return (
                      <tr key={item.user_id}>
                        <td>
                          <div className="payroll-emp-cell">
                            <strong>{item.full_name}</strong>
                            {item.details?.missing_salary && (
                              <span className="payroll-badge warn">No Salary</span>
                            )}
                          </div>
                          <small>
                            {item.employee_id || '—'}{item.department ? ` • ${item.department}` : ''}
                            {weekendDutyDays > 0 ? ` • ${weekendDutyDays} Fri duty` : ''}
                          </small>
                        </td>
                        <td>
                          <strong>{formatMoney(item.gross_salary)}</strong>
                          <small>{formatMoney(item.per_day_salary)}/day</small>
                        </td>
                        <td>
                          {formatDays(item.present_days)}
                          {Number(item.working_days) > 0 && <small>/ {formatDays(item.working_days)} work</small>}
                        </td>
                        <td>{formatDays(item.paid_leave_days)}</td>
                        <td>{formatDays(item.unpaid_leave_days)}</td>
                        <td>
                          {formatDays(item.absent_days)}
                          {pendingLateDays > 0 && (
                            <small className="payroll-pending-note">{pendingLateDays} pending late</small>
                          )}
                          {preJoinDays > 0 && <small>+{formatDays(preJoinDays)} pre-join</small>}
                        </td>
                        <td>
                          {rosterBonus > 0 ? (
                            <>
                              <strong className="payroll-bonus">+{formatMoney(rosterBonus)}</strong>
                              <small>{formatDays(weekendDutyDays)} duty → +{formatDays(rosterBonusDays)} d</small>
                            </>
                          ) : (
                            <span className="payroll-muted">—</span>
                          )}
                        </td>
                        <td>
                          <strong className={totalDed > 0 ? 'payroll-ded' : ''}>{formatMoney(totalDed)}</strong>
                          {totalDed > 0 && (
                            <small>
                              Unpaid: {formatMoney(unpaidDed)}
                              {fixedDed > 0 ? ` • Tax/Oth: ${formatMoney(fixedDed)}` : ''}
                            </small>
                          )}
                        </td>
                        <td className="payroll-net">{formatMoney(item.net_salary)}</td>
                        <td>
                          <div className="payroll-row-actions">
                            <button
                              type="button"
                              className="payslip-btn"
                              onClick={() => handleOpenPayslip(item)}
                            >
                              {currentRun && activeSource !== 'preview' ? 'Payslip' : 'Breakdown'}
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => openSalaryEditor(employee || item, item.details || {})}
                              >
                                {item.details?.missing_salary ? 'Set Salary' : 'Edit Salary'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {!loading && filteredItems.length > 0 && (
                  <tfoot>
                    <tr className="payroll-total-row">
                      <td>Total ({filteredItems.length})</td>
                      <td>{formatMoney(tableTotals.gross)}</td>
                      <td>{formatDays(tableTotals.present)}</td>
                      <td>{formatDays(tableTotals.paidLeave)}</td>
                      <td>{formatDays(tableTotals.unpaidLeave)}</td>
                      <td>{formatDays(tableTotals.absent)}</td>
                      <td className="payroll-bonus">{tableTotals.rosterBonus > 0 ? `+${formatMoney(tableTotals.rosterBonus)}` : '—'}</td>
                      <td className="payroll-ded">{formatMoney(tableTotals.deductions)}</td>
                      <td className="payroll-net">{formatMoney(tableTotals.net)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        </>
      )}

      {canManage && activeTab === 'salaries' && (
        <section className="payroll-card payroll-salary-tab">
          <header>
            <div>
              <h2>Employee Salary Master</h2>
              <p>Set up or revise basic salary, allowances, and fixed deductions in one place.</p>
            </div>
            <span className={`payroll-status ${salaryMissingCount > 0 ? 'draft' : 'finalized'}`}>
              {salaryMissingCount > 0 ? `${salaryMissingCount} Missing` : 'All Configured'}
            </span>
          </header>

          <div className="payroll-toolbar">
            <div className="payroll-toolbar-left">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, ID, or department..."
                aria-label="Search salary setup employees"
              />
              <select
                value={departmentFilter}
                onChange={(event) => setDepartmentFilter(event.target.value)}
                aria-label="Filter salary setup by department"
              >
                <option value="all">All Departments</option>
                {departments.map((dept) => (
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>
            </div>
            <div className="payroll-filter-tabs" role="group" aria-label="Filter salary setup">
              <button
                type="button"
                className={filterMode !== 'missing' ? 'active' : ''}
                onClick={() => setFilterMode('all')}
              >
                All ({employees.length})
              </button>
              <button
                type="button"
                className={filterMode === 'missing' ? 'active' : ''}
                onClick={() => setFilterMode('missing')}
              >
                Missing Only ({salaryMissingCount})
              </button>
            </div>
          </div>

          <div className="payroll-table-wrap">
            <table className="payroll-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Effective From</th>
                  <th>Basic</th>
                  <th>Allowances</th>
                  <th>Gross</th>
                  <th>Fixed Ded.</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="8" className="payroll-empty">Loading...</td></tr>
                ) : filteredSalaryRows.length === 0 ? (
                  <tr><td colSpan="8" className="payroll-empty">No matching employees.</td></tr>
                ) : filteredSalaryRows.map((emp) => {
                  const basic = Number(emp.basic_salary) || 0;
                  const allowances =
                    (Number(emp.house_rent) || 0) +
                    (Number(emp.medical_allowance) || 0) +
                    (Number(emp.transport_allowance) || 0) +
                    (Number(emp.other_allowance) || 0);
                  const gross = basic + allowances;
                  const fixedDed = (Number(emp.tax_deduction) || 0) + (Number(emp.other_deduction) || 0);
                  return (
                    <tr key={emp.id}>
                      <td>
                        <strong>{emp.full_name}</strong>
                        <small>{emp.employee_id || '—'}{emp.department ? ` • ${emp.department}` : ''}</small>
                      </td>
                      <td>{emp.effective_from ? String(emp.effective_from).slice(0, 10) : '—'}</td>
                      <td>{formatMoney(basic)}</td>
                      <td>{formatMoney(allowances)}</td>
                      <td className="payroll-net">{formatMoney(gross)}</td>
                      <td>{formatMoney(fixedDed)}</td>
                      <td>
                        {emp.salary_id ? (
                          <span className="payroll-badge ok">Set</span>
                        ) : (
                          <span className="payroll-badge warn">Missing</span>
                        )}
                      </td>
                      <td>
                        <button type="button" onClick={() => openSalaryEditor(emp)}>
                          {emp.salary_id ? 'Edit Salary' : 'Set Salary'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal
        show={Boolean(salaryEditor)}
        onHide={() => { if (!saving) setSalaryEditor(null); }}
        backdrop={saving ? 'static' : true}
        keyboard={!saving}
        centered
      >
        <Modal.Header closeButton={!saving}>
          <Modal.Title>Salary Master — {salaryEditor?.full_name}</Modal.Title>
        </Modal.Header>
        <form onSubmit={handleSaveSalary}>
          <Modal.Body>
            {editorEffectiveInFinalizedMonth && (
              <div className="payroll-modal-note" role="alert">
                <i className="fas fa-lock"></i>
                <span>The selected effective month is finalized. Its saved snapshot will remain unchanged unless you pick a future effective date.</span>
              </div>
            )}

            <div className="payroll-quick-split">
              <label>
                Quick Auto-Split from Gross Salary
                <div className="payroll-quick-split-row">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 30000"
                    value={quickGross}
                    onChange={(event) => setQuickGross(event.target.value)}
                  />
                  <button type="button" onClick={applyQuickGrossSplit}>
                    Auto Split
                  </button>
                </div>
                <small>50% Basic • 25% House • 10% Medical • 10% Transport • 5% Other</small>
              </label>
            </div>

            <div className="payroll-form-grid">
              <label>
                Effective From
                <input
                  type="date"
                  value={salaryEditor?.effective_from || ''}
                  onChange={(event) => setSalaryEditor((prev) => ({ ...prev, effective_from: event.target.value }))}
                  required
                />
              </label>
              {salaryFields.map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={salaryEditor?.[key] ?? 0}
                    onChange={(event) => setSalaryEditor((prev) => ({ ...prev, [key]: event.target.value }))}
                    required
                  />
                </label>
              ))}
            </div>
            <div className="payroll-editor-preview">
              <div><span>Gross Salary</span><strong>{formatMoney(editorTotals.gross)}</strong></div>
              <div><span>Fixed Deductions</span><strong>{formatMoney(editorTotals.fixedDeductions)}</strong></div>
              <div><span>Estimated Base Net</span><strong className="payroll-net">{formatMoney(Math.max(0, editorTotals.gross - editorTotals.fixedDeductions))}</strong></div>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setSalaryEditor(null)} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Salary'}</Button>
          </Modal.Footer>
        </form>
      </Modal>

      <Modal
        show={Boolean(payslip)}
        onHide={() => setPayslip(null)}
        size="lg"
        centered
        dialogClassName="payroll-payslip-modal"
      >
        <Modal.Header closeButton className="no-print">
          <Modal.Title>Payslip — {payslip?.full_name || ''}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {payslipLoading || payslip?.loading ? (
            <div className="payroll-empty">Loading payslip...</div>
          ) : payslip && (
            <div className="payroll-payslip-sheet">
              <div className="payroll-payslip-head">
                <div>
                  <h3>Monthly Payslip</h3>
                  <p>{extractRunMonth(payslip.payroll_month)} • {payslip.run_status}</p>
                </div>
                <span className={`payroll-status ${payslip.run_status === 'Finalized' ? 'finalized' : 'draft'}`}>
                  {payslip.run_status}
                </span>
              </div>

              <div className="payroll-payslip-meta">
                <div><span>Employee</span><strong>{payslip.full_name}</strong></div>
                <div><span>Employee ID</span><strong>{payslip.employee_id || '—'}</strong></div>
                <div><span>Department</span><strong>{payslip.department || '—'}</strong></div>
                <div><span>Designation</span><strong>{payslip.designation || '—'}</strong></div>
              </div>

              <div className="payroll-payslip-grid">
                <div className="payroll-payslip-box">
                  <h4>Earnings</h4>
                  <ul>
                    {earningKeys.some((k) => payslip.details?.[k] !== undefined) ? (
                      <>
                        <li><span>Basic Salary</span><strong>{formatMoney(payslip.details?.basic_salary)}</strong></li>
                        <li><span>House Rent</span><strong>{formatMoney(payslip.details?.house_rent)}</strong></li>
                        <li><span>Medical Allowance</span><strong>{formatMoney(payslip.details?.medical_allowance)}</strong></li>
                        <li><span>Transport Allowance</span><strong>{formatMoney(payslip.details?.transport_allowance)}</strong></li>
                        <li><span>Other Allowance</span><strong>{formatMoney(payslip.details?.other_allowance)}</strong></li>
                      </>
                    ) : (
                      <li><span>Monthly Gross (Legacy Run)</span><strong>{formatMoney(payslip.gross_salary)}</strong></li>
                    )}
                    {getRosterDutyBonus(payslip) > 0 && (
                      <li className="bonus-row">
                        <span>
                          Friday Roster Duty Bonus ({formatDays(getRosterDutyDays(payslip))} duty × {Number(payslip.details?.roster_duty_multiplier) || 2} days)
                        </span>
                        <strong>+{formatMoney(getRosterDutyBonus(payslip))}</strong>
                      </li>
                    )}
                    <li className="total">
                      <span>{getRosterDutyBonus(payslip) > 0 ? 'Total Earnings' : 'Gross Salary'}</span>
                      <strong>{formatMoney((Number(payslip.gross_salary) || 0) + getRosterDutyBonus(payslip))}</strong>
                    </li>
                  </ul>
                </div>

                <div className="payroll-payslip-box">
                  <h4>Deductions</h4>
                  <ul>
                    <li><span>Unpaid / Absent ({formatDays((Number(payslip.absent_days) || 0) + (Number(payslip.unpaid_leave_days) || 0) + (Number(payslip.details?.pre_joining_days) || 0))} d)</span><strong>{formatMoney(payslip.unpaid_deduction)}</strong></li>
                    <li><span>Tax Deduction</span><strong>{formatMoney(payslip.tax_deduction)}</strong></li>
                    <li><span>Other Deduction</span><strong>{formatMoney(payslip.other_deduction)}</strong></li>
                    <li className="total"><span>Total Deductions</span><strong>{formatMoney(getTotalDeduction(payslip))}</strong></li>
                  </ul>
                </div>
              </div>

              <div className="payroll-payslip-attendance">
                <span>Calendar Days: <strong>{payslip.calendar_days}</strong></span>
                <span>Rate Basis: <strong>Gross ÷ {payslip.details?.per_day_divisor || 30}</strong></span>
                <span>Working Days: <strong>{formatDays(payslip.working_days)}</strong></span>
                <span>Present: <strong>{formatDays(payslip.present_days)}</strong></span>
                <span>Paid Leave: <strong>{formatDays(payslip.paid_leave_days)}</strong></span>
                <span>Unpaid Leave: <strong>{formatDays(payslip.unpaid_leave_days)}</strong></span>
                <span>Absent: <strong>{formatDays(payslip.absent_days)}</strong></span>
                <span>Per Day: <strong>{formatMoney(payslip.per_day_salary)}</strong></span>
                {getRosterDutyBonus(payslip) > 0 && (
                  <span className="roster-chip">
                    Roster Duty: <strong>{formatDays(getRosterDutyDays(payslip))} d (+{formatDays(getRosterBonusDays(payslip))} d extra)</strong>
                  </span>
                )}
                {getRosterDutyDates(payslip).length > 0 && (
                  <span className="roster-dates">
                    Duty Dates: <strong>{getRosterDutyDates(payslip).join(', ')}</strong>
                  </span>
                )}
              </div>

              <div className="payroll-payslip-formula">
                <span>সহজ হিসাব:</span>
                <strong>
                  Gross ({formatMoney(payslip.gross_salary)})
                  {getRosterDutyBonus(payslip) > 0 ? ` + Roster Bonus (${formatMoney(getRosterDutyBonus(payslip))})` : ''}
                  {` − Deductions (${formatMoney(getTotalDeduction(payslip))})`}
                  {` = ${formatMoney(payslip.net_salary)}`}
                </strong>
              </div>

              <div className="payroll-payslip-net">
                <span>Net Payable Salary</span>
                <strong>{formatMoney(payslip.net_salary)}</strong>
              </div>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer className="no-print">
          <Button variant="secondary" onClick={() => setPayslip(null)}>Close</Button>
          {!payslipLoading && payslip && !payslip.loading && (
            <Button variant="primary" onClick={() => window.print()}>
              <i className="fas fa-print me-2"></i>Print Payslip
            </Button>
          )}
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default Payroll;
