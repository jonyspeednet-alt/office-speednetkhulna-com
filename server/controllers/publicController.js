const pool = require('../utilities/db');

const getPublicEmployeeProfile = async (req, res) => {
  try {
    const { employee_id } = req.params;
    if (!employee_id || !/^[A-Z0-9\-]+$/i.test(employee_id)) {
      return res.status(400).json({ message: 'Invalid employee ID' });
    }
    const result = await pool.query(
      `SELECT employee_id, full_name, designation, department, blood_group,
              profile_pic, status, joining_date
       FROM users WHERE employee_id = $1`,
      [employee_id.toUpperCase()]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Employee not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('getPublicEmployeeProfile Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { getPublicEmployeeProfile };
