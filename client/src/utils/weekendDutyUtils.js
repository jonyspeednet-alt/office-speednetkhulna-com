// Shared Bengali formatting, duty group definitions, and date helpers for /attendance/weekend-duty

export const DUTY_GROUPS = [
  { key: 'day_support', label: 'দিনে সাপোর্ট', shortLabel: 'দিনে' },
  { key: 'night_support', label: 'রাতে সাপোর্ট', shortLabel: 'রাতে' },
  { key: 'technician', label: 'টেকনিশিয়ান', shortLabel: 'টেক' },
];

export const DUTY_GROUP_MAP = DUTY_GROUPS.reduce((acc, g) => {
  acc[g.key] = g;
  return acc;
}, {});

export const DEFAULT_NOTICE_TITLE = 'শুক্রবারে ডিউটির তালিকা';
export const DEFAULT_NOTICE_SUBTITLE =
  'উক্ত তারিখে কেউ ডিউটি না করলে তার পরবর্তী ৩ (তিন) দিন অনুপস্থিত হিসেবে গণ্য হবে।';
export const DEFAULT_NOTICE_SIGNATORIES = ['সি.ই.ও', 'অপারেশন ব্যবস্থাপক', 'ম্যানেজমেন্ট'];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export const toBnDigits = (val) =>
  String(val ?? '').replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);

// Formats YYYY-MM-DD as ০৪.১২.২০২৬ (exact notice format)
export const formatDateDotBn = (iso) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  if (!y || !m || !d) return String(iso || '');
  return toBnDigits(`${d}.${m}.${y}`);
};

export const getDhakaToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

export const getDhakaMonth = () => getDhakaToday().slice(0, 7);

export const formatMonthTitle = (ym) => {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat('bn-BD', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  }).format(d);
};

export const formatFridayShort = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('bn-BD', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

export const formatFridayFull = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('bn-BD', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

export const formatTimestampBn = (ts) => {
  if (!ts) return '—';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('bn-BD', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

export const formatDateOnlyDhakaBn = (ts) => {
  if (!ts) return '';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return '';
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(dt);
  return formatDateDotBn(iso);
};

export const subtractDaysIso = (iso, days) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d - days, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
};

export const formatClockDhaka = (ts) => {
  if (!ts) return '--:--';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return '--:--';
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

export const formatDuration = (minutes) => {
  const m = Number(minutes || 0);
  if (m <= 0) return '';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${toBnDigits(h)}ঘ ${toBnDigits(rem)}মি`;
};

export const normalizeHHMM = (timeStr) => {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return '';
  return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
};

export const getDutyGroupLabel = (groupKey) => {
  if (!groupKey) return 'অনির্ধারিত';
  return DUTY_GROUP_MAP[groupKey]?.label || 'অনির্ধারিত';
};

export const getDisplayMemberName = (entry) => {
  if (!entry) return '';
  const custom = String(entry.display_name || entry.displayName || '').trim();
  if (custom) return custom;
  const pref = String(entry.default_short_name || '').trim();
  if (pref) return pref;
  const full = String(entry.full_name || entry.fullName || '').trim();
  if (!full) return '—';
  // Default neatly to first word only if name is very long and no Bengali short name set yet?
  // Safer to show full name so it's never ambiguous, while user can set short Bengali name anytime.
  return full;
};

export const getStatusDisplay = (status, isRostered) => {
  switch (status) {
    case 'Weekend Duty':
    case 'Overtime':
      return { label: 'ডিউটি সম্পন্ন', cls: 'is-duty', icon: 'fa-bolt' };
    case 'Present':
    case 'Late':
      return { label: status === 'Late' ? 'উপস্থিত (লেট)' : 'উপস্থিত', cls: 'is-present', icon: 'fa-circle-check' };
    case 'Absent':
      return {
        label: isRostered ? 'অনুপস্থিত' : 'অনুপস্থিত',
        cls: 'is-absent',
        icon: 'fa-circle-xmark',
      };
    case 'Leave':
    case 'Half-Day':
      return { label: 'অনুমোদিত ছুটি', cls: 'is-leave', icon: 'fa-calendar-check' };
    case 'Scheduled':
      return { label: 'নির্ধারিত', cls: 'is-scheduled', icon: 'fa-calendar-day' };
    case 'Weekend':
    default:
      return { label: 'সাপ্তাহিক ছুটি', cls: 'is-weekend', icon: 'fa-mug-hot' };
  }
};

export const resolveUploadUrl = (pic) => {
  if (!pic || pic === 'default.png') return null;
  if (/^https?:\/\//i.test(pic)) return pic;
  if (String(pic).startsWith('/api/')) return pic;
  const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  const path = String(pic).startsWith('/') ? pic : `/uploads/${pic}`;
  return `${base}${path}`;
};
