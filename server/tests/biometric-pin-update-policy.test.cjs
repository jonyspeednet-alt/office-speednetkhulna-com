const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveBiometricPinForUpdate } = require('../utilities/biometricPinPolicy');

// Behavioural cases for the PIN value written by updateEmployee.

test('case 1: omitted PIN keeps the stored value', () => {
  assert.equal(resolveBiometricPinForUpdate(undefined, '101'), '101');
});

test('case 2: blank PIN keeps the stored value', () => {
  assert.equal(resolveBiometricPinForUpdate('', '101'), '101');
});

test('case 3: whitespace-only PIN keeps the stored value', () => {
  assert.equal(resolveBiometricPinForUpdate('   \t', '101'), '101');
});

test('case 4: non-empty PIN replaces the stored value, trimmed', () => {
  assert.equal(resolveBiometricPinForUpdate('  202 ', '101'), '202');
});

test('case 5: absent stored PIN and omitted input stays absent (null, not the string "undefined")', () => {
  assert.equal(resolveBiometricPinForUpdate(undefined, undefined), null);
  assert.equal(resolveBiometricPinForUpdate('', null), null);
});

test('controller wires the policy helper into the UPDATE statement value', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'controllers/employeeController.js'), 'utf8');
  assert.match(src, /const pinToStore = resolveBiometricPinForUpdate\(biometric_pin, currentUserData\.biometric_pin\);/);
  assert.match(src, /biometric_pin=\$26/);
});

test('update path loads the stored PIN so omitted input can be preserved', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'controllers/employeeController.js'), 'utf8');
  const m = src.match(/currentDataRes = await pool\.query\('([^']+)'/);
  assert.ok(m, 'current-row query must exist');
  assert.match(m[1], /\bbiometric_pin\b/);
});
