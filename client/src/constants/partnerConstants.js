export const PARTNER_TABS = {
  distribution_partner: {
    key: 'distribution_partner',
    label: 'Distribution Partner',
    shortLabel: 'Distribution',
    onboardingType: 'distribution',
    icon: 'fas fa-network-wired',
  },
  channel_partner: {
    key: 'channel_partner',
    label: 'Channel Partner',
    shortLabel: 'Channel',
    onboardingType: 'channel',
    icon: 'fas fa-handshake',
  },
  mac_partner: {
    key: 'mac_partner',
    label: 'Mac Partner',
    shortLabel: 'Mac',
    onboardingType: 'mac',
    icon: 'fas fa-desktop',
  },
};

export const PARTNER_TAB_LIST = Object.values(PARTNER_TABS);

export const BW_CHANNELS = [
  { key: 'iig_bw', short: 'IIG', rateKey: 'rate_iig', currentKey: 'current_iig_bw', param: 'iig' },
  { key: 'bdix_bw', short: 'BDIX', rateKey: 'rate_bdix', currentKey: 'current_bdix_bw', param: 'bdix' },
  { key: 'ggc_bw', short: 'GGC', rateKey: 'rate_ggc', currentKey: 'current_ggc_bw', param: 'ggc' },
  { key: 'fna_bw', short: 'FNA', rateKey: 'rate_fna', currentKey: 'current_fna_bw', param: 'fna' },
  { key: 'cdn_bw', short: 'CDN', rateKey: 'rate_cdn', currentKey: 'current_cdn_bw', param: 'cdn' },
  { key: 'bcdn_bw', short: 'BCDN', rateKey: 'rate_bcdn', currentKey: 'current_bcdn_bw', param: 'bcdn' },
  { key: 'ncdn_bw', short: 'NCDN', rateKey: 'rate_ncdn', currentKey: 'current_ncdn_bw', param: 'ncdn' },
  { key: 'pni_bw', short: 'PNI', rateKey: 'rate_pni', currentKey: 'current_pni_bw', param: 'pni' },
  { key: 'nttn_capacity', short: 'NTTN', rateKey: 'rate_nttn', currentKey: 'current_nttn_bw', param: 'nttn', isNttn: true },
];

export const BW_COLUMNS_NO_NTTN = BW_CHANNELS.filter((c) => !c.isNttn);

export const normalizeBwLabel = (raw) => {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return 'IIG';
  if (s === 'other' || s.includes('bcdn')) return 'BCDN';
  if (s.includes('iig')) return 'IIG';
  if (s.includes('bdix')) return 'BDIX';
  if (s.includes('ggc')) return 'GGC';
  if (s.includes('fna')) return 'FNA';
  if (s.includes('ncdn')) return 'NCDN';
  if (s.includes('pni')) return 'PNI';
  if (s.includes('cdn')) return 'CDN';
  if (s.includes('nttn')) return 'NTTN';
  return String(raw || '').trim().toUpperCase().replace(/_BW$/, '');
};

export const bwRateKey = (raw) => {
  const label = normalizeBwLabel(raw);
  const found = BW_CHANNELS.find((c) => c.short === label);
  return found ? found.rateKey : 'rate_iig';
};

export const bwCurrentKey = (raw) => {
  const label = normalizeBwLabel(raw);
  const found = BW_CHANNELS.find((c) => c.short === label);
  return found ? found.currentKey : 'current_iig_bw';
};

export const STATUS_META = {
  active: { key: 'active', label: 'সক্রিয়', labelEn: 'Active', tone: 'active' },
  inactive: { key: 'inactive', label: 'নিষ্ক্রিয়', labelEn: 'Inactive', tone: 'inactive' },
  suspended: { key: 'suspended', label: 'সাসপেন্ডেড', labelEn: 'Suspended', tone: 'suspended' },
};

export const COMMISSION_STATUS_META = {
  finalized: { key: 'finalized', label: 'ফাইনালাইজড', labelEn: 'Finalized', tone: 'finalized' },
  draft: { key: 'draft', label: 'ড্রাফট', labelEn: 'Draft', tone: 'draft' },
  not_generated: { key: 'not_generated', label: 'হিসাব হয়নি', labelEn: 'Not Generated', tone: 'pending' },
};

export const FINANCIAL_PERMISSION_KEYS = [
  'billing.logs.view',
  'billing.monthly_summary.view',
  'billing.generate_bill',
  'billing.invoice.view',
  'billing.invoice.static_view',
];

export const normalizeStatus = (val) => {
  const s = String(val || 'active').trim().toLowerCase();
  if (s === 'inactive' || s === 'suspended') return s;
  return 'active';
};

export const normalizeCommissionStatus = (val) => {
  const s = String(val || 'not_generated').trim().toLowerCase();
  if (s === 'finalized' || s === 'draft') return s;
  return 'not_generated';
};

export const num = (val) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

export const formatNum = (val) => {
  const n = num(val);
  if (Number.isInteger(n)) return n.toLocaleString('en-US');
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

export const formatMoney = (val) => {
  const n = num(val);
  return n.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
};

export const formatTk = (val, decimals = 2) => {
  const n = num(val);
  return `${n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ৳`;
};

export const getDhakaMonthYm = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  return y && m ? `${y}-${m}` : new Date().toISOString().slice(0, 7);
};

export const todayYmdLocal = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

export const toYmd = (v) => {
  if (!v) return '';
  const str = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 10);
};

export const formatMonthLabel = (ym) => {
  const match = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym || '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
  }).format(date);
};

export const hasPermission = (user, permOrList) => {
  if (!user || typeof user !== 'object') return false;
  const perms = user.permissions || {};
  const role = String(user.role_name || user.role || '').trim().toLowerCase();
  const isSuperAdmin = role === 'super admin' || role === 'superadmin';
  const isLegacyAdmin = !user.role_id && (role === 'admin' || isSuperAdmin);
  if (
    isSuperAdmin ||
    isLegacyAdmin ||
    user.all_access ||
    perms.all_access ||
    perms['system.all_access']
  ) {
    return true;
  }
  const keys = Array.isArray(permOrList) ? permOrList : [permOrList];
  return keys.some((k) => Boolean(k && (perms[k] || user[k])));
};
