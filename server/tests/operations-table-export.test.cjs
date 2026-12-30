const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const {
  buildOperationsClosingWorkbook,
  buildOperationsTableWorkbook,
} = require('../utilities/supportExcelBuilder');

const categoryHeaders = [
  'Camera Problem', 'DHCP Connection', 'Line open', 'New Connection', 'No Connection',
  'ONU LOSS', 'PON / DB High Issue', 'Frequently Disconnect', 'Others', 'PC Connect',
  'Re-Connect', 'QC Support', 'Password Change', 'Router Configure', 'Shifting Connection',
  'TV Issue', 'Slow Connection', 'On-Call Support',
];

const categoryCounts = Object.fromEntries(
  categoryHeaders.map((label, index) => [
    [
      'camera_problem', 'dhcp_connection', 'line_open', 'new_connection', 'no_connection',
      'onu_loss', 'pon_blink_db_high', 'frequently_disconnect', 'others', 'pc_connect',
      're_connect', 'qc_support', 'password_change', 'router_configure', 'shifting_connection',
      'tv_issue', 'slow_connection', 'on_call_support',
    ][index],
    index + 1,
  ])
);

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
      { name: 'Orange Team (FD2)', total: 1, newConnection: 0, shifting: 1, noConnection: 0, onuPon: 0, others: 0, categoryCounts },
    ],
  }, 'team-work'));

  assert.equal(sheet.name, 'Team Work');
  assert.match(sheet.getCell('A1').value, /2026-12/);
  assert.equal(sheet.getRow(4).getCell(1).value, 'TEAM-WISE TICKET CATEGORY BREAKDOWN');
  assert.deepEqual(sheet.getRow(5).values.slice(1), ['Category', 'Blue Team (FD1)', 'Orange Team (FD2)', 'In Total']);
  assert.deepEqual(sheet.getRow(6).values.slice(1), ['Camera Problem', 0, 1, 1]);
  assert.deepEqual(sheet.getRow(7).values.slice(1), ['DHCP Connection', 0, 2, 2]);
  assert.deepEqual(sheet.getRow(24).values.slice(1), ['All Tickets', 2, 1, 3]);
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.fitToHeight, 1);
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
  assert.equal(sheet.getRow(4).getCell(1).value, 'TECHNICIAN-WISE SINGLE SUPPORT BREAKDOWN');
  assert.deepEqual(sheet.getRow(5).values.slice(1), ['Category', 'In Total']);
  assert.deepEqual(sheet.getRow(6).values.slice(1), ['Camera Problem', 0]);
  assert.deepEqual(sheet.getRow(24).values.slice(1), ['All Tickets', 0]);
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.fitToHeight, 1);
});

test('combined export places both report layouts on one printable worksheet', async () => {
  const workbook = await buildOperationsTableWorkbook({
    officeName: 'Corporate Office',
    techFilterMode: 'date',
    techDate: '2026-12-27',
    workPerTeam: [{ name: 'Blue Team (FD1)', total: 1, categoryCounts }],
    singleSupport: [{ name: 'Alex', total: 1, categoryCounts }],
  }, 'all');

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Operations Reports']);
  const sheet = workbook.getWorksheet('Operations Reports');
  assert.equal(sheet.getRow(4).getCell(1).value, '1. FIBER & MAINTENANCE TEAM-WISE REPORT');
  assert.deepEqual(sheet.getRow(5).values.slice(1), ['Category', 'Blue Team (FD1)', 'In Total']);
  assert.deepEqual(sheet.getRow(6).values.slice(1), ['Camera Problem', 1, 1]);
  assert.equal(sheet.getRow(26).getCell(1).value, '2. SINGLE SUPPORT TECHNICIAN-WISE REPORT');
  assert.deepEqual(sheet.getRow(27).values.slice(1), ['Category', 'Alex', 'In Total']);
  assert.deepEqual(sheet.getRow(28).values.slice(1), ['Camera Problem', 1, 1]);
  assert.equal(sheet.pageSetup.orientation, 'landscape');
  assert.equal(sheet.pageSetup.paperSize, 9);
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.fitToHeight, 1);
  assert.equal(sheet.pageSetup.printArea, 'A1:C46');
});

test('daily closing workbook category sheets fit one A4 page each', async () => {
  const workbook = await buildOperationsClosingWorkbook({
    date: '2026-12-27',
    officeName: 'Corporate Office',
    summary: {},
    closingLog: {},
    workPerPerson: [{ name: 'Alex', total: 171, categoryCounts }],
    singleSupport: [{ name: 'Alex', total: 171, categoryCounts }],
  });

  const personSheet = workbook.getWorksheet('Work Per Person');
  assert.deepEqual(personSheet.getRow(5).values.slice(1), ['Category', 'Alex', 'In Total']);
  assert.deepEqual(personSheet.getRow(6).values.slice(1), ['Camera Problem', 1, 1]);
  assert.deepEqual(personSheet.getRow(24).values.slice(1), ['All Tickets', 171, 171]);
  assert.equal(personSheet.pageSetup.fitToWidth, 1);
  assert.equal(personSheet.pageSetup.fitToHeight, 1);

  const singleSheet = workbook.getWorksheet('Single Support');
  assert.deepEqual(singleSheet.getRow(5).values.slice(1), ['Category', 'Alex', 'In Total']);
  assert.deepEqual(singleSheet.getRow(6).values.slice(1), ['Camera Problem', 1, 1]);
  assert.deepEqual(singleSheet.getRow(24).values.slice(1), ['All Tickets', 171, 171]);
  assert.equal(singleSheet.pageSetup.orientation, 'landscape');
  assert.equal(singleSheet.pageSetup.fitToWidth, 1);
  assert.equal(singleSheet.pageSetup.fitToHeight, 1);
});
