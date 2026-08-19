const pool = require('../utilities/db');

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS appointment_letters (
      id SERIAL PRIMARY KEY,
      employee_name TEXT,
      employee_id TEXT,
      letter_type TEXT,
      form_data JSONB,
      created_by INTEGER REFERENCES users(id),
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
}
ensureTable().catch(err => console.error('[appointmentLetters] Table init error:', err.message));

exports.saveLetter = async (req, res) => {
  try {
    const { employee_name, employee_id, letter_type, form_data } = req.body;
    const created_by = req.user?.id;
    if (!form_data) return res.status(400).json({ error: 'form_data is required' });
    const result = await pool.query(
      `INSERT INTO appointment_letters (employee_name, employee_id, letter_type, form_data, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [employee_name || null, employee_id || null, letter_type || null, JSON.stringify(form_data), created_by]
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[appointmentLetters] save error:', err.message);
    res.status(500).json({ error: 'Failed to save letter' });
  }
};

exports.getMyLetters = async (req, res) => {
  try {
    const created_by = req.user?.id;
    const result = await pool.query(
      `SELECT id, employee_name, employee_id, letter_type, created_at, updated_at
       FROM appointment_letters WHERE created_by = $1 ORDER BY updated_at DESC`,
      [created_by]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('[appointmentLetters] list error:', err.message);
    res.status(500).json({ error: 'Failed to fetch letters' });
  }
};

exports.getLetterById = async (req, res) => {
  try {
    const { id } = req.params;
    const created_by = req.user?.id;
    const result = await pool.query(
      `SELECT * FROM appointment_letters WHERE id = $1 AND created_by = $2`,
      [id, created_by]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Letter not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[appointmentLetters] get error:', err.message);
    res.status(500).json({ error: 'Failed to fetch letter' });
  }
};

exports.updateLetter = async (req, res) => {
  try {
    const { id } = req.params;
    const { employee_name, employee_id, letter_type, form_data } = req.body;
    const created_by = req.user?.id;
    const result = await pool.query(
      `UPDATE appointment_letters
       SET employee_name = COALESCE($1, employee_name),
           employee_id = COALESCE($2, employee_id),
           letter_type = COALESCE($3, letter_type),
           form_data = COALESCE($4, form_data),
           updated_at = NOW()
       WHERE id = $5 AND created_by = $6 RETURNING *`,
      [employee_name, employee_id, letter_type, form_data ? JSON.stringify(form_data) : null, id, created_by]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Letter not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[appointmentLetters] update error:', err.message);
    res.status(500).json({ error: 'Failed to update letter' });
  }
};

exports.deleteLetter = async (req, res) => {
  try {
    const { id } = req.params;
    const created_by = req.user?.id;
    const result = await pool.query(
      `DELETE FROM appointment_letters WHERE id = $1 AND created_by = $2 RETURNING id`,
      [id, created_by]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Letter not found' });
    res.json({ success: true, id: result.rows[0].id });
  } catch (err) {
    console.error('[appointmentLetters] delete error:', err.message);
    res.status(500).json({ error: 'Failed to delete letter' });
  }
};
