const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveBiometricPinWrite } = require('../utilities/biometricPinPolicy');

// Unit-level policy. Controller-level behaviour (including the compare-and-set
// race) is executed against PostgreSQL in employee-pin-concurrency.test.cjs.

test('omitted, blank and whitespace input all mean "do not write the PIN column"', () => {
  assert.equal(resolveBiometricPinWrite(undefined), null);
  assert.equal(resolveBiometricPinWrite(null), null);
  assert.equal(resolveBiometricPinWrite(''), null);
  assert.equal(resolveBiometricPinWrite('   \t'), null);
});

test('a non-empty input is a trimmed replacement', () => {
  assert.equal(resolveBiometricPinWrite('  202 '), '202');
});

test('controller uses COALESCE for the PIN column and a compare-and-set guard for replacements', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'controllers/employeeController.js'), 'utf8');
  assert.match(src, /biometric_pin=COALESCE\(\$26::text, biometric_pin\)/);
  assert.match(src, /biometric_pin IS NOT DISTINCT FROM \$\$\{values\.length\}/);
  assert.doesNotMatch(src, /resolveBiometricPinForUpdate/, 'superseded helper must not be referenced');
});
