import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Swal from "sweetalert2";
import {
  getEntitlementsData,
  addEntitlement,
  updateEntitlement,
  deleteEntitlement,
} from "../services/entitlementService";
import { t } from "../i18n";
import "../styles/ManageEntitlements.css";

const getApiError = (err, fallback) =>
  err?.response?.data?.message || err?.message || fallback;

const getDhakaCurrentYear = () => {
  try {
    const y = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
      year: "numeric",
    }).format(new Date());
    const parsed = parseInt(y, 10);
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear();
  } catch {
    return new Date().getFullYear();
  }
};

const isValidDays = (raw) => {
  if (raw === undefined || raw === null || String(raw).trim() === "") return false;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 366 && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;
};

const formatNum = (val) => {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return "0";
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

const formatJoinDate = (val) => {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
};

const EmployeeLeaveQuotaSection = ({
  employeeId,
  employeeName,
  joiningDate,
  weeklyOff,
  canManage,
}) => {
  const queryClient = useQueryClient();
  const fallbackYear = useMemo(() => getDhakaCurrentYear(), []);
  const [selectedYear, setSelectedYear] = useState(fallbackYear);
  const [copyingPrev, setCopyingPrev] = useState(false);

  const numericId = Number(employeeId);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["entitlementsData"],
    queryFn: getEntitlementsData,
    enabled: Boolean(canManage && Number.isFinite(numericId) && numericId > 0),
  });

  const activeYear = Number(data?.currentYear) || fallbackYear;

  useEffect(() => {
    if (data?.currentYear) {
      setSelectedYear(Number(data.currentYear));
    }
  }, [data?.currentYear]);

  const users = useMemo(() => (Array.isArray(data?.users) ? data.users : []), [data?.users]);
  const leaveTypes = useMemo(
    () => (Array.isArray(data?.leaveTypes) ? data.leaveTypes : []),
    [data?.leaveTypes]
  );
  const entitlements = useMemo(() => data?.entitlements || {}, [data?.entitlements]);
  const usage = useMemo(() => data?.usage || {}, [data?.usage]);

  const matchedUser = useMemo(
    () => users.find((u) => Number(u.id) === numericId) || null,
    [users, numericId]
  );

  const displayName = employeeName || matchedUser?.full_name || "—";
  const displayJoinDate = formatJoinDate(joiningDate || matchedUser?.joining_date);
  const displayWeeklyOff = weeklyOff || matchedUser?.weekly_off || "";

  const availableYears = useMemo(() => {
    const set = new Set([activeYear - 1, activeYear, activeYear + 1]);
    if (Array.isArray(data?.years)) {
      data.years.forEach((y) => {
        const n = Number(y);
        if (Number.isFinite(n)) set.add(n);
      });
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [data?.years, activeYear]);

  const prevYear = selectedYear - 1;

  const breakdown = useMemo(() => {
    const currentRows = Array.isArray(entitlements[numericId]?.[selectedYear])
      ? entitlements[numericId][selectedYear]
      : [];
    const prevRows = Array.isArray(entitlements[numericId]?.[prevYear])
      ? entitlements[numericId][prevYear]
      : [];
    const currentByType = new Map(currentRows.map((r) => [Number(r.leave_type_id), r]));
    const prevByType = new Map(prevRows.map((r) => [Number(r.leave_type_id), r]));

    return leaveTypes.map((lt) => {
      const tid = Number(lt.id);
      const current = currentByType.get(tid) || null;
      const prev = prevByType.get(tid) || null;
      const u = usage?.[numericId]?.[selectedYear]?.[tid];
      const used = Number(u?.used || 0);
      const pending = Number(u?.pending || 0);
      const quota = current ? Number(current.total_days) : null;
      const remaining = quota !== null ? Math.round((quota - used) * 2) / 2 : null;
      return {
        leave_type_id: tid,
        leave_type_name: lt.name,
        existing: current,
        quota,
        prevQuota: prev ? Number(prev.total_days) : null,
        used,
        pending,
        remaining,
      };
    });
  }, [entitlements, numericId, selectedYear, prevYear, leaveTypes, usage]);

  const totals = useMemo(
    () =>
      breakdown.reduce(
        (acc, row) => ({
          quota: acc.quota + (row.quota !== null ? row.quota : 0),
          used: acc.used + row.used,
          pending: acc.pending + row.pending,
          configuredCount: acc.configuredCount + (row.quota !== null ? 1 : 0),
        }),
        { quota: 0, used: 0, pending: 0, configuredCount: 0 }
      ),
    [breakdown]
  );

  const missingFromPrev = useMemo(
    () => breakdown.filter((row) => row.quota === null && row.prevQuota !== null),
    [breakdown]
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["entitlementsData"] });

  const addMutation = useMutation({
    mutationFn: addEntitlement,
    onSuccess: (res) => {
      Swal.fire(
        t("manageEntitlements.successTitle"),
        res?.message || t("manageEntitlements.addSuccess"),
        "success"
      );
      invalidate();
    },
    onError: (err) => {
      Swal.fire(
        t("manageEntitlements.errorTitle"),
        getApiError(err, t("manageEntitlements.addError")),
        "error"
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, total_days }) => updateEntitlement(id, total_days),
    onSuccess: (res) => {
      Swal.fire(
        t("manageEntitlements.successTitle"),
        res?.message || t("manageEntitlements.updateSuccess"),
        "success"
      );
      invalidate();
    },
    onError: (err) => {
      Swal.fire(
        t("manageEntitlements.errorTitle"),
        getApiError(err, t("manageEntitlements.updateError")),
        "error"
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEntitlement,
    onSuccess: (res) => {
      Swal.fire(
        t("manageEntitlements.successTitle"),
        res?.message || t("manageEntitlements.deleteSuccess"),
        "success"
      );
      invalidate();
    },
    onError: (err) => {
      Swal.fire(
        t("manageEntitlements.errorTitle"),
        getApiError(err, t("manageEntitlements.deleteError")),
        "error"
      );
    },
  });

  const isBusy =
    addMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    copyingPrev;

  const handleAdd = async (row) => {
    const result = await Swal.fire({
      title: t("manageEntitlements.profileAddTitle")
        .replace("{type}", row.leave_type_name)
        .replace("{year}", String(selectedYear)),
      input: "number",
      inputLabel: t("manageEntitlements.editInputLabel"),
      inputValue: row.prevQuota !== null ? String(row.prevQuota) : "",
      inputAttributes: { min: 0, max: 366, step: 0.5 },
      showCancelButton: true,
      confirmButtonText: t("manageEntitlements.addButton"),
      cancelButtonText: t("manageEntitlements.cancel"),
      inputValidator: (value) => {
        if (!isValidDays(value)) return t("manageEntitlements.editInvalid");
        return undefined;
      },
    });
    if (!result.isConfirmed) return;
    addMutation.mutate({
      user_id: numericId,
      leave_type_id: row.leave_type_id,
      year: selectedYear,
      total_days: Number(result.value),
    });
  };

  const handleEdit = async (row) => {
    if (!row.existing?.id) return;
    const result = await Swal.fire({
      title: t("manageEntitlements.editTitle"),
      text: `${row.leave_type_name} (${selectedYear})`,
      input: "number",
      inputLabel: t("manageEntitlements.editInputLabel"),
      inputValue: String(row.quota),
      inputAttributes: { min: 0, max: 366, step: 0.5 },
      showCancelButton: true,
      confirmButtonText: t("manageEntitlements.editLabel"),
      cancelButtonText: t("manageEntitlements.cancel"),
      inputValidator: (value) => {
        if (!isValidDays(value)) return t("manageEntitlements.editInvalid");
        return undefined;
      },
    });
    if (!result.isConfirmed) return;
    updateMutation.mutate({ id: row.existing.id, total_days: Number(result.value) });
  };

  const handleDelete = async (row) => {
    if (!row.existing?.id) return;
    const result = await Swal.fire({
      title: t("manageEntitlements.deleteTitle"),
      text: `${row.leave_type_name} (${selectedYear}) — ${t("manageEntitlements.deleteText")}`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: t("manageEntitlements.deleteConfirm"),
      cancelButtonText: t("manageEntitlements.cancel"),
    });
    if (!result.isConfirmed) return;
    deleteMutation.mutate(row.existing.id);
  };

  const handleCopyMissingFromPrev = async () => {
    if (!missingFromPrev.length || copyingPrev) return;
    setCopyingPrev(true);
    try {
      const results = await Promise.allSettled(
        missingFromPrev.map((row) =>
          addEntitlement({
            user_id: numericId,
            leave_type_id: row.leave_type_id,
            year: selectedYear,
            total_days: row.prevQuota,
          })
        )
      );
      const ok = results.filter((r) => r.status === "fulfilled").length;
      const fail = results.length - ok;
      await invalidate();
      if (fail === 0) {
        Swal.fire(
          t("manageEntitlements.successTitle"),
          t("manageEntitlements.profileCopyPrevSuccess")
            .replace("{year}", String(prevYear))
            .replace("{count}", String(ok)),
          "success"
        );
      } else {
        Swal.fire(
          t("manageEntitlements.errorTitle"),
          t("manageEntitlements.profileCopyPrevPartial")
            .replace("{ok}", String(ok))
            .replace("{fail}", String(fail)),
          ok > 0 ? "warning" : "error"
        );
      }
    } catch (err) {
      Swal.fire(
        t("manageEntitlements.errorTitle"),
        getApiError(err, t("manageEntitlements.profileCopyPrevError")),
        "error"
      );
    } finally {
      setCopyingPrev(false);
    }
  };

  if (!canManage) {
    return (
      <div className="ee-pane ee-fade">
        <div className="ee-notice">
          <i className="fas fa-lock" aria-hidden="true"></i>
          <div>
            <div className="ee-notice-title">{t("manageEntitlements.errorTitle")}</div>
            <p className="ee-notice-text">{t("manageEntitlements.accessDenied")}</p>
          </div>
        </div>
      </div>
    );
  }

  const remainingTotal = Math.round((totals.quota - totals.used) * 2) / 2;

  return (
    <div className="ee-pane ee-fade">
      <div className="elq-header">
        <div>
          <h2 className="ee-pane-title">{t("manageEntitlements.profileTabTitle")}</h2>
          <p className="ee-pane-sub">
            {t("manageEntitlements.profileTabSub").replace("{name}", displayName)}
          </p>
          {(displayJoinDate || displayWeeklyOff) && (
            <div className="elq-meta-row">
              {displayJoinDate && (
                <span>
                  {t("manageEntitlements.joinedLabel")}: <strong>{displayJoinDate}</strong>
                </span>
              )}
              {displayWeeklyOff && (
                <span>
                  {t("manageEntitlements.weeklyOffLabel")}: <strong>{displayWeeklyOff}</strong>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="elq-header-actions">
          <select
            className="me-select elq-year-select"
            aria-label={t("manageEntitlements.yearLabel")}
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="me-btn secondary"
            onClick={() => refetch()}
            disabled={isFetching || isBusy}
          >
            <i className={`fas fa-rotate ${isFetching ? "fa-spin" : ""}`} aria-hidden="true"></i>
            <span>{t("manageEntitlements.refresh")}</span>
          </button>
          <Link to="/manage-leaves?tab=entitlements" className="me-btn ghost elq-bulk-link">
            <i className="fas fa-layer-group" aria-hidden="true"></i>
            <span>{t("manageEntitlements.profileBulkLink")}</span>
          </Link>
        </div>
      </div>

      {isLoading ? (
        <div className="me-sk-list" aria-live="polite" aria-busy="true">
          <div className="me-sk-row"></div>
          <div className="me-sk-row"></div>
          <div className="me-sk-row"></div>
        </div>
      ) : error ? (
        <div className="me-error" role="alert">
          <i className="fas fa-circle-exclamation" aria-hidden="true"></i>
          <span>{getApiError(error, t("manageEntitlements.loadError"))}</span>
          <button type="button" className="me-btn secondary" onClick={() => refetch()}>
            {t("manageEntitlements.retry")}
          </button>
        </div>
      ) : (
        <>
          <div className="elq-kpi-strip">
            <div className="elq-kpi">
              <span className="elq-kpi-label">{t("manageEntitlements.profileConfiguredLabel")}</span>
              <span className="elq-kpi-val">
                {totals.configuredCount} / {breakdown.length}
              </span>
            </div>
            <div className="elq-kpi">
              <span className="elq-kpi-label">{t("manageEntitlements.colTotalDays")}</span>
              <span className="elq-kpi-val">
                {formatNum(totals.quota)} {t("manageEntitlements.daysUnit")}
              </span>
            </div>
            <div className="elq-kpi">
              <span className="elq-kpi-label">{t("manageEntitlements.colUsed")}</span>
              <span className="elq-kpi-val">
                {formatNum(totals.used)} {t("manageEntitlements.daysUnit")}
                {totals.pending > 0 && (
                  <span className="me-pending-note">
                    {t("manageEntitlements.pendingBadge").replace(
                      "{count}",
                      formatNum(totals.pending)
                    )}
                  </span>
                )}
              </span>
            </div>
            <div className="elq-kpi">
              <span className="elq-kpi-label">{t("manageEntitlements.profileRemainingLabel")}</span>
              <span
                className={`elq-kpi-val ${
                  remainingTotal < 0
                    ? "me-bal-neg"
                    : remainingTotal === 0
                    ? "me-bal-zero"
                    : "me-bal-ok"
                }`}
              >
                {formatNum(remainingTotal)} {t("manageEntitlements.daysUnit")}
              </span>
            </div>
          </div>

          {missingFromPrev.length > 0 && (
            <div className="elq-toolbar">
              <div className="me-inline-hint is-info elq-copy-banner">
                <span className="me-inline-hint-text">
                  <i className="fas fa-clock-rotate-left" aria-hidden="true"></i>
                  <span>
                    {t("manageEntitlements.profileCopyPrevBtn")
                      .replace("{year}", String(prevYear))
                      .replace("{count}", String(missingFromPrev.length))}
                  </span>
                </span>
                <button
                  type="button"
                  className="me-chip-btn is-active"
                  onClick={handleCopyMissingFromPrev}
                  disabled={isBusy}
                >
                  <i
                    className={`fas ${copyingPrev ? "fa-spinner fa-spin" : "fa-copy"}`}
                    aria-hidden="true"
                  ></i>
                  <span>{t("manageEntitlements.copySubmit")}</span>
                </button>
              </div>
            </div>
          )}

          {breakdown.length === 0 ? (
            <div className="me-empty">{t("manageEntitlements.profileNoLeaveTypes")}</div>
          ) : (
            <div className="elq-table-card">
              <div className="me-table-wrap">
                <table className="me-table">
                  <thead>
                    <tr>
                      <th>{t("manageEntitlements.colLeaveType")}</th>
                      <th className="is-right">{t("manageEntitlements.colTotalDays")}</th>
                      <th className="is-right">{t("manageEntitlements.colUsed")}</th>
                      <th className="is-right">{t("manageEntitlements.colRemaining")}</th>
                      <th className="is-right">
                        {t("manageEntitlements.colPrevYear").replace("{year}", String(prevYear))}
                      </th>
                      <th className="is-right">{t("manageEntitlements.colAction")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((row) => {
                      const balClass =
                        row.remaining === null
                          ? "me-muted-dash"
                          : row.remaining < 0
                          ? "me-bal-neg"
                          : row.remaining === 0
                          ? "me-bal-zero"
                          : "me-bal-ok";
                      return (
                        <tr key={row.leave_type_id}>
                          <td>
                            <span className="elq-type-name">{row.leave_type_name}</span>
                          </td>
                          <td className="is-right me-tabular">
                            {row.quota !== null ? (
                              <strong>
                                {formatNum(row.quota)} {t("manageEntitlements.daysUnit")}
                              </strong>
                            ) : (
                              <span className="me-not-set">{t("manageEntitlements.notSet")}</span>
                            )}
                          </td>
                          <td className="is-right me-tabular">
                            {formatNum(row.used)} {t("manageEntitlements.daysUnit")}
                            {row.pending > 0 && (
                              <span className="me-pending-note">
                                {t("manageEntitlements.pendingBadge").replace(
                                  "{count}",
                                  formatNum(row.pending)
                                )}
                              </span>
                            )}
                          </td>
                          <td className={`is-right me-tabular ${balClass}`}>
                            {row.remaining !== null
                              ? `${formatNum(row.remaining)} ${t("manageEntitlements.daysUnit")}`
                              : "—"}
                          </td>
                          <td className="is-right me-tabular">
                            {row.prevQuota !== null ? (
                              `${formatNum(row.prevQuota)} ${t("manageEntitlements.daysUnit")}`
                            ) : (
                              <span className="me-muted-dash">—</span>
                            )}
                          </td>
                          <td className="is-right">
                            <div className="me-row-actions">
                              {row.existing ? (
                                <>
                                  <button
                                    type="button"
                                    className="me-btn icon-edit"
                                    onClick={() => handleEdit(row)}
                                    disabled={isBusy}
                                    title={t("manageEntitlements.editLabel")}
                                    aria-label={`${t("manageEntitlements.editLabel")} ${row.leave_type_name}`}
                                  >
                                    <i className="fas fa-pen" aria-hidden="true"></i>
                                  </button>
                                  <button
                                    type="button"
                                    className="me-btn icon-delete"
                                    onClick={() => handleDelete(row)}
                                    disabled={isBusy}
                                    title={t("manageEntitlements.deleteLabel")}
                                    aria-label={`${t("manageEntitlements.deleteLabel")} ${row.leave_type_name}`}
                                  >
                                    <i className="fas fa-trash" aria-hidden="true"></i>
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="me-chip-btn"
                                  onClick={() => handleAdd(row)}
                                  disabled={isBusy}
                                >
                                  <i className="fas fa-plus" aria-hidden="true"></i>
                                  <span>{t("manageEntitlements.profileAddBtn")}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default EmployeeLeaveQuotaSection;
