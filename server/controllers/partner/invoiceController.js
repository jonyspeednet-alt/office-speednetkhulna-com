// controllers/partner/invoiceController.js — payment history + invoice view
// Replaces payment_history.php and view_invoice.php (data side only; the
// print/PNG rendering happens client-side in the React SPA).
const pool = require("../../utilities/db");
const { parseAmount, toDateOnlyString } = require("../reseller/utils");

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** GET /api/partner/payments — all positive billing_logs */
const listPayments = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, transaction_amount, change_desc, effective_date, created_at
       FROM billing_logs
       WHERE reseller_id = $1 AND transaction_amount > 0
       ORDER BY effective_date DESC, created_at DESC`,
      [req.reseller.id],
    );
    const total = result.rows.reduce(
      (s, p) => s + parseAmount(p.transaction_amount, 0),
      0,
    );
    res.json({ rows: result.rows, total: round2(total) });
  } catch (error) {
    console.error("partner listPayments error:", error);
    res.status(500).json({ message: "Failed to load payments" });
  }
};

/** GET /api/partner/invoice/:billId — scoped to the logged-in reseller */
const getInvoice = async (req, res) => {
  try {
    const resellerId = req.reseller.id;
    const billId = Number(req.params.billId);
    if (!billId) return res.status(400).json({ message: "Invalid invoice id" });

    const billRes = await pool.query(
      `SELECT mb.*, r.reseller_name, r.company_name, r.pop_location, r.contact_no
       FROM monthly_bills mb
       JOIN resellers r ON r.id = mb.reseller_id
       WHERE mb.id = $1 AND mb.reseller_id = $2`,
      [billId, resellerId],
    );
    const bill = billRes.rows[0];
    if (!bill) return res.status(404).json({ message: "Invoice not found" });

    let items = [];
    try {
      items =
        typeof bill.bill_details === "string"
          ? JSON.parse(bill.bill_details)
          : bill.bill_details || [];
    } catch (_) {
      items = [];
    }
    if (!Array.isArray(items)) items = [];

    // B8: pg DATE arrives as a local-midnight Date — toISOString() would shift
    // it a day back under Asia/Dhaka. Slice the calendar date instead.
    const ym = toDateOnlyString(bill.bill_month).slice(0, 7);
    const paidRes = await pool.query(
      `SELECT COALESCE(SUM(transaction_amount),0) AS total
       FROM billing_logs
       WHERE reseller_id = $1 AND TO_CHAR(COALESCE(effective_date, created_at),'YYYY-MM') = $2`,
      [resellerId, ym],
    );
    const totalPaid = parseAmount(paidRes.rows[0]?.total, 0);
    const prevDue = parseAmount(bill.previous_due, 0);
    const amount = parseAmount(bill.amount, 0);
    const adjustment = parseAmount(bill.adjustment, 0);
    const netPayable = round2(prevDue + amount + adjustment - totalPaid);

    res.json({
      invoice: {
        id: bill.id,
        invoice_no: String(bill.id).padStart(5, "0"),
        bill_month: bill.bill_month,
        created_at: bill.created_at,
        reseller_name: bill.reseller_name,
        company_name: bill.company_name,
        pop_location: bill.pop_location,
        contact_no: bill.contact_no,
        items,
        previous_due: prevDue,
        amount,
        adjustment,
        adjustment_note: bill.adjustment_note || "",
        total_paid: totalPaid,
        net_payable: netPayable,
      },
    });
  } catch (error) {
    console.error("partner getInvoice error:", error);
    res.status(500).json({ message: "Failed to load invoice" });
  }
};

module.exports = { listPayments, getInvoice };
