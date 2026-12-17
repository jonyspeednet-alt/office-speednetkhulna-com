import moment from 'moment';
import { isSuperAdminUser } from './pageAccess';

const LOCAL_DRAFT_KEY = 'partner_onboarding_local_draft_v1';

export const emptyOwnerRow = () => ({
  name: '',
  mobile: '',
  nid: '',
  email: '',
  sharePct: '',
  isPrimary: false,
});

export const emptyStaffRow = () => ({
  name: '',
  designation: '',
  mobile: '',
});

export const defaultFormData = (user = {}) => ({
  refNumber: `SN-PO-${moment().format('YYYYMMDD')}-${Math.floor(100 + Math.random() * 900)}`,
  partnerType: 'mac',
  partnerName: '',
  contactNumber: '',
  partnerUserId: '',
  onboardingDate: moment().format('DD/MM/YYYY'),
  address: '',
  latitude: '',
  longitude: '',
  partnerPhoto: '',
  owners: [emptyOwnerRow()],
  revenueSharing: '',
  agentCommissionPct: '',
  macSoftwarePortal: false,
  macLoginCredential: false,
  macPaymentGateway: false,
  macPaymentMethod: 'normal',
  macAdvancePayment: 'no',
  macAdvancePaymentAmount: '',
  macSecurityCheque: 'not_applicable',
  macChequeNo: '',
  macBankName: '',
  macBranch: '',
  macAccountHolder: '',
  macChequeAmount: '',
  macChequeVerification: 'pending',
  macChequeVerifiedBy: '',
  macChequeVerificationDate: '',
  distIig: '',
  distGgc: '',
  distFna: '',
  distBdix: '',
  distCdn: '',
  distNttn: '',
  distTotalCapacity: '',
  distTotalAmount: '',
  distReqRate: '',
  distNewRate: '',
  distNttnProvider: '',
  distNttnLinkId: '',
  distNttnType: '',
  popDeclared: false,
  popAddress: '',
  popType: '',
  agreementDuration: '',
  agreementStartDate: '',
  agreementExpiryDate: '',
  currentCustomers: '',
  previousIsp: '',
  hasDue: false,
  dueAmount: '',
  staffMembers: [emptyStaffRow()],
  notes: '',
  submittedByName: user?.full_name || user?.name || '',
  approvals: [
    { stage: 'Verified By / Onboarding Officer', name: '', signDate: '', status: 'pending' },
    { stage: 'Finance Verification', name: '', signDate: '', status: 'pending' },
    { stage: 'Technical / NOC Verification', name: '', signDate: '', status: 'pending' },
    { stage: 'Management Approval', name: '', signDate: '', status: 'pending' },
  ],
});

export const toInputDate = (value) => {
  if (!value) return '';
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const m = moment(str);
  return m.isValid() ? m.format('YYYY-MM-DD') : '';
};

export const toDisplayDate = (isoValue) => {
  if (!isoValue) return '';
  const m = moment(isoValue, ['YYYY-MM-DD', 'DD/MM/YYYY', 'DD-MM-YYYY', moment.ISO_8601], true);
  if (m.isValid()) return m.format('DD/MM/YYYY');
  const fallback = moment(isoValue);
  return fallback.isValid() ? fallback.format('DD/MM/YYYY') : String(isoValue);
};

export const computeExpiryDate = (startDateStr, durationStr) => {
  const isoStart = toInputDate(startDateStr);
  if (!isoStart || !durationStr) return '';
  const raw = String(durationStr).trim().toLowerCase();
  const numMatch = /(\d+)/.exec(raw);
  if (!numMatch) return '';
  const amount = parseInt(numMatch[1], 10);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const m = moment(isoStart, 'YYYY-MM-DD');
  if (!m.isValid()) return '';
  if (raw.includes('month') || raw.includes('mo')) {
    m.add(amount, 'months');
  } else if (raw.includes('day')) {
    m.add(amount, 'days');
  } else {
    m.add(amount, 'years');
  }
  return m.format('DD/MM/YYYY');
};

export const computeTotalDistributionMbps = (data = {}) => {
  const keys = ['distIig', 'distGgc', 'distFna', 'distBdix', 'distCdn', 'distNttn'];
  let sum = 0;
  let hasAny = false;
  for (const k of keys) {
    const raw = String(data[k] ?? '').trim();
    if (raw !== '') {
      const n = parseFloat(raw);
      if (Number.isFinite(n)) {
        sum += n;
        hasAny = true;
      }
    }
  }
  return hasAny ? String(Math.round(sum * 100) / 100) : '';
};

export const mapDbPartnerType = (raw) => {
  const s = String(raw || '').toLowerCase();
  if (s.includes('channel') || s.includes('chanel')) return 'channel';
  if (s.includes('dist')) return 'distribution';
  return 'mac';
};

export const parseLatLngPair = (raw) => {
  const str = String(raw || '').trim();
  const match = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(str);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: match[1], lng: match[2] };
};

export const canReviewOnboardingClient = (user) => {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  const p = user.permissions || {};
  return Boolean(
    user.all_access ||
      p.all_access ||
      p['system.all_access'] ||
      p['reseller.requests.approve'] ||
      p['partner_onboarding.approve'] ||
      p.p_approve_requests
  );
};

export const saveLocalOnboardingDraft = (data) => {
  try {
    localStorage.setItem(
      LOCAL_DRAFT_KEY,
      JSON.stringify({ savedAt: new Date().toISOString(), data })
    );
  } catch {
    // Ignore quota errors
  }
};

export const loadLocalOnboardingDraft = () => {
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.data ? parsed : null;
  } catch {
    return null;
  }
};

export const clearLocalOnboardingDraft = () => {
  try {
    localStorage.removeItem(LOCAL_DRAFT_KEY);
  } catch {
    // Ignore storage errors
  }
};
