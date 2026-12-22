import { normalizeOfficeName } from '../constants/branches.js';

export const compareEmployeeNames = (a, b) =>
  (a.full_name || '').trim().localeCompare((b.full_name || '').trim(), 'en', { sensitivity: 'base' });

const profileFields = [
  'full_name', 'father_name', 'designation', 'department', 'email', 'phone',
  'emergency_phone', 'blood_group', 'nid_number', 'joining_date',
  'present_address', 'permanent_address', 'reporting_manager', 'leave_approver_id', 'final_leave_approver_id',
  'work_location', 'employment_type', 'biometric_pin',
  'office_start_time', 'office_end_time', 'grace_period_minutes', 'is_night_shift',
  'exclude_from_attendance', 'exclude_from_payroll',
];

export const normalizeEmployeeForm = (employee) => ({
  ...employee,
  leave_approver_id: employee.leave_approver_id ? String(employee.leave_approver_id) : '',
  final_leave_approver_id: employee.final_leave_approver_id ? String(employee.final_leave_approver_id) : '',
  role: employee.role_name || employee.role || '',
  blood_group: String(employee.blood_group || '').trim().toUpperCase(),
  work_location: normalizeOfficeName(employee.work_location),
  office_start_time: employee.office_start_time ? String(employee.office_start_time).substring(0, 5) : '09:30',
  office_end_time: employee.office_end_time ? String(employee.office_end_time).substring(0, 5) : '19:30',
  grace_period_minutes: employee.grace_period_minutes ?? 10,
  is_night_shift: Boolean(employee.is_night_shift),
  exclude_from_attendance: Boolean(employee.exclude_from_attendance),
  exclude_from_payroll: Boolean(employee.exclude_from_payroll),
  status: ['active', 'inactive'].includes(String(employee.status || '').toLowerCase())
    ? String(employee.status).toLowerCase() === 'active' ? 'Active' : 'Inactive'
    : employee.status || '',
});

const managerOnlyProfileFields = new Set([
  'work_location',
  'biometric_pin',
  'office_start_time',
  'office_end_time',
  'grace_period_minutes',
  'is_night_shift',
  'exclude_from_attendance',
  'exclude_from_payroll',
  'nid_number',
  'present_address',
  'permanent_address',
]);

// Send editable changes only. Display metadata and unchanged stale values must
// never become writes, particularly role_id and private fields masked by the API.
export const buildEmployeeUpdate = (form, initial, { canEditProfile, canManageAccount, isOwnProfile }) => {
  const data = new FormData();
  const fields = canEditProfile
    ? profileFields.filter((field) => !managerOnlyProfileFields.has(field) || canManageAccount)
    : [];
  if (canManageAccount && !isOwnProfile) fields.push('employee_id', 'role', 'status');
  for (const key of fields) {
    // Cleared fields send '' and rely on server ''→null coercion for explicit-null clearing.
    const value = form[key] ?? '';
    // Clearing joining_date is a silent server no-op (server keeps old), so skip it.
    if (key === 'joining_date' && !value && initial?.[key]) continue;
    if (String(value) !== String(initial?.[key] ?? '')) data.append(key, value);
  }
  if (canEditProfile) {
    if (form.profile_pic instanceof File) data.append('profile_pic', form.profile_pic);
    if (form.nid_pic instanceof File && (canManageAccount || isOwnProfile)) {
      data.append('nid_pic', form.nid_pic);
    }
  }
  if (canManageAccount && !isOwnProfile && form.password) data.append('password', form.password);
  return data;
};
