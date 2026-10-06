import { BRANCHES } from '../constants/branches.js';

const OFFICE_ALIASES = {
  'Corporate Office': ['Head Office', 'Head Office (Corporate Office)', 'Khulna Head Office'],
  'Shonadanga Office': ['Sonadanga Office', 'Sonadanga Branch', 'Shonadanga Branch'],
};

export const normalizeSupportOffice = (value) => {
  const candidate = String(value || '').trim().toLowerCase();
  if (!candidate) return '';
  const branch = BRANCHES.find((item) =>
    item.name.toLowerCase() === candidate ||
    item.code.toLowerCase() === candidate ||
    (OFFICE_ALIASES[item.name] || []).some((alias) => alias.toLowerCase() === candidate)
  );
  return branch?.name || '';
};

export const getLoggedInSupportOffice = () => {
  try {
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    return normalizeSupportOffice(user.work_location);
  } catch {
    return '';
  }
};
