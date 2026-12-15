const express = require("express");
const authMiddleware = require("../middleware/auth");
const controller = require("../controllers/channelPartnerController");
const productController = require("../controllers/channelProductController");
const advancesController = require("../controllers/channelPartner/advances");
const legacyReconController = require("../controllers/channelPartner/legacyReconciliation");
const maximSync = require("../controllers/maximSyncController");
const {
  requirePermission,
  requireAnyPermission,
} = require("../middleware/checkPermission");
const { upload } = require("../middleware/uploadMiddleware");
const {
  checkReconciliationLock,
  checkCommissionMonthLock,
  checkCurrentMonthLock,
  checkAdvanceOwnershipAndLock,
  checkOldReconScope,
  checkReconciliationModifiable,
} = require("../middleware/reconciliationLock");
const { maximSyncLimiter, reconHeavyLimiter } = require("../middleware/heavyLimiter");

const router = express.Router();
router.use(authMiddleware);

const canView = requireAnyPermission([
  "reseller.profile",
  "reseller.list",
  "reseller.tasks.manage",
]);
const canManage = requireAnyPermission(["reseller.profile", "billing.generate_bill"]);
const canReadFinancials = requireAnyPermission([
  "billing.logs.view",
  "billing.monthly_summary.view",
  "billing.generate_bill",
]);
const canWriteFinancials = requirePermission("billing.generate_bill");

// Product catalog (global)
router.get("/products", canView, productController.listProducts);
router.post("/products", canWriteFinancials, productController.createProduct);
router.put("/products/:productId", canWriteFinancials, productController.updateProduct);
router.post(
  "/products/import",
  canWriteFinancials,
  upload.single("file"),
  productController.importProducts,
);

// User management
router.get("/:resellerId/users", canView, controller.listUsers);
router.post("/:resellerId/users", canManage, controller.addUser);
router.put("/:resellerId/users/:userId", canManage, controller.updateUser);
router.delete("/:resellerId/users/:userId", canManage, controller.deleteUser);

// Product usage & manual override
router.get("/:resellerId/product-summary", canReadFinancials, productController.getProductSummary);
router.get("/:resellerId/product-usage", canReadFinancials, productController.getPartnerProductUsage);
router.get("/:resellerId/manual-product-charge", canReadFinancials, controller.getManualProductCharge);
router.post("/:resellerId/manual-product-charge", canWriteFinancials, controller.saveManualProductCharge);
router.get("/:resellerId/users/:userId/products", canView, productController.getUserProducts);
router.put(
  "/:resellerId/users/:userId/products",
  checkReconciliationLock,
  canWriteFinancials,
  productController.saveUserProducts,
);
router.post(
  "/:resellerId/products/import-usage",
  canWriteFinancials,
  upload.single("file"),
  productController.importUserProductUsage,
);

// Excel imports
router.post(
  "/:resellerId/import-user-list",
  canWriteFinancials,
  upload.single("file"),
  checkReconciliationLock,
  controller.importChannelData,
);
router.post(
  "/:resellerId/import-partner-advances",
  canWriteFinancials,
  upload.single("file"),
  checkReconciliationLock,
  controller.importPartnerAdvances,
);

// Maxim billing sync (no Maestro API — AJAX/form scraping worker)
router.post("/:resellerId/maxim-sync", maximSyncLimiter, canWriteFinancials, maximSync.syncNow);
router.get("/:resellerId/maxim-sync/status", canReadFinancials, maximSync.syncStatus);
router.get("/:resellerId/maxim-prefill", reconHeavyLimiter, canReadFinancials, maximSync.prefill);
router.get("/:resellerId/maxim-health", reconHeavyLimiter, canReadFinancials, maximSync.health);
router.put("/:resellerId/maxim-suffix", reconHeavyLimiter, canWriteFinancials, maximSync.setSuffix);

// User payment collection tracking
router.get("/:resellerId/user-payments", canReadFinancials, controller.getUserPayments);
router.post(
  "/:resellerId/user-payments/init",
  checkReconciliationLock,
  canWriteFinancials,
  controller.initMonthlyPayments,
);
router.post(
  "/:resellerId/user-payments/record",
  checkReconciliationLock,
  canWriteFinancials,
  controller.recordUserPayment,
);
router.post(
  "/:resellerId/user-payments/bulk",
  checkReconciliationLock,
  canWriteFinancials,
  controller.bulkRecordPayments,
);

// Commission & unified settlement workflow
router.get(
  "/:resellerId/commission-summary",
  reconHeavyLimiter,
  canReadFinancials,
  controller.getCommissionSummary,
);
router.post(
  "/:resellerId/commission-generate",
  checkCommissionMonthLock,
  canWriteFinancials,
  controller.generateCommission,
);
router.post(
  "/:resellerId/commission/finalize-month",
  checkCommissionMonthLock,
  canWriteFinancials,
  controller.finalizeMonth,
);
router.patch(
  "/:resellerId/commission/:logId/adjust",
  checkCommissionMonthLock,
  canWriteFinancials,
  controller.adjustCommission,
);
router.patch(
  "/:resellerId/commission/:logId/finalize",
  checkCommissionMonthLock,
  canWriteFinancials,
  controller.finalizeCommission,
);
router.patch(
  "/:resellerId/commission/:logId/unfinalize",
  checkCommissionMonthLock,
  canWriteFinancials,
  controller.unfinalizeCommission,
);
router.get(
  "/:resellerId/commission/:logId/report",
  reconHeavyLimiter,
  canReadFinancials,
  controller.downloadCommissionReport,
);
router.get("/:resellerId/commission-history", canReadFinancials, controller.getCommissionHistory);

// Commission payments (to partner)
router.post(
  "/:resellerId/commission-payments",
  checkCommissionMonthLock,
  canWriteFinancials,
  controller.recordCommissionPayment,
);
router.get("/:resellerId/commission-payments", canReadFinancials, controller.getCommissionPayments);

// Statement
router.get("/:resellerId/statement", reconHeavyLimiter, canReadFinancials, controller.getStatement);

// Partner Advances
router.post("/:resellerId/advances", checkCurrentMonthLock, canWriteFinancials, advancesController.recordAdvance);
router.post("/:resellerId/advances/bulk", checkCurrentMonthLock, canWriteFinancials, advancesController.recordBulkAdvances);
router.get("/:resellerId/advances/pending", canReadFinancials, advancesController.getPendingAdvances);
router.patch("/:resellerId/advances/:advanceId/apply", checkAdvanceOwnershipAndLock, canWriteFinancials, advancesController.applyAdvance);
router.patch("/:resellerId/advances/:advanceId/dispute", checkAdvanceOwnershipAndLock, canWriteFinancials, advancesController.disputeAdvance);
router.patch("/:resellerId/advances/:advanceId/reverse", checkAdvanceOwnershipAndLock, canWriteFinancials, advancesController.reverseAdvance);
router.get("/:resellerId/advances/history", canReadFinancials, advancesController.getAdvanceHistory);

// Legacy Reconciliation endpoints (backward compatibility)
router.post("/:resellerId/reconciliation-old/initiate", canWriteFinancials, legacyReconController.initiateLegacyReconciliation);
router.get("/:resellerId/reconciliation-old/:reconciliationLogId", checkOldReconScope, canReadFinancials, legacyReconController.getLegacyReconciliationStatus);
router.patch("/:resellerId/reconciliation-old/:reconciliationLogId/approve", checkOldReconScope, canWriteFinancials, legacyReconController.approveLegacyReconciliation);
router.get("/:resellerId/reconciliation-old/report/:period", canReadFinancials, legacyReconController.getLegacyReconciliationReport);
router.get("/:resellerId/settlement/statement/:period", canReadFinancials, legacyReconController.getLegacySettlementStatement);

// Reconciliation workflow endpoints
router.post("/:resellerId/reconciliation/initiate", reconHeavyLimiter, canWriteFinancials, controller.initiateReconciliation);
router.get("/:resellerId/reconciliation/list", canReadFinancials, controller.getReconciliations);
router.get("/:resellerId/reconciliation/:reconciliationId", canReadFinancials, controller.getReconciliationDetails);
router.post("/:resellerId/reconciliation/:reconciliationId/approve", checkReconciliationModifiable, canWriteFinancials, controller.approveReconciliation);
router.post("/:resellerId/reconciliation/:reconciliationId/reject", checkReconciliationModifiable, canWriteFinancials, controller.rejectReconciliation);
router.get("/:resellerId/reconciliation/:reconciliationId/report", reconHeavyLimiter, canReadFinancials, controller.downloadReconciliationReport);

module.exports = router;
