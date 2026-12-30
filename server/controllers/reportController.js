const pool = require('../utilities/db');
const { resolvePermission } = require('../utilities/permissionRegistry');
const {
  isValidIsoDate,
  getDateRange,
  getDhakaDateString,
  getDhakaDayName,
  isFridayWeeklyOff,
  ROSTER_DUTY_EXTRA_DAYS_PER_DUTY,
  buildLeaveMap,
  evaluateLeaveDayAllocation,
} = require('../utilities/payrollCalculation');
const {
  ensureWeekendLeaveType,
  isWeekendLeaveName,
} = require('../utilities/leaveUtils');
const {
  ensureWeekendDutyRosterTable,
  ensureLateApprovalColumns,
  getAttendanceSettings,
  resolveDisplayAttendance,
  getShiftMinutes,
} = require('../utilities/attendanceCalculator');
const { ensureEmployeeExemptionColumns } = require('../utilities/employeeExemptions');

const computeShiftMinutesFallback = (startTime, endTime, fallback = 540) => {
  const toMin = (t) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const s = toMin(startTime);
  const e = toMin(endTime);
  if (s === null || e === null) return fallback;
  const diff = e >= s ? e - s : 1440 - s + e;
  return diff > 0 ? diff : fallback;
};

const ALLOWED_STATUSES = ['Approved', 'Pending', 'Primary Approved', 'Rejected', 'All'];

const roundHalf = (value) => Math.round((Number(value) || 0) * 2) / 2;
const round1 = (value) => Math.round((Number(value) || 0) * 10) / 10;

const parsePositiveInt = (raw) => {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

const toIsoDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());
  return match ? match[1] : null;
};

const diffDaysUtc = (startIso, endIso) => {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  return (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000;
};

const getDhakaMonthBounds = () => {
  const today = getDhakaDateString(new Date());
  const [y, m] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    today,
    year: y,
    startDate: `${y}-${String(m).padStart(2, '0')}-01`,
    endDate: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
};

const isHalfDayLeave = (row) =>
  Number(row.leave_type_id) === 3 || Boolean(String(row.half_day_period || '').trim());

/**
 * Counts working days inside [startIso, endIso] using Asia/Dhaka weekday names,
 * skipping the employee's weekly off-day unless the employee is rostered for
 * Friday duty on that date. Returns both total days and per-month buckets.
 */
const countClippedLeaveDays = (startIso, endIso, weeklyOffDay, rosteredSet) => {
  if (!startIso || !endIso || startIso > endIso) {
    return { total: 0, byMonth: {} };
  }
  const normalizedOff = String(weeklyOffDay || 'Friday').trim().toLowerCase();
  const byMonth = {};
  let total = 0;
  for (const dateStr of getDateRange(startIso, endIso)) {
    const dayName = getDhakaDayName(dateStr).toLowerCase();
    const isOff = normalizedOff && dayName === normalizedOff;
    if (isOff && !(rosteredSet && rosteredSet.has(dateStr))) {
      continue;
    }
    total += 1;
    const ym = dateStr.slice(0, 7);
    byMonth[ym] = (byMonth[ym] || 0) + 1;
  }
  return { total, byMonth };
};

/**
 * Unified Monthly Attendance & Leave Report Controller
 * Combines attendance_daily_summary, leave_requests, weekend_duty_roster,
 * leave_entitlements, late approvals, work hours, early exits, and roster
 * duty bonuses into one comprehensive, Asia/Dhaka-safe API response.
 */
const getLeaveSummaryReport = async (req, res) => {
  try {
    // 1. Permission Check (aligned with AttendanceHub)
    const isGlobalReportViewer = [
      'system.all_access',
      'all_access',
      'attendance.manage',
      'leave.manage',
    ].some((perm) => resolvePermission(req.user, perm));
    const canViewLeaveReport =
      isGlobalReportViewer ||
      ['reports.view', 'attendance.view'].some((perm) => resolvePermission(req.user, perm));
    if (!canViewLeaveReport) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    // 2. Parse & Validate Query Parameters
    const rawEmpId = String(req.query?.employee_id ?? '').trim();
    let employeeId = null;
    if (rawEmpId) {
      employeeId = parsePositiveInt(rawEmpId);
      if (!employeeId) {
        return res.status(400).json({ message: 'Invalid employee_id parameter.' });
      }
    }

    const department = String(req.query?.department ?? '').trim();
    const rawStatus = String(req.query?.status ?? 'Approved').trim() || 'Approved';
    const statusFilter = ALLOWED_STATUSES.find((s) => s.toLowerCase() === rawStatus.toLowerCase());
    if (!statusFilter) {
      return res.status(400).json({ message: 'Invalid status filter.' });
    }

    const dhakaBounds = getDhakaMonthBounds();
    const rawStart = String(req.query?.start_date ?? '').trim();
    const rawEnd = String(req.query?.end_date ?? '').trim();
    const startDate = rawStart || dhakaBounds.startDate;
    const endDate = rawEnd || dhakaBounds.endDate;

    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
      return res.status(400).json({ message: 'Invalid date range.' });
    }
    if (endDate < startDate) {
      return res.status(400).json({ message: 'End date must be on or after start date.' });
    }
    if (diffDaysUtc(startDate, endDate) > 366) {
      return res.status(400).json({ message: 'Date range must be within 366 days.' });
    }

    const balanceYear = Number(endDate.slice(0, 4));
    const dhakaToday = dhakaBounds.today;
    const isFuturePeriod = startDate > dhakaToday;
    const effectiveEnd = isFuturePeriod ? null : (endDate < dhakaToday ? endDate : dhakaToday);
    const periodDates = isFuturePeriod ? [] : getDateRange(startDate, effectiveEnd);

    // Ensure schema idempotently (zero-manual-step, cached per pool)
    await Promise.all([
      ensureWeekendLeaveType(pool).catch(() => null),
      ensureWeekendDutyRosterTable().catch(() => null),
      ensureLateApprovalColumns().catch(() => null),
      ensureEmployeeExemptionColumns(pool).catch(() => null),
    ]);

    // 3. Fetch Metadata & Settings
    const [empResult, typeResult, settings] = await Promise.all([
      pool.query(
        `SELECT id, full_name, employee_id, department, designation, weekly_off, status,
                office_start_time, office_end_time, grace_period_minutes,
                leave_approver_id, final_leave_approver_id, reporting_manager,
                TO_CHAR(joining_date, 'YYYY-MM-DD') AS joining_date
           FROM users
          WHERE LOWER(COALESCE(status, 'active')) = 'active'
            AND COALESCE(exclude_from_attendance, FALSE) = FALSE
          ORDER BY full_name ASC`
      ),
      pool.query(
        `SELECT id, name, COALESCE(is_paid, CASE WHEN LOWER(BTRIM(name)) = 'unpaid' THEN FALSE ELSE TRUE END) AS is_paid
           FROM leave_types
          ORDER BY id ASC`
      ),
      typeof getAttendanceSettings === 'function'
        ? getAttendanceSettings().catch(() => ({
            officeStartTime: '09:00',
            officeEndTime: '18:00',
            gracePeriodMinutes: 15,
          }))
        : Promise.resolve({
            officeStartTime: '09:00',
            officeEndTime: '18:00',
            gracePeriodMinutes: 15,
          }),
    ]);

    const viewerId = Number(req.user?.id || 0);
    const viewerName = String(req.user?.full_name || '').trim().toLowerCase();
    const employeesList = isGlobalReportViewer
      ? empResult.rows
      : empResult.rows.filter((emp) => {
          const isPrimaryApprover = viewerId && Number(emp.leave_approver_id) === viewerId;
          const isFinalApprover = viewerId && Number(emp.final_leave_approver_id) === viewerId;
          const isReportingBoss =
            Boolean(viewerName) &&
            String(emp.reporting_manager || '').trim().toLowerCase() === viewerName;
          return isPrimaryApprover || isFinalApprover || isReportingBoss;
        });
    const leaveTypes = typeResult.rows.map((lt) => ({
      id: lt.id,
      name: lt.name,
      is_paid: lt.is_paid !== false && String(lt.name || '').trim().toLowerCase() !== 'unpaid',
    }));
    const leaveTypeById = new Map(leaveTypes.map((lt) => [Number(lt.id), lt]));
    const weekendLeaveType = leaveTypes.find((lt) => isWeekendLeaveName(lt.name)) || null;

    const deptSet = new Set();
    employeesList.forEach((emp) => {
      const d = String(emp.department || '').trim();
      if (d) deptSet.add(d);
    });
    const departments = Array.from(deptSet).sort((a, b) => a.localeCompare(b));

    const scopeUsers = employeesList.filter((emp) => {
      if (employeeId && Number(emp.id) !== employeeId) return false;
      if (department && String(emp.department || '').trim().toLowerCase() !== department.toLowerCase()) return false;
      return true;
    });
    const scopeUserIds = scopeUsers.map((emp) => Number(emp.id)).filter(Boolean);

    // 4. Build Parameterized Main Leave Query (respects user-selected status filter)
    const params = [];
    let paramIdx = 1;
    let leaveQuery = `
      SELECT lr.id,
             lr.user_id,
             lr.leave_type_id,
             TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
             lr.half_day_period,
             lr.reason,
             lr.status,
             TO_CHAR(lr.applied_at, 'YYYY-MM-DD') AS applied_at,
             lt.name AS leave_type_name,
             COALESCE(lt.is_paid, CASE WHEN LOWER(BTRIM(lt.name)) = 'unpaid' THEN FALSE ELSE TRUE END) AS is_paid,
             u.full_name,
             u.employee_id,
             u.designation,
             u.department,
             u.weekly_off,
             pa.full_name AS primary_approver_name,
             fa.full_name AS final_approver_name
        FROM leave_requests lr
        JOIN users u ON lr.user_id = u.id
        LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
        LEFT JOIN users pa ON lr.primary_approved_by = pa.id
        LEFT JOIN users fa ON lr.approved_by = fa.id
       WHERE 1=1
    `;

    if (statusFilter !== 'All') {
      leaveQuery += ` AND LOWER(COALESCE(lr.status, '')) = LOWER($${paramIdx++})`;
      params.push(statusFilter);
    }
    if (!isGlobalReportViewer) {
      leaveQuery += ` AND lr.user_id = ANY($${paramIdx++}::int[])`;
      params.push(scopeUserIds);
    }
    if (employeeId) {
      leaveQuery += ` AND lr.user_id = $${paramIdx++}`;
      params.push(employeeId);
    } else {
      leaveQuery += ` AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE`;
    }
    if (department) {
      leaveQuery += ` AND LOWER(BTRIM(COALESCE(u.department, ''))) = LOWER(BTRIM($${paramIdx++}))`;
      params.push(department);
    }
    leaveQuery += ` AND lr.end_date >= $${paramIdx++}::date`;
    params.push(startDate);
    leaveQuery += ` AND lr.start_date <= $${paramIdx++}::date`;
    params.push(endDate);
    leaveQuery += ` ORDER BY u.full_name ASC, lr.start_date ASC, lr.id ASC`;

    const safeEmpty = Promise.resolve({ rows: [] });
    const needSeparateApprovedLeaves = statusFilter !== 'Approved';

    // 5. Batched Queries (zero N+1)
    const [
      reportResult,
      approvedLeavesExtraResult,
      attendanceResult,
      rosterResult,
      dutyAttendanceResult,
      entitlementResult,
      wlYearReqResult,
    ] = await Promise.all([
      pool.query(leaveQuery, params),
      needSeparateApprovedLeaves && scopeUserIds.length && !isFuturePeriod && effectiveEnd
        ? pool.query(
            `SELECT lr.user_id,
                    lr.leave_type_id,
                    TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
                    TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
                    lr.half_day_period,
                    lt.name AS leave_type_name,
                    COALESCE(lt.is_paid, CASE WHEN LOWER(BTRIM(lt.name)) = 'unpaid' THEN FALSE ELSE TRUE END) AS is_paid
               FROM leave_requests lr
               LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
              WHERE lr.user_id = ANY($1::int[])
                AND LOWER(COALESCE(lr.status, '')) = 'approved'
                AND lr.end_date >= $2::date
                AND lr.start_date <= $3::date`,
            [scopeUserIds, startDate, effectiveEnd]
          ).catch(() => ({ rows: [] }))
        : safeEmpty,
      scopeUserIds.length && !isFuturePeriod && effectiveEnd
        ? pool.query(
            `SELECT s.user_id,
                    TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS date_str,
                    s.status,
                    s.first_in,
                    s.last_out,
                    s.total_punches,
                    s.work_minutes,
                    s.late_minutes,
                    s.early_exit_minutes,
                    s.late_approval_status,
                    s.late_reason,
                    s.is_manually_adjusted
               FROM attendance_daily_summary s
              WHERE s.user_id = ANY($1::int[])
                AND s.attendance_date >= $2::date
                AND s.attendance_date <= $3::date
              ORDER BY s.attendance_date ASC`,
            [scopeUserIds, startDate, effectiveEnd]
          ).catch(() => ({ rows: [] }))
        : safeEmpty,
      scopeUserIds.length
        ? pool.query(
            `SELECT user_id,
                    TO_CHAR(duty_date, 'YYYY-MM-DD') AS duty_date,
                    shift_start,
                    shift_end
               FROM weekend_duty_roster
              WHERE user_id = ANY($1::int[])
                AND EXTRACT(DOW FROM duty_date) = 5
                AND (
                  (duty_date >= $2::date AND duty_date <= $3::date)
                  OR EXTRACT(YEAR FROM duty_date) = $4::int
                )`,
            [scopeUserIds, startDate, endDate, balanceYear]
          ).catch(() => ({ rows: [] }))
        : safeEmpty,
      scopeUserIds.length
        ? pool.query(
            `SELECT user_id, TO_CHAR(attendance_date, 'YYYY-MM-DD') AS duty_date
               FROM attendance_daily_summary
              WHERE user_id = ANY($1::int[])
                AND status IN ('Weekend Duty', 'Overtime')
                AND EXTRACT(DOW FROM attendance_date) = 5
                AND EXTRACT(YEAR FROM attendance_date) = $2::int`,
            [scopeUserIds, balanceYear]
          ).catch(() => ({ rows: [] }))
        : safeEmpty,
      scopeUserIds.length
        ? pool.query(
            `SELECT user_id, leave_type_id, total_days
               FROM leave_entitlements
              WHERE user_id = ANY($1::int[])
                AND year = $2::int`,
            [scopeUserIds, balanceYear]
          ).catch(() => ({ rows: [] }))
        : safeEmpty,
      scopeUserIds.length && weekendLeaveType
        ? pool.query(
            `SELECT lr.user_id,
                    TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
                    TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
                    lr.half_day_period,
                    lr.leave_type_id,
                    lr.status
               FROM leave_requests lr
              WHERE lr.user_id = ANY($1::int[])
                AND lr.leave_type_id = $2::int
                AND LOWER(COALESCE(lr.status, '')) <> 'rejected'
                AND EXTRACT(YEAR FROM lr.start_date) = $3::int`,
            [scopeUserIds, Number(weekendLeaveType.id), balanceYear]
          ).catch(() => ({ rows: [] }))
        : safeEmpty,
    ]);

    // 6. Build Per-User Lookup Maps
    const rosteredDatesByUser = new Map();
    const rosterShiftByUserDate = new Map();
    const earnedFridaysByUser = new Map();
    const weeklyOffByUser = new Map();
    employeesList.forEach((emp) => {
      weeklyOffByUser.set(Number(emp.id), emp.weekly_off || 'Friday');
    });

    for (const row of rosterResult.rows) {
      const uid = Number(row.user_id);
      const d = toIsoDateOnly(row.duty_date);
      if (!d) continue;
      if (!rosteredDatesByUser.has(uid)) rosteredDatesByUser.set(uid, new Set());
      rosteredDatesByUser.get(uid).add(d);
      if (row.shift_start || row.shift_end) {
        rosterShiftByUserDate.set(`${uid}_${d}`, {
          shift_start: row.shift_start,
          shift_end: row.shift_end,
        });
      }
      if (d.startsWith(`${balanceYear}-`)) {
        if (!earnedFridaysByUser.has(uid)) earnedFridaysByUser.set(uid, new Set());
        earnedFridaysByUser.get(uid).add(d);
      }
    }

    for (const row of dutyAttendanceResult.rows) {
      const uid = Number(row.user_id);
      const d = toIsoDateOnly(row.duty_date);
      if (!d) continue;
      if (!earnedFridaysByUser.has(uid)) earnedFridaysByUser.set(uid, new Set());
      earnedFridaysByUser.get(uid).add(d);
    }

    const quotaTotalByUser = new Map();
    for (const row of entitlementResult.rows) {
      const uid = Number(row.user_id);
      const days = Number(row.total_days) || 0;
      if (weekendLeaveType && Number(row.leave_type_id) === Number(weekendLeaveType.id)) continue;
      quotaTotalByUser.set(uid, roundHalf((quotaTotalByUser.get(uid) || 0) + days));
    }

    const wlUsedByUser = new Map();
    for (const row of wlYearReqResult.rows) {
      const uid = Number(row.user_id);
      const s = toIsoDateOnly(row.start_date);
      const e = toIsoDateOnly(row.end_date) || s;
      const wOff = weeklyOffByUser.get(uid) || 'Friday';
      const d = isHalfDayLeave(row) ? 0.5 : countClippedLeaveDays(s, e, wOff, null).total;
      const st = String(row.status || '').trim().toLowerCase();
      if (st === 'approved' || st === 'pending' || st === 'primary approved') {
        const entry = wlUsedByUser.get(uid) || { used: 0, pending: 0 };
        if (st === 'approved') entry.used = roundHalf(entry.used + d);
        else entry.pending = roundHalf(entry.pending + d);
        wlUsedByUser.set(uid, entry);
      }
    }

    const attendanceByUser = new Map();
    for (const row of attendanceResult.rows) {
      const uid = Number(row.user_id);
      const d = toIsoDateOnly(row.date_str);
      if (!d) continue;
      if (!attendanceByUser.has(uid)) attendanceByUser.set(uid, new Map());
      attendanceByUser.get(uid).set(d, row);
    }

    const approvedLeavesSource = needSeparateApprovedLeaves
      ? approvedLeavesExtraResult.rows
      : reportResult.rows.filter(
          (r) => String(r.status || '').trim().toLowerCase() === 'approved'
        );
    const approvedLeavesByUser = new Map();
    for (const row of approvedLeavesSource) {
      const uid = Number(row.user_id);
      if (!approvedLeavesByUser.has(uid)) approvedLeavesByUser.set(uid, []);
      approvedLeavesByUser.get(uid).push(row);
    }

    // 7. Initialize Entry for EVERY active employee in scope
    const summaryMap = new Map();
    const grandTypeCounts = {};
    leaveTypes.forEach((lt) => {
      grandTypeCounts[lt.id] = 0;
    });

    for (const emp of scopeUsers) {
      const uid = Number(emp.id);
      const earnedCount = earnedFridaysByUser.get(uid)?.size || 0;
      const wlStat = wlUsedByUser.get(uid) || { used: 0, pending: 0 };
      const typeCounts = {};
      leaveTypes.forEach((lt) => {
        typeCounts[lt.id] = 0;
      });
      summaryMap.set(uid, {
        user_id: uid,
        name: emp.full_name,
        emp_id: emp.employee_id || '',
        department: emp.department || '',
        designation: emp.designation || '',
        joining_date: toIsoDateOnly(emp.joining_date),
        // Attendance metrics
        working_days: 0,
        physical_present_days: 0,
        present_on_time_days: 0,
        holiday_days: 0,
        absent_days: 0,
        late_count: 0,
        approved_late_count: 0,
        unapproved_late_count: 0,
        pending_late_count: 0,
        total_late_minutes: 0,
        early_exit_count: 0,
        total_early_exit_minutes: 0,
        total_work_minutes: 0,
        total_extra_work_minutes: 0,
        avg_work_minutes: 0,
        worked_days_for_avg: 0,
        weekend_duty_days: 0,
        weekend_duty_dates: [],
        roster_bonus_days: 0,
        missed_roster_days: 0,
        pre_joining_days: 0,
        approved_paid_leave_days: 0,
        approved_unpaid_leave_days: 0,
        deductible_days: 0,
        net_balance_days: 0,
        attendance_rate: 0,
        // Leave metrics (backward-compatible with original leave-report contract)
        total_days: 0,
        paid_days: 0,
        unpaid_days: 0,
        leave_count: 0,
        quota_total: quotaTotalByUser.has(uid) ? quotaTotalByUser.get(uid) : null,
        weekend_leave_earned: earnedCount,
        weekend_leave_used: wlStat.used,
        weekend_leave_pending: wlStat.pending,
        weekend_leave_remaining: Math.max(0, roundHalf(earnedCount - wlStat.used - wlStat.pending)),
        type_counts: typeCounts,
        records: [],
        attendance_records: [],
      });
    }

    // 8. Aggregate Leave Requests (for Leave Breakdown & Leave Details)
    const monthlyMap = new Map();
    const ensureMonthBucket = (ym) => {
      let bucket = monthlyMap.get(ym);
      if (!bucket) {
        bucket = {
          month: ym,
          total: 0,
          paid: 0,
          unpaid: 0,
          working_days: 0,
          present: 0,
          absent: 0,
          late_count: 0,
          holiday: 0,
          paid_leave: 0,
          unpaid_leave: 0,
          weekend_duty: 0,
        };
        monthlyMap.set(ym, bucket);
      }
      return bucket;
    };

    let grandTotalDays = 0;
    let totalPaidDays = 0;
    let totalUnpaidDays = 0;

    for (const r of reportResult.rows) {
      const uid = Number(r.user_id);
      const entry = summaryMap.get(uid);
      if (!entry) continue;

      const rawStart = toIsoDateOnly(r.start_date);
      const rawEnd = toIsoDateOnly(r.end_date) || rawStart;
      if (!rawStart || !rawEnd) continue;

      const clippedStart = rawStart < startDate ? startDate : rawStart;
      const clippedEnd = rawEnd > endDate ? endDate : rawEnd;
      if (clippedStart > clippedEnd) continue;

      const wOff = r.weekly_off || 'Friday';
      const rosteredSet = rosteredDatesByUser.get(uid) || null;
      const halfDay = isHalfDayLeave(r);
      const typeInfo = leaveTypeById.get(Number(r.leave_type_id));
      const isPaid = typeInfo
        ? typeInfo.is_paid
        : r.is_paid !== false && String(r.leave_type_name || '').trim().toLowerCase() !== 'unpaid';

      let dCount = 0;
      let byMonth = {};
      if (halfDay) {
        dCount = 0.5;
        byMonth[clippedStart.slice(0, 7)] = 0.5;
      } else {
        const calc = countClippedLeaveDays(clippedStart, clippedEnd, wOff, rosteredSet);
        dCount = calc.total;
        byMonth = calc.byMonth;
      }

      if (dCount <= 0) continue;

      entry.total_days = roundHalf(entry.total_days + dCount);
      entry.leave_count += 1;
      if (isPaid) {
        entry.paid_days = roundHalf(entry.paid_days + dCount);
        totalPaidDays = roundHalf(totalPaidDays + dCount);
      } else {
        entry.unpaid_days = roundHalf(entry.unpaid_days + dCount);
        totalUnpaidDays = roundHalf(totalUnpaidDays + dCount);
      }

      if (entry.type_counts[r.leave_type_id] !== undefined) {
        entry.type_counts[r.leave_type_id] = roundHalf(entry.type_counts[r.leave_type_id] + dCount);
      }
      if (grandTypeCounts[r.leave_type_id] !== undefined) {
        grandTypeCounts[r.leave_type_id] = roundHalf(grandTypeCounts[r.leave_type_id] + dCount);
      }
      grandTotalDays = roundHalf(grandTotalDays + dCount);

      for (const [ym, days] of Object.entries(byMonth)) {
        const bucket = ensureMonthBucket(ym);
        bucket.total = roundHalf(bucket.total + days);
        if (isPaid) bucket.paid = roundHalf(bucket.paid + days);
        else bucket.unpaid = roundHalf(bucket.unpaid + days);
      }

      entry.records.push({
        id: r.id,
        leave_type_id: r.leave_type_id,
        leave_type_name: r.leave_type_name || typeInfo?.name || 'Leave',
        is_paid: isPaid,
        status: r.status || 'Approved',
        start_date: rawStart,
        end_date: rawEnd,
        half_day_period: r.half_day_period || null,
        days: dCount,
        reason: r.reason || '',
        applied_at: toIsoDateOnly(r.applied_at),
        primary_approver_name: r.primary_approver_name || null,
        final_approver_name: r.final_approver_name || null,
      });
    }

    // 9. Aggregate Daily Attendance for every employee in scope (aligned with payrollController)
    const fallbackStart = settings?.officeStartTime || '09:00';
    const fallbackEnd = settings?.officeEndTime || '18:00';
    const fallbackGrace = Number.isFinite(Number(settings?.gracePeriodMinutes))
      ? Number(settings.gracePeriodMinutes)
      : 15;

    for (const emp of scopeUsers) {
      const uid = Number(emp.id);
      const entry = summaryMap.get(uid);
      const attMap = attendanceByUser.get(uid) || new Map();
      const rosteredSet = rosteredDatesByUser.get(uid) || new Set();
      const leaveMap = !isFuturePeriod && effectiveEnd
        ? buildLeaveMap(
            approvedLeavesByUser.get(uid) || [],
            startDate,
            effectiveEnd,
            rosteredSet,
            isFridayWeeklyOff
          )
        : {};
      const joiningDate = isValidIsoDate(entry.joining_date) ? entry.joining_date : null;

      for (const dateStr of periodDates) {
        const ym = dateStr.slice(0, 7);
        const bucket = ensureMonthBucket(ym);
        const rawAtt = attMap.get(dateStr) || null;
        const leave = leaveMap[dateStr] || null;
        const isFriday = isFridayWeeklyOff(dateStr);
        const isRostered = rosteredSet.has(dateStr);

        if (joiningDate && dateStr < joiningDate && !leave && !rawAtt?.first_in) {
          entry.pre_joining_days += 1;
          continue;
        }

        // Normalize attendance display status & late minutes without double-subtracting grace
        let status = rawAtt?.status || null;
        let lateMinutes = Number(rawAtt?.late_minutes) || 0;
        let lateApprovalStatus = rawAtt?.late_approval_status || null;
        if (rawAtt && typeof resolveDisplayAttendance === 'function') {
          const rosterShift = rosterShiftByUserDate.get(`${uid}_${dateStr}`);
          const normalized = resolveDisplayAttendance({
            storedLateMinutes: rawAtt.late_minutes,
            firstIn: rawAtt.first_in,
            dateStr,
            shiftStartStr: rosterShift?.shift_start || emp.office_start_time || fallbackStart,
            shiftEndStr: rosterShift?.shift_end || emp.office_end_time || fallbackEnd,
            graceMinutes: emp.grace_period_minutes,
            fallbackGraceMinutes: fallbackGrace,
            status: rawAtt.status,
            lateApprovalStatus: rawAtt.late_approval_status,
            halfDayPeriod: null,
            isManuallyAdjusted: rawAtt.is_manually_adjusted,
          });
          status = normalized.status || status;
          lateMinutes = Math.max(0, Math.round(Number(normalized.late_minutes ?? lateMinutes) || 0));
          lateApprovalStatus = normalized.late_approval_status ?? lateApprovalStatus;
        }

        const workMins = Math.max(0, Math.round(Number(rawAtt?.work_minutes) || 0));
        const earlyExitMins = Math.max(0, Math.round(Number(rawAtt?.early_exit_minutes) || 0));

        // Calculate extra minutes worked beyond scheduled shift length
        const rosterShiftForLen = rosterShiftByUserDate.get(`${uid}_${dateStr}`);
        const shiftStartForLen = isFriday
          ? (rosterShiftForLen?.shift_start || emp.office_start_time || fallbackStart)
          : (emp.office_start_time || fallbackStart);
        const shiftEndForLen = isFriday
          ? (rosterShiftForLen?.shift_end || emp.office_end_time || fallbackEnd)
          : (emp.office_end_time || fallbackEnd);
        const shiftFn = typeof getShiftMinutes === 'function' ? getShiftMinutes : computeShiftMinutesFallback;
        const fullShiftMins = shiftFn(shiftStartForLen, shiftEndForLen, 540);
        const hasHalfDayCover = Boolean(
          (leave && leave.paid + leave.unpaid > 0 && leave.paid + leave.unpaid < 1) ||
          status === 'Half-Day'
        );
        const scheduledShiftMins = hasHalfDayCover ? Math.floor(fullShiftMins / 2) : fullShiftMins;
        const extraWorkMins = workMins > scheduledShiftMins ? workMins - scheduledShiftMins : 0;

        // Track work hours & early exit whenever employee actually worked/punched
        if (workMins > 0) {
          entry.total_work_minutes += workMins;
          entry.total_extra_work_minutes += extraWorkMins;
          entry.worked_days_for_avg += 1;
        }
        if (earlyExitMins > 0 && ['Present', 'Late', 'Half-Day', 'Weekend Duty', 'Overtime'].includes(status)) {
          entry.early_exit_count += 1;
          entry.total_early_exit_minutes += earlyExitMins;
        }

        // Track Approved vs Unapproved late days separately
        const normalizedLateApproval = String(lateApprovalStatus || '').trim().toLowerCase();
        const isApprovedLateDay = normalizedLateApproval === 'approved';
        const isUnapprovedLateDay = !isApprovedLateDay && (
          status === 'Late' ||
          (lateMinutes > 0 && ['Present', 'Late', 'Weekend Duty', 'Overtime'].includes(status))
        );
        if (isApprovedLateDay) {
          entry.approved_late_count += 1;
        } else if (isUnapprovedLateDay) {
          entry.unapproved_late_count += 1;
          entry.late_count += 1;
          bucket.late_count += 1;
          if (lateMinutes > 0) {
            entry.total_late_minutes += lateMinutes;
          }
        }
        if (normalizedLateApproval === 'pending') {
          entry.pending_late_count += 1;
        }

        let displayStatus = status;

        if (isFriday) {
          if (status === 'Weekend Duty' || status === 'Overtime') {
            entry.weekend_duty_days += 1;
            entry.weekend_duty_dates.push(dateStr);
            bucket.weekend_duty += 1;
            displayStatus = status;
          } else if (isRostered && leave) {
            entry.approved_paid_leave_days = roundHalf(entry.approved_paid_leave_days + leave.paid);
            entry.approved_unpaid_leave_days = roundHalf(entry.approved_unpaid_leave_days + leave.unpaid);
            bucket.paid_leave = roundHalf(bucket.paid_leave + leave.paid);
            bucket.unpaid_leave = roundHalf(bucket.unpaid_leave + leave.unpaid);
            displayStatus = 'Leave';
          } else if (dateStr < dhakaToday && isRostered && !leave && (!status || status === 'Absent')) {
            entry.missed_roster_days += 1;
            displayStatus = 'Missed Duty';
          } else {
            displayStatus = 'Weekend';
          }

          if (displayStatus !== 'Weekend' || rawAtt?.first_in) {
            entry.attendance_records.push({
              date: dateStr,
              day: getDhakaDayName(dateStr).slice(0, 3),
              status: displayStatus,
              first_in: rawAtt?.first_in || null,
              last_out: rawAtt?.last_out || null,
              work_minutes: workMins,
              extra_work_minutes: extraWorkMins,
              late_minutes: lateMinutes,
              early_exit_minutes: earlyExitMins,
              late_approval_status: lateApprovalStatus,
              is_rostered: isRostered,
              has_leave: Boolean(leave),
            });
          }
          continue;
        }

        // Admin-marked Weekend on Sat-Thu is treated as non-working off-day
        if (status === 'Weekend' && !leave) {
          continue;
        }

        entry.working_days += 1;
        bucket.working_days += 1;

        if (leave) {
          const alloc = evaluateLeaveDayAllocation(leave, rawAtt, dateStr, dhakaToday);
          const physPortion = Math.max(0, roundHalf(alloc.presentDays - alloc.paidLeaveDays));
          entry.approved_paid_leave_days = roundHalf(entry.approved_paid_leave_days + alloc.paidLeaveDays);
          entry.approved_unpaid_leave_days = roundHalf(entry.approved_unpaid_leave_days + alloc.unpaidLeaveDays);
          entry.physical_present_days = roundHalf(entry.physical_present_days + physPortion);
          entry.absent_days = roundHalf(entry.absent_days + alloc.absentDays);
          bucket.present = roundHalf(bucket.present + physPortion);
          bucket.paid_leave = roundHalf(bucket.paid_leave + alloc.paidLeaveDays);
          bucket.unpaid_leave = roundHalf(bucket.unpaid_leave + alloc.unpaidLeaveDays);
          bucket.absent = roundHalf(bucket.absent + alloc.absentDays);
          displayStatus = alloc.paidLeaveDays + alloc.unpaidLeaveDays >= 1 ? 'Leave' : 'Half-Day';
        } else if (status === 'Absent') {
          entry.absent_days = roundHalf(entry.absent_days + 1);
          bucket.absent = roundHalf(bucket.absent + 1);
          displayStatus = 'Absent';
        } else if (status === 'Half-Day') {
          entry.physical_present_days = roundHalf(entry.physical_present_days + 0.5);
          entry.absent_days = roundHalf(entry.absent_days + 0.5);
          bucket.present = roundHalf(bucket.present + 0.5);
          bucket.absent = roundHalf(bucket.absent + 0.5);
          displayStatus = 'Half-Day';
        } else if (status === 'Leave') {
          entry.approved_unpaid_leave_days = roundHalf(entry.approved_unpaid_leave_days + 1);
          bucket.unpaid_leave = roundHalf(bucket.unpaid_leave + 1);
          displayStatus = 'Leave';
        } else if (status === 'Holiday') {
          entry.holiday_days = roundHalf(entry.holiday_days + 1);
          bucket.holiday = roundHalf(bucket.holiday + 1);
          displayStatus = 'Holiday';
        } else if (['Present', 'Late', 'Weekend Duty', 'Overtime'].includes(status)) {
          entry.physical_present_days = roundHalf(entry.physical_present_days + 1);
          if (status === 'Present' && !isUnapprovedLateDay && !isApprovedLateDay) entry.present_on_time_days += 1;
          bucket.present = roundHalf(bucket.present + 1);
          displayStatus = status;
        } else if (!status && dateStr < dhakaToday) {
          entry.absent_days = roundHalf(entry.absent_days + 1);
          bucket.absent = roundHalf(bucket.absent + 1);
          displayStatus = 'Absent';
        } else {
          displayStatus = 'Pending';
        }

        if (displayStatus !== 'Pending') {
          entry.attendance_records.push({
            date: dateStr,
            day: getDhakaDayName(dateStr).slice(0, 3),
            status: displayStatus,
            first_in: rawAtt?.first_in || null,
            last_out: rawAtt?.last_out || null,
            work_minutes: workMins,
            extra_work_minutes: extraWorkMins,
            late_minutes: lateMinutes,
            early_exit_minutes: earlyExitMins,
            late_approval_status: lateApprovalStatus,
            is_rostered: isRostered,
            has_leave: Boolean(leave),
          });
        }
      }

      // Compute derived employee ratios & bonus
      entry.roster_bonus_days = roundHalf(entry.weekend_duty_days * ROSTER_DUTY_EXTRA_DAYS_PER_DUTY);
      entry.deductible_days = roundHalf(entry.absent_days + entry.approved_unpaid_leave_days + entry.pre_joining_days);
      entry.net_balance_days = roundHalf(entry.roster_bonus_days - entry.absent_days - entry.approved_unpaid_leave_days);
      entry.avg_work_minutes = entry.worked_days_for_avg > 0
        ? Math.round(entry.total_work_minutes / entry.worked_days_for_avg)
        : 0;
      const effectivePayable = entry.physical_present_days + entry.approved_paid_leave_days + entry.holiday_days;
      entry.attendance_rate = entry.working_days > 0
        ? Math.min(100, round1((effectivePayable / entry.working_days) * 100))
        : 0;
    }

    const summaryReport = Array.from(summaryMap.values());

    // Zero-leave active employees within current scope (backward compatible)
    const zeroLeaveEmployees = summaryReport
      .filter((item) => item.total_days <= 0)
      .map((item) => ({
        user_id: item.user_id,
        name: item.name,
        emp_id: item.emp_id,
        department: item.department,
        designation: item.designation,
      }));

    // Department breakdown
    const deptMap = new Map();
    let totalWorkingDays = 0;
    let totalPhysicalPresent = 0;
    let totalHoliday = 0;
    let totalAbsent = 0;
    let totalLateCount = 0;
    let totalApprovedLate = 0;
    let totalUnapprovedLate = 0;
    let totalPendingLate = 0;
    let totalLateMinutes = 0;
    let totalEarlyExitCount = 0;
    let totalEarlyExitMinutes = 0;
    let totalWorkMinutes = 0;
    let totalExtraWorkMinutes = 0;
    let totalWorkedDaysForAvg = 0;
    let totalWeekendDuty = 0;
    let totalMissedRoster = 0;
    let totalApprovedPaidLeave = 0;
    let totalApprovedUnpaidLeave = 0;
    let totalDeductible = 0;
    let totalNetBalance = 0;
    let totalWlEarned = 0;
    let totalWlUsed = 0;
    let totalWlPending = 0;

    for (const item of summaryReport) {
      totalWorkingDays += item.working_days;
      totalPhysicalPresent = roundHalf(totalPhysicalPresent + item.physical_present_days);
      totalHoliday = roundHalf(totalHoliday + item.holiday_days);
      totalAbsent = roundHalf(totalAbsent + item.absent_days);
      totalLateCount += item.late_count;
      totalApprovedLate += item.approved_late_count;
      totalUnapprovedLate += item.unapproved_late_count;
      totalPendingLate += item.pending_late_count;
      totalLateMinutes += item.total_late_minutes;
      totalEarlyExitCount += item.early_exit_count;
      totalEarlyExitMinutes += item.total_early_exit_minutes;
      totalWorkMinutes += item.total_work_minutes;
      totalExtraWorkMinutes += item.total_extra_work_minutes;
      totalWorkedDaysForAvg += item.worked_days_for_avg;
      totalWeekendDuty += item.weekend_duty_days;
      totalMissedRoster += item.missed_roster_days;
      totalApprovedPaidLeave = roundHalf(totalApprovedPaidLeave + item.approved_paid_leave_days);
      totalApprovedUnpaidLeave = roundHalf(totalApprovedUnpaidLeave + item.approved_unpaid_leave_days);
      totalDeductible = roundHalf(totalDeductible + item.deductible_days);
      totalNetBalance = roundHalf(totalNetBalance + item.net_balance_days);
      totalWlEarned += item.weekend_leave_earned;
      totalWlUsed = roundHalf(totalWlUsed + item.weekend_leave_used);
      totalWlPending = roundHalf(totalWlPending + item.weekend_leave_pending);

      const dKey = item.department || 'Unassigned';
      const dBucket = deptMap.get(dKey) || {
        department: dKey,
        employee_count: 0,
        working_days: 0,
        present_days: 0,
        holiday_days: 0,
        absent_days: 0,
        late_count: 0,
        approved_late_count: 0,
        unapproved_late_count: 0,
        total_late_minutes: 0,
        paid_leave_days: 0,
        unpaid_leave_days: 0,
        weekend_duty_days: 0,
        total_work_minutes: 0,
        total_extra_work_minutes: 0,
        deductible_days: 0,
        net_balance_days: 0,
      };
      dBucket.employee_count += 1;
      dBucket.working_days += item.working_days;
      dBucket.present_days = roundHalf(dBucket.present_days + item.physical_present_days);
      dBucket.holiday_days = roundHalf(dBucket.holiday_days + item.holiday_days);
      dBucket.absent_days = roundHalf(dBucket.absent_days + item.absent_days);
      dBucket.late_count += item.late_count;
      dBucket.approved_late_count += item.approved_late_count;
      dBucket.unapproved_late_count += item.unapproved_late_count;
      dBucket.total_late_minutes += item.total_late_minutes;
      dBucket.paid_leave_days = roundHalf(dBucket.paid_leave_days + item.approved_paid_leave_days);
      dBucket.unpaid_leave_days = roundHalf(dBucket.unpaid_leave_days + item.approved_unpaid_leave_days);
      dBucket.weekend_duty_days += item.weekend_duty_days;
      dBucket.total_work_minutes += item.total_work_minutes;
      dBucket.total_extra_work_minutes += item.total_extra_work_minutes;
      dBucket.deductible_days = roundHalf(dBucket.deductible_days + item.deductible_days);
      dBucket.net_balance_days = roundHalf(dBucket.net_balance_days + item.net_balance_days);
      deptMap.set(dKey, dBucket);
    }

    const departmentBreakdown = Array.from(deptMap.values())
      .map((d) => {
        const eff = d.present_days + d.paid_leave_days + d.holiday_days;
        return {
          ...d,
          attendance_rate: d.working_days > 0 ? Math.min(100, round1((eff / d.working_days) * 100)) : 0,
        };
      })
      .sort((a, b) => a.department.localeCompare(b.department));

    const overallEffective = totalPhysicalPresent + totalApprovedPaidLeave + totalHoliday;
    const overallAttendanceRate = totalWorkingDays > 0
      ? Math.min(100, round1((overallEffective / totalWorkingDays) * 100))
      : 0;

    const topTaker = summaryReport
      .filter((r) => r.total_days > 0)
      .reduce((best, cur) => (!best || cur.total_days > best.total_days ? cur : best), null);

    const topLate = summaryReport
      .filter((r) => r.late_count > 0)
      .reduce(
        (best, cur) =>
          !best ||
          cur.late_count > best.late_count ||
          (cur.late_count === best.late_count && cur.total_late_minutes > best.total_late_minutes)
            ? cur
            : best,
        null
      );

    const monthlyTrend = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));
    const typeBreakdown = leaveTypes.map((lt) => ({
      id: lt.id,
      name: lt.name,
      is_paid: lt.is_paid,
      days: grandTypeCounts[lt.id] || 0,
    }));

    const employeesWithLeaveCount = summaryReport.filter((r) => r.total_days > 0).length;

    res.json({
      employeesList: employeesList.map((e) => ({
        id: e.id,
        full_name: e.full_name,
        employee_id: e.employee_id,
        department: e.department || '',
      })),
      departments,
      leaveTypes,
      summaryReport,
      grandTypeCounts,
      grandTotalDays,
      zeroLeaveEmployees,
      monthlyTrend,
      departmentBreakdown,
      typeBreakdown,
      filters: {
        employee_id: employeeId ? String(employeeId) : '',
        department,
        status: statusFilter,
        start_date: startDate,
        end_date: endDate,
        balance_year: balanceYear,
        roster_duty_multiplier: ROSTER_DUTY_EXTRA_DAYS_PER_DUTY,
      },
      summary: {
        employee_count: employeesWithLeaveCount,
        scope_employee_count: scopeUsers.length,
        zero_leave_count: zeroLeaveEmployees.length,
        // Attendance KPIs
        working_days: totalWorkingDays,
        physical_present_days: totalPhysicalPresent,
        holiday_days: totalHoliday,
        absent_days: totalAbsent,
        late_count: totalLateCount,
        approved_late_count: totalApprovedLate,
        unapproved_late_count: totalUnapprovedLate,
        pending_late_count: totalPendingLate,
        total_late_minutes: totalLateMinutes,
        early_exit_count: totalEarlyExitCount,
        total_early_exit_minutes: totalEarlyExitMinutes,
        total_work_minutes: totalWorkMinutes,
        total_extra_work_minutes: totalExtraWorkMinutes,
        avg_work_minutes: totalWorkedDaysForAvg > 0 ? Math.round(totalWorkMinutes / totalWorkedDaysForAvg) : 0,
        weekend_duty_days: totalWeekendDuty,
        roster_bonus_days: roundHalf(totalWeekendDuty * ROSTER_DUTY_EXTRA_DAYS_PER_DUTY),
        missed_roster_days: totalMissedRoster,
        approved_paid_leave_days: totalApprovedPaidLeave,
        approved_unpaid_leave_days: totalApprovedUnpaidLeave,
        deductible_days: totalDeductible,
        net_balance_days: totalNetBalance,
        attendance_rate: overallAttendanceRate,
        // Leave KPIs (backward compatible)
        paid_days: totalPaidDays,
        unpaid_days: totalUnpaidDays,
        weekend_leave_earned: totalWlEarned,
        weekend_leave_used: totalWlUsed,
        weekend_leave_pending: totalWlPending,
        weekend_leave_remaining: Math.max(0, roundHalf(totalWlEarned - totalWlUsed - totalWlPending)),
        top_taker: topTaker
          ? { user_id: topTaker.user_id, name: topTaker.name, total_days: topTaker.total_days }
          : null,
        top_late: topLate
          ? {
              user_id: topLate.user_id,
              name: topLate.name,
              late_count: topLate.late_count,
              total_late_minutes: topLate.total_late_minutes,
            }
          : null,
      },
    });
  } catch (error) {
    console.error('Report Error:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

module.exports = {
  getLeaveSummaryReport,
  countClippedLeaveDays,
  isHalfDayLeave,
};
