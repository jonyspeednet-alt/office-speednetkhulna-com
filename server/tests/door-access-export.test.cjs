const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Imports the real client helper (ESM, client/package.json "type": "module").
const helperPath = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'doorAccessExport.js');
const loadHelper = () => import(pathToFileURL(helperPath).href);
const formatTime = (iso) => (iso ? '10:00 AM' : undefined);

const PIN_MARK = 'MARKPIN-EXPORT-404';

test('case A: registered employee exports name, employee id and no PIN', async () => {
  const { buildFeedExportRows } = await loadHelper();
  const rows = buildFeedExportRows([{
    punch_time: '2026-11-28T04:00:00Z', full_name: 'Registered Person', employee_id: 'SNKHL-7',
    department: 'Support', device_name: 'Gate A', device_sn: 'SN1', biometric_pin: PIN_MARK,
  }], formatTime);
  assert.equal(rows[0].Name, 'Registered Person');
  assert.equal(rows[0]['Employee ID'], 'SNKHL-7');
  assert.equal(JSON.stringify(rows).includes(PIN_MARK), false, 'PIN must never be exported');
});

test('case B: unmatched punch uses neutral label and never a PIN fallback', async () => {
  const { buildFeedExportRows, UNMATCHED_LABEL } = await loadHelper();
  const rows = buildFeedExportRows([{ punch_time: '2026-11-28T04:00:00Z', full_name: null, employee_id: null, biometric_pin: PIN_MARK }], formatTime);
  assert.equal(rows[0].Name, UNMATCHED_LABEL);
  assert.equal(rows[0]['Employee ID'], '-');
  assert.equal(JSON.stringify(rows).includes(PIN_MARK), false);
  assert.equal(rows[0].Name.includes('Pin'), false);
});

test('case C: missing optional fields never export "undefined" or "null" text', async () => {
  const { buildFeedExportRows } = await loadHelper();
  const rows = buildFeedExportRows([{}, { full_name: 'Only Name' }], () => undefined);
  const text = JSON.stringify(rows);
  assert.equal(text.includes('"undefined"'), false);
  assert.equal(text.includes('"null"'), false);
  assert.equal(rows[0]['Punch Time'], '-');
  assert.equal(rows[0].Method, 'Face');
  assert.equal(rows[1].Name, 'Only Name');
});

test('serial numbering and empty input are handled', async () => {
  const { buildFeedExportRows } = await loadHelper();
  assert.deepEqual(buildFeedExportRows([], formatTime), []);
  assert.deepEqual(buildFeedExportRows(undefined, formatTime), []);
  const rows = buildFeedExportRows([{}, {}], formatTime);
  assert.deepEqual(rows.map((r) => r['ক্রমিক']), [1, 2]);
});
