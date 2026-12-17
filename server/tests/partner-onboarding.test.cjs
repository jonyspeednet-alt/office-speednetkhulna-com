const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePartnerType,
  toDbPartnerType,
  parseFlexibleDate,
  parseAgentCommission,
  computeDistributionTotalCapacity,
  extractOnboardingColumns,
  sanitizeFormPhoto,
} = require('../utilities/partnerOnboardingHelpers');
const { canDeleteOnboarding } = require('../utilities/onboardingAuthorization');

test('parseFlexibleDate accepts DD/MM/YYYY and YYYY-MM-DD and rejects invalid calendar dates', () => {
  assert.equal(parseFlexibleDate('15/03/2026'), '2026-03-15');
  assert.equal(parseFlexibleDate('2026-03-15'), '2026-03-15');
  assert.equal(parseFlexibleDate('29/02/2024'), '2024-02-29'); // leap year
  assert.equal(parseFlexibleDate('29/02/2025'), null); // non-leap year
  assert.equal(parseFlexibleDate('31/02/2026'), null);
  assert.equal(parseFlexibleDate('31/04/2026'), null);
  assert.equal(parseFlexibleDate('invalid-date'), null);
  assert.equal(parseFlexibleDate(''), null);
  assert.equal(parseFlexibleDate(null), null);
});

test('parseAgentCommission validates numeric range 0-100 with optional %', () => {
  assert.deepEqual(parseAgentCommission(undefined), { ok: true, value: null });
  assert.deepEqual(parseAgentCommission(''), { ok: true, value: null });
  assert.deepEqual(parseAgentCommission('5'), { ok: true, value: 5 });
  assert.deepEqual(parseAgentCommission('7.5%'), { ok: true, value: 7.5 });
  assert.deepEqual(parseAgentCommission('100'), { ok: true, value: 100 });
  assert.equal(parseAgentCommission('-1').ok, false);
  assert.equal(parseAgentCommission('101').ok, false);
  assert.equal(parseAgentCommission('abc').ok, false);
  assert.equal(parseAgentCommission('5.123').ok, false);
});

test('normalizePartnerType and toDbPartnerType normalize aliases cleanly', () => {
  assert.equal(normalizePartnerType('dist'), 'distribution');
  assert.equal(normalizePartnerType('distribution_partner'), 'distribution');
  assert.equal(normalizePartnerType('chanel'), 'channel');
  assert.equal(normalizePartnerType('unknown'), 'mac');
  assert.equal(toDbPartnerType('distribution'), 'distribution_partner');
  assert.equal(toDbPartnerType('channel'), 'channel_partner');
  assert.equal(toDbPartnerType('mac'), 'mac_partner');
});

test('computeDistributionTotalCapacity sums component Mbps unless explicitly provided', () => {
  assert.equal(
    computeDistributionTotalCapacity({
      distIig: '100',
      distGgc: '250.5',
      distFna: '50',
      distBdix: '20',
      distCdn: '',
      distNttn: '10',
    }),
    430.5
  );
  assert.equal(
    computeDistributionTotalCapacity({
      distIig: '100',
      distTotalCapacity: '500',
    }),
    500
  );
  assert.equal(computeDistributionTotalCapacity({}), null);
});

test('extractOnboardingColumns merges form data and clears dueAmount when hasDue is false', () => {
  const cols = extractOnboardingColumns({
    partnerName: '  Molla Telecom ',
    partnerType: 'dist',
    contactNumber: '01700000000',
    onboardingDate: '01/04/2026',
    distIig: '100',
    distGgc: '200',
    hasDue: false,
    dueAmount: '5000',
  });
  assert.equal(cols.partnerName, 'Molla Telecom');
  assert.equal(cols.partnerType, 'distribution');
  assert.equal(cols.onboardingDate, '2026-04-01');
  assert.equal(cols.distTotalCapacity, 300);
  assert.equal(cols.hasDue, false);
  assert.equal(cols.dueAmount, null);

  const merged = extractOnboardingColumns(
    { partnerName: 'Updated Name' },
    {
      partner_name: 'Old Name',
      partner_type: 'channel',
      contact_number: '01811111111',
      address: 'Khulna',
      onboarding_date: '2026-01-10',
    }
  );
  assert.equal(merged.partnerName, 'Updated Name');
  assert.equal(merged.partnerType, 'channel');
  assert.equal(merged.contactNumber, '01811111111');
  assert.equal(merged.onboardingDate, '2026-01-10');
});

test('sanitizeFormPhoto strips client-supplied photo paths and oversized base64 previews', () => {
  const fd1 = {
    photo_path: '/etc/passwd',
    photoPath: '/evil/path',
    partnerPhoto: 'data:image/png;base64,' + 'A'.repeat(60000),
  };
  sanitizeFormPhoto(fd1, null);
  assert.equal(fd1.photo_path, undefined);
  assert.equal(fd1.photoPath, undefined);
  assert.equal(fd1.partnerPhoto, undefined);

  const fd2 = { partnerPhoto: 'data:image/png;base64,short' };
  sanitizeFormPhoto(fd2, '/uploads/onboarding/p1.png');
  assert.equal(fd2._uploadedPhotoPath, '/uploads/onboarding/p1.png');
  assert.equal(fd2.partnerPhoto, undefined);
});

test('canDeleteOnboarding enforces owner, super admin, or partner_onboarding.manage permission', () => {
  const row = { id: 10, submitted_by: 42 };
  assert.equal(canDeleteOnboarding({ id: 42, role_id: 3, permissions: {} }, row), true);
  assert.equal(canDeleteOnboarding({ id: 99, role_id: 3, permissions: {} }, row), false);
  assert.equal(
    canDeleteOnboarding({ id: 99, role_id: 3, permissions: { 'partner_onboarding.manage': true } }, row),
    true
  );
  assert.equal(
    canDeleteOnboarding({ id: 99, role_id: 3, permissions: { 'system.all_access': true } }, row),
    true
  );
  assert.equal(
    canDeleteOnboarding({ id: 99, role_id: 3, permissions: { all_access: true } }, row),
    true
  );
  assert.equal(
    canDeleteOnboarding({ id: 99, employee_id: 'SN-01', role_id: 1, permissions: {} }, row),
    true
  );
  assert.equal(
    canDeleteOnboarding({ id: 99, role_name: 'Super Admin', permissions: {} }, row),
    true
  );
  assert.equal(canDeleteOnboarding({ id: 99, role_id: 1, permissions: {} }, row), false);
});

test('extractIncomingFormData preserves entryMode and reseller linking fields cleanly', () => {
  const { extractIncomingFormData } = require('../utilities/partnerOnboardingHelpers');
  const res = extractIncomingFormData({
    body: {
      form_data: JSON.stringify({ partnerName: 'Molla Telecom' }),
      entryMode: 'existing',
      reseller_id: '15',
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.formData.partnerName, 'Molla Telecom');
  assert.equal(res.formData.entryMode, 'existing');
  assert.equal(res.formData.reseller_id, '15');
});

