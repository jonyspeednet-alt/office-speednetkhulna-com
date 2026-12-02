import ExcelJS from 'exceljs';
import { formatDateTime } from './formatters';

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const SUBTOTAL_BORDER = {
  top: { style: 'thin', color: { argb: 'FF93C5FD' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'medium', color: { argb: 'FF2563EB' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
const TITLE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
const META_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const ZEBRA_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
const SUBTOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
const GRAND_TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const fmtDate = (v) => {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const styleTitleBanner = (ws, colCount, title, subtitle) => {
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = TITLE_FILL;
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, colCount);
  const metaCell = ws.getCell(2, 1);
  metaCell.value = subtitle;
  metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  metaCell.fill = META_FILL;
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8;
};

const styleHeaderRow = (row) => {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });
};

const autoFitColumnsAndRowHeights = (ws, baseWidths, maxCaps = {}, startRow = 4) => {
  const colWidths = baseWidths.map((w, idx) => {
    const col = ws.getColumn(idx + 1);
    let maxLen = w;
    col.eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber < startRow) return;
      const val = cell.value == null ? '' : String(cell.value);
      const longestLine = val.split(/\r?\n/).reduce((m, s) => Math.max(m, s.length), 0);
      if (longestLine + 3 > maxLen) maxLen = longestLine + 3;
    });
    const cap = maxCaps[idx] ?? 42;
    const finalWidth = Math.min(cap, Math.max(w, maxLen));
    col.width = finalWidth;
    return finalWidth;
  });

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber <= startRow) return;
    let maxLines = 1;
    row.eachCell({ includeEmpty: false }, (cell, colNum) => {
      if (!cell.alignment?.wrapText) return;
      const val = cell.value == null ? '' : String(cell.value);
      if (!val) return;
      const effWidth = Math.max(10, (colWidths[colNum - 1] || 20) - 2);
      const lines = val.split(/\r?\n/).reduce((acc, part) => {
        return acc + Math.max(1, Math.ceil(part.length / effWidth));
      }, 0);
      if (lines > maxLines) maxLines = lines;
    });
    const baseHeight = row.height || 20;
    row.height = Math.max(baseHeight, maxLines * 15 + 6);
  });
};

export const exportBandwidthReportExcel = async ({
  groupedClients,
  totalTasks,
  filters,
  partnerLabels,
  bwLabel,
}) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet Office';
  wb.created = new Date();

  const periodLabel =
    filters?.from || filters?.to
      ? `${filters.from || 'Start'} to ${filters.to || 'Today'}`
      : 'All Time';
  const generatedAt = new Date().toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const subtitle = `Period: ${periodLabel}   |   Clients: ${groupedClients.length}   |   Total Tasks: ${totalTasks}   |   Generated: ${generatedAt}`;

  // =========================================================================
  // SHEET 1: Client Summary
  // =========================================================================
  const wsSummary = wb.addWorksheet('Client Summary', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const summaryCols = [
    { header: '#', width: 6 },
    { header: 'Reseller Code', width: 22 },
    { header: 'Reseller Name', width: 24 },
    { header: 'Company', width: 22 },
    { header: 'POP', width: 20 },
    { header: 'Partner Type', width: 19 },
    { header: 'Tasks', width: 9 },
    { header: 'Impl.', width: 9 },
    { header: 'Pend.', width: 9 },
    { header: 'Upgradation', width: 14 },
    { header: 'Downgradation', width: 15 },
    { header: 'Net Change', width: 14 },
    { header: 'IIG Net', width: 11 },
    { header: 'BDIX Net', width: 11 },
    { header: 'GGC Net', width: 11 },
    { header: 'FNA Net', width: 11 },
    { header: 'CDN Net', width: 11 },
    { header: 'BCDN Net', width: 11 },
    { header: 'NCDN Net', width: 11 },
    { header: 'PNI Net', width: 11 },
    { header: 'NTTN Net', width: 11 },
    { header: 'BW Breakdown', width: 38 },
  ];

  wsSummary.columns = summaryCols.map((c) => ({ width: c.width }));
  styleTitleBanner(
    wsSummary,
    summaryCols.length,
    'SpeedNet Khulna — Bandwidth Report (Client Summary)',
    subtitle,
  );

  const sumHeaderRow = wsSummary.getRow(4);
  sumHeaderRow.values = summaryCols.map((c) => c.header);
  styleHeaderRow(sumHeaderRow);

  const totals = {
    tasks: 0,
    impl: 0,
    pend: 0,
    inc: 0,
    dec: 0,
    net: 0,
    IIG: 0,
    BDIX: 0,
    GGC: 0,
    FNA: 0,
    CDN: 0,
    BCDN: 0,
    NCDN: 0,
    PNI: 0,
    NTTN: 0,
  };

  groupedClients.forEach((g, idx) => {
    const iig = g.bw_net_map.IIG || 0;
    const bdix = g.bw_net_map.BDIX || 0;
    const ggc = g.bw_net_map.GGC || 0;
    const fna = g.bw_net_map.FNA || 0;
    const cdn = g.bw_net_map.CDN || 0;
    const bcdn = g.bw_net_map.BCDN || 0;
    const ncdn = g.bw_net_map.NCDN || 0;
    const pni = g.bw_net_map.PNI || 0;
    const nttn = g.bw_net_map.NTTN || 0;

    totals.tasks += g.total_tasks;
    totals.impl += g.implemented_tasks;
    totals.pend += g.pending_tasks;
    totals.inc += g.increase_mbps;
    totals.dec += g.decrease_mbps;
    totals.net += g.net_mbps;
    totals.IIG += iig;
    totals.BDIX += bdix;
    totals.GGC += ggc;
    totals.FNA += fna;
    totals.CDN += cdn;
    totals.BCDN += bcdn;
    totals.NCDN += ncdn;
    totals.PNI += pni;
    totals.NTTN += nttn;

    const row = wsSummary.addRow([
      idx + 1,
      g.reseller_code,
      g.reseller_name,
      g.company_name,
      g.pop_location,
      partnerLabels[g.partner_type] || g.partner_type,
      g.total_tasks,
      g.implemented_tasks,
      g.pending_tasks,
      g.increase_mbps,
      g.decrease_mbps,
      g.net_mbps,
      iig,
      bdix,
      ggc,
      fna,
      cdn,
      bcdn,
      ncdn,
      pni,
      nttn,
      g.bw_summary,
    ]);
    row.height = 20;
    const isEven = idx % 2 === 1;

    row.eachCell((cell, colNum) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (isEven) cell.fill = ZEBRA_FILL;
      cell.border = THIN_BORDER;

      if (colNum === 1 || (colNum >= 7 && colNum <= 9)) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNum >= 10 && colNum <= 21) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = colNum >= 12 ? '+#,##0;-#,##0;0' : '#,##0';
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: colNum === 22 };
      }

      if (colNum === 3) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      } else if (colNum === 10 && g.increase_mbps > 0) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if (colNum === 11 && g.decrease_mbps > 0) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
      } else if (colNum === 12) {
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          color: { argb: g.net_mbps >= 0 ? 'FF15803D' : 'FFB91C1C' },
        };
      }
    });
  });

  // Grand Total row
  const grandRow = wsSummary.addRow([
    '',
    'GRAND TOTAL',
    `${groupedClients.length} Clients`,
    '',
    '',
    '',
    totals.tasks,
    totals.impl,
    totals.pend,
    totals.inc,
    totals.dec,
    totals.net,
    totals.IIG,
    totals.BDIX,
    totals.GGC,
    totals.FNA,
    totals.CDN,
    totals.BCDN,
    totals.NCDN,
    totals.PNI,
    totals.NTTN,
    '',
  ]);
  grandRow.height = 24;
  grandRow.eachCell((cell, colNum) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
    cell.fill = GRAND_TOTAL_FILL;
    cell.border = SUBTOTAL_BORDER;
    if (colNum >= 7 && colNum <= 9) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    } else if (colNum >= 10 && colNum <= 21) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = colNum >= 12 ? '+#,##0;-#,##0;0' : '#,##0';
    } else {
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
  });

  autoFitColumnsAndRowHeights(wsSummary, summaryCols.map((c) => c.width), { 21: 48 });

  // =========================================================================
  // SHEET 2: Client Grouped Tasks
  // =========================================================================
  const wsDetail = wb.addWorksheet('Client Grouped Tasks', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const detailCols = [
    { header: 'Reseller Code', width: 22 },
    { header: 'Reseller Name', width: 22 },
    { header: 'Company', width: 20 },
    { header: 'POP', width: 18 },
    { header: 'Partner Type', width: 18 },
    { header: 'BW Type', width: 10 },
    { header: 'Action', width: 15 },
    { header: 'Qty (Mbps)', width: 13 },
    { header: 'Effective Date', width: 14 },
    { header: 'Impl. Date', width: 14 },
    { header: 'Created At', width: 20 },
    { header: 'Status', width: 13 },
    { header: 'Requested By', width: 20 },
    { header: 'Approved By', width: 20 },
    { header: 'Approved At', width: 20 },
    { header: 'Implemented By', width: 20 },
    { header: 'Implemented At', width: 20 },
    { header: 'Technical Note', width: 32 },
    { header: 'Admin Note', width: 26 },
    { header: 'Reseller Note', width: 26 },
  ];

  wsDetail.columns = detailCols.map((c) => ({ width: c.width }));
  styleTitleBanner(
    wsDetail,
    detailCols.length,
    'SpeedNet Khulna — Bandwidth Report (Client-Wise Details)',
    subtitle,
  );

  const detHeaderRow = wsDetail.getRow(4);
  detHeaderRow.values = detailCols.map((c) => c.header);
  styleHeaderRow(detHeaderRow);

  groupedClients.forEach((g) => {
    g.tasks.forEach((r, tIdx) => {
      const isDecrease = String(r.change_type || '').toLowerCase() === 'decrease';
      const isDone = ['implemented', 'approved'].includes(String(r.engineer_status || '').toLowerCase());
      const row = wsDetail.addRow([
        tIdx === 0 ? g.reseller_code : '',
        tIdx === 0 ? g.reseller_name : '',
        tIdx === 0 ? g.company_name : '',
        tIdx === 0 ? g.pop_location : '',
        tIdx === 0 ? (partnerLabels[g.partner_type] || g.partner_type) : '',
        bwLabel(r.bw_type),
        isDecrease ? 'Downgradation' : 'Upgradation',
        num(r.requested_bw_mbps),
        r.requested_effective_date ? fmtDate(r.requested_effective_date) : 'Immediate',
        fmtDate(r.implementation_date),
        formatDateTime(r.created_at) || '',
        isDone ? 'Implemented' : 'Pending',
        r.requested_by_name || (r.requested_by == null ? 'Partner Portal' : ''),
        r.approved_by_name || '',
        formatDateTime(r.approved_at) || '',
        r.implemented_by_name || '',
        formatDateTime(r.implemented_at) || '',
        r.tech_note || '',
        r.admin_note || '',
        r.reseller_note || '',
      ]);
      row.height = 20;
      row.eachCell((cell, colNum) => {
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        cell.border = THIN_BORDER;

        if (colNum === 2 && tIdx === 0) {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        }
        if (colNum === 6 || colNum === 9 || colNum === 10 || colNum === 12) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (colNum === 8) {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = '#,##0';
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: colNum >= 18 };
        }

        if (colNum === 7) {
          cell.font = {
            name: 'Calibri',
            size: 10,
            bold: true,
            color: { argb: isDecrease ? 'FFB91C1C' : 'FF15803D' },
          };
        } else if (colNum === 12) {
          cell.font = {
            name: 'Calibri',
            size: 10,
            bold: true,
            color: { argb: isDone ? 'FF15803D' : 'FFB45309' },
          };
        }
      });
    });

    const subRow = wsDetail.addRow([
      '',
      `Subtotal — ${g.reseller_name}`,
      `${g.total_tasks} task(s)`,
      '',
      '',
      '',
      `Net: ${g.net_mbps >= 0 ? '+' : ''}${g.net_mbps} Mbps`,
      `+${g.increase_mbps} / -${g.decrease_mbps}`,
      '',
      '',
      '',
      `${g.implemented_tasks} Impl / ${g.pending_tasks} Pend`,
      '',
      '',
      '',
      '',
      '',
      g.bw_summary,
      '',
      '',
    ]);
    subRow.height = 22;
    subRow.eachCell((cell, colNum) => {
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
      cell.fill = SUBTOTAL_FILL;
      cell.border = SUBTOTAL_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === 8 ? 'right' : colNum === 12 ? 'center' : 'left',
        wrapText: colNum === 18,
      };
    });

    // Blank spacer row between clients
    const spacer = wsDetail.addRow([]);
    spacer.height = 8;
  });

  autoFitColumnsAndRowHeights(wsDetail, detailCols.map((c) => c.width), { 17: 45, 18: 38, 19: 38 });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Bandwidth_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
