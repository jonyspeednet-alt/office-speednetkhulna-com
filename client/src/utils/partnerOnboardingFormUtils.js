import moment from 'moment';
import { isSuperAdminUser } from './pageAccess';

export const LOCAL_DRAFT_KEY = 'sn_partner_onboarding_draft_v1';

export const banglaNum = (n) => {
  const d = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n).split('').map((c) => d[parseInt(c, 10)] ?? c).join('');
};

export const emptyOwnerRow = () => ({ name: '', mobile: '', comment: '' });
export const emptyStaffRow = () => ({ name: '', nid: '', mobile: '', designation: '' });

export const genRefSuffix = () => String(Math.floor(100 + Math.random() * 900));

export const defaultApprovals = () => [
  { stage: 'Verified By / Onboarding Officer', name: 'মোঃ সাব্বির হোসেন', signDate: '', status: 'pending' },
  { stage: 'Finance Verification', name: 'পূর্ণিমা মিস্ত্রী', signDate: '', status: 'pending' },
  { stage: 'Technical / NOC Verification', name: 'এস কে রাফাত উদ্দিন', signDate: '', status: 'pending' },
  { stage: 'Management Approval', name: 'শেখ আজমল হোসেন', signDate: '', status: 'pending' },
];

export const defaultFormData = (user = {}) => ({
  entryMode: 'new',
  resellerId: null,
  partnerPhoto: '',
  refNumber: `SN-PO-${moment().format('YYYYMMDD')}-${genRefSuffix()}`,
  partnerUserId: '',
  partnerName: '',
  address: '',
  contactNumber: '',
  onboardingDate: moment().format('DD/MM/YYYY'),
  latitude: '',
  longitude: '',
  owners: [emptyOwnerRow()],
  partnerType: 'mac',
  revenueSharing: '50:50',
  agentCommissionPct: '',
  // MAC-specific
  macSoftwarePortal: false,
  macLoginCredential: false,
  macPaymentGateway: false,
  macPaymentMethod: 'gateway',
  macAdvancePayment: '',
  macAdvancePaymentAmount: '',
  macSecurityCheque: '',
  macChequeNo: '',
  macBankName: '',
  macBranch: '',
  macAccountHolder: '',
  macChequeAmount: '',
  macChequeVerification: '',
  macChequeVerifiedBy: '',
  macChequeVerificationDate: '',
  // Distribution-specific
  distIig: '',
  distGgc: '',
  distFna: '',
  distBdix: '',
  distCdn: '',
  distTotalCapacity: '',
  distNttn: '',
  distReqRate: '',
  distNewRate: '',
  distTotalAmount: '',
  distNttnProvider: '',
  distNttnLinkId: '',
  distNttnFid: '',
  distNttnCapacity: '',
  distNttnCost: '',
  distNttnPop: '',
  distNttnType: 'metro',
  distInstallStatus: 'pending',
  distNttnCostSharing: '50:50',
  distNttnCostSharingOther: '',
  distInstallDate: '',
  distAdvancePaymentAmount: '',
  distSecurityCheque: '',
  distChequeNo: '',
  distBankName: '',
  distBranch: '',
  distAccountHolder: '',
  distChequeAmount: '',
  distChequeVerification: '',
  distChequeVerifiedBy: '',
  distChequeVerificationDate: '',
  // Staff
  totalStaff: '',
  totalIdCard: '',
  staffListCollected: false,
  idCardIssued: false,
  nidCopyCollected: false,
  passportPhotoCollected: false,
  staffComment: '',
  staffMembers: [emptyStaffRow()],
  // Office/POP
  popDeclared: false,
  popAddress: '',
  popType: 'office',
  // Agreement
  agreementSpeedNet: false,
  agreementPartner: false,
  agreementComment: '',
  agreementDuration: '',
  agreementStartDate: '',
  agreementExpiryDate: '',
  // Customer History
  currentCustomers: '',
  previousIsp: '',
  previousNoc: 'pending',
  hasDue: false,
  dueAmount: '',
  duePaymentDays: '',
  duePaymentTerms: '',
  // Extra notes
  extraNotes: '',
  // Signatures
  partnerSignName: '',
  speednetSignName: user?.full_name || '',
  speednetSignDesignation: user?.role || 'Management Authority',
  signDate: moment().format('DD/MM/YYYY'),
  approvals: defaultApprovals(),
});

export const mapDbPartnerType = (dbType) => {
  if (dbType === 'mac_partner') return 'mac';
  if (dbType === 'distribution_partner') return 'distribution';
  if (dbType === 'channel_partner') return 'channel';
  return 'mac';
};

export const toInputDate = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const m = moment(s);
  return m.isValid() ? m.format('YYYY-MM-DD') : '';
};

export const toDisplayDate = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return s;
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
  const m = moment(s);
  return m.isValid() ? m.format('DD/MM/YYYY') : s;
};

export const computeExpiryDate = (startDateStr, durationYearsStr) => {
  const iso = toInputDate(startDateStr);
  const years = parseFloat(String(durationYearsStr || '').trim());
  if (!iso || !Number.isFinite(years) || years <= 0 || years > 50) return '';
  const months = Math.round(years * 12);
  const m = moment(iso, 'YYYY-MM-DD', true);
  if (!m.isValid()) return '';
  return m.add(months, 'months').format('DD/MM/YYYY');
};

export const computeTotalDistributionMbps = (fd) => {
  const keys = ['distIig', 'distGgc', 'distFna', 'distBdix', 'distCdn', 'distNttn'];
  let hasAny = false;
  let total = 0;
  for (const k of keys) {
    const raw = String(fd?.[k] ?? '').replace(/[^0-9.]/g, '').trim();
    if (raw !== '') {
      const n = parseFloat(raw);
      if (Number.isFinite(n)) {
        hasAny = true;
        total += n;
      }
    }
  }
  if (!hasAny) return '';
  return String(Math.round(total * 100) / 100);
};

export const parseLatLngPair = (text) => {
  const s = String(text || '').trim();
  if (!s) return null;
  // Support Google Maps URLs (@lat,lng or q=lat,lng) or plain "lat, lng"
  const match = s.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: lat.toFixed(6), lng: lng.toFixed(6) };
};

const isTruthy = (v) => v === true || v === 1 || v === '1';

export const canReviewOnboardingClient = (user) => {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  const p = user.permissions || {};
  return Boolean(
    isTruthy(user.all_access) ||
      isTruthy(p.all_access) ||
      isTruthy(p['system.all_access']) ||
      isTruthy(p['reseller.requests.approve']) ||
      isTruthy(p.p_approve_request) ||
      isTruthy(p['partner_onboarding.approve'])
  );
};

export const canDeleteOnboardingClient = (user, row) => {
  if (!user || !row) return false;
  if (Number(row.submitted_by) === Number(user.id)) return true;
  if (isSuperAdminUser(user)) return true;
  const p = user.permissions || {};
  return Boolean(
    isTruthy(user.all_access) ||
      isTruthy(p.all_access) ||
      isTruthy(p['system.all_access']) ||
      isTruthy(p['partner_onboarding.manage'])
  );
};

export const saveLocalOnboardingDraft = (formData) => {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = { ...formData };
    // Never cache blob URLs or large base64 data URIs in localStorage
    if (String(clean.partnerPhoto || '').startsWith('blob:') || String(clean.partnerPhoto || '').length > 100000) {
      clean.partnerPhoto = '';
    }
    localStorage.setItem(
      LOCAL_DRAFT_KEY,
      JSON.stringify({
        savedAt: Date.now(),
        data: clean,
      })
    );
  } catch (_) {}
};

export const loadLocalOnboardingDraft = () => {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.data || typeof parsed.data !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
};

export const clearLocalOnboardingDraft = () => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LOCAL_DRAFT_KEY);
  } catch (_) {}
};
