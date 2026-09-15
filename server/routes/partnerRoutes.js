// routes/partnerRoutes.js — reseller self-service portal (partner.speednetkhulna.com)
// All routes except login/logout require a valid partner_token (requirePartner).
const express = require("express");
const router = express.Router();

const { requirePartner } = require("../middleware/partnerAuth");
const { upload } = require("../middleware/uploadMiddleware");

const auth = require("../controllers/partner/authController");
const dashboard = require("../controllers/partner/dashboardController");
const requests = require("../controllers/partner/requestController");
const invoice = require("../controllers/partner/invoiceController");
const settings = require("../controllers/partner/settingsController");

// ── Auth ────────────────────────────────────────────────────
// S7: partner login had no rate limit while accepting phone numbers as usernames.
// 5 attempts per 15 min per IP (same policy as office /api/auth/login).
const rateLimit = require("express-rate-limit");
const partnerLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "অনেকবার চেষ্টা করা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।" },
});
router.post("/login", partnerLoginLimiter, auth.login);
router.post("/logout", auth.logout);
router.get("/me", requirePartner, auth.me);

// ── Dashboard & billing ─────────────────────────────────────
router.get("/avatar/:file", requirePartner, settings.serveAvatar);

router.get("/dashboard", requirePartner, dashboard.getDashboard);
router.get("/billing/current-bill", requirePartner, dashboard.getCurrentBill);
router.get("/billing/previous-due", requirePartner, dashboard.getPreviousDue);
router.get("/billing/paid-this-month", requirePartner, dashboard.getPaidThisMonth);

// ── Bandwidth requests ──────────────────────────────────────
router.get("/requests", requirePartner, requests.listRequests);
router.post("/requests", requirePartner, requests.createRequest);
router.put("/requests/:id", requirePartner, requests.updateRequest);

// ── Payments & invoices ─────────────────────────────────────
router.get("/payments", requirePartner, invoice.listPayments);
router.get("/invoice/:billId", requirePartner, invoice.getInvoice);

// ── Settings ────────────────────────────────────────────────
router.post("/settings/password", requirePartner, settings.changePassword);
router.post(
  "/settings/profile-image",
  requirePartner,
  upload.single("profile_image"),
  settings.uploadProfileImage,
);

module.exports = router;
