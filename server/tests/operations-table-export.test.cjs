const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { buildOperationsTableWorkbook } = require('../utilities/supportExcelBuilder');

const readFirstSheet = async (workbook) => {
  const buffer = await workbook.xlsx.writeBuffer();
  const parsed = new ExcelJS.Workbook();
  await parsed.xlsx.load(buffer);
  return parsed.worksheets[0];
};

test('team work export contains filtered team rows and computed totals', async () => {
  const sheet = await readFirstSheet(await buildOperationsTableWorkbook({
    officeName: 'Corporate Office',
    techFilterMode: 'month',
    techMonth: '2026-12',
    workPerTeam: [
      { name: 'Blue Team (FD1)', total: 2, newConnection: 0, shifting: 2, noConnection: 0, onuPon: 0, others: 0 },
      { name: 'Orange Team (FD2)', total: 1, newConnection: 0, shifting: 1, noConnection: 0, onuPon: 0, others: 0 },
    ],
  }, 'team-work'));

  assert.equal(sheet.name, 'Team Work');
  assert.match(sheet.getCell('A1').value, /2026-12/);
  assert.deepEqual(sheet.getRow(4).values.slice(1), ['Team', 'Total', 'New Conn.', 'Shifting', 'No Conn.', 'ONU/PON', 'Others']);
  assert.deepEqual(sheet.getRow(5).values.slice(1), ['Blue Team (FD1)', 2, 0, 2, 0, 0, 0]);
  assert.deepEqual(sheet.getRow(7).values.slice(1), ['In Total', 3, 0, 3, 0, 0, 0]);
});

test('single support export includes all activity columns and a zero total for an empty selection', async () => {
  const sheet = await readFirstSheet(await buildOperationsTableWorkbook({
    officeName: 'Corporate Office',
    techFilterMode: 'date',
    techDate: '2026-12-27',
    singleSupport: [],
  }, 'single-support'));

  assert.equal(sheet.name, 'Single Support');
  assert.match(sheet.getCell('A1').value, /27 Dec 2026/);
  assert.equal(sheet.getRow(4).cellCount, 9);
  assert.deepEqual(sheet.getRow(5).values.slice(1), ['In Total', 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('combined export lays out both reports on one print-ready worksheet', async () => {
  const workbook = await buildOperationsTableWorkbook({
    officeName: 'Corporate Office',
    techFilterMode: 'date',
    techDate: '2026-12-27',
    workPerTeam: [{ name: 'Blue Team (FD1)', total: 1 }],
    singleSupport: [{ name: 'Alex', total: 1 }],
  }, 'all');

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Team Reports']);
  const sheet = workbook.getWorksheet('Team Reports');
  assert.equal(sheet.getRow(6).getCell(1).value, 'Blue Team (FD1)');
  assert.equal(sheet.getRow(11).getCell(1).value, 'Alex');
  assert.equal(sheet.pageSetup.orientation, 'landscape');
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.fitToHeight, 1);
  assert.equal(sheet.pageSetup.printArea, 'A1:I12');
});
