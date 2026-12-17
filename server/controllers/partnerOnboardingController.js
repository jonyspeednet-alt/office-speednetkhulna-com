const pool = require('../utilities/db');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
let bcrypt;
try { bcrypt = require('bcrypt'); } catch (_) { bcrypt = require('bcryptjs'); }
const {
  onboardingStatusError,
  canWriteOnboarding,
  canDeleteOnboarding,
  prepareOnboardingApprovals,
} = require('../utilities/onboardingAuthorization');
const {
  normalizePartnerType,
  toDbPartnerType,
  parseFlexibleDate,
  parseNumOrNull,
  parseAgentCommission,
  extractIncomingFormData,
  extractOnboardingColumns,
  sanitizeFormPhoto,
  safePhotoAbsPath,
  cleanupUploadedFile,
} = require('../utilities/partnerOnboardingHelpers');
const { createValidatedDiskStorage } = require('../middleware/uploadMiddleware');

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads/partner_onboarding');
const escapeLike = (s) => String(s).replace(/([%_\\])/g, '\\$1');
try { if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true }); } catch (_) {}

const ONBOARDING_EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
const ALLOWED_ONBOARDING_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const storage = createValidatedDiskStorage({
  destination: UPLOADS_DIR,
  filename: (req, file, mime) => {
    const ext = ONBOARDING_EXT_BY_MIME[mime] || '.jpg';
    return `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
    const orig = String(file.originalname || '').toLowerCase();
    const ext = orig.includes('.') ? orig.slice(orig.lastIndexOf('.')) : '';
    if (!ONBOARDING_EXT_BY_MIME[mime] || !ALLOWED_ONBOARDING_EXT.has(ext)) {
      return cb(new Error('Only JPG/PNG/WebP/GIF images allowed'), false);
    }
    cb(null, true);
  },
});

const parsePositiveId = (raw) => {
  const n = Number.parseInt(String(raw || ''), 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const createResellerForOnboarding = async (client, formData, onboardingRow) => {
  const resellerName = String(formData.partnerName || formData.partner_name || onboardingRow.partner_name || '').trim();
  if (!resellerName) throw new Error('Partner name missing for reseller creation');

  let finalUserId = String(formData.partnerUserId || formData.user_id || onboardingRow.reseller_code || '').trim();
  if (!finalUserId) {
    let slug = resellerName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!slug || slug.length < 3) {
      const contactDigits = String(formData.contactNumber || formData.contact_number || onboardingRow.contact_number || '').replace(/\D/g, '').slice(-6);
      slug = contactDigits && contactDigits.length >= 4 ? `partner${contactDigits}` : `partner${Date.now().toString().slice(-6)}`;
    }
    if (slug.length > 20) slug = slug.slice(0, 20);
    finalUserId = `${slug}_${Math.floor(1000 + Math.random() * 9000)}`;
  }

  const dup = await client.query('SELECT id FROM resellers WHERE user_id=$1 LIMIT 1', [finalUserId]);
  if (dup.rows.length) {
    const err = new Error(`Reseller code already exists: ${finalUserId}`);
    err.code = 'DUPLICATE_RESSELLER';
    err.reseller_id = dup.rows[0].id;
    throw err;
  }

  const companyName = String(formData.partnerName || formData.company_name || resellerName).trim();
  const contactNo = String(formData.contactNumber || formData.contact_number || onboardingRow.contact_number || '').trim() || finalUserId;
  const popLocation = String(formData.address || formData.popAddress || onboardingRow.address || '').trim() || null;
  const partnerTypeDb = toDbPartnerType(formData.partnerType || formData.partner_type || onboardingRow.partner_type);
  const onboardingDate =
    parseFlexibleDate(formData.onboardingDate || formData.onboarding_date) ||
    onboardingRow.onboarding_date ||
    new Date().toISOString().slice(0, 10);
  const latitude = formData.latitude ? String(formData.latitude).trim() : null;
  const longitude = formData.longitude ? String(formData.longitude).trim() : null;

  const numVal = (v) => parseNumOrNull(v) || 0;
  const iig = numVal(formData.distIig);
  const ggc = numVal(formData.distGgc);
  const fna = numVal(formData.distFna);
  const bdix = numVal(formData.distBdix);
  const cdnBw = numVal(formData.distCdn);
  const nttnCap = numVal(formData.distNttnCapacity || formData.distTotalCapacity || formData.distNttn);
  const nttnLink = String(formData.distNttnLinkId || formData.distNttnProvider || '').trim() || null;
  const nttnType = String(formData.distNttnType || '').trim() || null;

  const suppliedOnboardPw = String(formData.password || '').trim();
  const onboardIds = [String(formData.contactNumber || '').trim(), String(contactNo || '').trim(), String(finalUserId || '').trim()].filter(Boolean);
  let passwordRaw = null;
  let onboardMustChange = true;
  if (suppliedOnboardPw) {
    if (suppliedOnboardPw.length < 8 || onboardIds.includes(suppliedOnboardPw)) {
      const err = new Error('Password must be at least 8 characters and not the phone number or user ID');
      err.code = 'INVALID_PASSWORD';
      throw err;
    }
    passwordRaw = suppliedOnboardPw;
    onboardMustChange = false;
  } else {
    passwordRaw = crypto.randomBytes(9).toString('base64url');
  }
  const hashed = await bcrypt.hash(passwordRaw, 10);

  let newResellerId = null;
  try {
    const ins = await client.query(
      `INSERT INTO resellers (user_id, reseller_name, company_name, pop_location, contact_no, iig_bw, bdix_bw, ggc_bw, fna_bw, cdn_bw, nttn_capacity, nttn_link, nttn_type, latitude, longitude, partner_type, password, joining_date, created_at, last_activity_date, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::date,NOW(),NOW(),'inactive') RETURNING id`,
      [finalUserId, resellerName, companyName, popLocation, contactNo, iig, bdix, ggc, fna, cdnBw, nttnCap, nttnLink, nttnType, latitude, longitude, partnerTypeDb, hashed, onboardingDate]
    );
    newResellerId = ins.rows[0].id;
  } catch (e) {
    if ((e.code === '23505' && String(e.constraint || '').includes('user_id')) || String(e.message || '').includes('user_id')) {
      const dupCheck = await client.query('SELECT id FROM resellers WHERE user_id=$1 LIMIT 1', [finalUserId]);
      const err = new Error(`Reseller code already exists: ${finalUserId}`);
      err.code = 'DUPLICATE_RESSELLER';
      err.reseller_id = dupCheck.rows[0]?.id || null;
      throw err;
    }
    try {
      const ins2 = await client.query(
        `INSERT INTO resellers (user_id, reseller_name, company_name, pop_location, contact_no, partner_type, password, created_at, last_activity_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW(),'inactive') RETURNING id`,
        [finalUserId, resellerName, companyName, popLocation, contactNo, partnerTypeDb, hashed]
      );
      newResellerId = ins2.rows[0].id;
      try {
        await client.query(`UPDATE resellers SET iig_bw=$1, bdix_bw=$2, ggc_bw=$3, fna_bw=$4, cdn_bw=$5, nttn_capacity=$6 WHERE id=$7`, [iig, bdix, ggc, fna, cdnBw, nttnCap, newResellerId]);
      } catch (_) {}
    } catch (e2) {
      if (e2.code === '23505') {
        const dupCheck = await client.query('SELECT id FROM resellers WHERE user_id=$1 LIMIT 1', [finalUserId]);
        const err = new Error(`Reseller code already exists: ${finalUserId}`);
        err.code = 'DUPLICATE_RESSELLER';
        err.reseller_id = dupCheck.rows[0]?.id || null;
        throw err;
      }
      throw e2;
    }
  }

  const owners = Array.isArray(formData.owners) ? formData.owners : [];
  for (let i = 0; i < owners.length; i += 1) {
    const pName = String(owners[i]?.name || '').trim();
    const pPhone = String(owners[i]?.mobile || '').trim();
    if (pName || pPhone) {
      try {
        await client.query(
          `INSERT INTO reseller_partners (reseller_id, partner_name, contact_no, sort_order) VALUES ($1,$2,$3,$4)`,
          [newResellerId, pName || resellerName, pPhone || contactNo, i]
        );
      } catch (_) {}
    }
  }
  if (!owners.length || !owners.some((o) => (o?.name || '').trim())) {
    try {
      await client.query(
        `INSERT INTO reseller_partners (reseller_id, partner_name, contact_no, sort_order) VALUES ($1,$2,$3,0)`,
        [newResellerId, resellerName, contactNo]
      );
    } catch (_) {}
  }

  if (onboardMustChange && newResellerId) {
    try { await client.query(`UPDATE resellers SET must_change_password = TRUE WHERE id = $1`, [newResellerId]); } catch (_) {}
  }

  return {
    id: newResellerId,
    code: finalUserId,
    ...(onboardMustChange ? { tempPassword: passwordRaw } : {}),
  };
};

const buildApprovalsFromForm = (formData) => {
  const defs = formData?.approvals;
  if (Array.isArray(defs) && defs.length) return defs;
  return [
    { stage: 'Verified By / Onboarding Officer', name: '', signDate: '', status: 'pending' },
    { stage: 'Finance Verification', name: '', signDate: '', status: 'pending' },
    { stage: 'Technical / NOC Verification', name: '', signDate: '', status: 'pending' },
    { stage: 'Management Approval', name: '', signDate: '', status: 'pending' },
  ];
};

const genRefNumber = async (client = null) => {
  const base = `SN-PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
  const queryFn = client ? (sql, params) => client.query(sql, params) : (sql, params) => pool.query(sql, params);
  for (let i = 0; i < 5; i += 1) {
    const suffix = String(Math.floor(100 + Math.random() * 900));
    const candidate = `${base}-${suffix}`;
    try {
      const r = await queryFn('SELECT 1 FROM partner_onboardings WHERE ref_number=$1 LIMIT 1', [candidate]);
      if (r.rows.length === 0) return candidate;
    } catch (_) {}
  }
  return `${base}-${Date.now().toString().slice(-6)}-${String(Math.floor(100 + Math.random() * 900))}`;
};

const syncApprovals = async (client, onboardingId, approvals) => {
  for (const a of approvals) {
    const stage = String(a.stage || '').trim() || 'Unknown Stage';
    const name = String(a.name || '').trim() || null;
    const signDate = parseFlexibleDate(a.signDate) || null;
    const status = String(a.status || 'pending').toLowerCase();
    const finalStatus = ['pending', 'approved', 'rejected'].includes(status) ? status : 'pending';
    await client.query(
      `INSERT INTO partner_onboarding_approvals (onboarding_id, stage, approver_name, status, sign_date)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (onboarding_id, stage) DO UPDATE SET approver_name=EXCLUDED.approver_name, status=EXCLUDED.status, sign_date=EXCLUDED.sign_date, updated_at=NOW()`,
      [onboardingId, stage, name, finalStatus, signDate]
    );
  }
};

// POST /api/partner-onboardings
const createOnboarding = async (req, res) => {
  if (!canWriteOnboarding(req.user)) return res.status(403).json({ message: 'Onboarding write permission required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const extracted = extractIncomingFormData(req);
    if (!extracted.ok) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: extracted.error });
    }
    const formData = extracted.formData;
    const cols = extractOnboardingColumns(formData);
    if (!cols.partnerName) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Partner name (partnerName) is required' });
    }

    const commRaw = formData.agentCommissionPct !== undefined ? formData.agentCommissionPct : formData.agent_commission;
    const commParsed = parseAgentCommission(commRaw);
    if (!commParsed.ok) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: commParsed.error });
    }
    const agentCommission = commParsed.value;

    let resellerId = null;
    const rawResellerId = formData.reseller_id || formData.resellerId || req.body?.reseller_id;
    const entryMode = String(formData.entryMode || formData.entry_mode || '').trim().toLowerCase();
    if (rawResellerId) {
      const parsedRid = parsePositiveId(rawResellerId);
      if (!parsedRid) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(400).json({ message: 'Invalid partner ID selected' });
      }
      const r = await client.query('SELECT id, user_id FROM resellers WHERE id=$1 LIMIT 1', [parsedRid]);
      if (!r.rows.length) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(404).json({ message: 'Selected existing partner not found' });
      }
      resellerId = r.rows[0].id;
      if (!cols.resellerCode && r.rows[0].user_id) {
        cols.resellerCode = r.rows[0].user_id;
      }
      if (cols.resellerCode) {
        const dup = await client.query('SELECT id FROM resellers WHERE user_id=$1 AND id<>$2 LIMIT 1', [
          cols.resellerCode,
          resellerId,
        ]);
        if (dup.rows.length) {
          await client.query('ROLLBACK');
          cleanupUploadedFile(req.file);
          return res.status(409).json({ message: `Reseller code "${cols.resellerCode}" is already used by another partner` });
        }
      }
    } else if (entryMode === 'existing') {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Please select an existing partner before saving in Link Existing mode' });
    } else if (entryMode === 'new') {
      if (cols.resellerCode) {
        const dup = await client.query('SELECT id FROM resellers WHERE user_id=$1 LIMIT 1', [cols.resellerCode]);
        if (dup.rows.length) {
          await client.query('ROLLBACK');
          cleanupUploadedFile(req.file);
          return res.status(409).json({
            message: `Reseller code "${cols.resellerCode}" already exists — switch to "Link Existing Partner" or use a different code`,
          });
        }
      }
    } else if (cols.resellerCode) {
      const byCode = await client.query('SELECT id FROM resellers WHERE user_id=$1 LIMIT 1', [cols.resellerCode]);
      if (byCode.rows.length) resellerId = byCode.rows[0].id;
    }

    const photoPath = req.file ? `/uploads/partner_onboarding/${req.file.filename}` : null;
    sanitizeFormPhoto(formData, photoPath);

    const refNumber = String(formData.refNumber || formData.ref_number || '').trim() || (await genRefNumber(client));
    const dupRef = await client.query('SELECT id FROM partner_onboardings WHERE ref_number=$1 LIMIT 1', [refNumber]);
    const finalRef = dupRef.rows.length ? await genRefNumber(client) : refNumber;

    const submittedBy = req.user?.id || null;
    const status = String(req.body?.status || formData.status || 'draft').toLowerCase();
    const allowedStatus = ['draft', 'submitted', 'verified', 'approved', 'rejected', 'converted'];
    const finalStatus = allowedStatus.includes(status) ? status : 'draft';
    formData.status = finalStatus;

    const statusError = onboardingStatusError(req.user, submittedBy, finalStatus);
    if (statusError) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(statusError.status).json({ message: statusError.message });
    }

    const preparedApprovals = prepareOnboardingApprovals(req.user, submittedBy, buildApprovalsFromForm(formData));
    if (preparedApprovals.error) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(preparedApprovals.error.status).json({ message: preparedApprovals.error.message });
    }
    formData.approvals = preparedApprovals.approvals;

    let row = null;
    let finalRefToUse = finalRef;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        formData.refNumber = finalRefToUse;
        const insert = await client.query(
          `INSERT INTO partner_onboardings
            (ref_number, status, reseller_id, reseller_code, partner_name, partner_type, contact_number, address, onboarding_date,
             latitude, longitude, photo_path, revenue_sharing, dist_total_capacity, dist_req_rate, pop_declared, pop_address, pop_type,
             agreement_duration, agreement_start_date, agreement_expiry_date, current_customers, previous_isp, has_due, due_amount,
             agent_commission, form_data, submitted_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27::jsonb,$28)
            RETURNING *`,
          [
            finalRefToUse,
            finalStatus,
            resellerId,
            cols.resellerCode,
            cols.partnerName,
            cols.partnerType,
            cols.contactNumber,
            cols.address,
            cols.onboardingDate,
            cols.latitude,
            cols.longitude,
            photoPath,
            cols.revenueSharing,
            cols.distTotalCapacity,
            cols.distReqRate,
            cols.popDeclared,
            cols.popAddress,
            cols.popType,
            cols.agreementDuration,
            cols.agreementStartDate,
            cols.agreementExpiryDate,
            cols.currentCustomers,
            cols.previousIsp,
            cols.hasDue,
            cols.dueAmount,
            agentCommission,
            JSON.stringify(formData),
            submittedBy,
          ]
        );
        row = insert.rows[0];
        break;
      } catch (e) {
        const isRefDup =
          e.code === '23505' &&
          (String(e.constraint || '').toLowerCase().includes('ref_number') ||
            String(e.message || '').toLowerCase().includes('ref_number') ||
            String(e.detail || '').toLowerCase().includes('ref_number'));
        if (isRefDup && attempt < 2) {
          finalRefToUse = await genRefNumber(client);
          continue;
        }
        throw e;
      }
    }
    if (!row) throw new Error('Failed to insert onboarding after retries');

    await syncApprovals(client, row.id, buildApprovalsFromForm(formData));

    let autoReseller = null;
    if (finalStatus !== 'draft' && !resellerId) {
      try {
        autoReseller = await createResellerForOnboarding(client, formData, row);
        await client.query('UPDATE partner_onboardings SET reseller_id=$1, reseller_code=$2 WHERE id=$3', [
          autoReseller.id,
          autoReseller.code,
          row.id,
        ]);
        row.reseller_id = autoReseller.id;
        row.reseller_code = autoReseller.code;
      } catch (e) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        if (e.code === 'DUPLICATE_RESSELLER') return res.status(409).json({ message: 'Reseller code already taken' });
        if (e.code === 'INVALID_PASSWORD') return res.status(400).json({ message: e.message });
        throw e;
      }
    } else if (resellerId && String(req.query.sync_to_reseller || 'true').toLowerCase() !== 'false') {
      const dbType = toDbPartnerType(cols.partnerType);
      await client.query(
        `UPDATE resellers SET
          reseller_name = COALESCE($1, reseller_name),
          contact_no = COALESCE($2, contact_no),
          pop_location = COALESCE($3, pop_location),
          partner_type = COALESCE($4, partner_type),
          user_id = COALESCE($5, user_id)
         WHERE id = $6`,
        [cols.partnerName || null, cols.contactNumber, cols.address, dbType, cols.resellerCode, resellerId]
      );
    }

    await client.query('COMMIT');
    const approvRows = await pool.query('SELECT * FROM partner_onboarding_approvals WHERE onboarding_id=$1 ORDER BY id ASC', [row.id]);
    const respRow = autoReseller ? { ...row, reseller_id: autoReseller.id, reseller_code: autoReseller.code } : row;
    res.status(201).json({
      ...respRow,
      approvals: approvRows.rows,
      reseller_created: !!autoReseller,
      reseller_id: autoReseller?.id || row.reseller_id,
      reseller_code: autoReseller?.code || row.reseller_code,
      ...(autoReseller?.tempPassword ? { tempPassword: autoReseller.tempPassword } : {}),
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[partnerOnboarding] create error:', err.message);
    cleanupUploadedFile(req.file);
    if (err.code === '23505') return res.status(409).json({ message: 'Ref number already exists, please retry' });
    res.status(500).json({ message: 'Failed to create onboarding' });
  } finally {
    client.release();
  }
};

// GET /api/partner-onboardings — lightweight projection without bulky form_data JSONB
const listOnboardings = async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim().toLowerCase();
    const partnerType = String(req.query.partner_type || req.query.partnerType || '').trim().toLowerCase();
    const resellerId = String(req.query.reseller_id || req.query.resellerId || '').trim();
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '50', 10) || 50));
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
    const mine = String(req.query.mine || '') === 'true';

    const params = [];
    const where = [];
    if (search) {
      params.push(`%${escapeLike(search)}%`);
      const p = `$${params.length}`;
      where.push(
        `(p.ref_number ILIKE ${p} ESCAPE '\\' OR COALESCE(p.reseller_code,'') ILIKE ${p} ESCAPE '\\' OR p.partner_name ILIKE ${p} ESCAPE '\\' OR COALESCE(p.contact_number,'') ILIKE ${p} ESCAPE '\\')`
      );
    }
    if (status && ['draft', 'submitted', 'verified', 'approved', 'rejected', 'converted'].includes(status)) {
      params.push(status);
      where.push(`p.status = $${params.length}`);
    }
    if (partnerType) {
      params.push(normalizePartnerType(partnerType));
      where.push(`p.partner_type = $${params.length}`);
    }
    if (resellerId) {
      const rid = parsePositiveId(resellerId);
      if (rid) {
        params.push(rid);
        where.push(`p.reseller_id = $${params.length}`);
      }
    }
    if (mine && req.user?.id) {
      params.push(req.user.id);
      where.push(`p.submitted_by = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM partner_onboardings p ${whereSql}`, params);
    const total = countRes.rows[0]?.total || 0;

    params.push(limit, offset);
    const dataSql = `
      SELECT
        p.id, p.ref_number, p.status, p.reseller_id, p.reseller_code,
        p.partner_name, p.partner_type, p.contact_number, p.address,
        p.onboarding_date, p.photo_path, p.revenue_sharing, p.agent_commission,
        p.submitted_by, p.created_at, p.updated_at,
        u.full_name AS submitted_by_name,
        r.status AS reseller_status
      FROM partner_onboardings p
      LEFT JOIN users u ON u.id = p.submitted_by
      LEFT JOIN resellers r ON r.id = p.reseller_id
      ${whereSql}
      ORDER BY p.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;
    const result = await pool.query(dataSql, params);
    res.json({ total, rows: result.rows });
  } catch (err) {
    console.error('[partnerOnboarding] list error:', err.message);
    res.status(500).json({ message: 'Failed to list onboardings' });
  }
};

const getOnboarding = async (req, res) => {
  const onboardingId = parsePositiveId(req.params.id);
  if (!onboardingId) return res.status(400).json({ message: 'Invalid onboarding ID' });
  try {
    const result = await pool.query(
      `SELECT p.*, u.full_name AS submitted_by_name, r.status AS reseller_status
       FROM partner_onboardings p
       LEFT JOIN users u ON u.id = p.submitted_by
       LEFT JOIN resellers r ON r.id = p.reseller_id
       WHERE p.id=$1 LIMIT 1`,
      [onboardingId]
    );
    if (!result.rows.length) return res.status(404).json({ message: 'Onboarding not found' });
    const approvals = await pool.query(
      'SELECT * FROM partner_onboarding_approvals WHERE onboarding_id=$1 ORDER BY id ASC',
      [onboardingId]
    );
    const row = result.rows[0];
    const approvalForm = approvals.rows.map((approval) => ({
      stage: approval.stage,
      name: approval.approver_name || '',
      status: approval.status,
      signDate: approval.sign_date ? new Date(approval.sign_date).toISOString().slice(0, 10) : '',
    }));
    res.json({
      ...row,
      form_data: { ...row.form_data, status: row.status, approvals: approvalForm },
      approvals: approvals.rows,
    });
  } catch (err) {
    console.error('[partnerOnboarding] get error:', err.message);
    res.status(500).json({ message: 'Failed to fetch onboarding' });
  }
};

const updateOnboarding = async (req, res) => {
  if (!canWriteOnboarding(req.user)) return res.status(403).json({ message: 'Onboarding write permission required' });
  const onboardingId = parsePositiveId(req.params.id);
  if (!onboardingId) {
    cleanupUploadedFile(req.file);
    return res.status(400).json({ message: 'Invalid onboarding ID' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT * FROM partner_onboardings WHERE id=$1 LIMIT 1 FOR UPDATE', [onboardingId]);
    if (!existing.rows.length) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(404).json({ message: 'Onboarding not found' });
    }
    const row = existing.rows[0];
    if (String(row.status).toLowerCase() === 'converted') {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: `Cannot edit after converted (${row.status})` });
    }

    const extracted = extractIncomingFormData(req);
    if (!extracted.ok) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: extracted.error });
    }
    const formData = extracted.formData;
    const mergedForm = { ...row.form_data, ...formData };
    if (formData.approvals) mergedForm.approvals = formData.approvals;

    const cols = extractOnboardingColumns(mergedForm, row);
    if (!cols.partnerName) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Partner name (partnerName) is required' });
    }

    const commProvided = formData.agentCommissionPct !== undefined || formData.agent_commission !== undefined;
    let agentCommission = row.agent_commission;
    if (commProvided) {
      const rawU = formData.agentCommissionPct !== undefined ? formData.agentCommissionPct : formData.agent_commission;
      const parsedU = parseAgentCommission(rawU);
      if (!parsedU.ok) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(400).json({ message: parsedU.error });
      }
      agentCommission = parsedU.value;
      mergedForm.agentCommissionPct = rawU === undefined || rawU === null ? '' : String(rawU);
    }

    let photoPath = row.photo_path;
    let previousPhotoToRemove = null;
    if (req.file) {
      if (photoPath) previousPhotoToRemove = safePhotoAbsPath(photoPath, UPLOADS_DIR);
      photoPath = `/uploads/partner_onboarding/${req.file.filename}`;
    } else if (formData.partnerPhoto === '' && row.photo_path) {
      previousPhotoToRemove = safePhotoAbsPath(row.photo_path, UPLOADS_DIR);
      photoPath = null;
      delete mergedForm._uploadedPhotoPath;
    }
    sanitizeFormPhoto(mergedForm, photoPath);

    const allowedStatusForUpdate = ['draft', 'submitted', 'verified', 'approved', 'rejected', 'converted'];
    let requestedStatus = String(formData.status ?? req.body?.status ?? row.status ?? 'draft').toLowerCase().trim();
    if (!allowedStatusForUpdate.includes(requestedStatus)) {
      requestedStatus = String(row.status || 'draft').toLowerCase();
    }
    const effectiveStatus =
      String(row.status).toLowerCase() !== 'draft' && requestedStatus === 'draft'
        ? String(row.status).toLowerCase()
        : requestedStatus;
    mergedForm.status = effectiveStatus;

    const statusError = onboardingStatusError(req.user, row.submitted_by, effectiveStatus, String(row.status).toLowerCase());
    if (statusError) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(statusError.status).json({ message: statusError.message });
    }

    const previousApprovals = await client.query(
      'SELECT stage, approver_name, status, sign_date FROM partner_onboarding_approvals WHERE onboarding_id=$1 FOR UPDATE',
      [onboardingId]
    );
    const incomingApprovals =
      formData.approvals !== undefined
        ? formData.approvals
        : previousApprovals.rows.map((approval) => ({
            stage: approval.stage,
            name: approval.approver_name,
            status: approval.status,
            signDate: approval.sign_date,
          }));
    const preparedApprovals = prepareOnboardingApprovals(req.user, row.submitted_by, incomingApprovals, previousApprovals.rows);
    if (preparedApprovals.error) {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(preparedApprovals.error.status).json({ message: preparedApprovals.error.message });
    }
    mergedForm.approvals = preparedApprovals.approvals;

    // Resolve linked reseller ID & validate duplicate reseller_code atomically before persisting
    let effectiveResellerId = row.reseller_id || null;
    const entryMode = String(formData.entryMode || formData.entry_mode || mergedForm.entryMode || '').trim().toLowerCase();
    const rawUpdateResellerId = formData.reseller_id ?? formData.resellerId ?? req.body?.reseller_id;
    if (!effectiveResellerId && rawUpdateResellerId) {
      const parsedRid = parsePositiveId(rawUpdateResellerId);
      if (!parsedRid) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(400).json({ message: 'Invalid partner ID selected' });
      }
      const r = await client.query('SELECT id, user_id FROM resellers WHERE id=$1 LIMIT 1', [parsedRid]);
      if (!r.rows.length) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(404).json({ message: 'Selected existing partner not found' });
      }
      effectiveResellerId = r.rows[0].id;
      if (!cols.resellerCode && r.rows[0].user_id) {
        cols.resellerCode = r.rows[0].user_id;
      }
    } else if (!effectiveResellerId && entryMode === 'existing') {
      await client.query('ROLLBACK');
      cleanupUploadedFile(req.file);
      return res.status(400).json({ message: 'Please select an existing partner before saving in Link Existing mode' });
    } else if (!effectiveResellerId && entryMode === 'new' && cols.resellerCode) {
      const dupNew = await client.query('SELECT id FROM resellers WHERE user_id=$1 LIMIT 1', [cols.resellerCode]);
      if (dupNew.rows.length) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(409).json({
          message: `Reseller code "${cols.resellerCode}" already exists — switch to "Link Existing Partner" or use a different code`,
        });
      }
    }

    const shouldSyncReseller =
      String(req.query.sync_to_reseller || 'true').toLowerCase() !== 'false' &&
      effectiveResellerId &&
      ['draft', 'submitted', 'verified', 'approved', 'rejected'].includes(effectiveStatus);

    if (shouldSyncReseller && cols.resellerCode) {
      const dup = await client.query('SELECT id FROM resellers WHERE user_id=$1 AND id<>$2 LIMIT 1', [
        cols.resellerCode,
        effectiveResellerId,
      ]);
      if (dup.rows.length) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        return res.status(409).json({ message: `Reseller code "${cols.resellerCode}" is already used by another partner` });
      }
    }

    const updated = await client.query(
      `UPDATE partner_onboardings SET
        partner_name=$1, partner_type=$2, contact_number=$3, address=$4, reseller_code=$5, onboarding_date=$6,
        latitude=$7, longitude=$8, photo_path=$9, revenue_sharing=$10, dist_total_capacity=$11, dist_req_rate=$12,
        pop_declared=$13, pop_address=$14, pop_type=$15, agreement_duration=$16, agreement_start_date=$17,
        agreement_expiry_date=$18, current_customers=$19, previous_isp=$20, has_due=$21, due_amount=$22,
        agent_commission=$23, form_data=$24::jsonb, status=$25, reseller_id=$26, updated_at=NOW()
       WHERE id=$27 RETURNING *`,
      [
        cols.partnerName,
        cols.partnerType,
        cols.contactNumber,
        cols.address,
        cols.resellerCode,
        cols.onboardingDate,
        cols.latitude,
        cols.longitude,
        photoPath,
        cols.revenueSharing,
        cols.distTotalCapacity,
        cols.distReqRate,
        cols.popDeclared,
        cols.popAddress,
        cols.popType,
        cols.agreementDuration,
        cols.agreementStartDate,
        cols.agreementExpiryDate,
        cols.currentCustomers,
        cols.previousIsp,
        cols.hasDue,
        cols.dueAmount,
        agentCommission,
        JSON.stringify(mergedForm),
        effectiveStatus,
        effectiveResellerId,
        onboardingId,
      ]
    );

    if (Array.isArray(mergedForm.approvals)) {
      await syncApprovals(client, onboardingId, mergedForm.approvals);
    }

    let updateTempPassword = null;
    if (!effectiveResellerId && ['submitted', 'verified', 'approved'].includes(effectiveStatus)) {
      try {
        const auto = await createResellerForOnboarding(client, mergedForm, { ...row, ...updated.rows[0] });
        if (auto.tempPassword) updateTempPassword = auto.tempPassword;
        await client.query('UPDATE partner_onboardings SET reseller_id=$1, reseller_code=$2, status=$3 WHERE id=$4', [
          auto.id,
          auto.code,
          effectiveStatus,
          onboardingId,
        ]);
        updated.rows[0].reseller_id = auto.id;
        updated.rows[0].reseller_code = auto.code;
        updated.rows[0].status = effectiveStatus;
      } catch (e) {
        await client.query('ROLLBACK');
        cleanupUploadedFile(req.file);
        if (e.code === 'DUPLICATE_RESSELLER') return res.status(409).json({ message: 'Reseller code already taken' });
        if (e.code === 'INVALID_PASSWORD') return res.status(400).json({ message: e.message });
        throw e;
      }
    }

    if (shouldSyncReseller) {
      const dbType = toDbPartnerType(cols.partnerType);
      await client.query(
        `UPDATE resellers SET
          reseller_name = COALESCE($1, reseller_name),
          contact_no = COALESCE($2, contact_no),
          pop_location = COALESCE($3, pop_location),
          partner_type = COALESCE($4, partner_type),
          user_id = COALESCE($5, user_id)
         WHERE id = $6`,
        [cols.partnerName || null, cols.contactNumber, cols.address, dbType, cols.resellerCode, effectiveResellerId]
      );
    }

    await client.query('COMMIT');

    try {
      if (previousPhotoToRemove && fs.existsSync(previousPhotoToRemove)) fs.unlinkSync(previousPhotoToRemove);
    } catch (_) {}

    const approvals = await pool.query('SELECT * FROM partner_onboarding_approvals WHERE onboarding_id=$1 ORDER BY id ASC', [onboardingId]);
    res.json({
      ...updated.rows[0],
      approvals: approvals.rows,
      ...(updateTempPassword ? { tempPassword: updateTempPassword } : {}),
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[partnerOnboarding] update error:', err.message);
    cleanupUploadedFile(req.file);
    res.status(500).json({ message: 'Failed to update onboarding' });
  } finally {
    client.release();
  }
};

const deleteOnboarding = async (req, res) => {
  const onboardingId = parsePositiveId(req.params.id);
  if (!onboardingId) return res.status(400).json({ message: 'Invalid onboarding ID' });
  try {
    const existing = await pool.query('SELECT * FROM partner_onboardings WHERE id=$1 LIMIT 1', [onboardingId]);
    if (!existing.rows.length) return res.status(404).json({ message: 'Not found' });
    const row = existing.rows[0];
    if (String(row.status).toLowerCase() === 'converted') {
      return res.status(400).json({ message: 'Cannot delete converted onboarding' });
    }
    if (!canDeleteOnboarding(req.user, row)) {
      return res.status(403).json({ message: 'Not allowed' });
    }
    if (row.photo_path) {
      const fsPath = safePhotoAbsPath(row.photo_path, UPLOADS_DIR);
      try {
        if (fsPath && fs.existsSync(fsPath)) fs.unlinkSync(fsPath);
      } catch (_) {}
    }
    await pool.query('DELETE FROM partner_onboardings WHERE id=$1', [onboardingId]);
    res.json({ success: true });
  } catch (err) {
    console.error('[partnerOnboarding] delete error:', err.message);
    res.status(500).json({ message: 'Failed to delete' });
  }
};

const updateStatus = async (req, res) => {
  const onboardingId = parsePositiveId(req.params.id);
  if (!onboardingId) return res.status(400).json({ message: 'Invalid onboarding ID' });

  const allowed = ['draft', 'submitted', 'verified', 'approved', 'rejected'];
  const target = String(req.body?.status || '').toLowerCase();
  if (!allowed.includes(target)) return res.status(400).json({ message: 'Invalid status' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT * FROM partner_onboardings WHERE id=$1 LIMIT 1 FOR UPDATE', [onboardingId]);
    if (!existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Not found' });
    }
    const row = existing.rows[0];
    if (String(row.status).toLowerCase() === 'converted') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Already converted' });
    }

    const statusError = onboardingStatusError(req.user, row.submitted_by, target, String(row.status).toLowerCase());
    if (statusError) {
      await client.query('ROLLBACK');
      return res.status(statusError.status).json({ message: statusError.message });
    }

    const reviewerName = String(req.user?.full_name || req.user?.employee_id || `Reviewer ${req.user?.id || ''}`).trim();
    const stageMap = {
      verified: { stage: 'Verified By / Onboarding Officer', status: 'approved' },
      approved: { stage: 'Management Approval', status: 'approved' },
      rejected: { stage: 'Management Approval', status: 'rejected' },
    };
    const stageUpdate = stageMap[target];
    if (stageUpdate) {
      await client.query(
        `INSERT INTO partner_onboarding_approvals (onboarding_id, stage, approver_name, status, sign_date)
         VALUES ($1,$2,$3,$4,CURRENT_DATE)
         ON CONFLICT (onboarding_id, stage)
         DO UPDATE SET status=EXCLUDED.status, sign_date=CURRENT_DATE, approver_name=EXCLUDED.approver_name, updated_at=NOW()`,
        [onboardingId, stageUpdate.stage, reviewerName, stageUpdate.status]
      );
    }

    const approvRows = await client.query('SELECT * FROM partner_onboarding_approvals WHERE onboarding_id=$1 ORDER BY id ASC', [onboardingId]);
    const syncedApprovals = approvRows.rows.map((approval) => ({
      stage: approval.stage,
      name: approval.approver_name || '',
      status: approval.status,
      signDate: approval.sign_date ? new Date(approval.sign_date).toISOString().slice(0, 10) : '',
    }));
    const nextFormData = { ...(row.form_data || {}), status: target, approvals: syncedApprovals };

    let approverCol = null;
    if (target === 'verified') approverCol = 'verified_by';
    if (target === 'approved') approverCol = 'approved_by';
    const params = [target, JSON.stringify(nextFormData)];
    let sql = `UPDATE partner_onboardings SET status=$1, form_data=$2::jsonb, updated_at=NOW()`;
    if (approverCol) {
      sql += `, ${approverCol}=$${params.length + 1}`;
      params.push(req.user?.id || null);
    }
    sql += ` WHERE id=$${params.length + 1} RETURNING *`;
    params.push(onboardingId);

    const upd = await client.query(sql, params);

    let resellerStatus = null;
    if (row.reseller_id) {
      if (target === 'approved') {
        await client.query(`UPDATE resellers SET status='active' WHERE id=$1`, [row.reseller_id]);
        resellerStatus = 'active';
      } else if (target === 'rejected') {
        await client.query(`UPDATE resellers SET status='suspended' WHERE id=$1`, [row.reseller_id]);
        resellerStatus = 'suspended';
      }
    }

    await client.query('COMMIT');
    res.json({
      ...upd.rows[0],
      approvals: approvRows.rows,
      ...(resellerStatus ? { reseller_status: resellerStatus } : {}),
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[partnerOnboarding] status error:', err.message);
    res.status(500).json({ message: 'Failed to update status' });
  } finally {
    client.release();
  }
};

const convertToReseller = async (req, res) => {
  const onboardingId = parsePositiveId(req.params.id);
  if (!onboardingId) return res.status(400).json({ message: 'Invalid onboarding ID' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT * FROM partner_onboardings WHERE id=$1 FOR UPDATE', [onboardingId]);
    if (!existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Not found' });
    }
    const row = existing.rows[0];
    if (row.reseller_id) {
      await client.query('ROLLBACK');
      return res.json({ success: true, reseller_id: row.reseller_id, reseller_code: row.reseller_code, message: 'Already linked' });
    }
    if (String(row.status).toLowerCase() === 'converted') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Already converted', reseller_id: row.reseller_id });
    }

    const fd = row.form_data || {};
    let newReseller;
    try {
      newReseller = await createResellerForOnboarding(client, fd, row);
    } catch (e) {
      await client.query('ROLLBACK');
      if (e.code === 'DUPLICATE_RESSELLER') return res.status(409).json({ message: 'Reseller code already taken' });
      if (e.code === 'INVALID_PASSWORD') return res.status(400).json({ message: e.message });
      throw e;
    }

    if (String(row.status).toLowerCase() === 'approved') {
      try { await client.query(`UPDATE resellers SET status='active' WHERE id=$1`, [newReseller.id]); } catch (_) {}
    }

    await client.query(
      `UPDATE partner_onboardings SET reseller_id=$1, reseller_code=$2, status='converted', updated_at=NOW() WHERE id=$3`,
      [newReseller.id, newReseller.code, onboardingId]
    );

    await client.query('COMMIT');
    res.json({
      success: true,
      reseller_id: newReseller.id,
      reseller_code: newReseller.code,
      ...(newReseller.tempPassword ? { tempPassword: newReseller.tempPassword } : {}),
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[partnerOnboarding] convert error:', err.message);
    res.status(500).json({ message: 'Failed to convert to reseller' });
  } finally {
    client.release();
  }
};

module.exports = {
  upload,
  createOnboarding,
  listOnboardings,
  getOnboarding,
  updateOnboarding,
  deleteOnboarding,
  updateStatus,
  convertToReseller,
};
