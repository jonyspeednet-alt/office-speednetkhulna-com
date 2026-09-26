const pool = require('../utilities/db');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { resolvePermission } = require('../utilities/permissionRegistry');

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
const BCRYPT_RE = /^\$2[aby]\$/;
const escapeLike = (s) => String(s).replace(/([%_\\])/g, '\\$1');
const MIN_PASSWORD_LEN = 4;

const canManageUsers = (user) => resolvePermission(user, 'users.manage');
// S1: fail closed — only users with users.edit.any may edit others unless
// the operator explicitly opts back into the legacy override.
const allowProfileEditOverride = String(process.env.ALLOW_PROFILE_EDIT_OVERRIDE || 'false').toLowerCase() === 'true';
const canEditAnyProfile = (user) => {
  if (resolvePermission(user, 'users.edit.any')) return true;
  return allowProfileEditOverride;
};

const generateID = async () => {
  const prefix = 'SNKHL-';
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const numbers = '23456789';
  const combinedChars = letters + numbers;
  const MAX_ATTEMPTS = 20;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const digitPart = numbers.charAt(Math.floor(Math.random() * numbers.length));
    let randomPart = '';
    for (let i = 0; i < 3; i++) randomPart += combinedChars.charAt(Math.floor(Math.random() * combinedChars.length));
    const mixed = (digitPart + randomPart).split('').sort(() => 0.5 - Math.random()).join('');
    const candidateID = prefix + mixed;
    const res = await pool.query('SELECT id FROM users WHERE employee_id = $1', [candidateID]);
    if (res.rows.length === 0) return candidateID;
  }
  throw new Error('Failed to generate unique employee ID after maximum attempts');
};

const getNextEmployeeId = async (req, res) => {
  try { const id = await generateID(); res.json({ id }); }
  catch (error) { res.status(500).json({ message: 'Error generating ID' }); }
};

const getEmployees = async (req, res) => {
  try {
    const { search, dept } = req.query;
    let query = 'SELECT id, employee_id, full_name, father_name, designation, email, role, department, status, phone, blood_group, profile_pic, present_address, permanent_address, nid_number, joining_date, reporting_manager, work_location, employment_type FROM users';
    const params = [];
    const conditions = [];
    if (search) { conditions.push(`(full_name ILIKE $${params.length + 1} ESCAPE '\\' OR employee_id ILIKE $${params.length + 1} ESCAPE '\\')`); params.push(`%${escapeLike(search)}%`); }
    if (dept && dept.trim() !== '') { conditions.push(`department = $${params.length + 1}`); params.push(dept); }
    if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
    query += ' ORDER BY id DESC LIMIT 500';
    const result = await pool.query(query, params);
    const currentUserId = Number(req.user?.id || 0);
    const viewerIsManager = canManageUsers(req.user);
    const employees = result.rows.map(user => {
      const { password, ...userInfo } = user;
      if (Number(userInfo.id) !== currentUserId && !viewerIsManager) {
        userInfo.employee_id = null;
        // S1/S17: never expose NID / addresses to non-managers for other users
        userInfo.nid_number = null;
        userInfo.present_address = null;
        userInfo.permanent_address = null;
      }
      return userInfo;
    });
    res.json(employees);
  } catch (error) {
    console.error('getEmployees Error:', error);
    res.status(500).json({ message: 'Database Error: ' + error.message });
  }
};

const getDepartments = async (req, res) => {
  try { const result = await pool.query('SELECT * FROM departments ORDER BY dept_name ASC'); res.json(result.rows); }
  catch (error) { res.status(500).json({ message: 'Server Error' }); }
};

const addEmployee = async (req, res) => {
  try {
    if (!canManageUsers(req.user)) return res.status(403).json({ message: 'Unauthorized' });
    const { full_name, designation, email, phone, emergency_phone, present_address, permanent_address, blood_group, nid_number, joining_date, password, department, role: employeeRole, status, reporting_manager, work_location, employment_type } = req.body;
    const father_name = (req.body.father_name || '').trim();
    const rawEmployeeId = (req.body.employee_id || '').trim();
    const employee_id = rawEmployeeId || await generateID();
    const profile_pic = req.files?.profile_pic ? req.files.profile_pic[0].filename : 'default.png';
    const nid_pic = req.files?.nid_pic ? req.files.nid_pic[0].filename : null;
    const can_take_action = (employeeRole === 'Admin' || employeeRole === 'HR') ? 1 : 0;
    const j_date = joining_date || new Date().toISOString().split('T')[0];
    const userStatus = status || 'Active';
    if (!password) return res.status(400).json({ message: 'Password is required' });
    if (String(password).length < MIN_PASSWORD_LEN) return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LEN} characters` });
    // S2: always store bcrypt hash, never plaintext
    const pass = await bcrypt.hash(String(password), 10);
    const roleIdRes = await pool.query('SELECT id FROM roles WHERE LOWER(name) = LOWER($1) LIMIT 1', [employeeRole || 'Staff']);
    const role_id = roleIdRes.rows[0]?.id || null;
    const query = 'INSERT INTO users (employee_id, full_name, father_name, designation, email, phone, emergency_phone, present_address, permanent_address, blood_group, nid_number, nid_pic, joining_date, password, role, role_id, department, can_take_action, profile_pic, status, reporting_manager, work_location, employment_type) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id, employee_id';
    const values = [employee_id, full_name, father_name, designation, email, phone, emergency_phone, present_address, permanent_address, blood_group, nid_number, nid_pic, j_date, pass, employeeRole, role_id, department, can_take_action, profile_pic, userStatus, reporting_manager || null, work_location || null, employment_type || null];
    const result = await pool.query(query, values);
    res.status(201).json({ message: 'Employee added successfully', employee_id: result.rows[0].employee_id });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'এই কর্মী আইডিটি ইতিমধ্যে অন্য কর্মীর প্রোফাইলে ব্যবহৃত হচ্ছে। অন্য আইডি দিন অথবা খালি রাখুন।' });
    }
    console.error('addEmployee Error:', error);
    res.status(500).json({ message: 'Database Error' });
  }
};

const getEmployeeById = async (req, res) => {
  try {
    const { id } = req.params;
    const { id: currentUserId } = req.user;
    const targetUserId = parseInt(id, 10);
    if (targetUserId !== currentUserId && !canEditAnyProfile(req.user)) return res.status(403).json({ message: 'Unauthorized' });
    const result = await pool.query('SELECT id, employee_id, full_name, father_name, designation, email, role, department, status, phone, blood_group, profile_pic, present_address, permanent_address, nid_number, joining_date, reporting_manager, work_location, employment_type, token_version FROM users WHERE id = $1', [id]);
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found' });
    const user = result.rows[0];
    delete user.password;
    // S1: token_version is session-security internals — never expose.
    // Non-managers viewing someone else get a reduced column set.
    delete user.token_version;
    if (targetUserId !== currentUserId && !canManageUsers(req.user)) {
      user.nid_number = null;
      user.present_address = null;
      user.permanent_address = null;
    }
    res.json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server Error' });
  }
};

const updateEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const currentUserId = req.user?.id;
    const targetUserId = parseInt(id, 10);
    const hasOverrideEdit = canEditAnyProfile(req.user);
    if (targetUserId !== currentUserId && !hasOverrideEdit) return res.status(403).json({ message: 'Unauthorized' });
    const currentDataRes = await pool.query('SELECT id, employee_id, full_name, father_name, designation, email, phone, emergency_phone, present_address, permanent_address, blood_group, nid_number, nid_pic, joining_date, password, role, role_id, department, can_take_action, profile_pic, status, reporting_manager, work_location, employment_type, token_version FROM users WHERE id = $1', [id]);
    if (currentDataRes.rows.length === 0) return res.status(404).json({ message: 'User not found' });
    const currentUserData = currentDataRes.rows[0];
    let { full_name, designation, email, phone, joining_date, password, role, department, emergency_phone, nid_number, blood_group, present_address, permanent_address, status, reporting_manager, work_location, employment_type } = req.body;
    let employee_id = req.body.employee_id !== undefined ? String(req.body.employee_id).trim() : currentUserData.employee_id;
    if (!employee_id) employee_id = currentUserData.employee_id;
    const father_name = req.body.father_name !== undefined ? String(req.body.father_name).trim() : (currentUserData.father_name || '');
    full_name = full_name !== undefined ? full_name : currentUserData.full_name;
    designation = designation !== undefined ? designation : currentUserData.designation;
    email = email !== undefined ? email : currentUserData.email;
    phone = phone !== undefined ? phone : currentUserData.phone;
    joining_date = (joining_date !== undefined && joining_date !== '') ? joining_date : currentUserData.joining_date;
    if (joining_date && isNaN(Date.parse(joining_date))) {
      console.warn(`Invalid joining_date value received: "${joining_date}" for user ${id}, falling back to DB value`);
      joining_date = currentUserData.joining_date;
    }
    role = role !== undefined ? role : currentUserData.role;
    department = department !== undefined ? department : currentUserData.department;
    emergency_phone = emergency_phone !== undefined ? emergency_phone : currentUserData.emergency_phone;
    nid_number = nid_number !== undefined ? nid_number : currentUserData.nid_number;
    blood_group = blood_group !== undefined ? blood_group : currentUserData.blood_group;
    present_address = present_address !== undefined ? present_address : currentUserData.present_address;
    permanent_address = permanent_address !== undefined ? permanent_address : currentUserData.permanent_address;
    status = status !== undefined ? status : currentUserData.status;
    reporting_manager = reporting_manager !== undefined ? reporting_manager : currentUserData.reporting_manager;
    work_location = work_location !== undefined ? work_location : currentUserData.work_location;
    employment_type = employment_type !== undefined ? employment_type : currentUserData.employment_type;
    let profile_pic = currentUserData.profile_pic;
    let nid_pic = currentUserData.nid_pic;
    if (req.files?.profile_pic) {
      if (profile_pic && profile_pic !== 'default.png') { 
        const oldPath = path.join(UPLOADS_DIR, profile_pic); 
        if (fs.existsSync(oldPath)) { 
          try { fs.unlinkSync(oldPath); } catch (err) { console.error(err); } 
        } 
      }
      const newFile = req.files.profile_pic[0];
      const savedPath = path.join(UPLOADS_DIR, newFile.filename);
      if (!fs.existsSync(savedPath)) {
        console.error('Uploaded profile_pic not found on disk:', savedPath);
      }
      profile_pic = newFile.filename;
    }
    if (req.files?.nid_pic) {
      if (nid_pic) { 
        const oldPath = path.join(UPLOADS_DIR, nid_pic); 
        if (fs.existsSync(oldPath)) { 
          try { fs.unlinkSync(oldPath); } catch (err) { console.error(err); } 
        } 
      }
      nid_pic = req.files.nid_pic[0].filename;
    }
    // S1: privilege fields (role/status/employee_id) are users.manage-only.
    // A caller can never change their OWN role/status/employee_id either.
    const isManager = canManageUsers(req.user);
    const isSelf = targetUserId === Number(currentUserId);
    if (!isManager) {
      role = currentUserData.role;
      status = currentUserData.status;
      employee_id = currentUserData.employee_id;
    } else if (isSelf) {
      role = currentUserData.role;
      status = currentUserData.status;
      employee_id = currentUserData.employee_id;
    }
    // S2: hash any newly supplied password; non-managers may not set
    // passwords for OTHER users (profile fields only).
    let passwordChanged = false;
    let newPassword = currentUserData.password;
    const passwordSupplied = password && String(password).trim() !== '';
    if (passwordSupplied && (isManager || isSelf)) {
      if (String(password).length < MIN_PASSWORD_LEN) return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LEN} characters` });
      newPassword = await bcrypt.hash(String(password), 10);
      passwordChanged = true;
    } else if (passwordSupplied && !BCRYPT_RE.test(String(currentUserData.password || ''))) {
      // Legacy plaintext row being re-saved without a new password — upgrade opportunistically
      newPassword = await bcrypt.hash(String(currentUserData.password), 10);
      passwordChanged = false;
    }
    let query, values;
    if (isManager) {
      const can_take_action = ['admin', 'super admin'].includes(String(role || 'Staff').toLowerCase()) ? 1 : 0;
      const updatedStatus = status || 'Active';
      const roleIdRes = await pool.query('SELECT id FROM roles WHERE LOWER(name) = LOWER($1) LIMIT 1', [role || 'Staff']);
      const role_id = roleIdRes.rows[0]?.id || currentUserData.role_id || null;
      // Increment token_version when password changes to invalidate old tokens
      const tokenVersionInc = passwordChanged ? ', token_version = COALESCE(token_version, 0) + 1' : '';
      query = `UPDATE users SET employee_id=$1, full_name=$2, father_name=$3, designation=$4, email=$5, phone=$6, joining_date=$7::date, password=$8, role=$9, role_id=$10, department=$11, can_take_action=$12, profile_pic=$13, emergency_phone=$14, nid_number=$15, nid_pic=$16, blood_group=$17, present_address=$18, permanent_address=$19, status=$20, reporting_manager=$21, work_location=$22, employment_type=$23${tokenVersionInc} WHERE id=$24`;
      values = [employee_id, full_name, father_name, designation, email, phone, joining_date, newPassword, role, role_id, department, can_take_action, profile_pic, emergency_phone, nid_number, nid_pic, blood_group, present_address, permanent_address, updatedStatus, reporting_manager || null, work_location || null, employment_type || null, id];
    } else if (!isSelf && hasOverrideEdit) {
      // HR-style edit: profile fields only — no password/role/status/employee_id.
      query = `UPDATE users SET full_name=$1, father_name=$2, designation=$3, email=$4, phone=$5, joining_date=$6::date, department=$7, profile_pic=$8, emergency_phone=$9, nid_number=$10, nid_pic=$11, blood_group=$12, present_address=$13, permanent_address=$14, reporting_manager=$15, work_location=$16, employment_type=$17 WHERE id=$18`;
      values = [full_name, father_name, designation, email, phone, joining_date, department, profile_pic, emergency_phone, nid_number, nid_pic, blood_group, present_address, permanent_address, reporting_manager || null, work_location || null, employment_type || null, id];
    } else {
      if (!passwordChanged) return res.status(400).json({ message: 'Nothing to update' });
      query = 'UPDATE users SET password=$1, token_version = COALESCE(token_version, 0) + 1 WHERE id=$2';
      values = [newPassword, id];
    }
    await pool.query(query, values);
    res.json({ message: 'Profile updated successfully' });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'এই কর্মী আইডিটি ইতিমধ্যে অন্য কর্মীর প্রোফাইলে ব্যবহৃত হচ্ছে। অন্য আইডি দিন।' });
    }
    console.error('updateEmployee Error:', error);
    res.status(500).json({ message: 'Database Error', detail: error.message });
  }
};

// NEW: Toggle employee active/inactive
const toggleEmployeeStatus = async (req, res) => {
  try {
    if (!canManageUsers(req.user)) return res.status(403).json({ message: 'Unauthorized: Only admins can change employee status' });
    const { id } = req.params;
    const targetUserId = parseInt(id, 10);
    if (targetUserId === Number(req.user?.id)) return res.status(400).json({ message: 'You cannot change your own status' });
    const currentRes = await pool.query('SELECT id, full_name, status FROM users WHERE id = $1', [id]);
    if (currentRes.rows.length === 0) return res.status(404).json({ message: 'Employee not found' });
    const currentStatus = String(currentRes.rows[0].status || 'Active').toLowerCase();
    const newStatus = currentStatus === 'active' ? 'Inactive' : 'Active';
    await pool.query('UPDATE users SET status = $1 WHERE id = $2', [newStatus, id]);
    res.json({ message: `Employee status updated to ${newStatus}`, id: targetUserId, name: currentRes.rows[0].full_name, old_status: currentStatus === 'active' ? 'Active' : 'Inactive', new_status: newStatus });
  } catch (error) {
    console.error('toggleEmployeeStatus Error:', error);
    res.status(500).json({ message: 'Database Error' });
  }
};

module.exports = { getEmployees, getDepartments, getNextEmployeeId, addEmployee, getEmployeeById, updateEmployee, toggleEmployeeStatus };
