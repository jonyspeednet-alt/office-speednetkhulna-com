const pool = require('../utilities/db');
const {
  parsePayrollMonth,
  getCalendarDays,
  isValidIsoDate,
  getMonthEnd,
  getDateRange,
  normalizeMoneyValue,
  getDhakaDateString,
  isFridayWeeklyOff,
  buildLeaveMap,
  calculatePayrollItem,
  PAYROLL_PER_DAY_DIVISOR,
  ROSTER_DUTY_EXTRA_DAYS_PER_DUTY,
  evaluateLeaveDayAllocation,
  roundMoney,
} = require('../utilities/payrollCalculation');
const { ensureWeekendDutyRosterTable } = require('../utilities/attendanceCalculator');
const { ensureWeekendLeaveType } = require('../utilities/leaveUtils');
const { ensureEmployeeExemptionColumns } = require('../utilities/employeeExemptions');

let schemaReadyPromise = null;

const ensurePayrollSchema = async () => {
  if (schemaReadyPromise) return schemaReadyPromise;
  schemaReadyPromise = (async () => {
    await pool.query(`
      ALTER TABLE leave_types ADD COLUMN IF NOT EXISTS is_paid BOOLEAN
    `);
    await pool.query(`
      UPDATE leave_types
         SET is_paid = CASE WHEN LOWER(BTRIM(name)) = 'unpaid' THEN FALSE ELSE TRUE END
       WHERE is_paid IS NULL
    `);
    const nullCheck = await pool.query(`
      SELECT COUNT(*)::int AS cnt FROM leave_types WHERE is_paid IS NULL
    `);
    if ((nullCheck.rows[0]?.cnt || 0) === 0) {
      await pool.query(`
        ALTER TABLE leave_types
          ALTER COLUMN is_paid SET DEFAULT TRUE,
          ALTER COLUMN is_paid SET NOT NULL
      `);
    }
    await ensureWeekendLeaveType(pool);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS employee_salaries (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        effective_from DATE NOT NULL,
        basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
        house_rent NUMERIC(12,2) NOT NULL DEFAULT 0,
        medical_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
        transport_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
        other_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
        tax_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
        other_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT employee_salaries_user_effective_uq UNIQUE (user_id, effective_from)
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_employee_salaries_user_effective
        ON employee_salaries (user_id, effective_from DESC)
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS payroll_runs (
        id BIGSERIAL PRIMARY KEY,
        payroll_month DATE NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'Draft'
          CHECK (status IN ('Draft', 'Finalized')),
        calculation_method VARCHAR(30) NOT NULL DEFAULT 'calendar_days',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        finalized_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        finalized_at TIMESTAMPTZ,
        CONSTRAINT payroll_runs_month_uq UNIQUE (payroll_month)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS payroll_items (
        id BIGSERIAL PRIMARY KEY,
        run_id BIGINT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        gross_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
        per_day_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
        calendar_days INTEGER NOT NULL DEFAULT 0,
        working_days NUMERIC(6,1) NOT NULL DEFAULT 0,
        present_days NUMERIC(6,1) NOT NULL DEFAULT 0,
        paid_leave_days NUMERIC(6,1) NOT NULL DEFAULT 0,
        unpaid_leave_days NUMERIC(6,1) NOT NULL DEFAULT 0,
        absent_days NUMERIC(6,1) NOT NULL DEFAULT 0,
        unpaid_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
        tax_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
        other_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
        net_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT payroll_items_run_user_uq UNIQUE (run_id, user_id)
      )
    `);
    await pool.query(`
      ALTER TABLE payroll_items
        ADD COLUMN IF NOT EXISTS weekend_duty_days NUMERIC(6,1) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS weekend_duty_bonus NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_payroll_items_user_id
        ON payroll_items (user_id)
    `);
    await ensureEmployeeExemptionColumns(pool);
  })().catch((error) => {
    schemaReadyPromise = null;
    throw error;
  });
  return schemaReadyPromise;
};

ensurePayrollSchema().catch((error) => {
  console.error('[PAYROLL] Schema init failed:', error.message);
});

const parsePositiveUserId = (raw) => {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

const normalizePayrollItemRow = (row) => {
  const details = row.details && typeof row.details === 'object' ? row.details : {};
  const dutyDays = roundMoney(row.weekend_duty_days ?? details.weekend_duty_days ?? 0);
  const dutyBonus = roundMoney(row.weekend_duty_bonus ?? 0);
  const multiplier = Number.isFinite(Number(details.roster_duty_multiplier))
    ? Number(details.roster_duty_multiplier)
    : ROSTER_DUTY_EXTRA_DAYS_PER_DUTY;
  return {
    ...row,
    gross_salary: roundMoney(row.gross_salary),
    per_day_salary: roundMoney(row.per_day_salary),
    calendar_days: Number(row.calendar_days || 0),
    working_days: roundMoney(row.working_days),
    present_days: roundMoney(row.present_days),
    paid_leave_days: roundMoney(row.paid_leave_days),
    unpaid_leave_days: roundMoney(row.unpaid_leave_days),
    absent_days: roundMoney(row.absent_days),
    weekend_duty_days: dutyDays,
    weekend_duty_bonus: dutyBonus,
    unpaid_deduction: roundMoney(row.unpaid_deduction),
    tax_deduction: roundMoney(row.tax_deduction),
    other_deduction: roundMoney(row.other_deduction),
    net_salary: roundMoney(row.net_salary),
    details: {
      ...details,
      weekend_duty_days: dutyDays,
      weekend_duty_bonus: dutyBonus,
      roster_duty_multiplier: multiplier,
      roster_duty_bonus_days: dutyBonus > 0 ? roundMoney(details.roster_duty_bonus_days ?? dutyDays * multiplier) : 0,
      weekend_duty_dates: Array.isArray(details.weekend_duty_dates) ? details.weekend_duty_dates : [],
    },
  };
};

const calculatePayrollItems = async (monthStart, db = pool) => {
  const monthEnd = getMonthEnd(monthStart);
  const [year, monthNumber] = monthStart.split('-').map(Number);
  const calendarDays = getCalendarDays(year, monthNumber);
  const today = getDhakaDateString(new Date());
  const isFutureMonth = monthStart > today;
  const periodEnd = isFutureMonth ? null : (monthEnd < today ? monthEnd : today);
  const periodDates = isFutureMonth ? [] : getDateRange(monthStart, periodEnd);

  const usersResult = await db.query(`
    SELECT u.id, u.employee_id, u.full_name, u.department, u.designation,
           u.weekly_off, u.status,
           TO_CHAR(u.joining_date, 'YYYY-MM-DD') AS joining_date,
           s.id AS salary_id,
           TO_CHAR(s.effective_from, 'YYYY-MM-DD') AS effective_from,
           s.basic_salary, s.house_rent, s.medical_allowance,
           s.transport_allowance, s.other_allowance,
           s.tax_deduction, s.other_deduction
      FROM users u
      LEFT JOIN LATERAL (
        SELECT id, effective_from, basic_salary, house_rent,
               medical_allowance, transport_allowance, other_allowance,
               tax_deduction, other_deduction
          FROM employee_salaries
         WHERE user_id = u.id
           AND effective_from <= $1::date
         ORDER BY effective_from DESC
         LIMIT 1
      ) s ON TRUE
     WHERE LOWER(COALESCE(u.status, 'active')) = 'active'
       AND COALESCE(u.exclude_from_payroll, FALSE) = FALSE
     ORDER BY u.full_name ASC
  `, [monthEnd]);

  const users = usersResult.rows;
  if (!users.length) return [];

  const attendanceByUser = new Map();
  const leavesByUser = new Map();
  const rosterByUser = new Map();

  if (!isFutureMonth && periodEnd) {
    const userIds = users.map((u) => u.id);
    const [attendanceResult, leaveResult, rosterResult] = await Promise.all([
      db.query(`
        SELECT user_id,
               TO_CHAR(attendance_date, 'YYYY-MM-DD') AS date_str,
               status,
               first_in,
               late_approval_status
          FROM attendance_daily_summary
         WHERE user_id = ANY($1::int[])
           AND attendance_date >= $2::date
           AND attendance_date <= $3::date
      `, [userIds, monthStart, periodEnd]),
      db.query(`
        SELECT lr.user_id,
               TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
               TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
               lr.leave_type_id,
               lr.half_day_period,
               lt.is_paid
          FROM leave_requests lr
          JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.user_id = ANY($1::int[])
           AND lr.status = 'Approved'
           AND lr.start_date <= $3::date
           AND lr.end_date >= $2::date
      `, [userIds, monthStart, periodEnd]),
      db.query(`
        SELECT user_id,
               TO_CHAR(duty_date, 'YYYY-MM-DD') AS duty_date
          FROM weekend_duty_roster
         WHERE user_id = ANY($1::int[])
           AND duty_date >= $2::date
           AND duty_date <= $3::date
      `, [userIds, monthStart, periodEnd]),
    ]);

    for (const row of attendanceResult.rows) {
      let userMap = attendanceByUser.get(row.user_id);
      if (!userMap) {
        userMap = {};
        attendanceByUser.set(row.user_id, userMap);
      }
      userMap[row.date_str] = {
        status: row.status,
        first_in: row.first_in,
        late_approval_status: row.late_approval_status || null,
      };
    }

    for (const row of leaveResult.rows) {
      let list = leavesByUser.get(row.user_id);
      if (!list) {
        list = [];
        leavesByUser.set(row.user_id, list);
      }
      list.push(row);
    }

    for (const row of rosterResult.rows) {
      let set = rosterByUser.get(row.user_id);
      if (!set) {
        set = new Set();
        rosterByUser.set(row.user_id, set);
      }
      set.add(row.duty_date);
    }
  }

  const items = [];
  for (const user of users) {
    const attendanceMap = attendanceByUser.get(user.id) || {};
    const rosteredSet = rosterByUser.get(user.id) || new Set();
    const leaveMap = !isFutureMonth && periodEnd
      ? buildLeaveMap(leavesByUser.get(user.id) || [], monthStart, periodEnd, rosteredSet, isFridayWeeklyOff)
      : {};
    const joiningDate = isValidIsoDate(user.joining_date) ? user.joining_date : null;
    const joinedAfterMonthStart = Boolean(joiningDate && joiningDate > monthStart);
    const joinedAfterMonthEnd = Boolean(joiningDate && joiningDate > monthEnd);

    let workingDays = 0;
    let presentDays = 0;
    let paidLeaveDays = 0;
    let unpaidLeaveDays = 0;
    let absentDays = 0;
    let preJoiningDays = 0;
    let pendingLateDays = 0;
    let weekendDutyDays = 0;
    const weekendDutyDates = [];
    let missedWeekendDutyDays = 0;

    if (joinedAfterMonthEnd) {
      preJoiningDays = calendarDays;
    } else {
      for (const dateString of periodDates) {
        const att = attendanceMap[dateString] || null;
        const status = att?.status || null;
        const leave = leaveMap[dateString] || null;

        if (joinedAfterMonthStart && dateString < joiningDate && !leave && !att?.first_in) {
          preJoiningDays += 1;
          continue;
        }

        if (isFridayWeeklyOff(dateString)) {
          if (status === 'Weekend Duty' || status === 'Overtime') {
            weekendDutyDays += 1;
            weekendDutyDates.push(dateString);
          } else if (rosteredSet.has(dateString) && leave) {
            paidLeaveDays += leave.paid;
            unpaidLeaveDays += leave.unpaid;
          } else if (
            dateString < today &&
            rosteredSet.has(dateString) &&
            !leave &&
            (!status || status === 'Absent')
          ) {
            missedWeekendDutyDays += 1;
          }
          continue;
        }

        // Admin-marked Weekend on Sat-Thu is treated as a non-working off-day
        // so working_days always reconciles with present + unpaid + absent.
        if (status === 'Weekend' && !leave) {
          continue;
        }

        workingDays += 1;

        if (leave) {
          const alloc = evaluateLeaveDayAllocation(leave, att, dateString, today);
          paidLeaveDays += alloc.paidLeaveDays;
          unpaidLeaveDays += alloc.unpaidLeaveDays;
          presentDays += alloc.presentDays;
          absentDays += alloc.absentDays;
          continue;
        }

        if (status === 'Absent') {
          absentDays += 1;
          if (att?.late_approval_status === 'Pending') {
            pendingLateDays += 1;
          }
        } else if (status === 'Half-Day') {
          presentDays += 0.5;
          absentDays += 0.5;
        } else if (status === 'Leave') {
          unpaidLeaveDays += 1;
        } else if (['Present', 'Late', 'Weekend Duty', 'Overtime', 'Holiday'].includes(status)) {
          presentDays += 1;
        } else if (!status && dateString < today) {
          // Do not mark the ongoing current day as absent before the day concludes.
          absentDays += 1;
        }
      }

      // If an employee joined mid-month and we're past monthStart, also prorate remaining
      // pre-joining days beyond today if joining_date is still in the future within this month.
      if (joinedAfterMonthStart && !isFutureMonth && joiningDate > today) {
        const remainingPreJoin = getDateRange(
          today > monthStart ? today : monthStart,
          joiningDate < monthEnd ? joiningDate : monthEnd
        ).filter((d) => d > today && d < joiningDate);
        preJoiningDays += remainingPreJoin.length;
      }
    }

    const grossSalary = [
      user.basic_salary,
      user.house_rent,
      user.medical_allowance,
      user.transport_allowance,
      user.other_allowance,
    ].reduce((sum, value) => sum + (Number(value) || 0), 0);

    const calculation = calculatePayrollItem({
      grossSalary,
      calendarDays,
      perDayDivisor: PAYROLL_PER_DAY_DIVISOR,
      absentDays,
      unpaidLeaveDays,
      preJoiningDays,
      weekendDutyDays,
      rosterDutyMultiplier: ROSTER_DUTY_EXTRA_DAYS_PER_DUTY,
      taxDeduction: user.tax_deduction,
      otherDeduction: user.other_deduction,
    });

    items.push({
      user_id: user.id,
      employee_id: user.employee_id,
      full_name: user.full_name,
      department: user.department,
      designation: user.designation,
      salary_id: user.salary_id,
      effective_from: user.effective_from || null,
      calendar_days: calendarDays,
      working_days: roundMoney(workingDays),
      present_days: roundMoney(presentDays),
      paid_leave_days: roundMoney(paidLeaveDays),
      unpaid_leave_days: roundMoney(unpaidLeaveDays),
      absent_days: roundMoney(absentDays),
      ...calculation,
      details: {
        period_end: periodEnd,
        is_future_month: isFutureMonth,
        missing_salary: !user.salary_id,
        per_day_divisor: calculation.per_day_divisor,
        pre_joining_days: roundMoney(preJoiningDays),
        pending_late_days: pendingLateDays,
        joining_date: joiningDate,
        weekend_duty_days: weekendDutyDays,
        weekend_duty_dates: weekendDutyDates,
        roster_duty_multiplier: calculation.roster_duty_multiplier,
        roster_duty_bonus_days: calculation.roster_duty_bonus_days,
        weekend_duty_bonus: calculation.weekend_duty_bonus,
        missed_weekend_duty_days: missedWeekendDutyDays,
        basic_salary: roundMoney(user.basic_salary),
        house_rent: roundMoney(user.house_rent),
        medical_allowance: roundMoney(user.medical_allowance),
        transport_allowance: roundMoney(user.transport_allowance),
        other_allowance: roundMoney(user.other_allowance),
        leave_policy: 'Fixed 30-day salary rate (Gross / 30); Friday universal weekly holiday; Holiday/Festival/Weekend Leave/Half Day paid; Unpaid leave unpaid; Friday Roster Duty pays +2 extra days (1 duty day + 1 extra day)',
      },
    });
  }

  return items;
};

const getSalaryList = async (_req, res) => {
  try {
    await ensurePayrollSchema();
    const result = await pool.query(`
      SELECT u.id, u.employee_id, u.full_name, u.department, u.designation,
             u.status, s.id AS salary_id,
             TO_CHAR(s.effective_from, 'YYYY-MM-DD') AS effective_from,
             s.basic_salary, s.house_rent, s.medical_allowance,
             s.transport_allowance, s.other_allowance,
             s.tax_deduction, s.other_deduction
        FROM users u
        LEFT JOIN LATERAL (
          SELECT id, effective_from, basic_salary, house_rent,
                 medical_allowance, transport_allowance, other_allowance,
                 tax_deduction, other_deduction
            FROM employee_salaries
           WHERE user_id = u.id
           ORDER BY effective_from DESC
           LIMIT 1
        ) s ON TRUE
       WHERE LOWER(COALESCE(u.status, 'active')) = 'active'
         AND COALESCE(u.exclude_from_payroll, FALSE) = FALSE
       ORDER BY u.full_name ASC
    `);
    res.json({ success: true, employees: result.rows });
  } catch (error) {
    console.error('[PAYROLL] Salary list error:', error.message);
    res.status(500).json({ message: 'Failed to load salary list' });
  }
};

const saveSalary = async (req, res) => {
  try {
    await ensurePayrollSchema();
    const userId = parsePositiveUserId(req.params.userId);
    const effectiveFrom = String(req.body?.effective_from || '').trim();
    if (!userId) {
      return res.status(400).json({ message: 'Invalid employee' });
    }
    if (!isValidIsoDate(effectiveFrom)) {
      return res.status(400).json({ message: 'Valid effective_from date (YYYY-MM-DD) is required' });
    }

    const fields = [
      'basic_salary',
      'house_rent',
      'medical_allowance',
      'transport_allowance',
      'other_allowance',
      'tax_deduction',
      'other_deduction',
    ];
    const values = {};
    for (const field of fields) {
      values[field] = normalizeMoneyValue(req.body?.[field]);
      if (values[field] === null) {
        return res.status(400).json({ message: `${field} must be a valid non-negative number` });
      }
    }

    const userExists = await pool.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [userId]);
    if (!userExists.rows.length) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const result = await pool.query(`
      INSERT INTO employee_salaries (
        user_id, effective_from, basic_salary, house_rent,
        medical_allowance, transport_allowance, other_allowance,
        tax_deduction, other_deduction, created_by, updated_by
      ) VALUES ($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10,$10)
      ON CONFLICT (user_id, effective_from) DO UPDATE SET
        basic_salary = EXCLUDED.basic_salary,
        house_rent = EXCLUDED.house_rent,
        medical_allowance = EXCLUDED.medical_allowance,
        transport_allowance = EXCLUDED.transport_allowance,
        other_allowance = EXCLUDED.other_allowance,
        tax_deduction = EXCLUDED.tax_deduction,
        other_deduction = EXCLUDED.other_deduction,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()
      RETURNING id, user_id,
                TO_CHAR(effective_from, 'YYYY-MM-DD') AS effective_from,
                basic_salary, house_rent, medical_allowance,
                transport_allowance, other_allowance,
                tax_deduction, other_deduction,
                created_at, updated_at
    `, [
      userId, effectiveFrom, values.basic_salary, values.house_rent,
      values.medical_allowance, values.transport_allowance,
      values.other_allowance, values.tax_deduction, values.other_deduction,
      req.user?.id || null,
    ]);
    if (res.locals) res.locals.auditAction = 'PAYROLL_SALARY_SAVED';
    res.json({ success: true, salary: result.rows[0] });
  } catch (error) {
    console.error('[PAYROLL] Salary save error:', error.message);
    res.status(500).json({ message: 'Failed to save salary' });
  }
};

const getPreview = async (req, res) => {
  try {
    await ensurePayrollSchema();
    await ensureWeekendDutyRosterTable();
    const parsed = parsePayrollMonth(req.query.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    const items = await calculatePayrollItems(parsed.monthStart, pool);
    const today = getDhakaDateString(new Date());
    res.json({
      success: true,
      month: parsed.monthStart.slice(0, 7),
      is_future_month: parsed.monthStart > today,
      items,
    });
  } catch (error) {
    console.error('[PAYROLL] Preview error:', error.message);
    res.status(500).json({ message: 'Failed to calculate payroll preview' });
  }
};

const calculateRun = async (req, res) => {
  let client;
  try {
    const parsed = parsePayrollMonth(req.body?.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    await ensurePayrollSchema();
    await ensureWeekendDutyRosterTable();

    client = await pool.connect();
    await client.query('BEGIN');

    const existing = await client.query(`
      SELECT id, status
        FROM payroll_runs
       WHERE payroll_month = $1::date
       FOR UPDATE
    `, [parsed.monthStart]);

    let run;
    if (existing.rows.length) {
      run = existing.rows[0];
      if (run.status === 'Finalized') {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: 'Finalized payroll cannot be recalculated' });
      }
      await client.query(`
        UPDATE payroll_runs
           SET status = 'Draft',
               calculation_method = 'fixed_30_days',
               created_by = $2,
               finalized_by = NULL,
               finalized_at = NULL
         WHERE id = $1
      `, [run.id, req.user?.id || null]);
    } else {
      const insertRun = await client.query(`
        INSERT INTO payroll_runs (payroll_month, status, calculation_method, created_by)
        VALUES ($1::date, 'Draft', 'fixed_30_days', $2)
        RETURNING id, status
      `, [parsed.monthStart, req.user?.id || null]);
      run = insertRun.rows[0];
    }

    const items = await calculatePayrollItems(parsed.monthStart, client);
    await client.query('DELETE FROM payroll_items WHERE run_id = $1', [run.id]);
    for (const item of items) {
      await client.query(`
        INSERT INTO payroll_items (
          run_id, user_id, gross_salary, per_day_salary, calendar_days,
          working_days, present_days, paid_leave_days, unpaid_leave_days,
          absent_days, weekend_duty_days, weekend_duty_bonus,
          unpaid_deduction, tax_deduction, other_deduction,
          net_salary, details
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
      `, [
        run.id, item.user_id, item.gross_salary, item.per_day_salary,
        item.calendar_days, item.working_days, item.present_days,
        item.paid_leave_days, item.unpaid_leave_days, item.absent_days,
        item.weekend_duty_days, item.weekend_duty_bonus,
        item.unpaid_deduction, item.tax_deduction, item.other_deduction,
        item.net_salary, JSON.stringify(item.details),
      ]);
    }
    await client.query('COMMIT');
    if (res.locals) res.locals.auditAction = 'PAYROLL_CALCULATED';
    res.json({ success: true, run_id: run.id, items });
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('[PAYROLL] Calculate error:', error.message);
    res.status(500).json({ message: 'Failed to calculate payroll' });
  } finally {
    if (client) client.release();
  }
};

const finalizeRun = async (req, res) => {
  try {
    await ensurePayrollSchema();
    const parsed = parsePayrollMonth(req.body?.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    const result = await pool.query(`
      UPDATE payroll_runs
         SET status = 'Finalized',
             finalized_by = $2,
             finalized_at = NOW()
       WHERE payroll_month = $1::date
         AND status = 'Draft'
      RETURNING id,
                TO_CHAR(payroll_month, 'YYYY-MM-DD') AS payroll_month,
                status,
                finalized_at
    `, [parsed.monthStart, req.user?.id || null]);
    if (!result.rows.length) {
      return res.status(409).json({ message: 'Draft payroll run not found or already finalized' });
    }
    if (res.locals) res.locals.auditAction = 'PAYROLL_FINALIZED';
    res.json({ success: true, run: result.rows[0] });
  } catch (error) {
    console.error('[PAYROLL] Finalize error:', error.message);
    res.status(500).json({ message: 'Failed to finalize payroll' });
  }
};

const getRuns = async (_req, res) => {
  try {
    await ensurePayrollSchema();
    const result = await pool.query(`
      SELECT id,
             TO_CHAR(payroll_month, 'YYYY-MM-DD') AS payroll_month,
             status,
             calculation_method,
             created_at,
             finalized_at
        FROM payroll_runs
       ORDER BY payroll_month DESC
       LIMIT 24
    `);
    res.json({ success: true, runs: result.rows });
  } catch (error) {
    console.error('[PAYROLL] Runs error:', error.message);
    res.status(500).json({ message: 'Failed to load payroll runs' });
  }
};

const getRunDetails = async (req, res) => {
  try {
    await ensurePayrollSchema();
    const parsed = parsePayrollMonth(req.params.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });

    const runResult = await pool.query(`
      SELECT id,
             TO_CHAR(payroll_month, 'YYYY-MM-DD') AS payroll_month,
             status,
             calculation_method,
             created_at,
             finalized_at
        FROM payroll_runs
       WHERE payroll_month = $1::date
       LIMIT 1
    `, [parsed.monthStart]);

    if (!runResult.rows.length) {
      return res.status(404).json({ message: 'Payroll run not found' });
    }

    const run = runResult.rows[0];
    const itemsResult = await pool.query(`
      SELECT pi.id, pi.run_id, pi.user_id,
             u.employee_id, u.full_name, u.department, u.designation,
             pi.gross_salary, pi.per_day_salary, pi.calendar_days,
             pi.working_days, pi.present_days, pi.paid_leave_days,
             pi.unpaid_leave_days, pi.absent_days,
             pi.weekend_duty_days, pi.weekend_duty_bonus,
             pi.unpaid_deduction, pi.tax_deduction, pi.other_deduction,
             pi.net_salary, pi.details
        FROM payroll_items pi
        JOIN users u ON u.id = pi.user_id
       WHERE pi.run_id = $1
       ORDER BY u.full_name ASC
    `, [run.id]);

    res.json({
      success: true,
      run,
      items: itemsResult.rows.map(normalizePayrollItemRow),
    });
  } catch (error) {
    console.error('[PAYROLL] Run details error:', error.message);
    res.status(500).json({ message: 'Failed to load payroll run details' });
  }
};

const getPayslip = async (req, res) => {
  try {
    await ensurePayrollSchema();
    const userId = parsePositiveUserId(req.params.userId);
    if (!userId) return res.status(400).json({ message: 'Invalid employee' });
    const parsed = parsePayrollMonth(req.query.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    const result = await pool.query(`
      SELECT pi.id, pi.run_id, pi.user_id,
             pi.gross_salary, pi.per_day_salary, pi.calendar_days,
             pi.working_days, pi.present_days, pi.paid_leave_days,
             pi.unpaid_leave_days, pi.absent_days,
             pi.weekend_duty_days, pi.weekend_duty_bonus,
             pi.unpaid_deduction, pi.tax_deduction, pi.other_deduction,
             pi.net_salary, pi.details,
             u.employee_id, u.full_name, u.department, u.designation,
             TO_CHAR(pr.payroll_month, 'YYYY-MM-DD') AS payroll_month,
             pr.status AS run_status,
             pr.finalized_at
        FROM payroll_items pi
        JOIN payroll_runs pr ON pr.id = pi.run_id
        JOIN users u ON u.id = pi.user_id
       WHERE pi.user_id = $1
         AND pr.payroll_month = $2::date
       LIMIT 1
    `, [userId, parsed.monthStart]);
    if (!result.rows.length) return res.status(404).json({ message: 'Payslip not found' });
    res.json({ success: true, payslip: normalizePayrollItemRow(result.rows[0]) });
  } catch (error) {
    console.error('[PAYROLL] Payslip error:', error.message);
    res.status(500).json({ message: 'Failed to load payslip' });
  }
};

module.exports = {
  getSalaryList,
  saveSalary,
  getPreview,
  calculateRun,
  finalizeRun,
  getRuns,
  getRunDetails,
  getPayslip,
};
