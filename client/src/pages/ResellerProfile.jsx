import React, { useCallback, useState, useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Tooltip,
  Legend,
} from "chart.js";

// Custom hooks
import { useResellerProfile } from "../hooks/useResellerProfile";
import { useChannelPartner } from "../hooks/useChannelPartner";

// Core components
import ProfileHeader from "../components/ResellerProfile/ProfileHeader";
import ProfileStats from "../components/ResellerProfile/ProfileStats";
import ProfileDetails from "../components/ResellerProfile/ProfileDetails";

// Tab components
import BandwidthTab from "../components/ResellerProfile/Tabs/BandwidthTab";
import StatementTab from "../components/ResellerProfile/Tabs/StatementTab";
import LifetimeReportTab from "../components/ResellerProfile/Tabs/LifetimeReportTab";
import OnboardingTab from "../components/ResellerProfile/Tabs/OnboardingTab";

// Channel Partner components
import UsersTab from "../components/ResellerProfile/ChannelPartner/UsersTab";
import MonthlyBillingTab from "../components/ResellerProfile/ChannelPartner/MonthlyBillingTab";
import CPStatementTab from "../components/ResellerProfile/ChannelPartner/CPStatementTab";
import RealIPTab from "../components/ResellerProfile/ChannelPartner/RealIPTab";

// Modal components
import PaymentModal from "../components/ResellerProfile/Modals/PaymentModal";
import DiscountModal from "../components/ResellerProfile/Modals/DiscountModal";
import ProductChargeModal from "../components/ResellerProfile/Modals/ProductChargeModal";
import EditProfileModal from "../components/ResellerProfile/Modals/EditProfileModal";
import RateChangeModal from "../components/ResellerProfile/Modals/RateChangeModal";
import BillHistoryModal from "../components/ResellerProfile/Modals/BillHistoryModal";
import AddUserModal from "../components/ResellerProfile/Modals/AddUserModal";
import EditUserModal from "../components/ResellerProfile/Modals/EditUserModal";
import CommissionPaymentModal from "../components/ResellerProfile/Modals/CommissionPaymentModal";
import AdjustmentModal from "../components/ResellerProfile/Modals/AdjustmentModal";
import ImportModal from "../components/ResellerProfile/Modals/ImportModal";
import UserProductsModal from "../components/ResellerProfile/Modals/UserProductsModal";
import ConfirmDialog from "../components/ResellerProfile/ConfirmDialog";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Tooltip,
  Legend,
);

const LEGACY_CP_TAB_MAP = {
  cp_realip: "cp_profile",
  cp_products: "cp_users",
  cp_collection: "cp_billing",
  cp_commission: "cp_billing",
};

const normalizeTabParam = (tab) => LEGACY_CP_TAB_MAP[tab] || tab || "profile";

const ResellerProfile = () => {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const profileId = id || searchParams.get("id");
  const initialRawTab = searchParams.get("tab") || "profile";

  const [activeTab, setActiveTab] = useState(() =>
    normalizeTabParam(initialRawTab),
  );
  const [billingSubView, setBillingSubView] = useState(() =>
    initialRawTab === "cp_commission" ? "commission" : "collection",
  );
  const [openProductsPanel, setOpenProductsPanel] = useState(
    () => initialRawTab === "cp_products",
  );

  const switchTab = useCallback(
    (tab) => {
      const normalized = normalizeTabParam(tab);
      if (tab === "cp_commission") setBillingSubView("commission");
      else if (tab === "cp_collection") setBillingSubView("collection");
      if (tab === "cp_products") setOpenProductsPanel(true);

      setActiveTab(normalized);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", normalized);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Sync if URL query param changes externally (e.g. clicking quick links)
  useEffect(() => {
    const raw = searchParams.get("tab");
    if (!raw) return;
    if (raw === "cp_commission") setBillingSubView("commission");
    else if (raw === "cp_collection") setBillingSubView("collection");
    if (raw === "cp_products") setOpenProductsPanel(true);
    const normalized = normalizeTabParam(raw);
    if (normalized !== activeTab) {
      setActiveTab(normalized);
    }
  }, [searchParams, activeTab]);

  // Use custom hooks
  const {
    data,
    loadError,
    refreshing,
    saving,
    load,
    showPay,
    setShowPay,
    showDiscount,
    setShowDiscount,
    showEdit,
    setShowEdit,
    showBillHistory,
    setShowBillHistory,
    showRateChange,
    setShowRateChange,
    paymentSaving,
    discountSaving,
    productChargeSaving,
    paymentAmount,
    setPaymentAmount,
    paymentDate,
    setPaymentDate,
    paymentMethod,
    setPaymentMethod,
    paymentNote,
    setPaymentNote,
    submitPayment,
    discountAmount,
    setDiscountAmount,
    discountDate,
    setDiscountDate,
    discountNote,
    setDiscountNote,
    submitDiscount,
    showProductCharge,
    setShowProductCharge,
    productChargeAmount,
    setProductChargeAmount,
    productChargeDate,
    setProductChargeDate,
    productChargeNote,
    setProductChargeNote,
    submitProductCharge,
    editForm,
    setEditForm,
    saveProfile,
    rateChangeForm,
    setRateChangeForm,
    rateChangeSaving,
    rateChangeLogs,
    openRateChangeModal,
    submitRateChange,
  } = useResellerProfile(profileId);

  const isChannel = data?.reseller?.partner_type === "channel_partner";
  const canViewFinancials = Boolean(data?.permissions?.can_view_financials);
  const canWriteFinancials = Boolean(data?.permissions?.can_add_payment);

  const {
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
    maximHealthLoading,
    loadMaximPrefill,
    handleMaximSync,
    handleSaveMaximSuffix,
    openCommissionPayment,
    cpProductSummary,
    cpProductCatalog,
    showUserProducts,
    userProductsUsage,
    userProductsLoading,
    savingUserProducts,
    importingCatalog,
    lastImportResult,
    setLastImportResult,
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
    confirmAction,
    setConfirmAction,
    executeConfirm,
  } = useChannelPartner(profileId, isChannel, load, canViewFinancials, {
    activeTab,
    canWriteFinancials,
  });

  // Auto-switch & guard tab based on partner type and permissions
  useEffect(() => {
    if (!data) return;
    const type = data.reseller?.partner_type;
    const perms = data.permissions || {};
    const cpOnlyTabs = [
      "cp_profile",
      "cp_realip",
      "cp_users",
      "cp_billing",
      "cp_collection",
      "cp_products",
      "cp_commission",
      "cp_statement",
    ];
    const cpFinancialTabs = [
      "cp_billing",
      "cp_collection",
      "cp_products",
      "cp_commission",
      "cp_statement",
    ];
    const nonCpTabs = ["profile", "bandwidth", "statement", "lifetime_report"];

    if (type === "channel_partner") {
      if (LEGACY_CP_TAB_MAP[activeTab]) {
        switchTab(activeTab);
      } else if (nonCpTabs.includes(activeTab)) {
        switchTab("cp_profile");
      } else if (
        cpFinancialTabs.includes(activeTab) &&
        !perms.can_view_financials
      ) {
        switchTab("cp_profile");
      }
    } else {
      if (cpOnlyTabs.includes(activeTab)) {
        switchTab("profile");
      } else if (activeTab === "statement" && !perms.can_view_financials) {
        switchTab("profile");
      } else if (
        activeTab === "lifetime_report" &&
        !(perms.can_view_lifetime_report ?? perms.can_view_financials)
      ) {
        switchTab("profile");
      }
    }
  }, [data, activeTab, switchTab]);

  if (loadError) {
    return (
      <div className="container-fluid py-4 reseller-page">
        <div className="rp-error-panel" role="alert">
          <i className="fas fa-exclamation-triangle rp-error-icon" aria-hidden="true" />
          <div className="rp-error-title">প্রোফাইল লোড করা যায়নি</div>
          <div className="rp-error-sub">{loadError}</div>
          <div className="rp-error-actions">
            <button
              type="button"
              className="rp-btn rp-btn-primary"
              onClick={load}
            >
              <i className="fas fa-sync-alt" aria-hidden="true" />
              <span>আবার চেষ্টা করুন</span>
            </button>
            <a href="/reseller-list" className="rp-btn rp-btn-ghost">
              <i className="fas fa-arrow-left" aria-hidden="true" />
              <span>পার্টনার তালিকায় ফিরুন</span>
            </a>
          </div>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="container-fluid py-4 reseller-page rp-loading-page">
        <div className="spinner-border text-primary" role="status" aria-hidden="true" />
        <span>পার্টনারের প্রোফাইল লোড হচ্ছে...</span>
      </div>
    );
  }

  const can = data?.permissions || {};
  const canViewLifetime = Boolean(
    can.can_view_lifetime_report ?? can.can_view_financials,
  );
  const reseller = data?.reseller || {};
  const partners = data?.partners || [];
  const stats = data?.stats || {};
  const recentRequests = data?.recent_requests || [];
  const statementItems = data?.statement_items || [];
  const billHistory = data?.bill_history || [];

  return (
    <div className="container-fluid py-3 reseller-page">
      {!isChannel && stats.pending_bill_warning && (
        <div className="rp-warning-banner mb-3" role="status">
          <i className="fas fa-exclamation-triangle" aria-hidden="true" />
          <span>{stats.pending_bill_warning}</span>
        </div>
      )}

      <ProfileHeader
        reseller={reseller}
        can={can}
        isChannel={isChannel}
        refreshing={refreshing}
        onRefresh={load}
        onPaymentClick={() => setShowPay(true)}
        onDiscountClick={() => setShowDiscount(true)}
        onProductChargeClick={() => setShowProductCharge(true)}
        onCommissionPayClick={() => openCommissionPayment()}
      />

      <ProfileStats
        isChannel={isChannel}
        can={can}
        stats={stats}
        reseller={reseller}
        cpCommission={cpCommission}
        cpLoading={cpLoading}
        onBillHistoryClick={() => setShowBillHistory(true)}
      />

      <div className="card rp-tabs-card">
        <div className="card-header rp-tabs-header">
          <div className="d-flex flex-column flex-sm-row align-items-stretch align-items-sm-center gap-2">
            <ul className="nav rp-tabs-scroll flex-nowrap mb-0" role="tablist">
              {reseller.partner_type !== "channel_partner" && (
                <>
                  <li className="nav-item">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "profile"}
                      className={`nav-link ${activeTab === "profile" ? "active" : ""}`}
                      onClick={() => switchTab("profile")}
                    >
                      প্রোফাইল
                    </button>
                  </li>
                  <li className="nav-item">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "bandwidth"}
                      className={`nav-link ${activeTab === "bandwidth" ? "active" : ""}`}
                      onClick={() => switchTab("bandwidth")}
                    >
                      ব্যান্ডউইথ
                      {recentRequests.some(
                        (req) =>
                          String(req.admin_status || "pending").toLowerCase() ===
                          "pending",
                      ) && (
                        <span className="rp-tab-badge">
                          {
                            recentRequests.filter(
                              (req) =>
                                String(
                                  req.admin_status || "pending",
                                ).toLowerCase() === "pending",
                            ).length
                          }
                        </span>
                      )}
                    </button>
                  </li>
                </>
              )}
              {isChannel && (
                <li className="nav-item">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "cp_profile"}
                    className={`nav-link ${activeTab === "cp_profile" ? "active" : ""}`}
                    onClick={() => switchTab("cp_profile")}
                  >
                    প্রোফাইল
                  </button>
                </li>
              )}
              {isChannel && (
                <li className="nav-item">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "cp_users"}
                    className={`nav-link ${activeTab === "cp_users" ? "active" : ""}`}
                    onClick={() => switchTab("cp_users")}
                  >
                    ইউজার ও প্রোডাক্ট
                  </button>
                </li>
              )}
              {isChannel && can.can_view_financials && (
                <li className="nav-item">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "cp_billing"}
                    className={`nav-link ${activeTab === "cp_billing" ? "active" : ""}`}
                    onClick={() => switchTab("cp_billing")}
                  >
                    মাসিক বিল ও কমিশন
                  </button>
                </li>
              )}
              {isChannel && can.can_view_financials && (
                <li className="nav-item">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "cp_statement"}
                    className={`nav-link ${activeTab === "cp_statement" ? "active" : ""}`}
                    onClick={() => switchTab("cp_statement")}
                  >
                    স্টেটমেন্ট
                  </button>
                </li>
              )}
              {!isChannel && can.can_view_financials && (
                <li className="nav-item">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "statement"}
                    className={`nav-link ${activeTab === "statement" ? "active" : ""}`}
                    onClick={() => switchTab("statement")}
                  >
                    স্টেটমেন্ট
                  </button>
                </li>
              )}
              {!isChannel && canViewLifetime && (
                <li className="nav-item">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "lifetime_report"}
                    className={`nav-link ${activeTab === "lifetime_report" ? "active" : ""}`}
                    onClick={() => switchTab("lifetime_report")}
                  >
                    <i className="fas fa-chart-column me-1" aria-hidden="true" />
                    লাইফটাইম রিপোর্ট
                  </button>
                </li>
              )}
              <li className="nav-item">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "onboarding"}
                  className={`nav-link ${activeTab === "onboarding" ? "active" : ""}`}
                  onClick={() => switchTab("onboarding")}
                >
                  <i className="fas fa-handshake me-1" aria-hidden="true" />
                  অনবোর্ডিং
                </button>
              </li>
            </ul>
            {isChannel &&
              can.can_view_financials &&
              ["cp_users", "cp_billing"].includes(activeTab) && (
                <div className="ms-sm-auto align-self-start align-self-sm-center mb-2 mb-sm-0">
                  <div className="rp-month-picker">
                    <i className="far fa-calendar-alt" aria-hidden="true" />
                    <input
                      type="month"
                      value={cpMonth}
                      onChange={(e) => setCpMonth(e.target.value)}
                      aria-label="Select month"
                    />
                  </div>
                </div>
              )}
          </div>
        </div>

        <div className="card-body p-0">
          {activeTab === "profile" &&
            reseller.partner_type !== "channel_partner" && (
              <ProfileDetails
                reseller={reseller}
                partners={partners}
                can={can}
                onEditClick={() => setShowEdit(true)}
              />
            )}

          {activeTab === "bandwidth" && !isChannel && (
            <BandwidthTab
              reseller={reseller}
              can={can}
              rateChangeLogs={rateChangeLogs}
              recentRequests={recentRequests}
              onRateChangeClick={openRateChangeModal}
            />
          )}

          {activeTab === "statement" && can.can_view_financials && (
            <StatementTab statementItems={statementItems} />
          )}

          {activeTab === "lifetime_report" && canViewLifetime && (
            <LifetimeReportTab resellerId={profileId} />
          )}

          {activeTab === "onboarding" && (
            <OnboardingTab resellerId={profileId} />
          )}

          {activeTab === "cp_profile" && isChannel && (
            <>
              <ProfileDetails
                reseller={reseller}
                partners={partners}
                can={can}
                onEditClick={() => setShowEdit(true)}
              />
              <RealIPTab reseller={reseller} can={can} inline />
            </>
          )}

          {activeTab === "cp_users" && isChannel && (
            <UsersTab
              cpUsers={cpUsers}
              cpMonth={cpMonth}
              cpUserSearch={cpUserSearch}
              setCpUserSearch={setCpUserSearch}
              canViewFinancials={canViewFinancials}
              canWriteFinancials={canWriteFinancials}
              cpProductSummary={cpProductSummary}
              cpProductCatalog={cpProductCatalog}
              onAddUser={() => {
                setNewUser({
                  user_name: "",
                  user_id_code: "",
                  phone: "",
                  package_name: "",
                  monthly_rate: "",
                });
                setShowAddUser(true);
              }}
              onEditUser={(user) => setShowEditUser(user)}
              onDeleteUser={handleDeleteUser}
              onMaximSync={handleMaximSync}
              maximSyncing={maximSyncing}
              maximStatus={maximStatus}
              onEditUserProducts={handleEditUserProducts}
              onImportCatalog={handleImportCatalog}
              importingCatalog={importingCatalog}
              lastImportResult={lastImportResult}
              onClearImportResult={() => setLastImportResult(null)}
              showManualProductCharge={showManualProductCharge}
              setShowManualProductCharge={setShowManualProductCharge}
              manualProductChargeForm={manualProductChargeForm}
              setManualProductChargeForm={setManualProductChargeForm}
              manualProductChargeLoading={manualProductChargeLoading}
              handleSaveManualProductCharge={handleSaveManualProductCharge}
              defaultShowProductsPanel={openProductsPanel}
            />
          )}

          {activeTab === "cp_billing" &&
            isChannel &&
            can.can_view_financials && (
              <MonthlyBillingTab
                cpMonth={cpMonth}
                cpUserPayments={cpUserPayments}
                cpCommission={cpCommission}
                cpHistory={cpHistory}
                currentMonthLog={currentMonthLog}
                autoInitializing={autoInitializing}
                finalizingMonth={finalizingMonth}
                canWriteFinancials={canWriteFinancials}
                initialSubView={billingSubView}
                onInitPayments={handleInitPayments}
                onRecordPayment={handleRecordPayment}
                onBulkFullPaid={handleBulkFullPaid}
                onImportClick={() => setShowImport(true)}
                onMaximSync={handleMaximSync}
                maximSyncing={maximSyncing}
                maximStatus={maximStatus}
                maximSuffix={data?.reseller?.maxim_suffix || ""}
                onSaveMaximSuffix={handleSaveMaximSuffix}
                maximHealth={maximHealth}
                maximHealthLoading={maximHealthLoading}
                onGenerateCommission={handleGenerateCommission}
                onFinalizeMonth={handleFinalizeMonth}
                onCommissionPayment={(log) => {
                  setCommPayForm({
                    commission_log_id: log?.id || null,
                    commission_month: log?.month || "",
                    closing_balance: Number(log?.closing_balance || 0),
                    amount: log?.closing_balance
                      ? String(Number(log.closing_balance || 0))
                      : "",
                    payment_date: paymentDate,
                    payment_method: "Cash",
                    reference_no: "",
                    note: "",
                  });
                  setShowCommissionPay(true);
                }}
                onAdjustment={(log) => {
                  setAdjForm({ type: "adjustment", amount: "", note: "" });
                  setShowAdjust(log);
                }}
                onFinalize={handleFinalize}
                onUnfinalize={handleUnfinalize}
                onDownloadReport={handleDownloadReport}
              />
            )}

          {activeTab === "cp_statement" &&
            isChannel &&
            can.can_view_financials && (
              <CPStatementTab cpStatement={cpStatement} />
            )}
        </div>
      </div>

      {/* Modals */}
      {showPay && (
        <PaymentModal
          saving={paymentSaving}
          paymentAmount={paymentAmount}
          setPaymentAmount={setPaymentAmount}
          paymentDate={paymentDate}
          setPaymentDate={setPaymentDate}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          paymentNote={paymentNote}
          setPaymentNote={setPaymentNote}
          onSubmit={submitPayment}
          onClose={() => setShowPay(false)}
        />
      )}

      {showDiscount && (
        <DiscountModal
          saving={discountSaving}
          discountAmount={discountAmount}
          setDiscountAmount={setDiscountAmount}
          discountDate={discountDate}
          setDiscountDate={setDiscountDate}
          discountNote={discountNote}
          setDiscountNote={setDiscountNote}
          onSubmit={submitDiscount}
          onClose={() => setShowDiscount(false)}
        />
      )}

      {showProductCharge && (
        <ProductChargeModal
          saving={productChargeSaving}
          productChargeAmount={productChargeAmount}
          setProductChargeAmount={setProductChargeAmount}
          productChargeDate={productChargeDate}
          setProductChargeDate={setProductChargeDate}
          productChargeNote={productChargeNote}
          setProductChargeNote={setProductChargeNote}
          onSubmit={submitProductCharge}
          onClose={() => setShowProductCharge(false)}
        />
      )}

      {showEdit && (
        <EditProfileModal
          editForm={editForm}
          setEditForm={setEditForm}
          saving={saving}
          onSubmit={saveProfile}
          onClose={() => setShowEdit(false)}
        />
      )}

      {showRateChange && (
        <RateChangeModal
          reseller={reseller}
          rateChangeForm={rateChangeForm}
          setRateChangeForm={setRateChangeForm}
          rateChangeSaving={rateChangeSaving}
          onSubmit={submitRateChange}
          onClose={() => setShowRateChange(false)}
        />
      )}

      {showBillHistory && can.can_view_financials && (
        <BillHistoryModal
          billHistory={billHistory}
          onClose={() => setShowBillHistory(false)}
        />
      )}

      {showAddUser && (
        <AddUserModal
          newUser={newUser}
          setNewUser={setNewUser}
          onSubmit={handleAddUser}
          onClose={() => setShowAddUser(false)}
        />
      )}

      {showEditUser && (
        <EditUserModal
          showEditUser={showEditUser}
          setShowEditUser={setShowEditUser}
          onSubmit={handleEditUser}
          onClose={() => setShowEditUser(null)}
        />
      )}

      {showCommissionPay && (
        <CommissionPaymentModal
          cpCommission={cpCommission}
          commPayForm={commPayForm}
          setCommPayForm={setCommPayForm}
          onSubmit={handleCommissionPayment}
          onClose={() => setShowCommissionPay(false)}
        />
      )}

      {showAdjust && (
        <AdjustmentModal
          adjForm={adjForm}
          setAdjForm={setAdjForm}
          onSubmit={handleAdjustment}
          onClose={() => setShowAdjust(false)}
        />
      )}

      {showImport && (
        <ImportModal
          importMonth={importMonth}
          setImportMonth={setImportMonth}
          importFile={importFile}
          setImportFile={setImportFile}
          importing={importing}
          onImport={handleImport}
          onClose={() => setShowImport(false)}
          maximRows={maximPrefillRows}
          maximLoading={maximPrefillLoading}
          onFetchMaxim={() => loadMaximPrefill(importMonth)}
        />
      )}

      {showUserProducts && !userProductsLoading && (
        <UserProductsModal
          user={showUserProducts}
          month={cpMonth}
          catalog={cpProductCatalog}
          initialUsage={userProductsUsage}
          onSave={handleSaveUserProducts}
          onClose={closeUserProductsModal}
          saving={savingUserProducts}
        />
      )}

      {showUserProducts && userProductsLoading && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center"
          style={{ background: "rgba(0,0,0,0.25)", zIndex: 1050 }}
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="spinner-border text-light" />
        </div>
      )}

      {confirmAction && <ConfirmDialog message={confirmAction.message} onConfirm={executeConfirm} onCancel={() => setConfirmAction(null)} />}
    </div>
  );
};

export default ResellerProfile;
