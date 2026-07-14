const pool = require("../../utilities/db");
const { getDhakaMonthYm, normalizedPartnerTypeSql } = require("./utils");

const getPartnerReport = async (req, res) => {
  try {
    const { partner_type, status } = req.query;
    const activeStatus = status || "active";

    let whereClause = `WHERE status = $1`;
    const params = [activeStatus];

    if (partner_type && partner_type !== "all") {
      whereClause += ` AND ${normalizedPartnerTypeSql("resellers.partner_type")} = $2`;
      params.push(partner_type);
    }

    const currentMonthYm = getDhakaMonthYm();
    const currentMonthDate = `${currentMonthYm}-01`;

    // 1. Fetch resellers
    const resellerResult = await pool.query(
      `SELECT id, reseller_name, company_name, partner_type, status,
              iig_bw, bdix_bw, ggc_bw, fna_bw, cdn_bw, bcdn_bw, nttn_capacity,
              rate_iig, rate_bdix, rate_ggc, rate_fna, rate_cdn, rate_bcdn, rate_nttn
       FROM resellers ${whereClause}`,
      params
    );
    const resellers = resellerResult.rows;

    // 2. Compute total bandwidth
    const bandwidthSummary = resellers.reduce(
      (acc, r) => {
        acc.iig += Number(r.iig_bw || 0);
        acc.bdix += Number(r.bdix_bw || 0);
        acc.ggc += Number(r.ggc_bw || 0);
        acc.fna += Number(r.fna_bw || 0);
        acc.cdn += Number(r.cdn_bw || 0);
        acc.bcdn += Number(r.bcdn_bw || 0);
        acc.nttn += Number(r.nttn_capacity || 0);
        acc.total += Number(r.iig_bw || 0) + Number(r.bdix_bw || 0) + Number(r.ggc_bw || 0) +
                     Number(r.fna_bw || 0) + Number(r.cdn_bw || 0) + Number(r.bcdn_bw || 0);
        return acc;
      },
      { iig: 0, bdix: 0, ggc: 0, fna: 0, cdn: 0, bcdn: 0, nttn: 0, total: 0 }
    );

    // 3. Partner type counts
    const partnerTypeCounts = resellers.reduce((acc, r) => {
      const pt = r.partner_type || "distribution_partner";
      acc[pt] = (acc[pt] || 0) + 1;
      return acc;
    }, {});

    // 4. Billing data for current month
    let dueParams = [currentMonthDate];
    let dueQuery = `SELECT id, fn_reseller_previous_due(id, $1::date) AS prev_due FROM resellers`;
    if (partner_type && partner_type !== "all") {
      dueQuery += ` WHERE ${normalizedPartnerTypeSql("resellers.partner_type")} = $2`;
      dueParams.push(partner_type);
    } else if (activeStatus) {
      dueQuery += ` WHERE status = $2`;
      dueParams.push(activeStatus);
    }

    let dueMap = {};
    try {
      const dueResult = await pool.query(dueQuery, dueParams);
      dueResult.rows.forEach((r) => {
        dueMap[r.id] = Number(r.prev_due || 0);
      });
    } catch (e) {
      console.warn("Could not compute previous_due:", e.message);
    }

    // 5. Finalized bills
    const billsResult = await pool.query(
      `SELECT reseller_id, amount, adjustment, previous_due FROM monthly_bills WHERE bill_month = $1`,
      [currentMonthDate]
    );
    const billsMap = {};
    billsResult.rows.forEach((b) => {
      billsMap[b.reseller_id] = b;
    });

    // 6. Billing logs for current month
    const logsResult = await pool.query(
      `SELECT reseller_id,
              SUM(CASE WHEN LOWER(COALESCE(log_type, '')) IN ('payment') THEN transaction_amount ELSE 0 END) AS paid,
              SUM(CASE WHEN LOWER(COALESCE(log_type, '')) = 'discount' THEN transaction_amount ELSE 0 END) AS discount,
              SUM(CASE WHEN LOWER(COALESCE(log_type, '')) IN ('product', 'product_charge', 'charge') THEN transaction_amount ELSE 0 END) AS product_charges
       FROM billing_logs
       WHERE TO_CHAR(COALESCE(effective_date, created_at), 'YYYY-MM') = $1
       GROUP BY reseller_id`,
      [currentMonthYm]
    );
    const logsMap = {};
    logsResult.rows.forEach((l) => {
      logsMap[l.reseller_id] = l;
    });

    // 7. Build partner rows with billing
    let totalProjected = 0;
    let totalPaid = 0;
    let totalDiscount = 0;
    let totalDue = 0;

    const partnerRows = resellers.map((r) => {
      const bill = billsMap[r.id];
      const logs = logsMap[r.id] || { paid: 0, discount: 0, product_charges: 0 };
      const prevDue = dueMap[r.id] || 0;

      let projected = 0;
      if (bill) {
        projected = Number(bill.amount || 0) + Number(bill.adjustment || 0);
      } else {
        // Compute projected from rates and bandwidth
        projected =
          Number(r.iig_bw || 0) * Number(r.rate_iig || 0) +
          Number(r.bdix_bw || 0) * Number(r.rate_bdix || 0) +
          Number(r.ggc_bw || 0) * Number(r.rate_ggc || 0) +
          Number(r.fna_bw || 0) * Number(r.rate_fna || 0) +
          Number(r.cdn_bw || 0) * Number(r.rate_cdn || 0) +
          Number(r.bcdn_bw || 0) * Number(r.rate_bcdn || 0) +
          Number(r.nttn_capacity || 0) * Number(r.rate_nttn || 0);
      }

      const paid = Number(logs.paid || 0) + Number(logs.discount || 0);
      const due = prevDue + projected - paid;

      totalProjected += projected;
      totalPaid += paid;
      totalDiscount += Number(logs.discount || 0);
      totalDue += Math.max(0, due);

      const totalBw =
        Number(r.iig_bw || 0) + Number(r.bdix_bw || 0) + Number(r.ggc_bw || 0) +
        Number(r.fna_bw || 0) + Number(r.cdn_bw || 0) + Number(r.bcdn_bw || 0);

      return {
        id: r.id,
        name: r.reseller_name || r.company_name || "",
        company: r.company_name || "",
        partner_type: r.partner_type || "distribution_partner",
        total_bw: totalBw,
        iig_bw: Number(r.iig_bw || 0),
        bdix_bw: Number(r.bdix_bw || 0),
        ggc_bw: Number(r.ggc_bw || 0),
        fna_bw: Number(r.fna_bw || 0),
        cdn_bw: Number(r.cdn_bw || 0),
        bcdn_bw: Number(r.bcdn_bw || 0),
        nttn_capacity: Number(r.nttn_capacity || 0),
        projected: Math.round(projected * 100) / 100,
        paid: Math.round(paid * 100) / 100,
        discount: Math.round(Number(logs.discount || 0) * 100) / 100,
        due: Math.round(Math.max(0, due) * 100) / 100,
        prev_due: Math.round(prevDue * 100) / 100,
      };
    });

    const collectionRate = totalProjected > 0 ? Math.round((totalPaid / totalProjected) * 10000) / 100 : 0;

    res.json({
      summary: {
        total_partners: resellers.length,
        partner_type_counts: partnerTypeCounts,
        bandwidth: bandwidthSummary,
        total_projected: Math.round(totalProjected * 100) / 100,
        total_paid: Math.round(totalPaid * 100) / 100,
        total_discount: Math.round(totalDiscount * 100) / 100,
        total_due: Math.round(totalDue * 100) / 100,
        collection_rate: collectionRate,
        month: currentMonthYm,
      },
      partners: partnerRows.sort((a, b) => b.projected - a.projected),
    });
  } catch (error) {
    console.error("getPartnerReport error:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

const getPartnerTrends = async (req, res) => {
  try {
    const { months, partner_type } = req.query;
    const monthCount = Math.min(Math.max(parseInt(months, 10) || 12, 1), 24);

    // Build list of last N months
    const now = new Date();
    const dhakaOffset = 6 * 60 * 60 * 1000;
    const dhakaNow = new Date(now.getTime() + dhakaOffset);
    const currentYear = dhakaNow.getFullYear();
    const currentMonth = dhakaNow.getMonth();

    const monthList = [];
    for (let i = monthCount - 1; i >= 0; i--) {
      const d = new Date(currentYear, currentMonth - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      monthList.push(ym);
    }

    // 1. Monthly bills aggregation per month
    const monthStart = `${monthList[0]}-01`;
    const billsResult = await pool.query(
      `SELECT TO_CHAR(bill_month, 'YYYY-MM') AS ym,
              SUM(amount) AS total_amount,
              SUM(adjustment) AS total_adjustment,
              SUM(previous_due) AS total_prev_due,
              COUNT(*) AS bill_count
       FROM monthly_bills
       WHERE bill_month >= $1::date
       GROUP BY TO_CHAR(bill_month, 'YYYY-MM')
       ORDER BY ym ASC`,
      [monthStart]
    );

    const billsByMonth = {};
    billsResult.rows.forEach((r) => {
      billsByMonth[r.ym] = r;
    });

    // 2. Billing logs (payments/discounts) aggregation per month
    const logsResult = await pool.query(
      `SELECT TO_CHAR(COALESCE(effective_date, created_at), 'YYYY-MM') AS ym,
              SUM(CASE WHEN LOWER(COALESCE(log_type, '')) IN ('payment') THEN transaction_amount ELSE 0 END) AS total_paid,
              SUM(CASE WHEN LOWER(COALESCE(log_type, '')) = 'discount' THEN transaction_amount ELSE 0 END) AS total_discount,
              SUM(CASE WHEN LOWER(COALESCE(log_type, '')) IN ('product', 'product_charge', 'charge') THEN transaction_amount ELSE 0 END) AS total_product
       FROM billing_logs
       WHERE TO_CHAR(COALESCE(effective_date, created_at), 'YYYY-MM') >= $1
       GROUP BY TO_CHAR(COALESCE(effective_date, created_at), 'YYYY-MM')
       ORDER BY ym ASC`,
      [monthList[0]]
    );

    const logsByMonth = {};
    logsResult.rows.forEach((r) => {
      logsByMonth[r.ym] = r;
    });

    // 3. Bandwidth snapshot (current allocation — no historical BW tracking, use current for all months)
    // We still show current allocation as a reference point
    let bwWhere = `WHERE status = 'active'`;
    const bwParams = [];
    if (partner_type && partner_type !== "all") {
      bwWhere += ` AND ${normalizedPartnerTypeSql("resellers.partner_type")} = $1`;
      bwParams.push(partner_type);
    }

    const bwResult = await pool.query(
      `SELECT ${normalizedPartnerTypeSql("resellers.partner_type")} AS ptype,
              SUM(COALESCE(iig_bw, 0)) AS iig,
              SUM(COALESCE(bdix_bw, 0)) AS bdix,
              SUM(COALESCE(ggc_bw, 0)) AS ggc,
              SUM(COALESCE(fna_bw, 0)) AS fna,
              SUM(COALESCE(cdn_bw, 0)) AS cdn,
              SUM(COALESCE(bcdn_bw, 0)) AS bcdn,
              SUM(COALESCE(nttn_capacity, 0)) AS nttn
       FROM resellers ${bwWhere}
       GROUP BY ptype`,
      bwParams
    );

    // 4. Per-partner-type monthly breakdown
    let partnerTypeWhere = `WHERE status = 'active'`;
    const ptParams = [];
    if (partner_type && partner_type !== "all") {
      partnerTypeWhere += ` AND ${normalizedPartnerTypeSql("r.partner_type")} = $1`;
      ptParams.push(partner_type);
    }

    // Monthly bills by partner_type
    const ptBillsResult = await pool.query(
      `SELECT TO_CHAR(mb.bill_month, 'YYYY-MM') AS ym,
              ${normalizedPartnerTypeSql("r.partner_type")} AS ptype,
              SUM(mb.amount) AS total_amount
       FROM monthly_bills mb
       JOIN resellers r ON r.id = mb.reseller_id
       WHERE mb.bill_month >= $1::date ${partner_type && partner_type !== "all" ? "AND " + normalizedPartnerTypeSql("r.partner_type") + " = $2" : ""}
       GROUP BY ym, ptype
       ORDER BY ym ASC`,
      partner_type && partner_type !== "all" ? [monthStart, partner_type] : [monthStart]
    );

    const ptBillsByMonth = {};
    ptBillsResult.rows.forEach((r) => {
      if (!ptBillsByMonth[r.ym]) ptBillsByMonth[r.ym] = {};
      ptBillsByMonth[r.ym][r.ptype] = Number(r.total_amount || 0);
    });

    // 5. Assemble trend data
    const trends = monthList.map((ym) => {
      const bill = billsByMonth[ym] || {};
      const log = logsByMonth[ym] || {};
      const projected = Number(bill.total_amount || 0) + Number(bill.total_adjustment || 0);
      const paid = Number(log.total_paid || 0) + Number(log.total_discount || 0);
      const due = Number(bill.total_prev_due || 0) + projected - paid;

      return {
        month: ym,
        projected: Math.round(projected * 100) / 100,
        paid: Math.round(paid * 100) / 100,
        discount: Math.round(Number(log.total_discount || 0) * 100) / 100,
        due: Math.round(Math.max(0, due) * 100) / 100,
        prev_due: Math.round(Number(bill.total_prev_due || 0) * 100) / 100,
        product_charges: Math.round(Number(log.total_product || 0) * 100) / 100,
        bill_count: Number(bill.bill_count || 0),
        partner_type_breakdown: ptBillsByMonth[ym] || {},
      };
    });

    // 6. Bandwidth by partner type (current snapshot)
    const bandwidthByType = bwResult.rows.map((r) => ({
      partner_type: r.ptype,
      iig: Number(r.iig || 0),
      bdix: Number(r.bdix || 0),
      ggc: Number(r.ggc || 0),
      fna: Number(r.fna || 0),
      cdn: Number(r.cdn || 0),
      bcdn: Number(r.bcdn || 0),
      nttn: Number(r.nttn || 0),
      total:
        Number(r.iig || 0) + Number(r.bdix || 0) + Number(r.ggc || 0) +
        Number(r.fna || 0) + Number(r.cdn || 0) + Number(r.bcdn || 0),
    }));

    res.json({ trends, bandwidth_by_type: bandwidthByType });
  } catch (error) {
    console.error("getPartnerTrends error:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = { getPartnerReport, getPartnerTrends };
