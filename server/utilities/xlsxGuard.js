// S14: guard rails around SheetJS parsing of untrusted uploads.
// xlsx@0.18.5 has known unfixed advisories (prototype pollution CVE-2023-30533,
// ReDoS CVE-2024-22363). Until the exceljs migration (S14b), this helper:
//   1. rejects non-spreadsheet uploads (extension + MIME allowlist),
//   2. caps rows BEFORE sheet_to_json loops/queries (DoS + ReDoS blast radius),
//   3. strips __proto__/constructor/prototype keys from parsed rows.
const XLSX = require("xlsx");

const MAX_XLSX_ROWS = 5000;
const ALLOWED_EXT = new Set([".xlsx", ".xls", ".csv"]);
const ALLOWED_MIME = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "application/csv",
  // Browsers/Excel often send generic types for .xlsx — allowed only when the
  // filename extension is a spreadsheet type (checked together below).
  "application/octet-stream",
]);
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const extOf = (name) => {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ""));
  return m ? `.${m[1].toLowerCase()}` : "";
};

const assertSpreadsheetFile = (file) => {
  if (!file || !file.buffer || !file.buffer.length) {
    const err = new Error("No file uploaded");
    err.status = 400;
    throw err;
  }
  const ext = extOf(file.originalname);
  const mime = String(file.mimetype || "").toLowerCase().split(";")[0].trim();
  if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(mime)) {
    const err = new Error("Only .xlsx / .xls / .csv files are allowed");
    err.status = 400;
    throw err;
  }
};

// Parse + return { workbook, worksheet } of the first sheet, enforcing the
// row cap from the sheet range (cheap — before any row loops or DB queries).
const openFirstSheet = (file) => {
  assertSpreadsheetFile(file);
  let workbook;
  try {
    workbook = XLSX.read(file.buffer, { type: "buffer" });
  } catch (_) {
    // Never reflect SheetJS internals (lib fingerprinting via corrupt files)
    const err = new Error("Could not parse spreadsheet");
    err.status = 400;
    throw err;
  }
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    const err = new Error("Spreadsheet has no sheets");
    err.status = 400;
    throw err;
  }
  const worksheet = workbook.Sheets[sheetName];
  try {
    const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1");
    const rowCount = range.e.r - range.s.r + 1;
    if (rowCount > MAX_XLSX_ROWS + 1) {
      const err = new Error(`Too many rows (max ${MAX_XLSX_ROWS})`);
      err.status = 400;
      throw err;
    }
  } catch (e) {
    if (e.status === 400) throw e;
    // Unreadable range — let sheet_to_json fail naturally below.
  }
  return { workbook, worksheet };
};

// Strip prototype-pollution keys from parsed row objects (in place).
const sanitizeRows = (rows) => {
  if (!Array.isArray(rows)) return rows;
  for (const row of rows) {
    if (row && typeof row === "object") {
      for (const key of DANGEROUS_KEYS) {
        if (Object.prototype.hasOwnProperty.call(row, key)) delete row[key];
      }
    }
  }
  return rows;
};

module.exports = { openFirstSheet, sanitizeRows, assertSpreadsheetFile, MAX_XLSX_ROWS };
