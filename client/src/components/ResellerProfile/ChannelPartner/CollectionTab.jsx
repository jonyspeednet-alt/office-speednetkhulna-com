import React, { useMemo, useState } from "react";
import { money } from "../../../utils/formatters";

const CollectionTab = ({
  cpUserPayments,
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
  autoInitializing = false,
  isMonthFinalized = false,
  canWriteFinancials = true,
  hideSummaryStrip = false,
}) => {
  const [editingSuffix, setEditingSuffix] = useState(false);
  const [suffixDraft, setSuffixDraft] = useState(maximSuffix || "");
  const [showMaximPanel, setShowMaximPanel] = useState(false);
  const [paymentSearch, setPaymentSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");

  const lastLog = maximStatus?.log || null;
  const lastSyncText = lastLog
    ? `${lastLog.status === "completed" ? "সিঙ্কড" : lastLog.status} · ${lastLog.rows_payments || 0} পেমেন্ট`
    : "সিঙ্ক হয়নি";

  const getPending = (p) =>
    Number(
      p.deferred_amount ??
        Math.max(0, Number(p.amount_due || 0) - Number(p.amount_paid || 0)),
    );

  const totalCollection = cpUserPayments.reduce(
    (s, p) => s + Number(p.realized_amount ?? (p.amount_paid || 0)),
    0,
  );
  const totalDue = cpUserPayments.reduce(
    (s, p) => s + Number(p.amount_due || 0),
    0,
  );
  const totalPending = cpUserPayments.reduce((s, p) => s + getPending(p), 0);
  const pendingUsers = cpUserPayments.filter((p) => getPending(p) > 0).length;
  const collectionRate = Math.round((totalCollection / (totalDue || 1)) * 100);

  const filteredPayments = useMemo(() => {
    const term = paymentSearch.trim().toLowerCase();
    return cpUserPayments.filter((p) => {
      const pending = getPending(p);
      const paid = Number(p.amount_paid || 0);
      if (paymentFilter === "paid" && pending > 0) return false;
      if (paymentFilter === "unpaid" && (pending <= 0 || paid > 0)) return false;
      if (paymentFilter === "partial" && !(paid > 0 && pending > 0)) return false;
      if (paymentFilter === "pending" && pending <= 0) return false;
      if (!term) return true;
      return (
        p.user_name?.toLowerCase().includes(term) ||
        p.user_id_code?.toLowerCase().includes(term) ||
        p.package_name?.toLowerCase().includes(term)
      );
    });
  }, [cpUserPayments, paymentSearch, paymentFilter]);

  const hasMismatch = (maximHealth || []).some((h) => h.match === false);

  return (
    <div className={hideSummaryStrip ? "" : "rp-tab-body"}>
      {!hideSummaryStrip && (
        <div className="cp-kpi-strip cp-kpi-strip--4 mb-3">
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">মোট বিলকৃত ইউজার</span>
            <span className="cp-kpi-val rp-tabular">{cpUserPayments.length}</span>
          </div>
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">মোট কালেকশন</span>
            <span className="cp-kpi-val cp-kpi-val--success rp-tabular">
              {money(totalCollection)}
            </span>
          </div>
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">বকেয়া বিল ({pendingUsers} জন)</span>
            <span className="cp-kpi-val cp-kpi-val--warn rp-tabular">
              {money(totalPending)}
            </span>
          </div>
          <div className="cp-kpi-box">
            <span className="cp-kpi-label">কালেকশন রেট</span>
            <span className="cp-kpi-val rp-tabular">{collectionRate}%</span>
          </div>
        </div>
      )}

      {autoInitializing && (
        <div className="cp-inline-notice mb-3" role="status">
          <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
          <span>সক্রিয় ইউজারদের চলতি মাসের বিল স্বয়ংক্রিয়ভাবে প্রস্তুত হচ্ছে...</span>
        </div>
      )}

      {/* Action & Filter Toolbar */}
      <div className="cp-toolbar mb-3">
        <div className="cp-toolbar-left">
          <div className="cp-search-box">
            <i className="fas fa-search" aria-hidden="true" />
            <input
              type="search"
              placeholder="ইউজার বা আইডি খুঁজুন..."
              value={paymentSearch}
              onChange={(e) => setPaymentSearch(e.target.value)}
              aria-label="Filter payments"
            />
          </div>
          <select
            className="cp-select"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            aria-label="Filter by payment status"
          >
            <option value="all">সব ({cpUserPayments.length})</option>
            <option value="pending">বাকি আছে ({pendingUsers})</option>
            <option value="paid">পেইড</option>
            <option value="partial">আংশিক</option>
            <option value="unpaid">অপরিশোধিত</option>
          </select>
        </div>

        <div className="cp-toolbar-right">
          <button
            type="button"
            className={`cp-btn cp-btn-ghost ${hasMismatch ? "cp-btn-warn-outline" : ""}`}
            onClick={() => setShowMaximPanel((v) => !v)}
          >
            <i className="fas fa-plug" aria-hidden="true" />
            <span>Maxim ({maximSuffix || "সেট নেই"})</span>
            {hasMismatch && <span className="cp-dot-warn" aria-hidden="true" />}
          </button>

          {canWriteFinancials && !isMonthFinalized && (
            <>
              <button
                type="button"
                className="cp-btn cp-btn-ghost"
                onClick={onImportClick}
              >
                <i className="fas fa-file-excel" aria-hidden="true" />
                <span>এক্সেল ইমপোর্ট</span>
              </button>
              <button
                type="button"
                className="cp-btn cp-btn-ghost"
                onClick={onInitPayments}
                title="নতুন যুক্ত হওয়া সক্রিয় ইউজারদের বিল সিঙ্ক করুন"
              >
                <i className="fas fa-sync-alt" aria-hidden="true" />
                <span>ইউজার সিঙ্ক</span>
              </button>
              {pendingUsers > 0 && (
                <button
                  type="button"
                  className="cp-btn cp-btn-success"
                  onClick={onBulkFullPaid}
                >
                  <i className="fas fa-check-double" aria-hidden="true" />
                  <span>সব ফুল পেইড ({pendingUsers})</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Collapsible Maxim Controls & Health Drawer */}
      {showMaximPanel && (
        <div className="rp-info-panel mb-3">
          <div className="cp-maxim-header">
            <div className="d-flex align-items-center flex-wrap gap-2">
              <span className="rp-detail-label">Maxim Suffix:</span>
              {editingSuffix ? (
                <>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    style={{ maxWidth: 200 }}
                    placeholder="@speednetmasum"
                    value={suffixDraft}
                    onChange={(e) => setSuffixDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cp-btn cp-btn-primary"
                    onClick={async () => {
                      await onSaveMaximSuffix(suffixDraft.trim());
                      setEditingSuffix(false);
                    }}
                  >
                    সেভ
                  </button>
                  <button
                    type="button"
                    className="cp-btn cp-btn-ghost"
                    onClick={() => {
                      setEditingSuffix(false);
                      setSuffixDraft(maximSuffix || "");
                    }}
                  >
                    বাতিল
                  </button>
                </>
              ) : (
                <>
                  <span className="rp-code-tag">{maximSuffix || "সেট করা নেই"}</span>
                  {canWriteFinancials && (
                    <button
                      type="button"
                      className="cp-btn-xs"
                      onClick={() => {
                        setSuffixDraft(maximSuffix || "");
                        setEditingSuffix(true);
                      }}
                    >
                      {maximSuffix ? "পরিবর্তন" : "সেট করুন"}
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="d-flex align-items-center flex-wrap gap-2">
              <span className="rp-sub-cell">
                <i className="fas fa-history me-1" aria-hidden="true" />
                {lastSyncText}
              </span>
              <button
                type="button"
                className="cp-btn cp-btn-ghost"
                onClick={() =>
                  import("../../../utils/excelGenerator").then((m) =>
                    m.downloadUserImportSample(),
                  )
                }
              >
                <i className="fas fa-download" aria-hidden="true" />
                <span>স্যাম্পল এক্সেল</span>
              </button>
              {canWriteFinancials && onMaximSync && (
                <button
                  type="button"
                  className="cp-btn cp-btn-primary"
                  onClick={() => onMaximSync()}
                  disabled={Boolean(maximSyncing)}
                >
                  <i
                    className={`fas ${maximSyncing ? "fa-spinner fa-spin" : "fa-cloud-download-alt"}`}
                    aria-hidden="true"
                  />
                  <span>{maximSyncing ? "সিঙ্ক হচ্ছে..." : "Maxim সিঙ্ক"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="mt-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="rp-panel-label mb-0">Maxim মিল যাচাই (মাসভিত্তিক)</span>
              {maximHealthLoading && (
                <span className="spinner-border spinner-border-sm text-secondary" />
              )}
            </div>
            {!maximHealth || maximHealth.length === 0 ? (
              <div className="rp-sub-cell">
                এখনো কোনো Maxim তুলনামূলক তথ্য নেই — Maxim সিঙ্ক চালান।
              </div>
            ) : (
              <div className="rp-table-scroll">
                <table className="rp-table">
                  <thead>
                    <tr>
                      <th>মাস</th>
                      <th className="rp-num-col">Portal Paid</th>
                      <th className="rp-num-col">Maxim Cash</th>
                      <th className="rp-num-col">বাকি (Portal)</th>
                      <th className="rp-num-col">মিল</th>
                    </tr>
                  </thead>
                  <tbody>
                    {maximHealth.map((h) => (
                      <tr key={h.month}>
                        <td className="rp-bold-cell rp-tabular">{h.month}</td>
                        <td className="rp-num-col">{money(h.portal?.paid ?? 0)}</td>
                        <td className="rp-num-col">{money(h.maxim?.cash ?? 0)}</td>
                        <td className="rp-num-col">{money(h.portal?.pending ?? 0)}</td>
                        <td className="rp-num-col">
                          {h.match === null ? (
                            <span className="rp-tag rp-tag--muted">—</span>
                          ) : h.match ? (
                            <span className="rp-tag rp-tag--success">মিলেছে</span>
                          ) : (
                            <span
                              className="rp-tag rp-tag--warn"
                              title={`পার্থক্য ${money(Math.abs(Number(h.portal?.paid ?? 0) - Number(h.maxim?.cash ?? 0)))}`}
                            >
                              অমিল
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Cards */}
      <div className="rp-mobile-list d-md-none mb-2">
        {filteredPayments.length === 0 ? (
          <div className="rp-info-panel cp-empty-inline">
            <i className="fas fa-inbox" aria-hidden="true" />
            <span>
              {cpUserPayments.length === 0
                ? 'এই মাসে কোনো বিল নেই — নতুন ইউজার যোগ করুন বা "ইউজার সিঙ্ক" ক্লিক করুন।'
                : "ফিল্টার অনুযায়ী কোনো ইউজার পাওয়া যায়নি।"}
            </span>
          </div>
        ) : (
          filteredPayments.map((p) => {
            const pending = getPending(p);
            const paid = Number(p.amount_paid || 0);
            return (
              <article key={p.id} className="rp-mobile-card">
                <div className="rp-mobile-card-head">
                  <div>
                    <div className="rp-bold-cell">{p.user_name}</div>
                    <small className="rp-sub-cell">
                      {p.user_id_code || "—"} · {p.package_name || "—"}
                    </small>
                  </div>
                  <span
                    className={`rp-tag ${
                      pending <= 0
                        ? "rp-tag--success"
                        : paid > 0
                          ? "rp-tag--warn"
                          : "rp-tag--muted"
                    }`}
                  >
                    {pending <= 0 ? "পেইড" : paid > 0 ? "আংশিক" : "বাকি"}
                  </span>
                </div>
                <div className="rp-kv mt-2">
                  <div>
                    <span className="label">মোট বিল</span>
                    <div className="rp-tabular fw-semibold">{money(p.amount_due)}</div>
                  </div>
                  <div>
                    <span className="label">বকেয়া</span>
                    <div
                      className={`rp-tabular fw-semibold ${
                        pending > 0 ? "cp-text-danger" : "cp-text-success"
                      }`}
                    >
                      {money(pending)}
                    </div>
                  </div>
                </div>
                <div className="d-flex gap-2 align-items-center mt-2">
                  <input
                    key={`${p.id}-${p.amount_paid}`}
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={!canWriteFinancials || isMonthFinalized}
                    className="form-control form-control-sm rp-tabular"
                    defaultValue={paid}
                    onBlur={(e) => {
                      const val = Number(e.target.value || 0);
                      if (val !== paid) onRecordPayment(p.user_id, val);
                    }}
                    aria-label="Receive amount"
                  />
                  {pending > 0 && canWriteFinancials && !isMonthFinalized && (
                    <button
                      type="button"
                      className="cp-btn cp-btn-success text-nowrap"
                      onClick={() => onRecordPayment(p.user_id, Number(p.amount_due))}
                    >
                      ফুল পে
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="rp-table-scroll d-none d-md-block">
        <table className="rp-table">
          <thead>
            <tr>
              <th>ইউজার</th>
              <th>আইডি</th>
              <th>প্যাকেজ</th>
              <th className="rp-num-col">মোট বিল</th>
              <th className="rp-num-col">প্রাপ্ত টাকা</th>
              <th className="rp-num-col">বকেয়া</th>
              <th>স্ট্যাটাস</th>
              <th className="rp-num-col">অ্যাকশন</th>
            </tr>
          </thead>
          <tbody>
            {filteredPayments.length === 0 ? (
              <tr>
                <td colSpan="8" className="text-center rp-muted-cell py-4">
                  {cpUserPayments.length === 0
                    ? 'এই মাসে কোনো বিল নেই — সক্রিয় ইউজার যোগ করুন বা "ইউজার সিঙ্ক" ক্লিক করুন।'
                    : "ফিল্টার অনুযায়ী কোনো ইউজার পাওয়া যায়নি।"}
                </td>
              </tr>
            ) : (
              filteredPayments.map((p) => {
                const pending = getPending(p);
                const paid = Number(p.amount_paid || 0);
                return (
                  <tr key={p.id}>
                    <td className="rp-bold-cell">{p.user_name}</td>
                    <td>
                      <span className="rp-code-tag">{p.user_id_code || "—"}</span>
                    </td>
                    <td>{p.package_name || "—"}</td>
                    <td className="rp-num-col rp-tabular">{money(p.amount_due)}</td>
                    <td className="rp-num-col">
                      <input
                        key={`${p.id}-${p.amount_paid}`}
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!canWriteFinancials || isMonthFinalized}
                        className="cp-amount-input"
                        defaultValue={paid}
                        onBlur={(e) => {
                          const val = Number(e.target.value || 0);
                          if (val !== paid) onRecordPayment(p.user_id, val);
                        }}
                        aria-label={`Paid amount for ${p.user_name}`}
                      />
                    </td>
                    <td
                      className={`rp-num-col rp-bold-cell ${
                        pending > 0 ? "cp-text-danger" : "cp-text-success"
                      }`}
                    >
                      {money(pending)}
                    </td>
                    <td>
                      <span
                        className={`rp-tag ${
                          pending <= 0
                            ? "rp-tag--success"
                            : paid > 0
                              ? "rp-tag--warn"
                              : "rp-tag--muted"
                        }`}
                      >
                        {pending <= 0 ? "পেইড" : paid > 0 ? "আংশিক" : "বাকি"}
                      </span>
                    </td>
                    <td className="rp-num-col">
                      {pending > 0 && canWriteFinancials && !isMonthFinalized ? (
                        <button
                          type="button"
                          className="cp-btn-xs cp-btn-xs--success"
                          onClick={() =>
                            onRecordPayment(p.user_id, Number(p.amount_due))
                          }
                        >
                          ফুল পে
                        </button>
                      ) : (
                        <span className="rp-muted-cell">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default CollectionTab;
