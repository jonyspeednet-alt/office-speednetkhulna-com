const { currentFinancialMonth } = require('../utilities/channelFinancialLock');
/**
 * Channel Partner Billing Routes (Phase 1 Extensions)
 * Reconciliation, Partner Advances, and Settlement statements
 */

const express = require('express');
const router = express.Router();
const BillingReconciliation = require('../utilities/billingReconciliation');
const PartnerAdvanceManager = require('../utilities/partnerAdvanceManager');
const { logFinancialTransaction } = require('../utilities/auditLogger');

const authMiddleware = require('../middleware/auth');
const { requireAnyPermission } = require('../middleware/checkPermission');

const parsePositiveInt = (raw) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// Fail-closed auth for all routes if this file is ever mounted in routes/index.js
router.use(authMiddleware);

const requireReadAccess = requireAnyPermission([
  'billing.logs.view',
  'billing.monthly_summary.view',
  'billing.generate_bill',
]);
const requireAdvanceRecord = requireAnyPermission([
  'billing.advance.record',
  'billing.generate_bill',
]);
const requireAdvanceAdjust = requireAnyPermission([
  'billing.advance.adjust',
  'billing.generate_bill',
]);
const requireReconInitiate = requireAnyPermission([
  'billing.reconciliation.initiate',
  'billing.generate_bill',
]);
const requireReconApprove = requireAnyPermission([
  'billing.reconciliation.approve',
  'billing.generate_bill',
]);
const requireReconReport = requireAnyPermission([
  'billing.reconciliation.report',
  'billing.monthly_summary.view',
  'billing.generate_bill',
]);
const requireSettlementStatement = requireAnyPermission([
  'billing.settlement.statement',
  'billing.monthly_summary.view',
  'billing.generate_bill',
]);

router.param('resellerId', (req, res, next, value) => {
  const id = parsePositiveInt(value);
  if (!id) return res.status(400).json({ error: 'Invalid resellerId' });
  req.params.resellerId = id;
  next();
});
router.param('advanceId', (req, res, next, value) => {
  const id = parsePositiveInt(value);
  if (!id) return res.status(400).json({ error: 'Invalid advanceId' });
  req.params.advanceId = id;
  next();
});
router.param('reconciliationLogId', (req, res, next, value) => {
  const id = parsePositiveInt(value);
  if (!id) return res.status(400).json({ error: 'Invalid reconciliationLogId' });
  req.params.reconciliationLogId = id;
  next();
});

// ============================================================================
// PARTNER ADVANCES
// ============================================================================

/**
 * POST /reseller/:resellerId/advances
 * Record a single partner advance
 */
router.post(
  '/:resellerId/advances',
  requireAdvanceRecord,
  async (req, res) => {
    try {
      const { resellerId } = req.params;
      const { user_id, advance_amount, advance_type, notes } = req.body;
      const userId = parsePositiveInt(user_id);
      const amount = Number(advance_amount);

      // Validate required fields
      if (!userId || !Number.isFinite(amount) || amount <= 0 || !advance_type) {
        return res.status(400).json({
          error: 'Missing or invalid fields: user_id, advance_amount, advance_type'
        });
      }

      const advanceMonth = `${currentFinancialMonth()}-01`;

      const advance = await PartnerAdvanceManager.recordAdvance(
        resellerId,
        userId,
        advanceMonth,
        amount,
        advance_type,
        req.user.id,
        notes || null
      );

      res.status(201).json({
        success: true,
        data: advance,
        message: 'Partner advance recorded successfully'
      });
    } catch (error) {
      console.error('[PartnerAdvances] Error:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * POST /reseller/:resellerId/advances/bulk
 * Record multiple partner advances in bulk
 */
router.post(
  '/:resellerId/advances/bulk',
  requireAdvanceRecord,
  async (req, res) => {
    try {
      const { resellerId } = req.params;
      const { advances } = req.body;

      if (!Array.isArray(advances) || advances.length === 0) {
        return res.status(400).json({
          error: 'advances must be a non-empty array'
        });
      }

      const createdAdvances = await PartnerAdvanceManager.recordBulkAdvances(
        resellerId,
        advances,
        req.user.id
      );

      res.status(201).json({
        success: true,
        data: createdAdvances,
        count: createdAdvances.length,
        message: `${createdAdvances.length} partner advances recorded`
      });
    } catch (error) {
      console.error('[PartnerAdvances] Bulk error:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * GET /reseller/:resellerId/advances/pending
 * Get pending partner advances
 */
router.get(
  '/:resellerId/advances/pending',
  requireReadAccess,
  async (req, res) => {
    try {
      const { resellerId } = req.params;
      const advances = await PartnerAdvanceManager.getPendingAdvances(
        resellerId,
        'pending_adjustment'
      );

      res.status(200).json({
        success: true,
        data: advances,
        count: advances.length
      });
    } catch (error) {
      console.error('[PartnerAdvances] Error getting pending:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * PATCH /reseller/:resellerId/advances/:advanceId/apply
 * Apply partner advance to settlement
 */
router.patch(
  '/:resellerId/advances/:advanceId/apply',
  requireAdvanceAdjust,
  async (req, res) => {
    try {
      const { advanceId, resellerId } = req.params;
      const updated = await PartnerAdvanceManager.applyAdvanceAdjustment(
        advanceId,
        req.user.id,
        resellerId,
      );

      res.status(200).json({
        success: true,
        data: updated,
        message: 'Partner advance applied to settlement'
      });
    } catch (error) {
      console.error('[PartnerAdvances] Error applying:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * PATCH /reseller/:resellerId/advances/:advanceId/dispute
 * Dispute a partner advance
 */
router.patch(
  '/:resellerId/advances/:advanceId/dispute',
  requireAdvanceAdjust,
  async (req, res) => {
    try {
      const { advanceId, resellerId } = req.params;
      const { reason } = req.body;

      if (!reason) {
        return res.status(400).json({ error: 'reason is required' });
      }

      const updated = await PartnerAdvanceManager.disputeAdvance(
        advanceId,
        req.user.id,
        reason,
        resellerId,
      );

      res.status(200).json({
        success: true,
        data: updated,
        message: 'Partner advance marked as disputed'
      });
    } catch (error) {
      console.error('[PartnerAdvances] Error disputing:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * PATCH /reseller/:resellerId/advances/:advanceId/reverse
 * Reverse a partner advance
 */
router.patch(
  '/:resellerId/advances/:advanceId/reverse',
  requireAdvanceAdjust,
  async (req, res) => {
    try {
      const { advanceId, resellerId } = req.params;
      const { reason } = req.body;

      if (!reason) {
        return res.status(400).json({ error: 'reason is required' });
      }

      const updated = await PartnerAdvanceManager.reverseAdvance(
        advanceId,
        req.user.id,
        reason,
        resellerId,
      );

      res.status(200).json({
        success: true,
        data: updated,
        message: 'Partner advance reversed'
      });
    } catch (error) {
      console.error('[PartnerAdvances] Error reversing:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

// ============================================================================
// RECONCILIATION
// ============================================================================

/**
 * POST /reseller/:resellerId/reconciliation/initiate
 * Initiate month-end reconciliation
 */
router.post(
  '/:resellerId/reconciliation/initiate',
  requireReconInitiate,
  async (req, res) => {
    try {
      const { resellerId } = req.params;
      const { reconciliation_period } = req.body;

      if (!reconciliation_period || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(String(reconciliation_period))) {
        return res.status(400).json({
          error: 'reconciliation_period is required (YYYY-MM-01 format)'
        });
      }

      const period = new Date(reconciliation_period);
      const reconciliation = await BillingReconciliation.initiateReconciliation(
        resellerId,
        period,
        req.user.id
      );

      res.status(201).json({
        success: true,
        data: reconciliation,
        message: 'Reconciliation initiated'
      });
    } catch (error) {
      console.error('[Reconciliation] Error initiating:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * GET /reseller/:resellerId/reconciliation/:reconciliationLogId
 * Get reconciliation status and details
 */
router.get(
  '/:resellerId/reconciliation/:reconciliationLogId',
  requireReadAccess,
  async (req, res) => {
    try {
      const { reconciliationLogId } = req.params;
      const status = await BillingReconciliation.getReconciliationStatus(
        reconciliationLogId
      );

      res.status(200).json({
        success: true,
        data: status
      });
    } catch (error) {
      console.error('[Reconciliation] Error getting status:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * PATCH /reseller/:resellerId/reconciliation/:reconciliationLogId/approve
 * Approve and finalize reconciliation
 */
router.patch(
  '/:resellerId/reconciliation/:reconciliationLogId/approve',
  requireReconApprove,
  async (req, res) => {
    try {
      const { reconciliationLogId } = req.params;
      const reconciliation = await BillingReconciliation.approveReconciliation(
        reconciliationLogId,
        req.user.id
      );

      res.status(200).json({
        success: true,
        data: reconciliation,
        message: 'Reconciliation approved and finalized'
      });
    } catch (error) {
      console.error('[Reconciliation] Error approving:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * GET /reseller/:resellerId/reconciliation/report/:period
 * Get detailed reconciliation report
 */
router.get(
  '/:resellerId/reconciliation/report/:period',
  requireReconReport,
  async (req, res) => {
    try {
      const { resellerId, period } = req.params;
      if (!YM_RE.test(String(period))) {
        return res.status(400).json({ error: 'period must be in YYYY-MM format' });
      }
      const periodDate = new Date(period + '-01');

      const report = await BillingReconciliation.getReconciliationReport(
        resellerId,
        periodDate
      );

      res.status(200).json({
        success: true,
        data: report
      });
    } catch (error) {
      console.error('[Reconciliation] Error getting report:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

/**
 * GET /reseller/:resellerId/settlement/statement/:period
 * Get settlement statement (JSON or PDF)
 */
router.get(
  '/:resellerId/settlement/statement/:period',
  requireSettlementStatement,
  async (req, res) => {
    try {
      const { resellerId, period } = req.params;
      if (!YM_RE.test(String(period))) {
        return res.status(400).json({ error: 'period must be in YYYY-MM format' });
      }
      const periodDate = new Date(period + '-01');

      // For now, return reconciliation report as settlement statement
      const statement = await BillingReconciliation.getReconciliationReport(
        resellerId,
        periodDate
      );

      // TODO: Generate PDF if format=pdf query param is set
      const format = req.query.format || 'json';

      if (format === 'json') {
        res.status(200).json({
          success: true,
          data: statement,
          format: 'json'
        });
      } else if (format === 'pdf') {
        res.status(501).json({
          error: 'PDF export not yet implemented'
        });
      } else {
        res.status(400).json({
          error: 'format must be json or pdf'
        });
      }
    } catch (error) {
      console.error('[Settlement] Error getting statement:', error.message);
      res.status(500).json({ error: 'Server Error. Please try again later.' });
    }
  }
);

module.exports = router;
