const pool = require("../../utilities/db");
const {
  getActor,
  getReqMeta,
  logResellerFinancialChange,
} = require("../../utilities/resellerFinancialAudit");
const {
  normalizeChangeType,
  normalizePartnerType,
  normalizedPartnerTypeSql,
  normalizeBwType,
  normalizeBillBwType,
  parseAmount,
  getDhakaMonthYm,
  getDhakaDate,
  toDateOnlyString,
  hasAnyPermission,
  isAdminRole,
} = require("./utils");
const { initialize } = require("./dbSetup");
const { refreshProjectedBillForCurrentMonth, calculateResellerMonthProjectedTotal } = require("./service");

const BW_TYPE_SQL_VARIANTS = {
  iig: ["iig", "iig_bw"],
  bdix: ["bdix", "bdix_bw"],
  ggc: ["ggc", "ggc_bw"],
  fna: ["fna", "fna_bw"],
  cdn: ["cdn", "cdn_bw"],
  bcdn: ["bcdn", "bcdn_bw", "other"],
  ncdn: ["ncdn", "ncdn_bw"],
  pni: ["pni", "pni_bw"],
  nttn: ["nttn", "nttn_capacity"],
};

const isValidEffectiveDate = (effectiveDate) => {
  if (!effectiveDate) return true;
  const eff = new Date(effectiveDate);
  return !isNaN(eff.getTime()) && eff >= new Date("2000-01-01") && eff <= new Date(Date.now() + 366 * 24 * 60 * 60 * 1000);
};

const createBandwidthRequest = async (req, res) => {
  const useClient = typeof pool.connect === "function";
  const client = useClient ? await pool.connect() : null;
  const execQuery = (sql, params) => (client ? client.query(sql, params) : pool.query(sql, params));

  try {
    await initialize();

    const resellerId = Number(req.body?.reseller_id || 0);
    if (!Number.isInteger(resellerId) || resellerId <= 0) {
      return res.status(400).json({ message: "reseller_id is required" });
    }

    const effectiveDate = req.body?.effective_date || null;
    if (!isValidEffectiveDate(effectiveDate)) {
      return res.status(400).json({ message: "Invalid effective_date" });
    }

    const adminNote =
      String(req.body?.admin_note || req.body?.reason || "").trim() || null;
    const requestedBy = req.user?.id || null;

    const rawBwData = req.body?.bw_data;
    const requests = [];
    // Bulk cap: each object key becomes one INSERT (write amplification)
    const MAX_BW_KEYS = 20;

    if (rawBwData && typeof rawBwData === "object") {
      const keys = Object.keys(rawBwData).slice(0, MAX_BW_KEYS);
      for (const bwType of keys) {
        const canonType = normalizeBillBwType(bwType);
        if (!canonType) continue;
        const data = rawBwData[bwType];
        const row = data && typeof data === "object" ? data : {};
        const action = normalizeChangeType(
          row.action || row.change_type || row.type || row.mode,
        );
        const amountRaw =
          row.amount ??
          row.requested_bw_mbps ??
          row.requested_bw ??
          row.qty ??
          row.value;
        const amount = Math.min(100000, Math.max(0, Math.round(parseAmount(amountRaw, 0))));
        if ((action === "increase" || action === "decrease") && amount > 0) {
          requests.push({ bw_type: canonType, change_type: action, amount });
        }
      }
    }

    if (!requests.length) {
      const singleAmount = Math.min(
        100000,
        Math.max(
          0,
          Math.round(parseAmount(req.body?.requested_bw_mbps ?? req.body?.amount, 0)),
        ),
      );
      const singleAction = normalizeChangeType(
        req.body?.change_type || req.body?.action || "increase",
      );
      const singleType = normalizeBillBwType(String(req.body?.bw_type || "IIG").trim()) || "IIG";
      if (
        singleAmount > 0 &&
        (singleAction === "increase" || singleAction === "decrease")
      ) {
        requests.push({
          bw_type: singleType,
          change_type: singleAction,
          amount: singleAmount,
        });
      }
    }

    if (!requests.length) {
      return res.status(400).json({ message: "No valid request found" });
    }

    if (client) await execQuery("BEGIN");

    const resellerCheck = await execQuery(
      `SELECT id, COALESCE(reseller_name, company_name) AS name,
              COALESCE(iig_bw,0)::numeric AS iig_bw,
              COALESCE(bdix_bw,0)::numeric AS bdix_bw,
              COALESCE(ggc_bw,0)::numeric AS ggc_bw,
              COALESCE(fna_bw,0)::numeric AS fna_bw,
              COALESCE(cdn_bw,0)::numeric AS cdn_bw,
              COALESCE(bcdn_bw,0)::numeric AS bcdn_bw,
              COALESCE(ncdn_bw,0)::numeric AS ncdn_bw,
              COALESCE(pni_bw,0)::numeric AS pni_bw,
              COALESCE(nttn_capacity,0)::numeric AS nttn_capacity
       FROM resellers WHERE id = $1`,
      [resellerId],
    );

    if (!resellerCheck.rows.length) {
      if (client) await execQuery("ROLLBACK");
      return res.status(404).json({ message: "Partner not found" });
    }

    const partner = resellerCheck.rows[0];
    for (const reqRow of requests) {
      if (reqRow.change_type === "decrease") {
        const col = normalizeBwType(reqRow.bw_type);
        const currentVal = parseAmount(partner[col], 0);
        if (reqRow.amount > currentVal) {
          if (client) await execQuery("ROLLBACK");
          return res.status(400).json({
            message: `Decrease amount for ${reqRow.bw_type} (${reqRow.amount} Mbps) exceeds current capacity (${currentVal} Mbps).`,
          });
        }
      }
    }

    const inserted = [];
    const todayDhaka = toDateOnlyString(getDhakaDate());
    const insEffectiveDate = effectiveDate || todayDhaka;
    for (const reqRow of requests) {
      const result = await execQuery(
        `INSERT INTO bandwidth_requests (
          reseller_id, bw_type, change_type, amount, requested_effective_date, requested_by, reseller_note,
          admin_note, admin_status, engineer_status, created_at
        ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,'pending','pending',NOW())
         RETURNING *`,
        [
          resellerId,
          reqRow.bw_type,
          reqRow.change_type,
          reqRow.amount,
          insEffectiveDate,
          requestedBy,
          adminNote,
          adminNote,
        ],
      );
      inserted.push(result.rows[0]);
    }

    if (client) await execQuery("COMMIT");
    if (res.locals) res.locals.auditAction = "BANDWIDTH_REQUEST_CREATED";

    res.status(201).json({
      message: "Requests submitted",
      count: inserted.length,
      requests: inserted,
    });
  } catch (error) {
    if (client) {
      try { await execQuery("ROLLBACK"); } catch (_) {}
    }
    console.error("createBandwidthRequest:", error);
    res.status(500).json({ message: "Failed to submit bandwidth request" });
  } finally {
    if (client) client.release();
  }
};

const listBandwidthRequests = async (req, res) => {
  try {
    await initialize();
    const status = String(req.query.status || "").trim().toLowerCase();
    const engineerStatus = String(req.query.engineer_status || "").trim().toLowerCase();
    const partnerType = normalizePartnerType(req.query.partner_type || "");
    const bwType = String(req.query.bw_type || "").trim().toLowerCase();
    const changeType = String(req.query.change_type || "").trim().toLowerCase();
    const resellerIdParam = Number(req.query.reseller_id || 0);
    const search = String(req.query.search || "").trim();
    const mineOnly = req.query.mine === "1" || req.query.mine === "true";

    const canSeeAll =
      !req.user ||
      isAdminRole(req.user) ||
      hasAnyPermission(req.user, ["reseller.requests.review", "reseller.tasks.manage"]);

    const params = [];
    const conditions = [];

    if ((!canSeeAll || mineOnly) && req.user?.id) {
      params.push(String(req.user.id));
      conditions.push(`br.requested_by::text = $${params.length}`);
    }

    if (status === "pending") {
      conditions.push("COALESCE(br.admin_status,'pending') = 'pending'");
    } else if (status === "approved") {
      conditions.push("COALESCE(br.admin_status,'pending') = 'approved'");
    } else if (status === "rejected") {
      conditions.push("COALESCE(br.admin_status,'pending') = 'rejected'");
    }

    if (engineerStatus === "pending") {
      conditions.push("COALESCE(LOWER(br.engineer_status), 'pending') NOT IN ('implemented', 'approved')");
    } else if (engineerStatus === "implemented") {
      conditions.push("COALESCE(LOWER(br.engineer_status), 'pending') IN ('implemented', 'approved')");
    }

    if (partnerType) {
      params.push(partnerType);
      conditions.push(`${normalizedPartnerTypeSql("COALESCE(r.partner_type, '')")} = $${params.length}`);
    }

    if (BW_TYPE_SQL_VARIANTS[bwType]) {
      params.push(BW_TYPE_SQL_VARIANTS[bwType]);
      conditions.push(`LOWER(COALESCE(br.bw_type, '')) = ANY($${params.length}::text[])`);
    }

    if (changeType === "increase" || changeType === "decrease") {
      params.push(changeType);
      conditions.push(`LOWER(COALESCE(br.change_type, '')) = $${params.length}`);
    }

    if (Number.isInteger(resellerIdParam) && resellerIdParam > 0) {
      params.push(resellerIdParam);
      conditions.push(`br.reseller_id = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(COALESCE(r.reseller_name, '') ILIKE ${p} OR COALESCE(r.company_name, '') ILIKE ${p} OR COALESCE(r.user_id, '') ILIKE ${p} OR COALESCE(r.pop_location, '') ILIKE ${p} OR COALESCE(br.reseller_note, '') ILIKE ${p} OR COALESCE(br.admin_note, '') ILIKE ${p} OR COALESCE(req_u.full_name, '') ILIKE ${p})`,
      );
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const orderSql =
      engineerStatus === "pending"
        ? "ORDER BY COALESCE(br.requested_effective_date, (br.created_at AT TIME ZONE 'Asia/Dhaka')::date) ASC, br.created_at ASC, br.id ASC"
        : engineerStatus === "implemented"
          ? "ORDER BY COALESCE(br.implemented_at, br.implementation_date::timestamptz, br.created_at) DESC, br.id DESC"
          : "ORDER BY br.created_at DESC, br.id DESC";

    const result = await pool.query(
      `SELECT
        br.id,
        br.reseller_id,
        r.user_id AS reseller_code,
        COALESCE(r.reseller_name, r.company_name) AS reseller_name,
        COALESCE(r.company_name, '') AS company_name,
        COALESCE(r.contact_no, '') AS reseller_phone,
        COALESCE(r.pop_location, '') AS pop_location,
        ${normalizedPartnerTypeSql("COALESCE(r.partner_type, '')")} AS partner_type,
        COALESCE(r.iig_bw,0)::numeric AS current_iig_bw,
        COALESCE(r.bdix_bw,0)::numeric AS current_bdix_bw,
        COALESCE(r.ggc_bw,0)::numeric AS current_ggc_bw,
        COALESCE(r.fna_bw,0)::numeric AS current_fna_bw,
        COALESCE(r.cdn_bw,0)::numeric AS current_cdn_bw,
        COALESCE(r.bcdn_bw,0)::numeric AS current_bcdn_bw,
        COALESCE(r.ncdn_bw,0)::numeric AS current_ncdn_bw,
        COALESCE(r.pni_bw,0)::numeric AS current_pni_bw,
        COALESCE(r.nttn_capacity,0)::numeric AS current_nttn_bw,
        COALESCE(r.rate_iig,0)::numeric AS rate_iig,
        COALESCE(r.rate_bdix,0)::numeric AS rate_bdix,
        COALESCE(r.rate_ggc,0)::numeric AS rate_ggc,
        COALESCE(r.rate_fna,0)::numeric AS rate_fna,
        COALESCE(r.rate_cdn,0)::numeric AS rate_cdn,
        COALESCE(r.rate_bcdn,0)::numeric AS rate_bcdn,
        COALESCE(r.rate_ncdn,0)::numeric AS rate_ncdn,
        COALESCE(r.rate_pni,0)::numeric AS rate_pni,
        COALESCE(r.rate_nttn,0)::numeric AS rate_nttn,
        br.bw_type,
        br.change_type,
        br.amount AS requested_bw_mbps,
        br.requested_effective_date,
        NULL::numeric AS requested_rate,
        br.reseller_note AS reason,
        br.admin_note,
        br.tech_note,
        br.requested_by,
        COALESCE(br.engineer_status, br.admin_status, 'pending') AS status,
        br.admin_status,
        br.engineer_status,
        br.created_at,
        br.approved_at,
        br.implemented_at,
        br.implementation_date AS applied_at,
        COALESCE(NULLIF(req_u.full_name, ''), NULLIF(req_u.employee_id, ''), '') AS requested_by_name,
        COALESCE(NULLIF(app_u.full_name, ''), NULLIF(app_u.employee_id, ''), '') AS approved_by_name,
        COALESCE(NULLIF(impl_u.full_name, ''), NULLIF(impl_u.employee_id, ''), '') AS implemented_by_name
       FROM bandwidth_requests br
       JOIN resellers r ON r.id = br.reseller_id
       LEFT JOIN users req_u ON req_u.id::text = br.requested_by::text
       LEFT JOIN users app_u ON app_u.id::text = br.approved_by::text
       LEFT JOIN users impl_u ON impl_u.id::text = br.implemented_by::text
       ${where}
       ${orderSql}
       LIMIT $${params.length + 1}`,
      [...params, Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 200))],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("listBandwidthRequests:", error);
    res.status(500).json({ message: "Failed to load requests" });
  }
};

const updateBandwidthRequest = async (req, res) => {
  try {
    await initialize();
    const id = Number(req.params.id || 0);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid request id" });
    }

    const existingResult = await pool.query(
      `SELECT br.*, r.iig_bw, r.bdix_bw, r.ggc_bw, r.fna_bw, r.cdn_bw, r.bcdn_bw, r.ncdn_bw, r.pni_bw, r.nttn_capacity
       FROM bandwidth_requests br
       JOIN resellers r ON r.id = br.reseller_id
       WHERE br.id = $1`,
      [id],
    );

    if (!existingResult.rows.length) {
      return res.status(404).json({ message: "Request not found" });
    }

    const existing = existingResult.rows[0];
    const isReviewer = isAdminRole(req.user) || hasAnyPermission(req.user, ["reseller.requests.review"]);
    if (!isReviewer && Number(existing.requested_by) !== Number(req.user?.id)) {
      return res.status(403).json({ message: "You can only edit your own pending requests" });
    }

    if (String(existing.admin_status || "pending").toLowerCase() !== "pending") {
      return res.status(400).json({ message: "Only pending requests can be edited" });
    }

    const nextChangeType = req.body?.change_type !== undefined
      ? normalizeChangeType(req.body.change_type)
      : String(existing.change_type || "increase").toLowerCase();
    if (nextChangeType !== "increase" && nextChangeType !== "decrease") {
      return res.status(400).json({ message: "Invalid change_type" });
    }

    const nextAmount = req.body?.amount !== undefined || req.body?.requested_bw_mbps !== undefined
      ? Math.min(100000, Math.max(0, Math.round(parseAmount(req.body?.amount ?? req.body?.requested_bw_mbps, 0))))
      : Math.round(parseAmount(existing.amount, 0));
    if (nextAmount <= 0) {
      return res.status(400).json({ message: "Amount must be greater than 0 Mbps" });
    }

    if (nextChangeType === "decrease") {
      const bwCol = normalizeBwType(existing.bw_type);
      const currentVal = parseAmount(existing[bwCol], 0);
      if (nextAmount > currentVal) {
        return res.status(400).json({
          message: `Decrease amount (${nextAmount} Mbps) exceeds current ${existing.bw_type} capacity (${currentVal} Mbps).`,
        });
      }
    }

    const nextEffectiveDate = Object.prototype.hasOwnProperty.call(req.body || {}, "effective_date")
      ? (req.body.effective_date || toDateOnlyString(getDhakaDate()))
      : toDateOnlyString(existing.requested_effective_date || getDhakaDate());

    if (!isValidEffectiveDate(nextEffectiveDate)) {
      return res.status(400).json({ message: "Invalid effective_date" });
    }

    const hasNote = Object.prototype.hasOwnProperty.call(req.body || {}, "note") ||
      Object.prototype.hasOwnProperty.call(req.body || {}, "admin_note") ||
      Object.prototype.hasOwnProperty.call(req.body || {}, "reason");
    const nextNote = hasNote
      ? (String(req.body.admin_note ?? req.body.note ?? req.body.reason ?? "").trim() || null)
      : existing.admin_note;

    const updated = await pool.query(
      `UPDATE bandwidth_requests
       SET change_type = $1,
           amount = $2,
           requested_effective_date = $3::date,
           reseller_note = $4,
           admin_note = $4
       WHERE id = $5
       RETURNING *`,
      [nextChangeType, nextAmount, nextEffectiveDate, nextNote, id],
    );

    if (res.locals) res.locals.auditAction = "BANDWIDTH_REQUEST_UPDATED";
    res.json(updated.rows[0]);
  } catch (error) {
    console.error("updateBandwidthRequest:", error);
    res.status(500).json({ message: "Failed to update request" });
  }
};

const cancelBandwidthRequest = async (req, res) => {
  try {
    await initialize();
    const id = Number(req.params.id || 0);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid request id" });
    }

    const existingResult = await pool.query(
      `SELECT id, requested_by, admin_status, engineer_status FROM bandwidth_requests WHERE id = $1`,
      [id],
    );
    if (!existingResult.rows.length) {
      return res.status(404).json({ message: "Request not found" });
    }

    const existing = existingResult.rows[0];
    const isReviewer = isAdminRole(req.user) || hasAnyPermission(req.user, ["reseller.requests.review"]);
    if (!isReviewer && Number(existing.requested_by) !== Number(req.user?.id)) {
      return res.status(403).json({ message: "You can only cancel your own pending requests" });
    }

    if (String(existing.admin_status || "pending").toLowerCase() !== "pending") {
      return res.status(400).json({ message: "Only pending requests can be cancelled" });
    }

    await pool.query(`DELETE FROM bandwidth_requests WHERE id = $1`, [id]);
    if (res.locals) res.locals.auditAction = "BANDWIDTH_REQUEST_CANCELLED";
    res.json({ message: "Request cancelled", id });
  } catch (error) {
    console.error("cancelBandwidthRequest:", error);
    res.status(500).json({ message: "Failed to cancel request" });
  }
};

const reviewBandwidthRequest = async (req, res) => {
  try {
    await initialize();
    const { id } = req.params;
    const status = (req.body.status || "").toLowerCase();
    if (!["approved", "rejected", "pending"].includes(status)) {
      return res
        .status(400)
        .json({ message: "Status must be approved, rejected, or pending" });
    }

    const existingResult = await pool.query(
      `SELECT * FROM bandwidth_requests WHERE id = $1`,
      [id],
    );

    if (!existingResult.rows.length) {
      return res.status(404).json({ message: "Request not found" });
    }

    const existing = existingResult.rows[0];
    const currentAdminStatus = String(
      existing.admin_status || "pending",
    ).toLowerCase();
    const currentEngineerStatus = String(
      existing.engineer_status || "pending",
    ).toLowerCase();

    if (status === "pending") {
      if (currentAdminStatus !== "rejected") {
        return res
          .status(400)
          .json({
            message: "Only rejected requests can be restored to pending",
          });
      }
      if (currentEngineerStatus === "implemented") {
        return res
          .status(400)
          .json({
            message: "Implemented requests cannot be restored to pending",
          });
      }
    }

    const nextEngineerStatus =
      status === "pending" ? "pending" : currentEngineerStatus;
    const nextAdminNote = Object.prototype.hasOwnProperty.call(
      req.body || {},
      "note",
    )
      ? req.body.note || null
      : existing.admin_note;

    const actorId = req.user?.id || null;
    const isApproving = status === "approved";

    const result = await pool.query(
      `UPDATE bandwidth_requests
       SET admin_status = $1,
           engineer_status = $2,
           admin_note = $3,
           approved_by = CASE WHEN $5 THEN $6::integer ELSE NULL END,
           approved_at = CASE WHEN $5 THEN NOW() ELSE NULL END
       WHERE id = $4
       RETURNING *`,
      [status, nextEngineerStatus, nextAdminNote, id, isApproving, actorId],
    );

    if (res.locals) {
      res.locals.auditAction =
        status === "approved"
          ? "BANDWIDTH_REQUEST_APPROVED"
          : status === "rejected"
            ? "BANDWIDTH_REQUEST_REJECTED"
            : "BANDWIDTH_REQUEST_RESTORED";
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error("reviewBandwidthRequest:", error);
    res.status(500).json({ message: "Failed to review request" });
  }
};

const applyApprovedRequest = async (req, res) => {
  const client = await pool.connect();
  try {
    await initialize();
    const { id } = req.params;
    await client.query("BEGIN");

    const reqResult = await client.query(
      "SELECT * FROM bandwidth_requests WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (!reqResult.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Request not found" });
    }

    const bwReq = reqResult.rows[0];
    if ((bwReq.admin_status || "pending") !== "approved") {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({ message: "Only approved request can be applied" });
    }

    if ((bwReq.engineer_status || "pending") === "implemented") {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({ message: "Request has already been implemented" });
    }

    const bwCol = normalizeBwType(bwReq.bw_type);
    const factor =
      String(bwReq.change_type || "").toLowerCase() === "decrease" ? -1 : 1;
    const delta = factor * Math.abs(parseAmount(bwReq.amount, 0));

    // Lock row and capture pre-change state
    const resRow = await client.query(
      `SELECT * FROM resellers WHERE id = $1 FOR UPDATE`,
      [bwReq.reseller_id],
    );
    const resellerData = resRow.rows[0];
    const curYm = getDhakaMonthYm();
    const dueBeforeQ = await client.query(
      `SELECT fn_reseller_previous_due($1, $2::date) AS due_before`,
      [bwReq.reseller_id, `${curYm}-01`],
    );
    const dueBefore = parseAmount(dueBeforeQ.rows[0]?.due_before, 0);
    const projectedBefore = calculateResellerMonthProjectedTotal(resellerData || {}, curYm);

    const updateSql = `UPDATE resellers SET ${bwCol} = GREATEST(0, COALESCE(${bwCol},0) + $1), last_activity_date = NOW() WHERE id = $2 RETURNING *`;
    const updatedReseller = await client.query(updateSql, [
      delta,
      bwReq.reseller_id,
    ]);

    const implDate = bwReq.requested_effective_date
      ? toDateOnlyString(bwReq.requested_effective_date)
      : toDateOnlyString(getDhakaDate());

    await client.query(
      `UPDATE bandwidth_requests
       SET engineer_status = 'implemented',
           implementation_date = $1::date,
           tech_note = COALESCE($2, tech_note),
           implemented_by = $4,
           implemented_at = NOW()
       WHERE id = $3`,
      [implDate, req.body?.note || null, id, req.user?.id || null],
    );

    await client.query(
      `INSERT INTO billing_logs (reseller_id, request_id, change_desc, transaction_amount, effective_date, created_at, log_type)
       VALUES ($1, $2, $3, 0, $4::date, NOW(), 'bandwidth_change')`,
      [
        bwReq.reseller_id,
        bwReq.id,
        `Applied ${bwReq.change_type || "increase"} ${bwReq.amount} on ${bwReq.bw_type || "iig_bw"}`,
        implDate,
      ],
    );

    await client.query("COMMIT");

    let projectedBill = null;
    try {
      projectedBill = await refreshProjectedBillForCurrentMonth(
        bwReq.reseller_id,
      );
    } catch (e) {
      console.warn("refreshProjectedBillForCurrentMonth warning:", e.message);
    }

    try {
      const actor = getActor(req);
      const reqMeta = getReqMeta(req);
      await logResellerFinancialChange(pool, {
        reseller_id: Number(bwReq.reseller_id),
        ...actor,
        ...reqMeta,
        action_type: "APPLY_BW_REQUEST_FINANCIAL_IMPACT",
        reference_table: "bandwidth_requests",
        reference_id: Number(bwReq.id),
        amount_before: projectedBefore,
        amount_after: parseAmount(projectedBill, projectedBefore),
        amount_delta:
          parseAmount(projectedBill, projectedBefore) - projectedBefore,
        due_before: dueBefore,
        due_after: dueBefore,
        due_delta: 0,
        field_changes: {
          bw_type: bwReq.bw_type,
          change_type: bwReq.change_type,
          amount: parseAmount(bwReq.amount, 0),
          bw_delta: delta,
        },
        note: `Applied ${bwReq.change_type} ${bwReq.amount} ${bwReq.bw_type}`,
        request_payload: req.body || {},
      });
    } catch (auditErr) {
      console.warn("applyApprovedRequest audit warning:", auditErr.message);
    }

    if (res.locals) res.locals.auditAction = "BANDWIDTH_TASK_APPLIED";

    res.json({
      message: "Request applied successfully",
      reseller: updatedReseller.rows[0],
      projected_bill: projectedBill,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("applyApprovedRequest:", error);
    res.status(500).json({ message: "Failed to apply request" });
  } finally {
    client.release();
  }
};

// BW_TYPE_SQL_VARIANTS defined near top of file for shared filtering in list & report

const getBandwidthReport = async (req, res) => {
  try {
    await initialize();
    const {
      from = "",
      to = "",
      date_by = "effective",
      engineer_status = "all",
      partner_type = "all",
      bw_type = "all",
      change_type = "all",
      search = "",
    } = req.query;

    const params = [];
    const conditions = ["COALESCE(br.admin_status, 'pending') = 'approved'"];

    const dateExpr =
      String(date_by).toLowerCase() === "created"
        ? "(br.created_at AT TIME ZONE 'Asia/Dhaka')::date"
        : "COALESCE(br.implementation_date, br.requested_effective_date, (br.created_at AT TIME ZONE 'Asia/Dhaka')::date)";

    if (/^\d{4}-\d{2}-\d{2}$/.test(String(from))) {
      params.push(String(from));
      conditions.push(`${dateExpr} >= $${params.length}::date`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(to))) {
      params.push(String(to));
      conditions.push(`${dateExpr} <= $${params.length}::date`);
    }

    const engFilter = String(engineer_status || "all").toLowerCase();
    if (engFilter === "pending") {
      conditions.push("COALESCE(LOWER(br.engineer_status), 'pending') NOT IN ('implemented', 'approved')");
    } else if (engFilter === "implemented") {
      conditions.push("COALESCE(LOWER(br.engineer_status), 'pending') IN ('implemented', 'approved')");
    }

    const ptFilter = String(partner_type || "all").toLowerCase();
    if (["distribution_partner", "channel_partner", "mac_partner"].includes(ptFilter)) {
      params.push(ptFilter);
      conditions.push(`COALESCE(NULLIF(r.partner_type, ''), 'distribution_partner') = $${params.length}`);
    }

    const bwFilter = String(bw_type || "all").toLowerCase();
    if (BW_TYPE_SQL_VARIANTS[bwFilter]) {
      params.push(BW_TYPE_SQL_VARIANTS[bwFilter]);
      conditions.push(`LOWER(COALESCE(br.bw_type, '')) = ANY($${params.length}::text[])`);
    }

    const chgFilter = String(change_type || "all").toLowerCase();
    if (chgFilter === "increase" || chgFilter === "decrease") {
      params.push(chgFilter);
      conditions.push(`LOWER(COALESCE(br.change_type, '')) = $${params.length}`);
    }

    const q = String(search || "").trim();
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(COALESCE(r.reseller_name, '') ILIKE ${p} OR COALESCE(r.company_name, '') ILIKE ${p} OR COALESCE(r.user_id, '') ILIKE ${p} OR COALESCE(r.pop_location, '') ILIKE ${p} OR COALESCE(br.tech_note, '') ILIKE ${p} OR COALESCE(br.admin_note, '') ILIKE ${p} OR COALESCE(br.reseller_note, '') ILIKE ${p} OR COALESCE(req_u.full_name, '') ILIKE ${p} OR COALESCE(app_u.full_name, '') ILIKE ${p} OR COALESCE(app_log.user_name, '') ILIKE ${p} OR COALESCE(impl_u.full_name, '') ILIKE ${p} OR COALESCE(impl_log.actor_user_name, '') ILIKE ${p})`,
      );
    }

    const whereSql = `WHERE ${conditions.join(" AND ")}`;

    const baseJoinsSql = `
       FROM bandwidth_requests br
       JOIN resellers r ON r.id = br.reseller_id
    `;

    const actorJoinsSql = `
       LEFT JOIN users req_u ON req_u.id::text = br.requested_by::text
       LEFT JOIN users app_u ON app_u.id::text = br.approved_by::text
       LEFT JOIN users impl_u ON impl_u.id::text = br.implemented_by::text
       LEFT JOIN LATERAL (
         SELECT user_name, created_at
         FROM audit_logs al
         WHERE br.approved_at IS NULL
           AND al.success = TRUE
           AND al.route_path = ('/api/resellers/bandwidth-requests/' || br.id || '/review')
           AND LOWER(COALESCE(al.request_body->>'status', '')) = 'approved'
         ORDER BY al.id DESC
         LIMIT 1
       ) app_log ON TRUE
       LEFT JOIN LATERAL (
         SELECT actor_user_name, created_at
         FROM reseller_financial_audit_logs rf
         WHERE rf.reseller_id = br.reseller_id
           AND rf.reference_table = 'bandwidth_requests'
           AND rf.reference_id = br.id
         ORDER BY rf.id DESC
         LIMIT 1
       ) impl_log ON TRUE
       LEFT JOIN LATERAL (
         SELECT created_at
         FROM billing_logs bl
         WHERE br.implemented_at IS NULL
           AND bl.reseller_id = br.reseller_id
           AND bl.request_id = br.id
           AND bl.log_type = 'bandwidth_change'
         ORDER BY bl.id DESC
         LIMIT 1
       ) bl_log ON TRUE
    `;

    const joinsSql = `${baseJoinsSql}${actorJoinsSql}`;
    const summaryJoinsSql = q ? joinsSql : baseJoinsSql;

    const rowsQuery = pool.query(
      `SELECT
        br.id,
        br.reseller_id,
        r.user_id AS reseller_code,
        COALESCE(r.reseller_name, r.company_name) AS reseller_name,
        COALESCE(r.company_name, '') AS company_name,
        COALESCE(r.pop_location, '') AS pop_location,
        COALESCE(NULLIF(r.partner_type, ''), 'distribution_partner') AS partner_type,
        br.bw_type,
        br.change_type,
        COALESCE(br.amount, 0)::numeric AS requested_bw_mbps,
        br.requested_effective_date,
        br.implementation_date,
        br.created_at,
        br.requested_by,
        br.admin_status,
        COALESCE(br.engineer_status, 'pending') AS engineer_status,
        br.reseller_note,
        br.admin_note,
        br.tech_note,
        COALESCE(NULLIF(req_u.full_name, ''), NULLIF(req_u.employee_id, ''), '') AS requested_by_name,
        COALESCE(
          NULLIF(app_u.full_name, ''),
          NULLIF(app_u.employee_id, ''),
          NULLIF(app_log.user_name, ''),
          CASE WHEN COALESCE(br.admin_note, '') LIKE 'Retroactive correction:%' THEN NULLIF(req_u.full_name, '') ELSE NULL END,
          ''
        ) AS approved_by_name,
        COALESCE(
          br.approved_at,
          app_log.created_at,
          CASE WHEN COALESCE(br.admin_note, '') LIKE 'Retroactive correction:%' THEN br.created_at ELSE NULL END
        ) AS approved_at,
        COALESCE(
          NULLIF(impl_u.full_name, ''),
          NULLIF(impl_u.employee_id, ''),
          NULLIF(impl_log.actor_user_name, ''),
          CASE WHEN COALESCE(br.admin_note, '') LIKE 'Retroactive correction:%' OR COALESCE(br.tech_note, '') LIKE 'Retroactive %' THEN NULLIF(req_u.full_name, '') ELSE NULL END,
          ''
        ) AS implemented_by_name,
        COALESCE(br.implemented_at, impl_log.created_at, bl_log.created_at) AS implemented_at
       ${joinsSql}
       ${whereSql}
       ORDER BY ${dateExpr} DESC, br.id DESC
       LIMIT 1000`,
      params,
    );

    const summaryQuery = pool.query(
      `SELECT
        COUNT(*)::int AS total_tasks,
        COUNT(*) FILTER (WHERE COALESCE(LOWER(br.engineer_status), 'pending') NOT IN ('implemented', 'approved'))::int AS pending_tasks,
        COUNT(*) FILTER (WHERE COALESCE(LOWER(br.engineer_status), 'pending') IN ('implemented', 'approved'))::int AS implemented_tasks,
        COALESCE(SUM(CASE WHEN LOWER(COALESCE(br.change_type, '')) = 'increase' THEN COALESCE(br.amount, 0) ELSE 0 END), 0)::numeric AS total_increase_mbps,
        COALESCE(SUM(CASE WHEN LOWER(COALESCE(br.change_type, '')) = 'decrease' THEN COALESCE(br.amount, 0) ELSE 0 END), 0)::numeric AS total_decrease_mbps,
        COUNT(DISTINCT br.reseller_id)::int AS unique_resellers
       ${summaryJoinsSql}
       ${whereSql}`,
      params,
    );

    const [rowsRes, summaryRes] = await Promise.all([rowsQuery, summaryQuery]);
    const rows = rowsRes.rows;

    const bwMap = new Map();
    for (const row of rows) {
      const key = normalizeBwType(row.bw_type);
      if (!bwMap.has(key)) {
        bwMap.set(key, {
          bw_type: key,
          count: 0,
          pending_count: 0,
          implemented_count: 0,
          increase_mbps: 0,
          decrease_mbps: 0,
        });
      }
      const entry = bwMap.get(key);
      entry.count += 1;
      const isDone = ["implemented", "approved"].includes(String(row.engineer_status || "").toLowerCase());
      if (isDone) entry.implemented_count += 1;
      else entry.pending_count += 1;
      const amt = parseAmount(row.requested_bw_mbps, 0);
      if (String(row.change_type || "").toLowerCase() === "decrease") {
        entry.decrease_mbps += amt;
      } else {
        entry.increase_mbps += amt;
      }
    }

    const s = summaryRes.rows[0] || {};
    const totalIncrease = parseAmount(s.total_increase_mbps, 0);
    const totalDecrease = parseAmount(s.total_decrease_mbps, 0);

    res.json({
      rows,
      summary: {
        total_tasks: Number(s.total_tasks || 0),
        pending_tasks: Number(s.pending_tasks || 0),
        implemented_tasks: Number(s.implemented_tasks || 0),
        total_increase_mbps: totalIncrease,
        total_decrease_mbps: totalDecrease,
        net_change_mbps: totalIncrease - totalDecrease,
        unique_resellers: Number(s.unique_resellers || 0),
        by_bw_type: Array.from(bwMap.values()),
      },
    });
  } catch (error) {
    console.error("getBandwidthReport:", error);
    res.status(500).json({ message: "Failed to generate bandwidth report" });
  }
};

module.exports = {
  createBandwidthRequest,
  listBandwidthRequests,
  updateBandwidthRequest,
  cancelBandwidthRequest,
  reviewBandwidthRequest,
  applyApprovedRequest,
  getBandwidthReport,
};
