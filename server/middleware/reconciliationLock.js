const db = require('../utilities/db');

/**
 * Middleware to check if a month is locked due to approved reconciliation
 * Prevents modifications to data after reconciliation is approved
 */
async function checkReconciliationLock(req, res, next) {
    try {
        const { resellerId } = req.params;
        const { month } = req.body || req.query;

        // If no month specified, skip check
        if (!month) {
            return next();
        }

        // B2: normalize 'YYYY-MM' → first-of-month DATE (reconciliation_month
        // is a DATE column; passing 'YYYY-MM' through would throw/mismatch).
        const raw = String(month).trim().slice(0, 10);
        const monthDate = /^\d{4}-\d{2}$/.test(raw) ? `${raw}-01` : raw;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(monthDate) || Number.isNaN(Date.parse(monthDate))) {
            return res.status(400).json({
                success: false,
                error: 'Invalid month',
                message: 'Month must be YYYY-MM or YYYY-MM-DD.',
            });
        }

        // Check if month is locked (has approved reconciliation)
        const result = await db.query(`
      SELECT id, reconciliation_status, approved_at
      FROM billing_reconciliation_logs
      WHERE reseller_id = $1
        AND reconciliation_month = $2::date
        AND reconciliation_status = 'approved'
    `, [resellerId, monthDate]);

        if (result.rows.length > 0) {
            const reconciliation = result.rows[0];
            return res.status(403).json({
                success: false,
                error: 'Month is locked',
                message: 'Cannot modify data for approved reconciliation. This month has been finalized.',
                message_bn: 'অনুমোদিত নিষ্পত্তির জন্য ডেটা পরিবর্তন করা যাবে না। এই মাসটি চূড়ান্ত করা হয়েছে।',
                reconciliation_id: reconciliation.id,
                approved_at: reconciliation.approved_at
            });
        }

        // Month is not locked, proceed
        next();

    } catch (error) {
        console.error('Error checking reconciliation lock:', error);
        // B2: fail CLOSED — a lock check that errors must not silently allow
        // writes into a possibly-approved month.
        return res.status(500).json({
            success: false,
            error: 'Lock check failed',
            message: 'Could not verify reconciliation lock. Please retry.',
        });
    }
}

/**
 * Check if a specific reconciliation can be modified
 * Used for approval/rejection operations
 */
async function checkReconciliationModifiable(req, res, next) {
    try {
        const { reconciliationId } = req.params;

        const result = await db.query(`
      SELECT id, reconciliation_status, approved_at
      FROM billing_reconciliation_logs
      WHERE id = $1
    `, [reconciliationId]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                error: 'Reconciliation not found'
            });
        }

        const reconciliation = result.rows[0];

        // Only pending (or legacy draft — see B1) reconciliations can be modified
        if (!['pending', 'draft'].includes(reconciliation.reconciliation_status)) {
            return res.status(403).json({
                success: false,
                error: 'Reconciliation cannot be modified',
                message: `Reconciliation is already ${reconciliation.reconciliation_status}`,
                current_status: reconciliation.reconciliation_status
            });
        }

        // Reconciliation is modifiable, proceed
        next();

    } catch (error) {
        console.error('Error checking reconciliation modifiable:', error);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
            message: error.message
        });
    }
}

module.exports = {
    checkReconciliationLock,
    checkReconciliationModifiable
};
