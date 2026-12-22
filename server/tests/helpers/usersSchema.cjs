// users/roles tables for disposable schemas. Column set covers what login,
// /auth/me and the employee update path read. `withPublicId` builds the post-migration shape.
const createRolesAndUsers = async (pool, { withPublicId = true } = {}) => {
  await pool.query(`
    CREATE TABLE roles (id SERIAL PRIMARY KEY, name TEXT);
    CREATE TABLE users (
      id SERIAL PRIMARY KEY,
      ${withPublicId ? 'public_id UUID,' : ''}
      employee_id TEXT, full_name TEXT, father_name TEXT, designation TEXT, email TEXT, phone TEXT,
      emergency_phone TEXT, present_address TEXT, permanent_address TEXT, blood_group TEXT,
      nid_number TEXT, nid_pic TEXT, joining_date DATE, password TEXT, role TEXT, role_id INT,
      department TEXT, can_take_action BOOLEAN DEFAULT FALSE, profile_pic TEXT,
      status TEXT DEFAULT 'active', reporting_manager TEXT, leave_approver_id INT,
      final_leave_approver_id INT, work_location TEXT, employment_type TEXT, biometric_pin TEXT,
      office_start_time TEXT, office_end_time TEXT, grace_period_minutes INT DEFAULT 10,
      is_night_shift BOOLEAN DEFAULT FALSE, weekly_off TEXT, token_version INT NOT NULL DEFAULT 0,
      must_change_password BOOLEAN DEFAULT FALSE, exclude_from_attendance BOOLEAN NOT NULL DEFAULT FALSE,
      exclude_from_payroll BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ, updated_by INT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    INSERT INTO roles (id, name) VALUES (1, 'Admin'), (2, 'Staff');
  `);
};

const insertUser = async (pool, row) => {
  const cols = Object.keys(row);
  const vals = Object.values(row);
  const { rows } = await pool.query(
    `INSERT INTO users (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    vals,
  );
  return rows[0].id;
};

module.exports = { createRolesAndUsers, insertUser };
