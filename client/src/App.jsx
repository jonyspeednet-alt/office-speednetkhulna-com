import React, { lazy, Suspense } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import SessionWarning from "./components/SessionWarning";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import PrivateRoute from "./components/PrivateRoute";
import Layout from "./components/Layout";
import { protectedRouteConfig } from "./routes/routeConfig";
import { canManagePermissions, currentUserFromStorage, isSuperAdminUser } from "./utils/pageAccess";
import { t } from "./i18n";
import { Toaster } from "react-hot-toast";

const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const AdminDashboard = lazy(() => import("./components/AdminDashboard"));
const Employees = lazy(() => import("./pages/Employees"));
const MyLeaves = lazy(() => import("./pages/MyLeaves"));
const ManageLeaves = lazy(() => import("./pages/ManageLeaves"));
const ManageEntitlements = lazy(() => import("./pages/ManageEntitlements"));
const ManageMenus = lazy(() => import("./pages/ManageMenus"));
const ManagePermissions = lazy(() => import("./pages/ManagePermissions"));
const Profile = lazy(() => import("./pages/Profile"));
const PhoneDirectory = lazy(() => import("./pages/PhoneDirectory"));
const LeaveReport = lazy(() => import("./pages/LeaveReport"));
const UserDashboard = lazy(() => import("./pages/UserDashboard"));
const ApprovalLetter = lazy(() => import("./pages/ApprovalLetter"));
const Logout = lazy(() => import("./components/Logout"));
const ApplyLeave = lazy(() => import("./components/ApplyLeave"));
const LeaveCalendar = lazy(() => import("./components/LeaveCalendar"));
const EditEmployee = lazy(() => import("./components/EditEmployee"));
const ResellerStatusNoc = lazy(() => import("./pages/ResellerStatusNoc"));
const ResellerList = lazy(() => import("./pages/ResellerList"));
const ResellerProfile = lazy(() => import("./pages/ResellerProfile"));
const TasksEngineer = lazy(() => import("./pages/TasksEngineer"));
const BillingLogs = lazy(() => import("./pages/BillingLogs"));
const RequestBw = lazy(() => import("./pages/RequestBw"));
const RequestsAdmin = lazy(() => import("./pages/RequestsAdmin"));
const MonthlySummary = lazy(() => import("./pages/MonthlySummary"));
const Invoice = lazy(() => import("./pages/Invoice"));
const ViewStaticInvoice = lazy(() => import("./pages/ViewStaticInvoice"));
const AddReseller = lazy(() => import("./pages/AddReseller"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const SystemLogs = lazy(() => import("./pages/SystemLogs"));
const OfficeWorkTracker = lazy(() => import("./pages/OfficeWorkTracker"));
const AssetManagementV2 = lazy(() => import("./pages/AssetManagementV2"));
const InternetRegistration = lazy(() => import("./pages/InternetRegistration"));
const FreeInternetIds = lazy(() => import("./pages/FreeInternetIds"));
const SupportTickets = lazy(() => import("./pages/SupportTickets"));
const SupportHistory = lazy(() => import("./pages/SupportHistory"));
const SupportRouters = lazy(() => import("./pages/SupportRouters"));
const CreatePO = lazy(() => import("./pages/CreatePO"));
const ViewPOs = lazy(() => import("./pages/ViewPOs"));
const PartnerReport = lazy(() => import("./pages/PartnerReport"));
const EmployeePublicProfile = lazy(() => import("./pages/EmployeePublicProfile"));
const AppointmentGenerator = lazy(() => import("./pages/AppointmentGenerator"));
const NocGenerator = lazy(() => import("./pages/NocGenerator"));
const TerminationGenerator = lazy(() => import("./pages/TerminationGenerator"));
const DepartmentChangeGenerator = lazy(() => import("./pages/DepartmentChangeGenerator"));
const DeviceHandoverForm = lazy(() => import("./pages/DeviceHandoverForm"));
const EmployeeOfTheMonthGenerator = lazy(() => import("./pages/EmployeeOfTheMonthGenerator"));
const EmployeeOfTheYearGenerator = lazy(() => import("./pages/EmployeeOfTheYearGenerator"));
const EmployeeIssueSuggestionForm = lazy(() => import("./pages/EmployeeIssueSuggestionForm"));
const ExperienceCertificateGenerator = lazy(() => import("./pages/ExperienceCertificateGenerator"));
const MonthlyAllEmployeeMeetingForm = lazy(() => import("./pages/MonthlyAllEmployeeMeetingForm"));
const NoDuesCertificateGenerator = lazy(() => import("./pages/NoDuesCertificateGenerator"));
const SalaryIncrementLetterGenerator = lazy(() => import("./pages/SalaryIncrementLetterGenerator"));
const PromotionLetterGenerator = lazy(() => import("./pages/PromotionLetterGenerator"));
const PerformanceImprovementPlanGenerator = lazy(() => import("./pages/PerformanceImprovementPlanGenerator"));
const PunishmentLetterGenerator = lazy(() => import("./pages/PunishmentLetterGenerator"));
const PartnerOnboardingForm = lazy(() => import("./pages/PartnerOnboardingForm"));
const HrDocumentsLandingPage = lazy(() => import("./pages/HrDocumentsLandingPage"));
const ImplementationApprovalForm = lazy(() => import("./pages/ImplementationApprovalForm"));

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
  EditEmployee,
  MyLeaves,
  ManageLeaves,
  ManageEntitlements,
  ManageMenus,
  ManagePermissions,
  Profile,
  PhoneDirectory,
  LeaveReport,
  UserDashboard,
  ApprovalLetter,
  ApplyLeave,
  LeaveCalendar,
  ResellerStatusNoc,
  ResellerList,
  ResellerProfile,
  TasksEngineer,
  BillingLogs,
  RequestBw,
  RequestsAdmin,
  MonthlySummary,
  Invoice,
  ViewStaticInvoice,
  AddReseller,
  SystemLogs,
  OfficeWorkTracker,
  AssetManagementV2,
  InternetRegistration,
  FreeInternetIds,
  SupportTickets,
  SupportHistory,
  SupportRouters,
  CreatePO,
  ViewPOs,
  PartnerReport,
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
  // Route-level permission gate (display only; API enforcement is server-side).
  // Pages without r.permission render for any authenticated user.
  const hasRoutePermission = (r) => {
    if (!r.permission) return true;
    const u = currentUserFromStorage();
    if (r.permission === "permissions.manage") {
      return canManagePermissions(u);
    }
    if (isSuperAdminUser(u)) return true;
    const p = u.permissions || {};
    return Boolean(
      u.all_access || p.all_access || p[r.permission] || (r.legacy && p[r.legacy]),
    );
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
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/logout" element={<Logout />} />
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
