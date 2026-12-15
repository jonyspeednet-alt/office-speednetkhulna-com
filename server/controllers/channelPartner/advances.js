const pool = require("../../utilities/db");
const { currentFinancialMonth } = require("../../utilities/channelFinancialLock");
const PartnerAdvanceManager = require("../../utilities/partnerAdvanceManager");

const recordAdvance = async (req, res) => {
  try {
    const { resellerId } = req.params;
    const { user_id, advance_amount, advance_type, notes } = req.body;

    if (!user_id || !advance_amount || !advance_type) {
      return res.status(400).json({
        error: "Missing required fields: user_id, advance_amount, advance_type",
      });
    }

    const advanceMonth = `${currentFinancialMonth()}-01`;
    const advance = await PartnerAdvanceManager.recordAdvance(
      parseInt(resellerId, 10),
      parseInt(user_id, 10),
      advanceMonth,
      Number(advance_amount),
      advance_type,
      req.user.id,
      notes || null,
    );

    res.status(201).json({
      success: true,
      data: advance,
      message: "Partner advance recorded successfully",
    });
  } catch (error) {
    console.error("[PartnerAdvances] Error:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

const recordBulkAdvances = async (req, res) => {
  try {
    const { resellerId } = req.params;
    const { advances } = req.body;

    if (!Array.isArray(advances) || advances.length === 0) {
      return res.status(400).json({
        error: "advances must be a non-empty array",
      });
    }
    // Bulk cap: one request = one bounded transaction (mirrors payments)
    if (advances.length > 200) {
      return res.status(400).json({
        error: "advances must have at most 200 items",
      });
    }

    const createdAdvances = await PartnerAdvanceManager.recordBulkAdvances(
      parseInt(resellerId, 10),
      advances,
      req.user.id,
    );

    res.status(201).json({
      success: true,
      data: createdAdvances,
      count: createdAdvances.length,
      message: `${createdAdvances.length} partner advances recorded`,
    });
  } catch (error) {
    console.error("[PartnerAdvances] Bulk error:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

const getPendingAdvances = async (req, res) => {
  try {
    const { resellerId } = req.params;
    const advances = await PartnerAdvanceManager.getPendingAdvances(
      parseInt(resellerId, 10),
      "pending_adjustment",
    );

    res.status(200).json({
      success: true,
      data: advances,
      count: advances.length,
    });
  } catch (error) {
    console.error("[PartnerAdvances] Error getting pending:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

const applyAdvance = async (req, res) => {
  try {
    const { advanceId } = req.params;
    const updated = await PartnerAdvanceManager.applyAdvanceAdjustment(
      parseInt(advanceId, 10),
      req.user.id,
      Number(req.params.resellerId),
    );

    res.status(200).json({
      success: true,
      data: updated,
      message: "Partner advance applied to settlement",
    });
  } catch (error) {
    console.error("[PartnerAdvances] Error applying:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

const disputeAdvance = async (req, res) => {
  try {
    const { advanceId } = req.params;
    const { reason } = req.body;

    if (!reason) {
      return res.status(400).json({ error: "reason is required" });
    }

    const updated = await PartnerAdvanceManager.disputeAdvance(
      parseInt(advanceId, 10),
      req.user.id,
      reason,
      Number(req.params.resellerId),
    );

    res.status(200).json({
      success: true,
      data: updated,
      message: "Partner advance marked as disputed",
    });
  } catch (error) {
    console.error("[PartnerAdvances] Error disputing:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

const reverseAdvance = async (req, res) => {
  try {
    const { advanceId } = req.params;
    const { reason } = req.body;

    if (!reason) {
      return res.status(400).json({ error: "reason is required" });
    }

    const updated = await PartnerAdvanceManager.reverseAdvance(
      parseInt(advanceId, 10),
      req.user.id,
      reason,
      Number(req.params.resellerId),
    );

    res.status(200).json({
      success: true,
      data: updated,
      message: "Partner advance reversed",
    });
  } catch (error) {
    console.error("[PartnerAdvances] Error reversing:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

const getAdvanceHistory = async (req, res) => {
  try {
    const { resellerId } = req.params;
    const { month, status } = req.query;

    let query = `
      SELECT
        cpa.id,
        cpa.user_id,
        cpu.user_name,
        cpa.advance_month,
        cpa.advance_amount,
        cpa.advance_type,
        cpa.settlement_status,
        cpa.notes,
        cpa.created_by,
        cpa.created_at,
        cpa.resolved_by,
        cpa.resolved_at
      FROM channel_partner_advances cpa
      LEFT JOIN channel_partner_users cpu ON cpu.id = cpa.user_id
      WHERE cpa.reseller_id = $1
    `;

    const params = [parseInt(resellerId, 10)];
    let paramIndex = 2;

    if (month) {
      query += ` AND cpa.advance_month = TO_DATE($${paramIndex}::text || '-01', 'YYYY-MM-DD')`;
      params.push(month);
      paramIndex++;
    }

    if (status) {
      query += ` AND cpa.settlement_status = $${paramIndex}`;
      params.push(status);
      paramIndex++;
    }

    query += ` ORDER BY cpa.created_at DESC LIMIT 100`;

    const result = await pool.query(query, params);

    const totalResult = await pool.query(
      `SELECT COALESCE(SUM(advance_amount), 0) AS total
       FROM channel_partner_advances
       WHERE reseller_id = $1 ${month ? `AND advance_month = TO_DATE($2::text || '-01', 'YYYY-MM-DD')` : ""}
       ${status ? `AND settlement_status = $${month ? 3 : 2}` : ""}`,
      month && status
        ? [parseInt(resellerId, 10), month, status]
        : month
          ? [parseInt(resellerId, 10), month]
          : status
            ? [parseInt(resellerId, 10), status]
            : [parseInt(resellerId, 10)],
    );

    res.status(200).json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total_amount: Number(totalResult.rows[0].total),
    });
  } catch (error) {
    console.error("[PartnerAdvances] Error getting history:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "Server Error. Please try again later.",
      });
  }
};

module.exports = {
  recordAdvance,
  recordBulkAdvances,
  getPendingAdvances,
  applyAdvance,
  disputeAdvance,
  reverseAdvance,
  getAdvanceHistory,
};
