import ExcelJS from 'exceljs';

const escapeCsvCell = (raw) => {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

const safeExcelCell = (raw) => {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  const str = String(raw);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
};

const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const exportPurchaseOrdersCsv = (rows = []) => {
  const headers = [
    'PO Number',
    'Vendor',
    'Order Date',
    'Expected Delivery',
    'Status',
    'Total Amount',
    'Challan Number',
    'Created By',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.po_number || '',
        r.vendor_name || '',
        r.order_date ? String(r.order_date).slice(0, 10) : '',
        r.expected_delivery_date ? String(r.expected_delivery_date).slice(0, 10) : '',
        r.status || '',
        Number(r.total_amount || 0).toFixed(2),
        r.challan_number || '',
        r.created_by_name || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `purchase_orders_${new Date().toISOString().slice(0, 10)}.csv`);
};

export const exportPurchaseOrdersExcel = async (rows = [], filters = {}) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Purchase Orders');

  sheet.columns = [
    { header: 'PO Number', key: 'po_number', width: 20 },
    { header: 'Vendor', key: 'vendor_name', width: 28 },
    { header: 'Order Date', key: 'order_date', width: 14 },
    { header: 'Expected Delivery', key: 'expected_delivery_date', width: 18 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Total Amount', key: 'total_amount', width: 16 },
    { header: 'Challan Number', key: 'challan_number', width: 18 },
    { header: 'Created By', key: 'created_by_name', width: 22 },
  ];

  sheet.getRow(1).font = { bold: true };

  for (const r of rows) {
    sheet.addRow({
      po_number: safeExcelCell(r.po_number || ''),
      vendor_name: safeExcelCell(r.vendor_name || ''),
      order_date: safeExcelCell(r.order_date ? String(r.order_date).slice(0, 10) : ''),
      expected_delivery_date: safeExcelCell(r.expected_delivery_date ? String(r.expected_delivery_date).slice(0, 10) : ''),
      status: safeExcelCell(r.status || ''),
      total_amount: Number(r.total_amount || 0),
      challan_number: safeExcelCell(r.challan_number || ''),
      created_by_name: safeExcelCell(r.created_by_name || ''),
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const suffix = filters.status && filters.status !== 'all' ? `_${filters.status}` : '';
  downloadBlob(blob, `purchase_orders${suffix}_${new Date().toISOString().slice(0, 10)}.xlsx`);
};
