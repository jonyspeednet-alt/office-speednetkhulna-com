// Fields that must never appear in general-purpose API JSON, regardless of
// who is viewing. Server code may still read them internally (e.g. password
// verification, device sync matching); only the outgoing payload is filtered.
const NEVER_RETURNED_USER_FIELDS = Object.freeze([
  'password',
  'token_version',
  'biometric_pin',
]);

/**
 * Returns a shallow copy of a user row with every never-returned field
 * removed (absent, not null).
 */
const stripSensitiveUserFields = (row) => {
  const out = { ...row };
  for (const field of NEVER_RETURNED_USER_FIELDS) delete out[field];
  return out;
};

// Explicit users column allowlist for API responses (never SELECT *).
// Mirrors the column list already used by profileController. Internal-only
// columns (password, token_version, biometric_pin) are deliberately absent.
const USER_PUBLIC_COLUMNS = Object.freeze([
  'id', 'public_id', 'employee_id', 'full_name', 'father_name', 'email', 'phone', 'emergency_phone',
  'designation', 'department', 'role', 'role_id', 'can_take_action', 'must_change_password',
  "(SELECT r.name FROM roles r WHERE r.id = users.role_id) AS role_name",
  'status', 'joining_date', 'weekly_off', 'blood_group', 'work_location', 'employment_type',
  'reporting_manager', 'leave_approver_id', 'final_leave_approver_id',
  "(SELECT la.full_name FROM users la WHERE la.id = users.leave_approver_id) AS leave_approver_name",
  "(SELECT fla.full_name FROM users fla WHERE fla.id = users.final_leave_approver_id) AS final_leave_approver_name",
  'nid_number', 'nid_pic', 'present_address', 'permanent_address',
  'profile_pic', 'office_start_time', 'office_end_time', 'grace_period_minutes',
  'is_night_shift', 'exclude_from_attendance', 'exclude_from_payroll', 'created_at',
]);

// Login additionally needs the password hash and token_version for server-side
// verification only; these never reach the response (see stripSensitiveUserFields).
const LOGIN_INTERNAL_COLUMNS = Object.freeze(['password', 'token_version']);

module.exports = {
  NEVER_RETURNED_USER_FIELDS,
  USER_PUBLIC_COLUMNS,
  LOGIN_INTERNAL_COLUMNS,
  stripSensitiveUserFields,
};
