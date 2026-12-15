const BillingReconciliation = require("../../utilities/billingReconciliation");

const initiateLegacyReconciliation = async (req, res) => {
  try {
    const { resellerId } = req.params;
    const { reconciliation_period } = req.body;

    if (!reconciliation_period) {
      return res.status(400).json({
        error: "reconciliation_period is required (YYYY-MM-01 format)",
      });
    }

    const period = new Date(reconciliation_period);
    const reconciliation = await BillingReconciliation.initiateReconciliation(
      parseInt(resellerId, 10),
      period,
      req.user.id,
    );

    res.status(201).json({
      success: true,
      data: reconciliation,
      message: "Reconciliation initiated",
    });
  } catch (error) {
    console.error("[Reconciliation] Error initiating:", error.message);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Server Error. Please try again later.",
    });
  }
};

const getLegacyReconciliationStatus = async (req, res) => {
  try {
    const { reconciliationLogId } = req.params;
    const status = await BillingReconciliation.getReconciliationStatus(
      parseInt(reconciliationLogId, 10),
    );

    res.status(200).json({
      success: true,
      data: status,
    });
  } catch (error) {
    console.error("[Reconciliation] Error getting status:", error.message);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Server Error. Please try again later.",
    });
  }
};

const approveLegacyReconciliation = async (req, res) => {
  try {
    const { reconciliationLogId } = req.params;
    const reconciliation = await BillingReconciliation.approveReconciliation(
      parseInt(reconciliationLogId, 10),
      req.user.id,
    );

    res.status(200).json({
      success: true,
      data: reconciliation,
      message: "Reconciliation approved and finalized",
    });
  } catch (error) {
    console.error("[Reconciliation] Error approving:", error.message);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Server Error. Please try again later.",
    });
  }
};

const getLegacyReconciliationReport = async (req, res) => {
  try {
    const { resellerId, period } = req.params;
    const periodDate = new Date(`${period}-01`);

    const report = await BillingReconciliation.getReconciliationReport(
      parseInt(resellerId, 10),
      periodDate,
    );

    res.status(200).json({
      success: true,
      data: report,
    });
  } catch (error) {
    console.error("[Reconciliation] Error getting report:", error.message);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Server Error. Please try again later.",
    });
  }
};

const getLegacySettlementStatement = async (req, res) => {
  try {
    const { resellerId, period } = req.params;
    const periodDate = new Date(`${period}-01`);

    const statement = await BillingReconciliation.getReconciliationReport(
      parseInt(resellerId, 10),
      periodDate,
    );

    const format = req.query.format || "json";

    if (format === "json") {
      res.status(200).json({
        success: true,
        data: statement,
        format: "json",
      });
    } else if (format === "pdf") {
      res.status(501).json({
        error: "PDF export not yet implemented",
      });
    } else {
      res.status(400).json({
        error: "format must be json or pdf",
      });
    }
  } catch (error) {
    console.error("[Settlement] Error getting statement:", error.message);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Server Error. Please try again later.",
    });
  }
};

module.exports = {
  initiateLegacyReconciliation,
  getLegacyReconciliationStatus,
  approveLegacyReconciliation,
  getLegacyReconciliationReport,
  getLegacySettlementStatement,
};
