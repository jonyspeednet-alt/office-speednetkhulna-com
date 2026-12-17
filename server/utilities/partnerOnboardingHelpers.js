const fs = require('fs');
const path = require('path');

const normalizePartnerType = (value) => {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return 'mac';
  if (raw.includes('channel') || raw.includes('chanel')) return 'channel';
  if (raw.includes('dist')) return 'distribution';
  if (raw.includes('mac')) return 'mac';
  return 'mac';
};

const toDbPartnerType = (value) => {
  const norm = normalizePartnerType(value);
  if (norm === 'channel') return 'channel_partner';
  if (norm === 'distribution') return 'distribution_partner';
  return 'mac_partner';
};

const parseFlexibleDate = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  if (!text) return null;

  // YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss...
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(text);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const dt = new Date(`${y}-${m}-${d}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === `${y}-${m}-${d}`) {
      return `${y}-${m}-${d}`;
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    const dt = new Date(`${y}-${m}-${d}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === `${y}-${m}-${d}`) {
      return `${y}-${m}-${d}`;
    }
    return null;
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
};

const parseNumOrNull = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  const num = Number(text.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
};

const parseIntOrNull = (value) => {
  const n = parseNumOrNull(value);
  return n === null ? null : Math.trunc(n);
};

const parseBoolOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(s)) return true;
  if (['false', '0', 'no', 'n'].includes(s)) return false;
  return null;
};

const parseAgentCommission = (raw) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, value: null };
  }
  const cleaned = String(raw).replace(/%/g, '').trim();
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    return { ok: false, error: 'Agent commission must be a number between 0 and 100' };
  }
  return { ok: true, value: Math.round(n * 100) / 100 };
};

const extractIncomingFormData = (req) => {
  const rawBody = req?.body || {};
  let raw = rawBody.form_data !== undefined ? rawBody.form_data : rawBody;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (_) {
      return { ok: false, error: 'Invalid form_data JSON payload' };
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid form_data payload' };
  }
  return { ok: true, formData: { ...raw } };
};

const strOrNull = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s || null;
};

const extractOnboardingColumns = (formData = {}, existingRow = {}) => {
  const partnerName = strOrNull(formData.partnerName ?? formData.partner_name ?? existingRow.partner_name);
  const partnerType = normalizePartnerType(formData.partnerType ?? formData.partner_type ?? existingRow.partner_type);
  const contactNumber = strOrNull(formData.contactNumber ?? formData.contact_number ?? existingRow.contact_number);
  const address = strOrNull(formData.address ?? existingRow.address);
  const resellerCode = strOrNull(formData.partnerUserId ?? formData.reseller_code ?? formData.resellerCode ?? existingRow.reseller_code);
  const onboardingDate = parseFlexibleDate(formData.onboardingDate ?? formData.onboarding_date ?? existingRow.onboarding_date);
  const latitude = parseNumOrNull(formData.latitude ?? existingRow.latitude);
  const longitude = parseNumOrNull(formData.longitude ?? existingRow.longitude);
  const revenueSharing = strOrNull(formData.revenueSharing ?? formData.revenue_sharing ?? existingRow.revenue_sharing);
  const distTotalCapacity = parseNumOrNull(formData.distTotalCapacity ?? formData.dist_total_capacity ?? existingRow.dist_total_capacity);
  const distReqRate = parseNumOrNull(formData.distReqRate ?? formData.dist_req_rate ?? existingRow.dist_req_rate);
  const popDeclared = parseBoolOrNull(formData.popDeclared ?? formData.pop_declared ?? existingRow.pop_declared);
  const popAddress = strOrNull(formData.popAddress ?? formData.pop_address ?? existingRow.pop_address);
  const popType = strOrNull(formData.popType ?? formData.pop_type ?? existingRow.pop_type);
  const agreementDuration = strOrNull(formData.agreementDuration ?? formData.agreement_duration ?? existingRow.agreement_duration);
  const agreementStartDate = parseFlexibleDate(formData.agreementStartDate ?? formData.agreement_start_date ?? existingRow.agreement_start_date);
  const agreementExpiryDate = parseFlexibleDate(formData.agreementExpiryDate ?? formData.agreement_expiry_date ?? existingRow.agreement_expiry_date);
  const currentCustomers = parseIntOrNull(formData.currentCustomers ?? formData.current_customers ?? existingRow.current_customers);
  const previousIsp = strOrNull(formData.previousIsp ?? formData.previous_isp ?? existingRow.previous_isp);
  const hasDue = parseBoolOrNull(formData.hasDue ?? formData.has_due ?? existingRow.has_due);
  const dueAmount = parseNumOrNull(formData.dueAmount ?? formData.due_amount ?? existingRow.due_amount);

  return {
    partnerName,
    partnerType,
    contactNumber,
    address,
    resellerCode,
    onboardingDate,
    latitude,
    longitude,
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

const sanitizeFormPhoto = (formData, photoPath) => {
  if (!formData || typeof formData !== 'object') return;
  if (photoPath) {
    formData._uploadedPhotoPath = photoPath;
    formData.partnerPhoto = photoPath;
  } else if (typeof formData.partnerPhoto === 'string' && formData.partnerPhoto.startsWith('data:')) {
    delete formData.partnerPhoto;
  }
};

const safePhotoAbsPath = (photoPath, uploadsDir) => {
  if (!photoPath || !uploadsDir) return null;
  const baseDir = path.resolve(uploadsDir);
  const fileName = path.basename(String(photoPath).trim());
  if (!fileName || fileName === '.' || fileName === '..') return null;
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
};

const cleanupUploadedFile = (file) => {
  if (!file || !file.path) return;
  try {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
  } catch (_) {}
};

module.exports = {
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
};
