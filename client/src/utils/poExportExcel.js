import ExcelJS from 'exceljs';
import { fmtDate } from './formatters';

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
const TITLE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
const META_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const ZEBRA_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportPurchaseOrdersExcel = async (rows = [], meta = {}) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Speed Net Khulna';
  wb.created = new Date();

  const ws = wb.addWorksheet('Purchase Orders', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const colCount = 10;
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = 'Speed Net Khulna — Purchase Orders Report';
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = TITLE_FILL;
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  const filterSummary = [
    meta.status && meta.status !== 'all' ? `Status: ${meta.status}` : 'Status: All',
    meta.search ? `Search: "${meta.search}"` : null,
    meta.dateFrom || meta.dateTo ? `Period: ${meta.dateFrom || '...'} to ${meta.dateTo || '...'}` : null,
    `Exported: ${new Date().toLocaleString('en-GB')}`,
  ]
    .filter(Boolean)
    .join('  |  ');

  ws.mergeCells(2, 1, 2, colCount);
  const metaCell = ws.getCell(2, 1);
  metaCell.value = filterSummary;
  metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  metaCell.fill = META_FILL;
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;

  ws.addRow([]);

  const headers = [
    'PO Number',
    'Vendor',
    'Order Date',
    'Expected Delivery',
    'Items',
    'Total Amount (BDT)',
    'Status',
    'Challan / Invoice',
    'Created By',
    'Approved By',
  ];

  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  let grandTotal = 0;
  rows.forEach((po, idx) => {
    const amount = Number(po.total_amount || 0);
    grandTotal += amount;
    const row = ws.addRow([
      `#${po.po_number || ''}`,
      po.vendor_name || 'N/A',
      po.order_date ? fmtDate(po.order_date) : '—',
      po.expected_delivery_date ? fmtDate(po.expected_delivery_date) : '—',
      Number(po.item_count || 0),
      amount,
      String(po.status || '').toUpperCase(),
      po.challan_number || '—',
      po.creator_name || '—',
      po.approver_name || '—',
    ]);

    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) cell.fill = ZEBRA_FILL;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (colNumber === 5) cell.alignment = { vertical: 'middle', horizontal: 'center' };
      else if (colNumber === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0.00';
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });
  });

  const totalRow = ws.addRow([
    'TOTAL',
    `${rows.length} Order(s)`,
    '',
    '',
    rows.reduce((s, r) => s + Number(r.item_count || 0), 0),
    grandTotal,
    '',
    '',
    '',
    '',
  ]);
  totalRow.height = 22;
  totalRow.eachCell((cell, colNumber) => {
    cell.fill = TOTAL_FILL;
    cell.border = THIN_BORDER;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
    if (colNumber === 5) cell.alignment = { vertical: 'middle', horizontal: 'center' };
    if (colNumber === 6) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = '#,##0.00';
    }
  });

  ws.columns = [
    { width: 20 },
    { width: 28 },
    { width: 15 },
    { width: 17 },
    { width: 10 },
    { width: 19 },
    { width: 14 },
    { width: 18 },
    { width: 20 },
    { width: 20 },
  ];

  const buffer = await wb.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `purchase-orders-${stamp}.xlsx`
  );
};

const csvEscape = (v) => {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export const exportPurchaseOrdersCsv = (rows = []) => {
  const headers = [
    'PO Number',
    'Vendor',
    'Order Date',
    'Expected Delivery',
    'Items',
    'Total Amount',
    'Status',
    'Challan Number',
    'Created By',
    'Approved By',
  ];
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((po) =>
      [
        po.po_number || '',
        po.vendor_name || '',
        po.order_date ? fmtDate(po.order_date) : '',
        po.expected_delivery_date ? fmtDate(po.expected_delivery_date) : '',
        Number(po.item_count || 0),
        Number(po.total_amount || 0).toFixed(2),
        po.status || '',
        po.challan_number || '',
        po.creator_name || '',
        po.approver_name || '',
      ]
        .map(csvEscape)
        .join(',')
    ),
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `purchase-orders-${stamp}.csv`);
};
