const fs = require('fs');
const path = require('path');

const normalizePartnerType = (val) => {
  const v = String(val || '').toLowerCase().trim();
  if (['mac', 'mac_partner'].includes(v)) return 'mac';
  if (['distribution', 'distribution_partner', 'dist'].includes(v)) return 'distribution';
  if (['channel', 'channel_partner', 'chanel'].includes(v)) return 'channel';
  return 'mac';
};

const toDbPartnerType = (val) => {
  const n = normalizePartnerType(val);
  if (n === 'mac') return 'mac_partner';
  if (n === 'distribution') return 'distribution_partner';
  return 'channel_partner';
};

// Accepts both DD/MM/YYYY and YYYY-MM-DD and validates real calendar dates.
const parseFlexibleDate = (str) => {
  if (!str) return null;
  const s = String(str).trim();
  let y;
  let mo;
  let d;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const ymd = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (dmy) {
    d = parseInt(dmy[1], 10);
    mo = parseInt(dmy[2], 10);
    y = parseInt(dmy[3], 10);
  } else if (ymd) {
    y = parseInt(ymd[1], 10);
    mo = parseInt(ymd[2], 10);
    d = parseInt(ymd[3], 10);
  } else {
    return null;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== mo ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return iso;
};

const parseNumOrNull = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).replace(/[^0-9.]/g, '').trim();
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

const parseIntOrNull = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).replace(/[^0-9]/g, '').trim();
  if (!s) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
};

// Agent commission: strict — rejects negatives, garbage, out-of-range.
// Returns { ok:true, value } or { ok:false, error }. Empty/absent => { ok:true, value:null }.
const parseAgentCommission = (raw) => {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  const s = String(raw).replace(/%/g, '').trim();
  if (s === '') return { ok: true, value: null };
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    return { ok: false, error: 'Agent Commission must be a number between 0 and 100 (e.g. 5 or 7.5)' };
  }
  const n = parseFloat(s);
  if (Number.isNaN(n) || n < 0 || n > 100) {
    return { ok: false, error: 'Agent Commission must be between 0 and 100' };
  }
  return { ok: true, value: n };
};

const extractIncomingFormData = (req) => {
  let formData = {};
  try {
    if (req.body?.form_data) {
      formData = typeof req.body.form_data === 'string' ? JSON.parse(req.body.form_data) : req.body.form_data;
    } else if (req.body?.formData) {
      formData = typeof req.body.formData === 'string' ? JSON.parse(req.body.formData) : req.body.formData;
    } else if (req.body && typeof req.body === 'object') {
      const bodyKeys = Object.keys(req.body);
      if (bodyKeys.length && !req.file) {
        formData = req.body;
      }
    }
  } catch {
    return { ok: false, error: 'Invalid form_data JSON' };
  }

  if (!formData || typeof formData !== 'object' || Array.isArray(formData)) {
    return { ok: false, error: 'Invalid form_data payload' };
  }

  const mergeKeys = [
    'entryMode',
    'resellerId',
    'reseller_id',
    'refNumber',
    'partnerUserId',
    'partnerName',
    'partnerType',
    'contactNumber',
    'address',
    'onboardingDate',
    'latitude',
    'longitude',
    'revenueSharing',
  ];
  for (const k of mergeKeys) {
    if (!formData[k] && req.body?.[k] !== undefined) formData[k] = req.body[k];
  }

  return { ok: true, formData: { ...formData } };
};

const computeDistributionTotalCapacity = (formData) => {
  const explicit = parseNumOrNull(formData.distTotalCapacity);
  if (explicit !== null) return explicit;
  const parts = ['distIig', 'distGgc', 'distFna', 'distBdix', 'distCdn', 'distNttn']
    .map((k) => parseNumOrNull(formData[k]))
    .filter((v) => v !== null);
  if (!parts.length) return null;
  const sum = parts.reduce((acc, v) => acc + v, 0);
  return Math.round(sum * 100) / 100;
};

const extractOnboardingColumns = (formData, existingRow = null) => {
  const partnerName = String(
    formData.partnerName || formData.partner_name || existingRow?.partner_name || ''
  ).trim();
  const partnerType = normalizePartnerType(
    formData.partnerType || formData.partner_type || existingRow?.partner_type || 'mac'
  );
  const contactNumber =
    String(
      formData.contactNumber ?? formData.contact_number ?? existingRow?.contact_number ?? ''
    ).trim() || null;
  const address = String(formData.address ?? existingRow?.address ?? '').trim() || null;
  const resellerCode =
    String(
      formData.partnerUserId ??
        formData.reseller_code ??
        formData.user_id ??
        existingRow?.reseller_code ??
        ''
    ).trim() || null;

  const onboardingDate =
    parseFlexibleDate(formData.onboardingDate ?? formData.onboarding_date) ??
    existingRow?.onboarding_date ??
    null;

  const latRaw = formData.latitude !== undefined ? formData.latitude : existingRow?.latitude;
  const lngRaw = formData.longitude !== undefined ? formData.longitude : existingRow?.longitude;
  const latitude = latRaw !== undefined && latRaw !== null && String(latRaw).trim() !== ''
    ? parseFloat(latRaw)
    : null;
  const longitude = lngRaw !== undefined && lngRaw !== null && String(lngRaw).trim() !== ''
    ? parseFloat(lngRaw)
    : null;

  const revenueSharing =
    String(
      formData.revenueSharing ?? formData.revenue_sharing ?? existingRow?.revenue_sharing ?? ''
    ).trim() || null;

  const distTotalCapacity = computeDistributionTotalCapacity(formData);
  const distReqRate = parseNumOrNull(formData.distReqRate);
  const popDeclared = Boolean(formData.popDeclared);
  const popAddress =
    String(formData.popAddress ?? existingRow?.pop_address ?? '').trim() || null;
  const popType = String(formData.popType ?? existingRow?.pop_type ?? '').trim() || null;
  const agreementDuration =
    String(formData.agreementDuration ?? existingRow?.agreement_duration ?? '').trim() || null;
  const agreementStartDate =
    parseFlexibleDate(formData.agreementStartDate) ?? existingRow?.agreement_start_date ?? null;
  const agreementExpiryDate =
    parseFlexibleDate(formData.agreementExpiryDate) ?? existingRow?.agreement_expiry_date ?? null;

  const parsedCustomers = parseIntOrNull(formData.currentCustomers);
  const currentCustomers =
    formData.currentCustomers !== undefined ? parsedCustomers : existingRow?.current_customers ?? null;

  const previousIsp =
    String(formData.previousIsp ?? existingRow?.previous_isp ?? '').trim() || null;
  const hasDue = Boolean(formData.hasDue);
  const dueAmount = hasDue ? parseNumOrNull(formData.dueAmount) : null;

  return {
    partnerName,
    partnerType,
    contactNumber,
    address,
    resellerCode,
    onboardingDate,
    latitude: Number.isFinite(latitude) ? latitude : null,
    longitude: Number.isFinite(longitude) ? longitude : null,
    revenueSharing,
    distTotalCapacity,
    distReqRate,
    popDeclared,
    popAddress,
    popType,
    agreementDuration,
    agreementStartDate,
    agreementExpiryDate,
    currentCustomers,
    previousIsp,
    hasDue,
    dueAmount,
  };
};

// S6: photo_path is server-controlled only. Strip client-supplied paths and oversized base64 previews.
const sanitizeFormPhoto = (formData, photoPath) => {
  if (!formData || typeof formData !== 'object') return;
  delete formData.photo_path;
  delete formData.photoPath;
  if (photoPath) {
    formData._uploadedPhotoPath = photoPath;
  }
  if (formData.partnerPhoto && String(formData.partnerPhoto).startsWith('data:')) {
    if (photoPath || String(formData.partnerPhoto).length > 50000) {
      delete formData.partnerPhoto;
    }
  }
};

// S6: resolve a stored photo path strictly inside uploadsDir.
const safePhotoAbsPath = (stored, uploadsDir) => {
  if (!stored || !uploadsDir) return null;
  const base = path.basename(String(stored));
  if (!base || base === '.' || base === '..') return null;
  const resolved = path.resolve(uploadsDir, base);
  if (resolved !== uploadsDir && !resolved.startsWith(uploadsDir + path.sep)) return null;
  return resolved;
};

const cleanupUploadedFile = (file) => {
  if (file?.path) {
    try {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch (_) {}
  }
};

module.exports = {
  normalizePartnerType,
  toDbPartnerType,
  parseFlexibleDate,
  parseNumOrNull,
  parseIntOrNull,
  parseAgentCommission,
  extractIncomingFormData,
  computeDistributionTotalCapacity,
  extractOnboardingColumns,
  sanitizeFormPhoto,
  safePhotoAbsPath,
  cleanupUploadedFile,
};
