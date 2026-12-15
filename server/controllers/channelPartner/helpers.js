const { financialError } = require("../../utilities/channelFinancialLock");

const escapeLike = (s) => String(s).replace(/([%_\\])/g, "\\$1");

const parseAmount = (v, d = 0) => {
  if (v === null || v === undefined || v === "") return d;
  if (typeof v === "number") return Number.isFinite(v) ? v : d;
  const cleaned = String(v)
    .replace(/[,৳$]/g, "")
    .replace(/[^0-9.-]/g, "")
    .trim();
  if (!cleaned) return d;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : d;
};

// API writes must not use the forgiving spreadsheet parser: malformed input
// must never silently replace an existing financial amount with zero.
const parseFinancialAmount = (value) => {
  if (typeof value !== "number" && typeof value !== "string") {
    throw financialError(400, "Amount must be a finite number");
  }
  const text = String(value).trim();
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) {
    throw financialError(400, "Amount must be a finite number");
  }
  const amount = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(amount)) {
    throw financialError(400, "Amount must be a finite number");
  }
  return amount;
};

const roundAmount = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

const calculateBillingStatus = (amountDue, amountPaid) => {
  const due = roundAmount(parseAmount(amountDue, 0));
  const paid = roundAmount(parseAmount(amountPaid, 0));
  if (paid >= due && due > 0) return "realized";
  if (paid > 0 && paid < due) return "partial_deferred";
  return "deferred";
};

const calculateRealizedDeferred = (amountDue, amountPaid) => {
  const due = roundAmount(Math.max(0, parseAmount(amountDue, 0)));
  const paid = roundAmount(Math.max(0, parseAmount(amountPaid, 0)));
  return {
    realized: roundAmount(Math.min(paid, due)),
    deferred: roundAmount(Math.max(0, due - paid)),
  };
};

const calculatePaymentStatus = (amountDue, amountPaid) => {
  const due = roundAmount(Math.max(0, parseAmount(amountDue, 0)));
  const paid = roundAmount(Math.max(0, parseAmount(amountPaid, 0)));
  if (paid <= 0) return "unpaid";
  if (paid >= due && due > 0) return "paid";
  return "partial";
};

const monthToDateSql = (paramRef) => `(${paramRef}::text || '-01')::date`;

const normalizeMonthYm = (rawValue) => {
  const raw = String(rawValue || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
};

const getDhakaMonthYm = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  return y && m
    ? `${y}-${m}`
    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};

const getPreviousMonthYm = (month) => {
  const [year, monthNo] = String(month || "")
    .split("-")
    .map(Number);
  if (!year || !monthNo) return null;
  const d = new Date(year, monthNo - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

// Single Source of Truth SQL expression for a channel partner's profit share %
const profitShareSql = (resellerAlias = "r") => `COALESCE(
  (SELECT cpps.profit_share_percentage FROM channel_partner_profile_settings cpps WHERE cpps.reseller_id = ${resellerAlias}.id),
  (SELECT ccl.profit_share_pct FROM channel_commission_logs ccl WHERE ccl.reseller_id = ${resellerAlias}.id ORDER BY ccl.created_at DESC LIMIT 1),
  0
)::numeric`;

// Unified commission calculation engine shared across summary preview, draft generation,
// finalize-month, and settlement PDF reports so numbers never drift.
const computeCommissionBreakdown = ({
  totalRealized = 0,
  totalDeferred = 0,
  profitPct = 0,
  partnerAdvances = 0,
  productDeduction = 0,
  adjustments = 0,
  deductions = 0,
  previousBalance = 0,
  paidToPartner = 0,
}) => {
  const realized = Number(totalRealized || 0);
  const deferred = Number(totalDeferred || 0);
  const pct = Number(profitPct || 0);
  const advances = Number(partnerAdvances || 0);
  const prodDed = Number(productDeduction || 0);
  const adj = Number(adjustments || 0);
  const ded = Number(deductions || 0);
  const prevBal = Number(previousBalance || 0);
  const paid = Number(paidToPartner || 0);

  const grossCommission = roundAmount(realized * (pct / 100));
  const netCommission = roundAmount(
    grossCommission - advances - prodDed - deferred + adj - ded,
  );
  const totalPayable = roundAmount(netCommission + prevBal);
  const closingBalance = roundAmount(totalPayable - paid);
  const paymentStatus =
    paid >= totalPayable && totalPayable > 0
      ? "paid"
      : paid > 0
        ? "partial"
        : "pending";

  return {
    grossCommission,
    netCommission,
    totalPayable,
    closingBalance,
    paymentStatus,
  };
};

module.exports = {
  escapeLike,
  parseAmount,
  parseFinancialAmount,
  roundAmount,
  calculateBillingStatus,
  calculateRealizedDeferred,
  calculatePaymentStatus,
  monthToDateSql,
  normalizeMonthYm,
  getDhakaMonthYm,
  getPreviousMonthYm,
  profitShareSql,
  computeCommissionBreakdown,
};
