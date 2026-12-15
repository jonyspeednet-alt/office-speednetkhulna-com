import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { confirmAction } from "../utils/confirm";
import { notify } from "../utils/notify";
import {
  getChannelUsers,
  addChannelUser,
  updateChannelUser,
  deleteChannelUser,
  getUserPayments,
  initMonthlyPayments,
  recordUserPayment,
  bulkRecordPayments,
  getCommissionSummary,
  generateCommission,
  adjustCommission,
  finalizeCommission,
  finalizeCommissionMonth,
  unfinalizeCommission,
  getCommissionHistory,
  recordCommissionPayment,
  getChannelStatement,
  importChannelData,
  downloadCommissionReport,
  listChannelProducts,
  importResellerProducts,
  getProductSummary,
  getUserProducts,
  saveUserProducts,
  getManualProductCharge,
  saveManualProductCharge,
  startMaximSync,
  getMaximSyncStatus,
  getMaximPrefill,
  saveMaximSuffix,
  getMaximHealth,
} from "../services/channelPartnerService";
import { getDhakaDateYmd } from "../utils/formatters";

const EMPTY_LIST = [];

export const useChannelPartner = (
  profileId,
  isChannel,
  onProfileRefresh,
  canViewFinancials = true,
  options = {},
) => {
  const { activeTab = "cp_profile", canWriteFinancials = false } = options;
  const queryClient = useQueryClient();

  const [cpMonth, setCpMonth] = useState(() => getDhakaDateYmd().slice(0, 7));
  const [cpUserSearch, setCpUserSearch] = useState("");
  const [showUserProducts, setShowUserProducts] = useState(null);
  const [userProductsUsage, setUserProductsUsage] = useState([]);
  const [userProductsLoading, setUserProductsLoading] = useState(false);
  const [savingUserProducts, setSavingUserProducts] = useState(false);
  const [importingCatalog, setImportingCatalog] = useState(false);
  const [lastImportResult, setLastImportResult] = useState(null);
  const [maximSyncing, setMaximSyncing] = useState(false);
  const [maximPrefillRows, setMaximPrefillRows] = useState([]);
  const [maximPrefillLoading, setMaximPrefillLoading] = useState(false);
  const [autoInitializing, setAutoInitializing] = useState(false);
  const [finalizingMonth, setFinalizingMonth] = useState(false);
  const autoInitTriedRef = useRef(new Set());

  // Modal states
  const [showAddUser, setShowAddUser] = useState(false);
  const [showEditUser, setShowEditUser] = useState(null);
  const [showCommissionPay, setShowCommissionPay] = useState(false);
  const [showAdjust, setShowAdjust] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showManualProductCharge, setShowManualProductCharge] = useState(false);

  // Form states
  const [newUser, setNewUser] = useState({
    user_name: "",
    user_id_code: "",
    phone: "",
    package_name: "",
    monthly_rate: "",
  });
  const [commPayForm, setCommPayForm] = useState({
    amount: "",
    payment_date: getDhakaDateYmd(),
    payment_method: "Cash",
    reference_no: "",
    note: "",
  });
  const [adjForm, setAdjForm] = useState({
    type: "adjustment",
    amount: "",
    note: "",
  });
  const [manualProductChargeForm, setManualProductChargeForm] = useState({
    amount: "",
    note: "",
  });
  const [manualProductChargeLoading, setManualProductChargeLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importMonth, setImportMonth] = useState(() => getDhakaDateYmd().slice(0, 7));
  const [confirmState, setConfirmAction] = useState(null);

  // Keep importMonth synced when user switches the primary month picker
  useEffect(() => {
    setImportMonth(cpMonth);
  }, [cpMonth]);

  const enabledBase = Boolean(profileId && isChannel);
  const enabledFinancial = Boolean(enabledBase && canViewFinancials);
  const isBillingTab =
    activeTab === "cp_billing" ||
    activeTab === "cp_collection" ||
    activeTab === "cp_commission";
  const isUsersOrProductsTab =
    activeTab === "cp_users" || activeTab === "cp_products";
  const isStatementTab = activeTab === "cp_statement";

  // 1. Users (lightweight, needed on profile/users/billing)
  const usersQuery = useQuery({
    queryKey: ["cp-users", profileId],
    queryFn: () => getChannelUsers(profileId),
    enabled: enabledBase,
    staleTime: 30_000,
  });

  // 2. Commission summary for selected month (used in header stats + billing)
  const commissionQuery = useQuery({
    queryKey: ["cp-commission", profileId, cpMonth],
    queryFn: () => getCommissionSummary(profileId, cpMonth),
    enabled: enabledFinancial,
    staleTime: 20_000,
  });

  // 3. Commission history (used in header "Pay Commission" + billing history)
  const historyQuery = useQuery({
    queryKey: ["cp-history", profileId],
    queryFn: () => getCommissionHistory(profileId),
    enabled: enabledFinancial,
    staleTime: 30_000,
  });

  // 4. Monthly user payments (only loaded when on billing/collection view)
  const paymentsQuery = useQuery({
    queryKey: ["cp-payments", profileId, cpMonth],
    queryFn: () => getUserPayments(profileId, cpMonth),
    enabled: enabledFinancial && isBillingTab,
    staleTime: 15_000,
  });

  // 5. Statement ledger (lazy-loaded only when Statement tab is open)
  const statementQuery = useQuery({
    queryKey: ["cp-statement", profileId],
    queryFn: () => getChannelStatement(profileId),
    enabled: enabledFinancial && isStatementTab,
    staleTime: 30_000,
  });

  // 6. Product summary & manual charge (loaded on Users & Products or Billing tabs)
  const productSummaryQuery = useQuery({
    queryKey: ["cp-product-summary", profileId, cpMonth],
    queryFn: () => getProductSummary(profileId, cpMonth),
    enabled: enabledFinancial && (isUsersOrProductsTab || isBillingTab),
    staleTime: 30_000,
  });

  const manualChargeQuery = useQuery({
    queryKey: ["cp-manual-product", profileId, cpMonth],
    queryFn: () => getManualProductCharge(profileId, cpMonth),
    enabled: enabledFinancial && isUsersOrProductsTab,
    staleTime: 30_000,
  });

  const catalogQuery = useQuery({
    queryKey: ["cp-product-catalog"],
    queryFn: () => listChannelProducts(true),
    enabled: enabledFinancial && isUsersOrProductsTab,
    staleTime: 120_000,
  });

  // 7. Maxim status & health (only on Users or Billing tabs)
  const maximStatusQuery = useQuery({
    queryKey: ["cp-maxim-status", profileId, cpMonth],
    queryFn: () => getMaximSyncStatus(profileId, cpMonth),
    enabled: enabledFinancial && (isUsersOrProductsTab || isBillingTab),
    staleTime: 30_000,
  });

  const maximHealthQuery = useQuery({
    queryKey: ["cp-maxim-health", profileId],
    queryFn: async () => {
      const res = await getMaximHealth(profileId);
      return Array.isArray(res?.rows) ? res.rows : [];
    },
    enabled: enabledFinancial && isBillingTab,
    staleTime: 60_000,
  });

  // Sync manual charge form state whenever query data updates
  useEffect(() => {
    if (manualChargeQuery.data) {
      setManualProductChargeForm({
        amount: manualChargeQuery.data.amount ?? "",
        note: manualChargeQuery.data.note || "",
      });
    } else if (manualChargeQuery.isFetched) {
      setManualProductChargeForm({ amount: "", note: "" });
    }
  }, [manualChargeQuery.data, manualChargeQuery.isFetched]);

  const cpUsers = Array.isArray(usersQuery.data) ? usersQuery.data : EMPTY_LIST;
  const cpUserPayments = Array.isArray(paymentsQuery.data)
    ? paymentsQuery.data
    : EMPTY_LIST;
  const cpCommission = commissionQuery.data || null;
  const cpHistory = Array.isArray(historyQuery.data) ? historyQuery.data : EMPTY_LIST;
  const cpStatement = Array.isArray(statementQuery.data)
    ? statementQuery.data
    : EMPTY_LIST;
  const cpProductSummary = productSummaryQuery.data || null;
  const cpProductCatalog = Array.isArray(catalogQuery.data)
    ? catalogQuery.data
    : EMPTY_LIST;
  const maximStatus = maximStatusQuery.data || null;
  const maximHealth = Array.isArray(maximHealthQuery.data)
    ? maximHealthQuery.data
    : EMPTY_LIST;

  const cpLoading =
    usersQuery.isLoading ||
    (enabledFinancial && commissionQuery.isLoading) ||
    (enabledFinancial && isBillingTab && paymentsQuery.isLoading);

  const currentMonthLog = useMemo(
    () => (cpHistory || []).find((h) => String(h.month) === String(cpMonth)) || null,
    [cpHistory, cpMonth],
  );

  // Granular cache invalidators
  const invalidateUsers = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cp-users", profileId] }),
      queryClient.invalidateQueries({ queryKey: ["resellers-list"] }),
    ]);
  }, [queryClient, profileId]);

  const invalidateBilling = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cp-payments", profileId, cpMonth] }),
      queryClient.invalidateQueries({ queryKey: ["cp-commission", profileId, cpMonth] }),
      queryClient.invalidateQueries({ queryKey: ["cp-history", profileId] }),
      queryClient.invalidateQueries({ queryKey: ["cp-statement", profileId] }),
      queryClient.invalidateQueries({ queryKey: ["resellers-list"] }),
    ]);
  }, [queryClient, profileId, cpMonth]);

  const invalidateProducts = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cp-product-summary", profileId, cpMonth] }),
      queryClient.invalidateQueries({ queryKey: ["cp-manual-product", profileId, cpMonth] }),
      queryClient.invalidateQueries({ queryKey: ["cp-commission", profileId, cpMonth] }),
      queryClient.invalidateQueries({ queryKey: ["cp-history", profileId] }),
    ]);
  }, [queryClient, profileId, cpMonth]);

  const loadChannelData = useCallback(async () => {
    await Promise.all([invalidateUsers(), invalidateBilling(), invalidateProducts()]);
  }, [invalidateUsers, invalidateBilling, invalidateProducts]);

  const loadUserPayments = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: ["cp-payments", profileId, cpMonth],
    });
  }, [queryClient, profileId, cpMonth]);

  const loadMaximStatus = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: ["cp-maxim-status", profileId, cpMonth],
    });
  }, [queryClient, profileId, cpMonth]);

  const loadMaximHealth = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: ["cp-maxim-health", profileId],
    });
  }, [queryClient, profileId]);

  const refreshProfile = useCallback(async () => {
    if (typeof onProfileRefresh === "function") {
      await onProfileRefresh();
    }
  }, [onProfileRefresh]);

  // Zero-friction auto-initialization of monthly bills when opening an empty, unlocked month
  useEffect(() => {
    if (!enabledFinancial || !canWriteFinancials || !isBillingTab) return;
    if (paymentsQuery.isLoading || paymentsQuery.isFetching) return;
    if (usersQuery.isLoading) return;
    if (cpUserPayments.length > 0) return;

    const hasActiveUsers = cpUsers.some(
      (u) => String(u.status || "active").toLowerCase() === "active",
    );
    if (!hasActiveUsers) return;
    if (cpCommission?.commission_status === "finalized") return;

    const key = `${profileId}:${cpMonth}`;
    if (autoInitTriedRef.current.has(key)) return;
    autoInitTriedRef.current.add(key);

    let cancelled = false;
    setAutoInitializing(true);
    initMonthlyPayments(profileId, cpMonth)
      .then(() => {
        if (!cancelled) {
          invalidateBilling();
        }
      })
      .catch(() => {
        // Silent fallback if month is locked or already initialized
      })
      .finally(() => {
        if (!cancelled) setAutoInitializing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    enabledFinancial,
    canWriteFinancials,
    isBillingTab,
    paymentsQuery.isLoading,
    paymentsQuery.isFetching,
    usersQuery.isLoading,
    cpUserPayments.length,
    cpUsers,
    cpCommission?.commission_status,
    profileId,
    cpMonth,
    invalidateBilling,
  ]);

  const loadMaximPrefill = async (monthOverride) => {
    if (!profileId || !isChannel) return [];
    setMaximPrefillLoading(true);
    try {
      const res = await getMaximPrefill(profileId, monthOverride || cpMonth);
      const rows = Array.isArray(res?.rows) ? res.rows : [];
      setMaximPrefillRows(rows);
      return rows;
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load Maxim prefill");
      return [];
    } finally {
      setMaximPrefillLoading(false);
    }
  };

  // --- User handlers ---
  const handleAddUser = async (e) => {
    e.preventDefault();
    try {
      await addChannelUser(profileId, newUser);
      setShowAddUser(false);
      setNewUser({
        user_name: "",
        user_id_code: "",
        phone: "",
        package_name: "",
        monthly_rate: "",
      });
      await invalidateUsers();
      await refreshProfile();
      toast.success("ইউজার সফলভাবে যোগ করা হয়েছে");
    } catch (err) {
      toast.error(err?.response?.data?.message || "ইউজার যোগ করা যায়নি");
    }
  };

  const handleEditUser = async (e) => {
    e.preventDefault();
    try {
      await updateChannelUser(profileId, showEditUser.id, showEditUser);
      setShowEditUser(null);
      await invalidateUsers();
      await refreshProfile();
      toast.success("ইউজারের তথ্য আপডেট হয়েছে");
    } catch (err) {
      toast.error(err?.response?.data?.message || "ইউজার আপডেট করা যায়নি");
    }
  };

  const handleDeleteUser = (userId) => {
    setConfirmAction({
      message: "এই ইউজারটি মুছে ফেলতে চান?",
      onConfirm: async () => {
        try {
          await deleteChannelUser(profileId, userId);
          await invalidateUsers();
          await invalidateBilling();
          await refreshProfile();
          toast.success("ইউজার মুছে ফেলা হয়েছে");
        } catch (err) {
          toast.error(err?.response?.data?.message || "ইউজার মুছে ফেলা যায়নি");
        }
      },
    });
  };

  // --- Payment handlers ---
  const handleInitPayments = async () => {
    const ok = await confirmAction({
      title: "সকল সক্রিয় ইউজারের চলতি মাসের বিল সিঙ্ক করবেন?",
    });
    if (!ok) return;
    try {
      await initMonthlyPayments(profileId, cpMonth);
      await invalidateBilling();
      notify.success("মাসিক বিল সফলভাবে সিঙ্ক হয়েছে");
    } catch (err) {
      notify.error(err?.response?.data?.message || "বিল সিঙ্ক করা যায়নি");
    }
  };

  const handleRecordPayment = async (userId, amount) => {
    const ok = await confirmAction({ title: `${amount} টাকা পেমেন্ট রেকর্ড করবেন?` });
    if (!ok) return;
    try {
      await recordUserPayment(profileId, {
        user_id: userId,
        month: cpMonth,
        amount_paid: amount,
        payment_date: getDhakaDateYmd(),
      });
      await invalidateBilling();
      notify.success("পেমেন্ট রেকর্ড হয়েছে");
    } catch (err) {
      notify.error(err?.response?.data?.message || "পেমেন্ট রেকর্ড করা যায়নি");
    }
  };

  const handleBulkFullPaid = () => {
    const unpaid = cpUserPayments.filter(
      (p) =>
        Number(
          p.deferred_amount ??
            Math.max(0, Number(p.amount_due || 0) - Number(p.amount_paid || 0)),
        ) > 0,
    );
    if (unpaid.length === 0) return;
    setConfirmAction({
      message: `${unpaid.length} জন বকেয়া ইউজারকে ফুল পেইড হিসেবে মার্ক করবেন?`,
      onConfirm: async () => {
        try {
          await bulkRecordPayments(
            profileId,
            cpMonth,
            unpaid.map((p) => ({
              user_id: p.user_id,
              amount_paid: Number(p.amount_due || p.monthly_rate || 0),
              payment_date: getDhakaDateYmd(),
            })),
          );
          await invalidateBilling();
          notify.success(`${unpaid.length} জন ইউজারের পেমেন্ট সম্পন্ন হয়েছে`);
        } catch (err) {
          notify.error(err?.response?.data?.message || "বাল্ক পেমেন্ট ব্যর্থ হয়েছে");
        }
      },
    });
  };

  // --- Commission handlers ---
  const handleGenerateCommission = async () => {
    try {
      await generateCommission(profileId, cpMonth);
      await invalidateBilling();
      toast.success("কমিশন হালনাগাদ করা হয়েছে");
    } catch (err) {
      toast.error(err?.response?.data?.message || "কমিশন হিসাব করা যায়নি");
    }
  };

  // Unified 1-click Finalize Month (auto-generates if needed + finalizes atomically)
  const handleFinalizeMonth = () => {
    setConfirmAction({
      message: `${cpMonth} মাসের কমিশন ফাইনালাইজ করবেন? ফাইনালাইজ হলে পেমেন্ট রেকর্ড ও PDF রিপোর্ট ডাউনলোড করা যাবে।`,
      onConfirm: async () => {
        setFinalizingMonth(true);
        try {
          await finalizeCommissionMonth(profileId, cpMonth);
          await invalidateBilling();
          notify.success(`${cpMonth} মাসের কমিশন ফাইনালাইজ হয়েছে`);
        } catch (err) {
          notify.error(err?.response?.data?.message || "ফাইনালাইজ করা যায়নি");
        } finally {
          setFinalizingMonth(false);
        }
      },
    });
  };

  const handleCommissionPayment = async (e) => {
    e.preventDefault();
    if (!commPayForm.commission_log_id) {
      toast.error("কমিশন পেমেন্টের আগে একটি ফাইনালাইজড মাস নির্বাচন করুন।");
      return;
    }
    try {
      await recordCommissionPayment(profileId, {
        commission_log_id: commPayForm.commission_log_id,
        amount: Number(commPayForm.amount),
        payment_method: commPayForm.payment_method,
        payment_date: commPayForm.payment_date,
        reference_no: commPayForm.reference_no,
        note: commPayForm.note,
      });
      setShowCommissionPay(false);
      setCommPayForm({
        commission_log_id: null,
        commission_month: "",
        closing_balance: 0,
        amount: "",
        payment_date: getDhakaDateYmd(),
        payment_method: "Cash",
        reference_no: "",
        note: "",
      });
      await invalidateBilling();
      toast.success("কমিশন পেমেন্ট সফলভাবে রেকর্ড হয়েছে");
    } catch (err) {
      toast.error(err?.response?.data?.message || "কমিশন পেমেন্ট সেভ করা যায়নি");
    }
  };

  const handleAdjustment = async (e) => {
    e.preventDefault();
    const ok = await confirmAction({
      title: "কমিশন অ্যাডজাস্টমেন্ট/কর্তন প্রয়োগ করবেন?",
      danger: true,
    });
    if (!ok) return;
    try {
      await adjustCommission(profileId, showAdjust.id, adjForm);
      setShowAdjust(false);
      setAdjForm({ type: "adjustment", amount: "", note: "" });
      await invalidateBilling();
      notify.success("অ্যাডজাস্টমেন্ট সফলভাবে সংরক্ষিত হয়েছে");
    } catch (err) {
      notify.error(err?.response?.data?.message || "অ্যাডজাস্টমেন্ট ব্যর্থ হয়েছে");
    }
  };

  const handleFinalize = (logId) => {
    setConfirmAction({
      message: "এই মাসের কমিশন ফাইনালাইজ করবেন?",
      onConfirm: async () => {
        try {
          await finalizeCommission(profileId, logId);
          await invalidateBilling();
          notify.success("কমিশন ফাইনালাইজ হয়েছে");
        } catch (err) {
          notify.error(err?.response?.data?.message || "ফাইনালাইজ ব্যর্থ হয়েছে");
        }
      },
    });
  };

  const handleUnfinalize = (logId) => {
    setConfirmAction({
      message: "আন-ফাইনালাইজ করলে আবার পরিবর্তন করা যাবে। নিশ্চিত?",
      onConfirm: async () => {
        try {
          await unfinalizeCommission(profileId, logId);
          await invalidateBilling();
          toast.success("কমিশন আন-ফাইনালাইজ করা হয়েছে");
        } catch (err) {
          toast.error(err?.response?.data?.message || "আন-ফাইনালাইজ ব্যর্থ হয়েছে");
        }
      },
    });
  };

  // Direct PDF settlement report download — no separate reconciliation required
  const handleDownloadReport = async (log) => {
    if (!log?.id) {
      toast.error("রিপোর্ট ডাউনলোডের জন্য আগে কমিশন ফাইনালাইজ বা জেনারেট করুন।");
      return;
    }
    try {
      await downloadCommissionReport(profileId, log.id, log.month);
    } catch (err) {
      toast.error(
        err?.response?.data?.message || "সেটেলমেন্ট রিপোর্ট ডাউনলোড করা যায়নি",
      );
    }
  };

  // --- Maxim & Import handlers ---
  const handleMaximSync = async (suffixOverride) => {
    if (!profileId) return;
    setMaximSyncing(true);
    try {
      const month = cpMonth;
      await startMaximSync(profileId, month, suffixOverride || undefined);
      toast.success("Maxim সিঙ্ক শুরু হয়েছে — সম্পন্ন হলে জানানো হবে");
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        try {
          const st = await getMaximSyncStatus(profileId, month);
          queryClient.setQueryData(["cp-maxim-status", profileId, month], st);
          if (st?.log?.status === "completed") {
            toast.success(
              `Maxim সিঙ্ক সম্পন্ন! পেমেন্ট: ${st.log.rows_payments}, কাস্টমার: ${st.log.rows_customers}`,
            );
            await loadMaximPrefill(month);
            await loadMaximHealth();
            break;
          }
          if (st?.log?.status === "failed") {
            toast.error(`Maxim সিঙ্ক ব্যর্থ: ${st.log.error || ""}`.slice(0, 200));
            break;
          }
        } catch {
          break;
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Maxim সিঙ্ক শুরু করা যায়নি");
    } finally {
      setMaximSyncing(false);
    }
  };

  const handleSaveMaximSuffix = async (suffix) => {
    try {
      const res = await saveMaximSuffix(profileId, suffix);
      toast.success("Maxim suffix সংরক্ষিত হয়েছে");
      await loadMaximStatus();
      await refreshProfile();
      return res;
    } catch (err) {
      toast.error(err?.response?.data?.message || "Suffix সেভ করা যায়নি");
      throw err;
    }
  };

  const handleImport = async (customFile = null) => {
    setImporting(true);
    try {
      const res = await importChannelData(
        profileId,
        importMonth,
        customFile || importFile,
      );
      toast.success(
        `ইমপোর্ট সফল! মোট: ${res.total}, নতুন: ${res.created}, আপডেট: ${res.updated}, স্কিপ: ${res.skipped || 0}`,
      );
      setShowImport(false);
      setImportFile(null);
      await Promise.all([invalidateUsers(), invalidateBilling(), loadMaximHealth()]);
      await refreshProfile();
    } catch (err) {
      toast.error(err?.response?.data?.message || "ইমপোর্ট ব্যর্থ হয়েছে।");
    } finally {
      setImporting(false);
    }
  };

  const openCommissionPayment = (log) => {
    const target =
      log ||
      (cpHistory || []).find(
        (h) => h.status === "finalized" && Number(h.closing_balance || 0) > 0,
      );
    if (!target) {
      toast.error("পরিশোধযোগ্য কোনো ফাইনালাইজড কমিশন পাওয়া যায়নি");
      return;
    }
    setCommPayForm({
      commission_log_id: target.id,
      commission_month: target.month || "",
      closing_balance: Number(target.closing_balance || 0),
      amount: target.closing_balance
        ? String(Number(target.closing_balance || 0))
        : "",
      payment_date: getDhakaDateYmd(),
      payment_method: "Cash",
      reference_no: "",
      note: "",
    });
    setShowCommissionPay(true);
  };

  // --- Product handlers ---
  const handleImportCatalog = async (fileOrEvent) => {
    let file = null;
    if (fileOrEvent instanceof File) {
      file = fileOrEvent;
    } else {
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept =
          ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        input.onchange = async (e) => {
          const f = e.target.files?.[0];
          if (!f) {
            resolve();
            return;
          }
          await doImport(f);
          resolve();
        };
        input.click();
      });
    }
    if (file) await doImport(file);

    async function doImport(f) {
      setImportingCatalog(true);
      try {
        const res = await importResellerProducts(profileId, cpMonth, f);
        await queryClient.invalidateQueries({ queryKey: ["cp-product-catalog"] });

        let msg = "";
        if (res.type === "partner_total") {
          msg = `প্রোডাক্ট চার্জ ইমপোর্ট সফল! মোট: ${res.amount || 0} ৳`;
          setLastImportResult({
            created: res.catalog_created || 0,
            updated: res.catalog_updated || 0,
            skipped: 0,
            total: res.total_rows || 0,
            amount: res.amount,
            type: "partner_total",
          });
        } else {
          msg = `ক্যাটালগ ইমপোর্ট: ${res.created || 0} নতুন, ${res.updated || 0} আপডেট`;
          setLastImportResult({
            created: res.created || 0,
            updated: res.updated || 0,
            skipped: res.skipped || 0,
            total: res.total || 0,
          });
        }

        toast.success(msg);
        await invalidateProducts();
      } catch (err) {
        const errMsg =
          err?.response?.data?.message || err?.message || "প্রোডাক্ট ইমপোর্ট ব্যর্থ";
        toast.error(errMsg);
        setLastImportResult(null);
      } finally {
        setImportingCatalog(false);
      }
    }
  };

  const handleEditUserProducts = async (user) => {
    setShowUserProducts(user);
    setUserProductsLoading(true);
    setUserProductsUsage([]);
    try {
      const data = await getUserProducts(profileId, user.id, cpMonth);
      if (Array.isArray(data?.catalog) && data.catalog.length) {
        queryClient.setQueryData(["cp-product-catalog"], data.catalog);
      }
      setUserProductsUsage(data?.usage || []);
    } catch (err) {
      toast.error(err?.response?.data?.message || "ইউজারের প্রোডাক্ট লোড করা যায়নি");
      setShowUserProducts(null);
    } finally {
      setUserProductsLoading(false);
    }
  };

  const closeUserProductsModal = () => {
    setShowUserProducts(null);
    setUserProductsUsage([]);
  };

  const handleSaveUserProducts = async ({ month, items }) => {
    if (!showUserProducts?.id) return;
    setSavingUserProducts(true);
    try {
      await saveUserProducts(profileId, showUserProducts.id, { month, items });
      closeUserProductsModal();
      await invalidateProducts();
      toast.success("প্রোডাক্ট অ্যাসাইনমেন্ট সংরক্ষিত হয়েছে");
    } catch (err) {
      toast.error(err?.response?.data?.message || "প্রোডাক্ট সেভ করা যায়নি");
    } finally {
      setSavingUserProducts(false);
    }
  };

  const handleSaveManualProductCharge = async (e) => {
    e.preventDefault();
    setManualProductChargeLoading(true);
    try {
      await saveManualProductCharge(profileId, {
        month: cpMonth,
        amount: manualProductChargeForm.amount,
        note: manualProductChargeForm.note,
      });
      toast.success("ম্যানুয়াল প্রোডাক্ট চার্জ সংরক্ষিত হয়েছে");
      setShowManualProductCharge(false);
      await invalidateProducts();
      await refreshProfile();
    } catch (error) {
      toast.error(
        error?.response?.data?.error || "ম্যানুয়াল প্রোডাক্ট চার্জ সেভ করা যায়নি",
      );
    } finally {
      setManualProductChargeLoading(false);
    }
  };

  const executeConfirm = async () => {
    if (confirmState?.onConfirm) {
      await confirmState.onConfirm();
    }
    setConfirmAction(null);
  };

  return {
    cpUsers,
    cpMonth,
    setCpMonth,
    cpUserPayments,
    cpCommission,
    cpHistory,
    cpStatement,
    cpLoading,
    autoInitializing,
    finalizingMonth,
    currentMonthLog,
    cpUserSearch,
    setCpUserSearch,
    cpProductSummary,
    cpProductCatalog,
    showUserProducts,
    setShowUserProducts,
    userProductsUsage,
    userProductsLoading,
    savingUserProducts,
    importingCatalog,
    lastImportResult,
    setLastImportResult,
    loadChannelData,
    loadUserPayments,
    // Modal states
    showAddUser,
    setShowAddUser,
    showEditUser,
    setShowEditUser,
    showCommissionPay,
    setShowCommissionPay,
    showAdjust,
    setShowAdjust,
    showImport,
    setShowImport,
    // Form states
    newUser,
    setNewUser,
    commPayForm,
    setCommPayForm,
    adjForm,
    setAdjForm,
    importing,
    importFile,
    setImportFile,
    importMonth,
    setImportMonth,
    // Handlers
    handleAddUser,
    handleEditUser,
    handleDeleteUser,
    handleInitPayments,
    handleRecordPayment,
    handleBulkFullPaid,
    handleGenerateCommission,
    handleFinalizeMonth,
    handleCommissionPayment,
    handleAdjustment,
    handleFinalize,
    handleUnfinalize,
    handleImport,
    handleDownloadReport,
    maximSyncing,
    maximStatus,
    maximPrefillRows,
    maximPrefillLoading,
    maximHealth,
    maximHealthLoading: maximHealthQuery.isLoading || maximHealthQuery.isFetching,
    loadMaximHealth,
    loadMaximStatus,
    loadMaximPrefill,
    handleMaximSync,
    handleSaveMaximSuffix,
    openCommissionPayment,
    handleImportCatalog,
    handleEditUserProducts,
    handleSaveUserProducts,
    closeUserProductsModal,
    showManualProductCharge,
    setShowManualProductCharge,
    manualProductChargeForm,
    setManualProductChargeForm,
    manualProductChargeLoading,
    handleSaveManualProductCharge,
    confirmAction: confirmState,
    setConfirmAction,
    executeConfirm,
  };
};
