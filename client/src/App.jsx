import React, { lazy, Suspense, useEffect, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import SessionWarning from "./components/SessionWarning";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import PrivateRoute from "./components/PrivateRoute";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import { protectedRouteConfig } from "./routes/routeConfig";
import { canViewAssets, canManagePermissions, currentUserFromStorage, isSuperAdminUser } from "./utils/pageAccess";
import { t } from "./i18n";
import { Toaster } from "react-hot-toast";

// Chunk-load retry: after a deploy, an open tab may request a deleted hashed
// chunk (JS/CSS 404). Reload once per 15s window to pick up the fresh shell,
// and return a pending promise while reloading so ErrorBoundary never flashes.
const CHUNK_RETRY_KEY = "chunk-retry-at";
const CHUNK_RETRY_WINDOW_MS = 15000;

const isChunkLoadError = (err) => {
  const msg = String(err?.message || err || "");
  return (
    err?.name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|Loading CSS chunk/i.test(msg)
  );
};

const reloadOnceForChunkError = () => {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RETRY_KEY) || 0);
    if (last && Date.now() - last < CHUNK_RETRY_WINDOW_MS) return false;
    sessionStorage.setItem(CHUNK_RETRY_KEY, String(Date.now()));
  } catch (e) {}
  window.location.reload();
  return true;
};

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnceForChunkError()) {
      event.preventDefault();
    }
  });
}

const lazyWithRetry = (factory) => lazy(async () => {
  try {
    const mod = await factory();
    if (!mod || !mod.default) {
      if (reloadOnceForChunkError()) {
        return new Promise(() => {});
      }
      throw new Error('Lazy module loaded without a default export.');
    }
    try { sessionStorage.removeItem(CHUNK_RETRY_KEY); } catch (e) {}
    return mod;
  } catch (err) {
    if (isChunkLoadError(err) && reloadOnceForChunkError()) {
      return new Promise(() => {});
    }
    throw err;
  }
});

const Dashboard = lazyWithRetry(() => import("./pages/Dashboard"));
const AdminDashboard = lazyWithRetry(() => import("./components/AdminDashboard"));
const Employees = lazyWithRetry(() => import("./pages/Employees"));
const AttendanceHub = lazyWithRetry(() => import("./pages/AttendanceHub"));
const DoorAccessLogs = lazyWithRetry(() => import("./pages/DoorAccessLogs"));
const Payroll = lazyWithRetry(() => import("./pages/Payroll"));
const MyLeaves = lazyWithRetry(() => import("./pages/MyLeaves"));
const MyAttendance = lazyWithRetry(() => import("./pages/MyAttendance"));
const ManageLeaves = lazyWithRetry(() => import("./pages/ManageLeaves"));
const ManageMenus = lazyWithRetry(() => import("./pages/ManageMenus"));
const ManagePermissions = lazyWithRetry(() => import("./pages/ManagePermissions"));
const NoticeManagement = lazyWithRetry(() => import("./pages/NoticeManagement"));
const Profile = lazyWithRetry(() => import("./pages/Profile"));
const PhoneDirectory = lazyWithRetry(() => import("./pages/PhoneDirectory"));
const CallRecordings = lazyWithRetry(() => import("./pages/CallRecordings"));
const UserDashboard = lazyWithRetry(() => import("./pages/UserDashboard"));
const ApprovalLetter = lazyWithRetry(() => import("./pages/ApprovalLetter"));
const Logout = lazyWithRetry(() => import("./components/Logout"));
const ApplyLeave = lazyWithRetry(() => import("./components/ApplyLeave"));
const LeaveCalendar = lazyWithRetry(() => import("./components/LeaveCalendar"));
const EditEmployee = lazyWithRetry(() => import("./components/EditEmployee"));
const ResellerStatusNoc = lazyWithRetry(() => import("./pages/ResellerStatusNoc"));
const ResellerList = lazyWithRetry(() => import("./pages/ResellerList"));
const ResellerProfile = lazyWithRetry(() => import("./pages/ResellerProfile"));
const TasksEngineer = lazyWithRetry(() => import("./pages/TasksEngineer"));
const BandwidthReport = lazyWithRetry(() => import("./pages/BandwidthReport"));
const BillingLogs = lazyWithRetry(() => import("./pages/BillingLogs"));
const RequestBw = lazyWithRetry(() => import("./pages/RequestBw"));
const RequestsAdmin = lazyWithRetry(() => import("./pages/RequestsAdmin"));
const BillingHub = lazyWithRetry(() => import("./pages/BillingHub"));
const GenerateBill = lazyWithRetry(() => import("./pages/GenerateBill"));
const ViewStaticInvoice = lazyWithRetry(() => import("./pages/ViewStaticInvoice"));
const AddReseller = lazyWithRetry(() => import("./pages/AddReseller"));
const ForgotPassword = lazyWithRetry(() => import("./pages/ForgotPassword"));
const SystemLogs = lazyWithRetry(() => import("./pages/SystemLogs"));
const OfficeWorkTracker = lazyWithRetry(() => import("./pages/OfficeWorkTracker"));
const RouteVisits = lazyWithRetry(() => import("./pages/RouteVisits"));
const PublicAssetTrack = lazyWithRetry(() => import("./pages/PublicAssetTrack"));
const ItProducts = lazyWithRetry(() => import("./pages/ItProducts"));
const VendorList = lazyWithRetry(() => import("./pages/VendorList"));
const AssetManagementV2 = lazyWithRetry(() => import("./pages/AssetManagementV2"));
const InternetRegistration = lazyWithRetry(() => import("./pages/InternetRegistration"));
const FreeInternetIds = lazyWithRetry(() => import("./pages/FreeInternetIds"));
const SupportTickets = lazyWithRetry(() => import("./pages/SupportTickets"));
const SupportHistory = lazyWithRetry(() => import("./pages/SupportHistory"));
const SupportRouters = lazyWithRetry(() => import("./pages/SupportRouters"));
const SupportVerification = lazyWithRetry(() => import("./pages/SupportVerification"));
const SupportReports = lazyWithRetry(() => import("./pages/SupportReports"));
const TechnicianSupportRegister = lazyWithRetry(() => import("./pages/TechnicianSupportRegister"));
const TechnicianHeatmapReport = lazyWithRetry(() => import("./pages/TechnicianHeatmapReport"));
const RepeatSupportReport = lazyWithRetry(() => import("./pages/RepeatSupportReport"));
const OperationsClosingDashboard = lazyWithRetry(() => import("./pages/OperationsClosingDashboard"));
const CreatePO = lazyWithRetry(() => import("./pages/CreatePO"));
const ViewPOs = lazyWithRetry(() => import("./pages/ViewPOs"));
const EmployeePublicProfile = lazyWithRetry(() => import("./pages/EmployeePublicProfile"));
const AppointmentGenerator = lazyWithRetry(() => import("./pages/AppointmentGenerator"));
const NocGenerator = lazyWithRetry(() => import("./pages/NocGenerator"));
const TerminationGenerator = lazyWithRetry(() => import("./pages/TerminationGenerator"));
const DepartmentChangeGenerator = lazyWithRetry(() => import("./pages/DepartmentChangeGenerator"));
const DeviceHandoverForm = lazyWithRetry(() => import("./pages/DeviceHandoverForm"));
const EmployeeOfTheMonthGenerator = lazyWithRetry(() => import("./pages/EmployeeOfTheMonthGenerator"));
const EmployeeOfTheYearGenerator = lazyWithRetry(() => import("./pages/EmployeeOfTheYearGenerator"));
const EmployeeIssueSuggestionForm = lazyWithRetry(() => import("./pages/EmployeeIssueSuggestionForm"));
const ExperienceCertificateGenerator = lazyWithRetry(() => import("./pages/ExperienceCertificateGenerator"));
const MonthlyAllEmployeeMeetingForm = lazyWithRetry(() => import("./pages/MonthlyAllEmployeeMeetingForm"));
const NoDuesCertificateGenerator = lazyWithRetry(() => import("./pages/NoDuesCertificateGenerator"));
const SalaryIncrementLetterGenerator = lazyWithRetry(() => import("./pages/SalaryIncrementLetterGenerator"));
const PromotionLetterGenerator = lazyWithRetry(() => import("./pages/PromotionLetterGenerator"));
const PerformanceImprovementPlanGenerator = lazyWithRetry(() => import("./pages/PerformanceImprovementPlanGenerator"));
const PunishmentLetterGenerator = lazyWithRetry(() => import("./pages/PunishmentLetterGenerator"));
const PartnerOnboardingForm = lazyWithRetry(() => import("./pages/PartnerOnboardingForm"));
const HrDocumentsLandingPage = lazyWithRetry(() => import("./pages/HrDocumentsLandingPage"));
const ImplementationApprovalForm = lazyWithRetry(() => import("./pages/ImplementationApprovalForm"));

const RouteVisitsRedirect = () => <Navigate to="/sales-marketing" replace />;
const LeaveReportRedirect = () => <Navigate to="/leave-report" replace />;
const ManageEntitlementsRedirect = () => <Navigate to="/manage-leaves?tab=entitlements" replace />;
const BillingSummaryRoute = () => <BillingHub defaultTab="summary" />;
const BillingInvoicesRoute = () => <BillingHub defaultTab="invoices" />;
const BillingLogsRoute = () => <BillingHub defaultTab="logs" />;
const BillingAnalyticsRoute = () => <BillingHub defaultTab="analytics" />;
const OperationsClosingAlias = () => <Navigate to="/support-operations" replace />;
const OperationsClosingTeamManagement = () => <Navigate to="/support-operations?tab=team-management" replace />;

const LoadingSpinner = () => (
  <div className="d-flex justify-content-center align-items-center vh-100">
    <div className="spinner-border text-primary" role="status">
      <span className="visually-hidden">{t("app.loading")}</span>
    </div>
  </div>
);

const UnderConstruction = () => (
  <div className="d-flex flex-column justify-content-center align-items-center vh-100">
    <h2 className="text-warning">
      <i className="fas fa-tools me-2"></i>
      {t("app.underConstructionTitle")}
    </h2>
    <p className="text-muted">{t("app.underConstructionText")}</p>
    <a href="/" className="btn btn-primary mt-3">
      {t("app.backToDashboard")}
    </a>
  </div>
);

const routeComponentByKey = {
  Dashboard,
  AdminDashboard,
  Employees,
  AttendanceHub,
  DoorAccessLogs,
  Payroll,
  EditEmployee,
  MyLeaves,
  MyAttendance,
  ManageLeaves,
  ManageEntitlementsRedirect,
  ManageMenus,
  ManagePermissions,
  NoticeManagement,
  Profile,
  PhoneDirectory,
  CallRecordings,
  LeaveReportRedirect,
  UserDashboard,
  ApprovalLetter,
  ApplyLeave,
  LeaveCalendar,
  ResellerStatusNoc,
  ResellerList,
  ResellerProfile,
  TasksEngineer,
  BandwidthReport,
  BillingLogs: BillingLogsRoute,
  BillingHub,
  RequestBw,
  RequestsAdmin,
  MonthlySummary: BillingSummaryRoute,
  GenerateBill,
  Invoice: BillingInvoicesRoute,
  ViewStaticInvoice,
  AddReseller,
  SystemLogs,
  OfficeWorkTracker,
  RouteVisits,
  RouteVisitsRedirect,
  AssetManagementV2,
  ItProducts,
  VendorList,
  InternetRegistration,
  FreeInternetIds,
  SupportTickets,
  SupportHistory,
  SupportRouters,
  SupportVerification,
  SupportReports,
  TechnicianSupportRegister,
  TechnicianHeatmapReport,
  RepeatSupportReport,
  OperationsClosingDashboard,
  OperationsClosingAlias,
  OperationsClosingTeamManagement,
  CreatePO,
  ViewPOs,
  PartnerReport: BillingAnalyticsRoute,
  AppointmentGenerator,
  NocGenerator,
  TerminationGenerator,
  DepartmentChangeGenerator,
  DeviceHandoverForm,
  EmployeeOfTheMonthGenerator,
  EmployeeOfTheYearGenerator,
  EmployeeIssueSuggestionForm,
  ExperienceCertificateGenerator,
  MonthlyAllEmployeeMeetingForm,
  NoDuesCertificateGenerator,
  SalaryIncrementLetterGenerator,
  PromotionLetterGenerator,
  PerformanceImprovementPlanGenerator,
  PunishmentLetterGenerator,
  PartnerOnboardingForm,
  HrDocumentsLandingPage,
  ImplementationApprovalForm,
  UnderConstruction,
};

function App() {
  // Keep route permission checks reactive after cookie-session verification and
  // cross-tab login/logout changes; a one-time localStorage read can go stale.
  const [routeUser, setRouteUser] = useState(() => currentUserFromStorage());
  useEffect(() => {
    const syncUser = () => setRouteUser(currentUserFromStorage());
    window.addEventListener("auth-change", syncUser);
    window.addEventListener("storage", syncUser);
    return () => {
      window.removeEventListener("auth-change", syncUser);
      window.removeEventListener("storage", syncUser);
    };
  }, []);

  useEffect(() => {
    let lastSentAt = 0;
    const sendClientError = (message, stack) => {
      const now = Date.now();
      if (now - lastSentAt < 5000) return;
      const u = currentUserFromStorage();
      if (!u?.id) return;
      lastSentAt = now;
      import("./services/systemLogService")
        .then(({ reportClientError }) =>
          reportClientError({
            message: String(message || "Browser error").slice(0, 1200),
            stack: String(stack || "").slice(0, 4000),
            route_path: window.location.pathname,
          }),
        )
        .catch(() => {});
    };
    const onErr = (event) => {
      if (!event?.message) return;
      sendClientError(event.message, event.error?.stack || `${event.filename || ""}:${event.lineno || 0}`);
    };
    const onRej = (event) => {
      const reason = event?.reason;
      const msg = reason?.message || (typeof reason === "string" ? reason : "Unhandled promise rejection");
      sendClientError(msg, reason?.stack || "");
    };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  // Route-level permission gate (display only; API enforcement is server-side).
  // Pages without r.permission or r.anyPermissions render for any authenticated user.
  const hasRoutePermission = (r) => {
    const hasAny = Array.isArray(r.anyPermissions) && r.anyPermissions.length > 0;
    if (!r.permission && !hasAny) return true;
    const u = routeUser || {};
    if (r.permission === "assets.view") return canViewAssets(u);
    if (r.permission === "permissions.manage") {
      return canManagePermissions(u);
    }
    if (isSuperAdminUser(u)) return true;
    const p = u.permissions || {};
    const isTruthy = (val) => val === true || val === 1 || val === "1";
    if (r.permission === "call_recordings.manage") {
      return isTruthy(p[r.permission]);
    }
    const hasAllAccess =
      isTruthy(u.all_access) ||
      isTruthy(u["system.all_access"]) ||
      isTruthy(p.all_access) ||
      isTruthy(p["system.all_access"]);
    if (hasAllAccess) return true;
    if (hasAny) {
      return r.anyPermissions.some((key) => isTruthy(p[key]) || isTruthy(u[key]));
    }
    return Boolean(isTruthy(p[r.permission]) || (r.legacy && isTruthy(p[r.legacy])));
  };
  const RouteDenied = () => (
    <div className="manage-permissions-page">
      <div className="alert alert-danger m-4" role="alert">
        <i className="fas fa-lock me-2" aria-hidden="true" />
        {t("managePermissions.accessDenied")}
      </div>
    </div>
  );
  return (
    <ErrorBoundary>
      <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Suspense fallback={<LoadingSpinner />}>
          <Toaster position="top-right" reverseOrder={false} />
          <SessionWarning />
          <Routes>
            <Route path="/asset-track/:token?" element={<PublicAssetTrack />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/logout" element={<Logout />} />
            <Route path="/employee/public/:public_id" element={<EmployeePublicProfile />} />
            <Route path="/employee/:employee_id" element={<EmployeePublicProfile />} />
            <Route element={<PrivateRoute />}>
              <Route element={<Layout />}>
                {protectedRouteConfig.map((r) => {
                  const Component = routeComponentByKey[r.key];
                  const element = !Component ? (
                    <UnderConstruction />
                  ) : !hasRoutePermission(r) ? (
                    <RouteDenied />
                  ) : (
                    <Component />
                  );
                  return (
                    <Route
                      key={r.path}
                      path={r.path}
                      element={element}
                    />
                  );
                })}
              </Route>
            </Route>

            <Route
              path="*"
              element={
                <div className="d-flex flex-column justify-content-center align-items-center vh-100">
                  <h1 className="display-1 fw-bold text-primary">404</h1>
                  <p className="lead">{t("app.notFoundTitle")}</p>
                  <a href="/" className="btn btn-primary mt-3">
                    {t("app.goHome")}
                  </a>
                </div>
              }
            />
          </Routes>
        </Suspense>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
