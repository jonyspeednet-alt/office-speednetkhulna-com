import React, { useEffect, useState } from "react";
import { money } from "../../../utils/formatters";
import CollectionTab from "./CollectionTab";
import CommissionTab from "./CommissionTab";

const MonthlyBillingTab = ({
  cpMonth,
  cpUserPayments,
  cpCommission,
  cpHistory,
  currentMonthLog,
  autoInitializing,
  finalizingMonth,
  canWriteFinancials,
  initialSubView = "collection",
  onInitPayments,
  onRecordPayment,
  onBulkFullPaid,
  onImportClick,
  onMaximSync,
  maximSyncing,
  maximStatus,
  maximSuffix,
  onSaveMaximSuffix,
  maximHealth,
  maximHealthLoading,
  onGenerateCommission,
  onFinalizeMonth,
  onCommissionPayment,
  onAdjustment,
  onFinalize,
  onUnfinalize,
  onDownloadReport,
}) => {
  const [subView, setSubView] = useState(initialSubView);

  useEffect(() => {
    if (initialSubView === "collection" || initialSubView === "commission") {
      setSubView(initialSubView);
    }
  }, [initialSubView]);

  const status = String(
    currentMonthLog?.status || cpCommission?.commission_status || "not_generated",
  ).toLowerCase();
  const isFinalized = status === "finalized";
  const isDraft = status === "draft";

  const totalCollected = Number(
    cpCommission?.total_collected ??
      cpUserPayments.reduce((s, p) => s + Number(p.amount_paid || 0), 0),
  );
  const totalDue = Number(
    cpCommission?.total_due ??
      cpUserPayments.reduce((s, p) => s + Number(p.amount_due || 0), 0),
  );
  const totalDeferred = Number(cpCommission?.total_deferred || 0);
  const netCommission = Number(cpCommission?.net_commission || 0);
  const closingBalance = Number(cpCommission?.closing_balance || 0);
  const profitPct = Number(cpCommission?.profit_share_percentage || 0);
  const collectionRate = totalDue > 0 ? Math.round((totalCollected / totalDue) * 100) : 0;

  return (
    <div className="rp-tab-body">
      {/* Unified Monthly Workflow Header */}
      <div className="cp-workflow-bar">
        <div className="cp-workflow-status">
          <div className="cp-workflow-title">
            <span>মাসিক বিলিং ও কমিশন</span>
            <span className="rp-code-tag rp-tabular">{cpMonth}</span>
            <span
              className={`rp-tag ${
                isFinalized
                  ? "rp-tag--success"
                  : isDraft
                    ? "rp-tag--warn"
                    : "rp-tag--muted"
              }`}
            >
              {isFinalized ? "ফাইনালাইজড" : isDraft ? "ড্রাফট" : "লাইভ প্রিভিউ"}
            </span>
          </div>
          <div className="cp-workflow-hint">
            {isFinalized
              ? "এই মাসের হিসাব ফাইনালাইজড — এখন পেমেন্ট রেকর্ড ও PDF রিপোর্ট ডাউনলোড করতে পারবেন।"
              : "কালেকশন আপডেট হওয়ার সাথে সাথেই কমিশন লাইভ হিসাব হয়। সব ঠিক থাকলে ১ ক্লিকে ফাইনালাইজ করুন।"}
          </div>
        </div>

        <div className="cp-workflow-actions">
          {!isFinalized ? (
            <>
              {canWriteFinancials && currentMonthLog && (
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => onAdjustment(currentMonthLog)}
                >
                  <i className="fas fa-sliders-h" aria-hidden="true" />
                  <span>অ্যাডজাস্ট</span>
                </button>
              )}
              {canWriteFinancials && (
                <button
                  type="button"
                  className="cp-btn cp-btn-primary"
                  onClick={onFinalizeMonth}
                  disabled={finalizingMonth}
                >
                  <i
                    className={`fas ${finalizingMonth ? "fa-spinner fa-spin" : "fa-check-circle"}`}
                    aria-hidden="true"
                  />
                  <span>{finalizingMonth ? "ফাইনালাইজ হচ্ছে..." : "মাস ফাইনালাইজ করুন"}</span>
                </button>
              )}
            </>
          ) : (
            <>
              {canWriteFinancials && closingBalance > 0 && currentMonthLog && (
                <button
                  type="button"
                  className="cp-btn cp-btn-success"
                  onClick={() => onCommissionPayment(currentMonthLog)}
                >
                  <i className="fas fa-money-bill-wave" aria-hidden="true" />
                  <span>পেমেন্ট রেকর্ড</span>
                </button>
              )}
              {currentMonthLog && (
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => onDownloadReport(currentMonthLog)}
                >
                  <i className="fas fa-file-pdf" aria-hidden="true" />
                  <span>PDF রিপোর্ট</span>
                </button>
              )}
              {canWriteFinancials && currentMonthLog && (
                <button
                  type="button"
                  className="cp-btn cp-btn-ghost"
                  onClick={() => onUnfinalize(currentMonthLog.id)}
                  title="সংশোধনের জন্য আন-ফাইনালাইজ করুন"
                >
                  <i className="fas fa-undo" aria-hidden="true" />
                  <span>আন-ফাইনালাইজ</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Unified 4-KPI Summary Strip */}
      <div className="cp-kpi-strip cp-kpi-strip--4 mb-3">
        <div className="cp-kpi-box">
          <span className="cp-kpi-label">মাসিক কালেকশন</span>
          <span className="cp-kpi-val cp-kpi-val--success rp-tabular">
            {money(totalCollected)}
          </span>
          <span className="cp-kpi-meta rp-tabular">
            রেট {collectionRate}% · মোট বিল {money(totalDue)}
          </span>
        </div>
        <div className="cp-kpi-box">
          <span className="cp-kpi-label">বকেয়া (Deferred)</span>
          <span className="cp-kpi-val cp-kpi-val--warn rp-tabular">
            {money(totalDeferred)}
          </span>
          <span className="cp-kpi-meta rp-tabular">
            {Number(cpCommission?.non_paying_users || 0)} জন বাকি
          </span>
        </div>
        <div className="cp-kpi-box">
          <span className="cp-kpi-label">নেট কমিশন</span>
          <span className="cp-kpi-val cp-kpi-val--brand rp-tabular">
            {money(netCommission)}
          </span>
          <span className="cp-kpi-meta rp-tabular">
            শেয়ার {profitPct}% · প্রোডাক্ট -{money(cpCommission?.product_deduction || 0)}
          </span>
        </div>
        <div className="cp-kpi-box">
          <span className="cp-kpi-label">ক্লোজিং ব্যালেন্স</span>
          <span
            className={`cp-kpi-val rp-tabular ${
              closingBalance >= 0 ? "cp-kpi-val--success" : "cp-kpi-val--danger"
            }`}
          >
            {money(Math.abs(closingBalance))}
          </span>
          <span className="cp-kpi-meta">
            {closingBalance >= 0 ? "পার্টনার পাবে" : "কোম্পানি পাবে"}
          </span>
        </div>
      </div>

      {/* Segmented Sub-View Switch */}
      <div className="cp-subview-bar mb-3" role="tablist" aria-label="Monthly billing sections">
        <button
          type="button"
          role="tab"
          aria-selected={subView === "collection"}
          className={`cp-subview-btn ${subView === "collection" ? "is-active" : ""}`}
          onClick={() => setSubView("collection")}
        >
          <span className="cp-step-num">১</span>
          <span>কালেকশন ও পেমেন্ট ({cpUserPayments.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === "commission"}
          className={`cp-subview-btn ${subView === "commission" ? "is-active" : ""}`}
          onClick={() => setSubView("commission")}
        >
          <span className="cp-step-num">২</span>
          <span>কমিশন ব্রেকডাউন ও হিস্ট্রি ({cpHistory.length})</span>
        </button>
      </div>

      {subView === "collection" ? (
        <CollectionTab
          cpUserPayments={cpUserPayments}
          onInitPayments={onInitPayments}
          onRecordPayment={onRecordPayment}
          onBulkFullPaid={onBulkFullPaid}
          onImportClick={onImportClick}
          onMaximSync={onMaximSync}
          maximSyncing={maximSyncing}
          maximStatus={maximStatus}
          maximSuffix={maximSuffix}
          onSaveMaximSuffix={onSaveMaximSuffix}
          maximHealth={maximHealth}
          maximHealthLoading={maximHealthLoading}
          autoInitializing={autoInitializing}
          isMonthFinalized={isFinalized}
          canWriteFinancials={canWriteFinancials}
          hideSummaryStrip
        />
      ) : (
        <CommissionTab
          cpMonth={cpMonth}
          cpCommission={cpCommission}
          cpHistory={cpHistory}
          onGenerateCommission={onGenerateCommission}
          onCommissionPayment={onCommissionPayment}
          onAdjustment={onAdjustment}
          onFinalize={onFinalize}
          onUnfinalize={onUnfinalize}
          onDownloadReport={onDownloadReport}
          canWriteFinancials={canWriteFinancials}
          embedded
        />
      )}
    </div>
  );
};

export default MonthlyBillingTab;
