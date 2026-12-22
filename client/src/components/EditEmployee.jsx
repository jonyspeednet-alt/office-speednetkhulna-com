import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Swal from "sweetalert2";
import apiClient from "../config/axiosConfig";
import {
  getEmployeeById,
  updateEmployee,
  getDepartments,
  getEmployees,
  resetEmployeePassword,
  revealEmployeeBiometricPin,
} from "../services/employeeService";
import { getRoles } from "../services/roleService";
import ImageWithFallback from "./ImageWithFallback";
import EmployeeDropdown from "./EmployeeDropdown";
import EmployeeLeaveQuotaSection from "./EmployeeLeaveQuotaSection";
import { t } from "../i18n";
import {
  normalizeEmployeeForm,
  buildEmployeeUpdate,
  compareEmployeeNames,
} from "../utils/employeeForm";
import { BRANCHES } from "../constants/branches";
import "../styles/EditEmployee.css";

const DHAKA_TZ = "Asia/Dhaka";
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const EMPLOYMENT_TYPES = [
  { value: "পূর্ণকালীন (Full-Time, Permanent)", label: "পূর্ণকালীন (Full-Time, Permanent)" },
  { value: "আংশিককালীন (Part-Time)", label: "আংশিককালীন (Part-Time)" },
  { value: "চুক্তিভিত্তিক (Contract)", label: "চুক্তিভিত্তিক (Contract)" },
  { value: "ইন্টার্ন (Intern)", label: "ইন্টার্ন (Intern)" },
];
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const encodeUploadSegments = (p) =>
  String(p)
    .split("/")
    .map((seg) => (seg ? encodeURIComponent(seg) : seg))
    .join("/");

const encodeUploadPath = (p) => {
  const m = String(p).match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  if (!m) return String(p);
  return `${encodeUploadSegments(m[1])}${m[2] || ""}${m[3] || ""}`;
};

const resolveUploadUrl = (pic) => {
  if (!pic || pic === "default.png") return null;
  if (/^https?:\/\//i.test(pic)) return pic;
  if (String(pic).startsWith("/api/")) return pic;
  const base = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
  const path = String(pic).startsWith("/")
    ? encodeUploadPath(pic)
    : `/uploads/${encodeUploadSegments(pic)}`;
  return `${base}${path}`;
};

const toIsoDateInput = (value) => {
  if (!value) return "";
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DHAKA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
};

const copyToClipboard = async (value) => {
  if (!value) return false;
  try {
    await navigator.clipboard.writeText(String(value));
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = String(value);
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
};

const validateImageFile = (file) => {
  const ext = `.${String(file.name || "").split(".").pop().toLowerCase()}`;
  if ((!file.type || !ALLOWED_IMAGE_TYPES.includes(file.type)) && !ALLOWED_IMAGE_EXTS.includes(ext)) {
    return "শুধুমাত্র JPG, PNG, WebP বা GIF ছবি আপলোড করা যাবে।";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "ছবির সাইজ ৫ মেগাবাইটের কম হতে হবে।";
  }
  return null;
};

const EditEmployee = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  // Server-authoritative logged-in user (shared React Query cache with Employees/Profile)
  const { data: meData } = useQuery({
    queryKey: ["me"],
    queryFn: async () => (await apiClient.get("/api/auth/me")).data,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const serverUser = meData?.user || null;
  const serverPerms = serverUser?.permissions || {};
  const currentUserId = Number(
    serverUser?.id ||
      (() => {
        try {
          return JSON.parse(localStorage.getItem("user") || "{}")?.id || 0;
        } catch {
          return 0;
        }
      })()
  );

  const hasServerPerm = (key) =>
    Boolean(serverUser?.all_access || serverPerms.all_access || serverPerms[key] || serverUser?.[key]);

  const isPowerUser =
    hasServerPerm("users.manage") ||
    hasServerPerm("p_manage_users") ||
    hasServerPerm("employees.create_edit") ||
    hasServerPerm("p_employee_create_edit") ||
    hasServerPerm("users.edit.any") ||
    hasServerPerm("p_edit_any_profile");
  const canManageAccount = hasServerPerm("users.manage") || hasServerPerm("p_manage_users");
  const canAssignAdmin = hasServerPerm("all_access") || hasServerPerm("system.all_access");
  const canRevealBiometricPin =
    canAssignAdmin ||
    (!serverUser?.role_id &&
      ["super admin", "superadmin"].includes(
        String(serverUser?.role_name || serverUser?.role || "").trim().toLowerCase()
      ));
  const isOwnProfile = currentUserId ? Number(id) === currentUserId : false;
  const canEditRestricted = canManageAccount || isOwnProfile;
  const canManageEntitlements =
    hasServerPerm("leave.entitlements.manage") ||
    hasServerPerm("p_entitlements") ||
    hasServerPerm("leave.manage") ||
    hasServerPerm("p_manage_leaves");

  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState([]);
  const [allEmployees, setAllEmployees] = useState([]);
  const [availableRoles, setAvailableRoles] = useState([]);
  const [formData, setFormData] = useState({});
  const [initialSnapshot, setInitialSnapshot] = useState(null);
  const [activeTab, setActiveTab] = useState("official");
  const [saving, setSaving] = useState(false);

  const [preview, setPreview] = useState(null);
  const [nidPreview, setNidPreview] = useState(null);
  const [revealedPin, setRevealedPin] = useState(null);
  const [revealingPin, setRevealingPin] = useState(false);
  const [pwShow, setPwShow] = useState({ password: false, confirm: false });
  const [resettingPassword, setResettingPassword] = useState(false);
  const [tempPasswordModal, setTempPasswordModal] = useState(null);
  const [copiedTempPw, setCopiedTempPw] = useState(false);

  const copyTimerRef = useRef(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  // Revoke blob URLs on replace/unmount
  useEffect(() => {
    return () => {
      if (preview && String(preview).startsWith("blob:")) {
        try { URL.revokeObjectURL(preview); } catch { /* ignore */ }
      }
    };
  }, [preview]);

  useEffect(() => {
    return () => {
      if (nidPreview && String(nidPreview).startsWith("blob:")) {
        try { URL.revokeObjectURL(nidPreview); } catch { /* ignore */ }
      }
    };
  }, [nidPreview]);

  // Escape key closes temporary password modal
  useEffect(() => {
    if (!tempPasswordModal) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setTempPasswordModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tempPasswordModal]);

  // Non-power self users only see Security tab
  useEffect(() => {
    if (serverUser && isOwnProfile && !isPowerUser) {
      setActiveTab("security");
    }
  }, [serverUser, isOwnProfile, isPowerUser]);

  const employeeOptions = useMemo(
    () =>
      allEmployees
        .filter((e) => String(e.status || "Active").toLowerCase() === "active" && Number(e.id) !== Number(id))
        .sort(compareEmployeeNames),
    [allEmployees, id]
  );

  const roleOptions = useMemo(() => {
    const isPrivileged = (n) =>
      ["admin", "super admin", "superadmin"].includes(String(n || "").trim().toLowerCase());
    const names =
      availableRoles.length > 0
        ? availableRoles.map((r) => r.name).filter(Boolean)
        : ["Staff", "HR", "Admin"];
    ["Staff", "HR", "Manager"].forEach((legacy) => {
      if (!names.some((n) => String(n).toLowerCase() === legacy.toLowerCase())) names.push(legacy);
    });
    if (!names.some((n) => String(n).toLowerCase() === "admin") && canAssignAdmin) names.push("Admin");
    const filtered = names.filter((n) => !isPrivileged(n) || canAssignAdmin);
    if (formData?.role && !filtered.includes(formData.role)) {
      filtered.push(formData.role);
    }
    return filtered;
  }, [availableRoles, canAssignAdmin, formData?.role]);

  const isDirty = useMemo(() => {
    if (!initialSnapshot) return false;
    try {
      if (formData.profile_pic instanceof File || formData.nid_pic instanceof File) return true;
      if (formData.password || formData.confirm_password) return true;
      const a = { ...formData };
      const b = { ...initialSnapshot };
      delete a.password;
      delete a.confirm_password;
      delete b.password;
      delete b.confirm_password;
      return JSON.stringify(a) !== JSON.stringify(b);
    } catch {
      return false;
    }
  }, [formData, initialSnapshot]);

  // Browser refresh / close guard when unsaved changes exist
  useEffect(() => {
    if (!isDirty || saving) return;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty, saving]);

  // Load employee & dropdown metadata (and reset ephemeral state on :id switch)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRevealedPin(null);
    setPwShow({ password: false, confirm: false });
    setTempPasswordModal(null);
    setCopiedTempPw(false);
    setActiveTab("official");

    const fetchData = async () => {
      try {
        const [empData, deptData, rolesData] = await Promise.all([
          getEmployeeById(id),
          getDepartments(),
          getRoles().catch(() => []),
        ]);
        if (cancelled) return;

        const prepared = {
          ...empData,
          joining_date: toIsoDateInput(empData.joining_date),
        };
        const normalized = normalizeEmployeeForm(prepared);
        normalized.password = "";
        normalized.confirm_password = "";
        normalized.biometric_pin = "";

        setFormData(normalized);
        setInitialSnapshot({ ...normalized });
        setDepartments(Array.isArray(deptData) ? deptData : []);
        if (Array.isArray(rolesData)) setAvailableRoles(rolesData);
        setPreview(resolveUploadUrl(empData.profile_pic));
        setNidPreview(resolveUploadUrl(empData.nid_pic));

        try {
          const empList = await getEmployees();
          if (!cancelled) {
            setAllEmployees(Array.isArray(empList) ? empList : empList?.rows || []);
          }
        } catch {
          /* non-blocking */
        }
      } catch (error) {
        if (cancelled || error?.code === "ERR_CANCELED" || error?.name === "CanceledError") return;
        const unauthorized = Number(error?.response?.status) === 403;
        Swal.fire(
          unauthorized ? "অনুমতি নেই" : "ত্রুটি",
          unauthorized
            ? "আপনার এই কর্মীর তথ্য সম্পাদনা করার অনুমতি নেই।"
            : "কর্মীর তথ্য লোড করা সম্ভব হয়নি।",
          unauthorized ? "warning" : "error"
        );
        try {
          sessionStorage.setItem("employees-highlight", String(id));
        } catch {
          /* ignore */
        }
        navigate(unauthorized ? `/profile/${id}` : "/employees", {
          state: { highlightId: String(id) },
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, [id, navigate]);

  const handleBack = async () => {
    if (isDirty) {
      const res = await Swal.fire({
        title: "অসংরক্ষিত পরিবর্তন আছে",
        text: "পেছনে ফিরে গেলে আপনার পরিবর্তনগুলো মুছে যাবে। আপনি কি নিশ্চিত?",
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "ফিরে যান",
        cancelButtonText: "এখানেই থাকুন",
      });
      if (!res.isConfirmed) return;
    }
    try {
      sessionStorage.setItem("employees-highlight", String(id));
    } catch {
      /* ignore */
    }
    const fromPath = location.state?.from;
    const fallback = fromPath || (isPowerUser ? "/employees" : `/profile/${id}`);
    navigate(fallback, { state: { highlightId: String(id) } });
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    const fieldName = e.target.name;
    if (!file) return;

    const errMsg = validateImageFile(file);
    if (errMsg) {
      Swal.fire("অবৈধ ফাইল", errMsg, "error");
      e.target.value = "";
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    if (fieldName === "profile_pic") {
      setPreview((prev) => {
        if (prev && String(prev).startsWith("blob:")) {
          try { URL.revokeObjectURL(prev); } catch { /* ignore */ }
        }
        return blobUrl;
      });
    } else if (fieldName === "nid_pic") {
      setNidPreview((prev) => {
        if (prev && String(prev).startsWith("blob:")) {
          try { URL.revokeObjectURL(prev); } catch { /* ignore */ }
        }
        return blobUrl;
      });
    }
    setFormData((prev) => ({ ...prev, [fieldName]: file }));
  };

  const handleToggleRevealPin = async () => {
    if (revealedPin !== null) {
      setRevealedPin(null);
      return;
    }
    setRevealingPin(true);
    try {
      const pin = await revealEmployeeBiometricPin(id);
      setRevealedPin(pin || "");
    } catch (error) {
      Swal.fire("ত্রুটি", error.response?.data?.message || "বায়োমেট্রিক পিন দেখানো যায়নি।", "error");
    } finally {
      setRevealingPin(false);
    }
  };

  const handleResetPassword = async () => {
    const result = await Swal.fire({
      title: "কর্মীর পাসওয়ার্ড রিসেট করবেন?",
      text: `${formData.full_name}-এর জন্য একটি নতুন অস্থায়ী পাসওয়ার্ড তৈরি হবে এবং পরের লগইনে তাকে পাসওয়ার্ড বদলাতে হবে।`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "পাসওয়ার্ড রিসেট করুন",
      cancelButtonText: "বাতিল",
      confirmButtonColor: "#dc2626",
    });
    if (!result.isConfirmed) return;

    setResettingPassword(true);
    try {
      const response = await resetEmployeePassword(id);
      if (response?.temporaryPassword) {
        setTempPasswordModal({
          employeeName: formData.full_name,
          password: response.temporaryPassword,
          message: response.message,
        });
      } else {
        await Swal.fire("পাসওয়ার্ড রিসেট হয়েছে", response?.message || "পাসওয়ার্ড সফলভাবে রিসেট করা হয়েছে।", "success");
      }
    } catch (error) {
      Swal.fire("ত্রুটি", error.response?.data?.message || "পাসওয়ার্ড রিসেট করা সম্ভব হয়নি।", "error");
    } finally {
      setResettingPassword(false);
    }
  };

  const handleCopyTempPw = async () => {
    if (!tempPasswordModal?.password) return;
    const ok = await copyToClipboard(tempPasswordModal.password);
    if (!ok) return;
    setCopiedTempPw(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedTempPw(false), 1800);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Cross-tab client validation so hidden tabs never fail silently
    if (isPowerUser) {
      if (String(formData.full_name || "").trim().length < 3) {
        setActiveTab("official");
        Swal.fire("তথ্য অসম্পূর্ণ", "কর্মীর পূর্ণ নাম কমপক্ষে ৩ অক্ষরের হতে হবে।", "warning");
        return;
      }
      if (canManageAccount && !String(formData.work_location || "").trim()) {
        setActiveTab("official");
        Swal.fire("তথ্য অসম্পূর্ণ", "অফিস শাখা নির্বাচন করা আবশ্যক।", "warning");
        return;
      }
      if (canManageAccount && formData.grace_period_minutes !== "" && formData.grace_period_minutes != null) {
        const g = Number(formData.grace_period_minutes);
        if (!Number.isInteger(g) || g < 0 || g > 120) {
          setActiveTab("official");
          Swal.fire("ভুল মান", "গ্রেস পিরিয়ড ০ থেকে ১২০ মিনিটের মধ্যে হতে হবে।", "warning");
          return;
        }
      }
    }

    if (formData.password || formData.confirm_password) {
      if (String(formData.password || "").length < 8) {
        setActiveTab("security");
        Swal.fire("ত্রুটি", "নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।", "error");
        return;
      }
      if ((formData.password || "") !== (formData.confirm_password || "")) {
        setActiveTab("security");
        Swal.fire("ত্রুটি", "নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।", "error");
        return;
      }
    }

    const data = buildEmployeeUpdate(formData, initialSnapshot, {
      canEditProfile: isPowerUser,
      canManageAccount,
      isOwnProfile,
    });
    if (data.entries().next().done) {
      Swal.fire("কোনো পরিবর্তন নেই", "সংরক্ষণ করার মতো কোনো তথ্য পরিবর্তন করা হয়নি।", "info");
      return;
    }

    setSaving(true);
    try {
      await updateEmployee(id, data);
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["employees-stats"] });

      if (isOwnProfile) {
        try {
          queryClient.invalidateQueries({ queryKey: ["me"] });
          const { data: session } = await apiClient.get("/api/auth/me");
          if (session?.user) localStorage.setItem("user", JSON.stringify(session.user));
          window.dispatchEvent(new Event("auth-change"));
        } catch {
          /* ignore */
        }
      }

      try {
        sessionStorage.setItem("employees-highlight", String(id));
        window.dispatchEvent(new CustomEvent("profile-updated", { detail: { id } }));
      } catch {
        /* ignore */
      }

      await Swal.fire({
        title: "সংরক্ষিত হয়েছে",
        text: "কর্মীর প্রোফাইল তথ্য সফলভাবে হালনাগাদ হয়েছে।",
        icon: "success",
        timer: 1800,
        showConfirmButton: false,
      });

      const fromPath = location.state?.from;
      if (fromPath && fromPath.includes("/profile/") && window.history.length > 1 && location.key !== "default") {
        navigate(-1);
      } else {
        navigate(`/profile/${id}`, {
          replace: true,
          state: { highlightId: String(id), updated: true },
        });
      }
    } catch (error) {
      const resp = error.response?.data || {};
      const msg =
        resp.field && resp.message
          ? `${resp.field}: ${resp.message}`
          : resp.message || "তথ্য সংরক্ষণ করা সম্ভব হয়নি।";
      Swal.fire("ত্রুটি", msg, "error");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="ee-shell">
        <div className="ee-state-card">
          <div className="spinner-border text-primary" role="status" aria-hidden="true"></div>
          <p className="ee-state-title">কর্মীর তথ্য লোড হচ্ছে...</p>
        </div>
      </div>
    );
  }

  const isActive = String(formData.status || "Active").toLowerCase() === "active";
  const showSaveBar = isPowerUser;
  const hasCustomEmploymentType =
    Boolean(formData.employment_type) &&
    !EMPLOYMENT_TYPES.some((opt) => opt.value === formData.employment_type);
  const hasCustomBloodGroup =
    Boolean(formData.blood_group) && !BLOOD_GROUPS.includes(formData.blood_group);

  return (
    <div className="ee-shell">
      {/* Top Breadcrumb Bar */}
      <div className="ee-topbar">
        <button type="button" onClick={handleBack} className="ee-back-link">
          <i className="fas fa-arrow-left" aria-hidden="true"></i>
          <span>ফিরে যান</span>
        </button>

        <Link to={`/profile/${id}`} className="ee-btn is-sm">
          <i className="fas fa-user" aria-hidden="true"></i>
          <span>প্রোফাইল দেখুন</span>
        </Link>
      </div>

      {/* Single-Elevation Identity Header */}
      <header className="ee-card ee-header">
        <div className="ee-identity">
          <div className="ee-avatar-wrap">
            <ImageWithFallback
              src={preview}
              fallbackName={formData.full_name}
              className="ee-avatar"
              alt={formData.full_name || "কর্মীর ছবি"}
            />
            {isPowerUser && (
              <label className="ee-avatar-upload" title="প্রোফাইল ছবি পরিবর্তন করুন">
                <i className="fas fa-camera" aria-hidden="true"></i>
                <input
                  type="file"
                  name="profile_pic"
                  className="ee-sr-only"
                  accept=".jpg,.jpeg,.png,.webp,.gif"
                  onChange={handleFileChange}
                />
              </label>
            )}
          </div>

          <div className="ee-identity-body">
            <div className="ee-name-row">
              <h1 className="ee-title">{formData.full_name || "কর্মী সম্পাদনা"}</h1>
              <span className={`ee-tag ${isActive ? "is-success" : "is-danger"}`}>
                {isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
              </span>
              {isDirty && <span className="ee-tag is-warn">অসংরক্ষিত পরিবর্তন</span>}
            </div>

            <div className="ee-submeta">
              <span>
                <i className="fas fa-briefcase" aria-hidden="true"></i>
                {formData.designation || "পদবি নির্ধারিত নয়"}
              </span>
              <span className="ee-sep" aria-hidden="true">·</span>
              <span>
                <i className="fas fa-building" aria-hidden="true"></i>
                {formData.department || "বিভাগ নির্ধারিত নয়"}
              </span>
              {formData.employee_id && (
                <>
                  <span className="ee-sep" aria-hidden="true">·</span>
                  <code className="ee-code-inline">{formData.employee_id}</code>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Layout: Section Navigation + Form Panel */}
      <div className="ee-layout">
        <nav className="ee-card ee-nav" aria-label="সম্পাদনা বিভাগসমূহ">
          {isPowerUser && (
            <>
              <button
                type="button"
                className={`ee-nav-btn ${activeTab === "official" ? "is-active" : ""}`}
                onClick={() => setActiveTab("official")}
              >
                <i className="fas fa-building-columns" aria-hidden="true"></i>
                <span>অফিসিয়াল তথ্য</span>
              </button>
              <button
                type="button"
                className={`ee-nav-btn ${activeTab === "personal" ? "is-active" : ""}`}
                onClick={() => setActiveTab("personal")}
              >
                <i className="fas fa-id-card" aria-hidden="true"></i>
                <span>ব্যক্তিগত ও এনআইডি</span>
              </button>
            </>
          )}
          <button
            type="button"
            className={`ee-nav-btn ${activeTab === "security" ? "is-active" : ""}`}
            onClick={() => setActiveTab("security")}
          >
            <i className="fas fa-shield-halved" aria-hidden="true"></i>
            <span>নিরাপত্তা ও পাসওয়ার্ড</span>
          </button>
          {canManageEntitlements && (
            <button
              type="button"
              className={`ee-nav-btn ${activeTab === "leave_quota" ? "is-active" : ""}`}
              onClick={() => setActiveTab("leave_quota")}
            >
              <i className="fas fa-calendar-check" aria-hidden="true"></i>
              <span>{t("manageEntitlements.profileTabLabel")}</span>
            </button>
          )}
        </nav>

        {canManageEntitlements && activeTab === "leave_quota" ? (
          <div className="ee-card ee-form-card">
            <EmployeeLeaveQuotaSection
              employeeId={id}
              employeeName={formData.full_name}
              joiningDate={formData.joining_date}
              weeklyOff={formData.weekly_off}
              canManage={canManageEntitlements}
            />
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="ee-card ee-form-card" noValidate>
          {/* OFFICIAL TAB */}
          {isPowerUser && activeTab === "official" && (
            <div className="ee-pane ee-fade">
              <div className="ee-pane-head">
                <h2 className="ee-pane-title">অফিসিয়াল তথ্য সম্পাদনা</h2>
                <p className="ee-pane-sub">কর্মী আইডি, পদবি, বিভাগ, শাখা, অনুমোদনকারী এবং অফিস শিফট</p>
              </div>

              <div className="ee-grid">
                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-employee-id">কর্মী আইডি (Employee ID)</label>
                  <input
                    id="ee-employee-id"
                    type="text"
                    name="employee_id"
                    className="ee-input ee-mono"
                    value={formData.employee_id || ""}
                    onChange={handleInputChange}
                    disabled={!canManageAccount || isOwnProfile}
                    placeholder="যেমন: SNKHL-AD-CEO-M-0715-0001"
                  />
                </div>

                <div className="ee-field">
                  <div className="ee-label-row">
                    <label className="ee-label" htmlFor="ee-biometric-pin">
                      বায়োমেট্রিক পিন (ডিভাইস ইউজার আইডি)
                    </label>
                    <div className="ee-label-meta">
                      <span className={`ee-tag ${formData.has_biometric_pin ? "is-success" : "is-neutral"}`}>
                        {formData.has_biometric_pin ? "সেট আছে" : "সেট নেই"}
                      </span>
                      {canRevealBiometricPin && formData.has_biometric_pin && (
                        <button
                          type="button"
                          className="ee-inline-btn"
                          onClick={handleToggleRevealPin}
                          disabled={revealingPin}
                        >
                          <i className={`fas fa-eye${revealedPin !== null ? "-slash" : ""}`} aria-hidden="true"></i>
                          <span>{revealingPin ? "লোড হচ্ছে..." : revealedPin !== null ? "লুকান" : "দেখুন"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {revealedPin !== null && (
                    <div className="ee-pin-reveal">
                      বর্তমান পিন: <code className="ee-code-inline">{revealedPin || "(ফাঁকা)"}</code>
                    </div>
                  )}
                  <input
                    id="ee-biometric-pin"
                    type="text"
                    name="biometric_pin"
                    className="ee-input ee-mono"
                    value={formData.biometric_pin || ""}
                    onChange={handleInputChange}
                    disabled={!canManageAccount}
                    placeholder={
                      formData.has_biometric_pin
                        ? "অপরিবর্তিত রাখতে ফাঁকা রাখুন"
                        : "যেমন: 187"
                    }
                    autoComplete="off"
                  />
                  <span className="ee-hint">
                    {formData.has_biometric_pin
                      ? "নতুন পিন দিলে আগেরটি বদলে যাবে; ফাঁকা রাখলে আগের পিন বহাল থাকবে।"
                      : "ডিভাইসের সাথে হাজিরা মেলানোর জন্য ইউনিক ইউজার পিন দিন।"}
                  </span>
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-full-name">পূর্ণ নাম *</label>
                  <input
                    id="ee-full-name"
                    type="text"
                    name="full_name"
                    className="ee-input"
                    value={formData.full_name || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-designation">পদবি</label>
                  <input
                    id="ee-designation"
                    type="text"
                    name="designation"
                    className="ee-input"
                    value={formData.designation || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-department">বিভাগ</label>
                  <select
                    id="ee-department"
                    name="department"
                    className="ee-select"
                    value={formData.department || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  >
                    <option value="">নির্বাচন করুন</option>
                    {formData.department &&
                      !departments.some((d) => d.dept_name === formData.department) && (
                        <option value={formData.department}>{formData.department}</option>
                      )}
                    {departments.map((d) => (
                      <option key={d.id} value={d.dept_name}>
                        {d.dept_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-role">সিস্টেম রোল</label>
                  <select
                    id="ee-role"
                    name="role"
                    className="ee-select"
                    value={formData.role || ""}
                    onChange={handleInputChange}
                    disabled={!canManageAccount || isOwnProfile}
                  >
                    <option value="">রোল নির্বাচন করুন</option>
                    {roleOptions.map((rName) => {
                      const k = String(rName).trim().toLowerCase();
                      const label =
                        k === "staff"
                          ? "Staff"
                          : k === "hr"
                            ? "HR"
                            : k === "admin"
                              ? "Admin"
                              : k === "manager"
                                ? "Manager"
                                : rName;
                      return (
                        <option key={rName} value={rName}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-status">অবস্থা</label>
                  <select
                    id="ee-status"
                    name="status"
                    className="ee-select"
                    value={formData.status || "Active"}
                    onChange={handleInputChange}
                    disabled={!canManageAccount || isOwnProfile}
                  >
                    <option value="Active">সক্রিয় (Active)</option>
                    <option value="Inactive">নিষ্ক্রিয় (Inactive)</option>
                  </select>
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-joining-date">যোগদানের তারিখ</label>
                  <input
                    id="ee-joining-date"
                    type="date"
                    name="joining_date"
                    className="ee-input ee-num"
                    value={formData.joining_date || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-work-location">অফিস শাখা *</label>
                  <select
                    id="ee-work-location"
                    name="work_location"
                    className="ee-select"
                    value={formData.work_location || ""}
                    onChange={handleInputChange}
                    disabled={!canManageAccount}
                  >
                    <option value="">শাখা নির্বাচন করুন</option>
                    {formData.work_location &&
                      !BRANCHES.some(({ name }) => name === formData.work_location) && (
                        <option value={formData.work_location}>{formData.work_location}</option>
                      )}
                    {BRANCHES.map(({ name }) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-employment-type">চাকরির ধরন</label>
                  <select
                    id="ee-employment-type"
                    name="employment_type"
                    className="ee-select"
                    value={formData.employment_type || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  >
                    <option value="">নির্বাচন করুন</option>
                    {hasCustomEmploymentType && (
                      <option value={formData.employment_type}>{formData.employment_type}</option>
                    )}
                    {EMPLOYMENT_TYPES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="ee-field">
                  <label className="ee-label">রিপোর্টিং ম্যানেজার</label>
                  <EmployeeDropdown
                    label="রিপোর্টিং ম্যানেজার"
                    name="reporting_manager"
                    employees={employeeOptions}
                    value={formData.reporting_manager || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                    byName
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label">প্রাথমিক ছুটি অনুমোদনকারী</label>
                  <EmployeeDropdown
                    label="প্রাথমিক অনুমোদনকারী"
                    name="leave_approver_id"
                    employees={employeeOptions}
                    value={formData.leave_approver_id || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field ee-span-2">
                  <label className="ee-label">চূড়ান্ত ছুটি অনুমোদনকারী</label>
                  <EmployeeDropdown
                    label="চূড়ান্ত অনুমোদনকারী"
                    name="final_leave_approver_id"
                    employees={employeeOptions}
                    value={formData.final_leave_approver_id || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>
              </div>

              {/* Office Timing & Shift Configuration */}
              <div className="ee-section-divider"></div>
              <div className="ee-subhead">
                <h3 className="ee-subtitle">
                  <i className="fas fa-clock" aria-hidden="true"></i>
                  <span>অফিস সময় ও শিফট কনফিগারেশন</span>
                </h3>
                <p className="ee-pane-sub">
                  বায়োমেট্রিক হাজিরায় বিলম্ব (Late) ও কাজের সময় এই শিফট অনুযায়ী গণনা করা হবে। (সাপ্তাহিক ছুটি সর্বজনীন শুক্রবার)
                </p>
              </div>

              <div className="ee-grid ee-grid-3">
                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-start-time">অফিস শুরু (In Time)</label>
                  <input
                    id="ee-start-time"
                    type="time"
                    name="office_start_time"
                    className="ee-input ee-num"
                    value={formData.office_start_time || "09:30"}
                    onChange={handleInputChange}
                    disabled={!canManageAccount}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-end-time">অফিস শেষ (Out Time)</label>
                  <input
                    id="ee-end-time"
                    type="time"
                    name="office_end_time"
                    className="ee-input ee-num"
                    value={formData.office_end_time || "19:30"}
                    onChange={handleInputChange}
                    disabled={!canManageAccount}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-grace">গ্রেস পিরিয়ড (মিনিট)</label>
                  <input
                    id="ee-grace"
                    type="number"
                    name="grace_period_minutes"
                    className="ee-input ee-num"
                    value={formData.grace_period_minutes ?? 10}
                    onChange={handleInputChange}
                    disabled={!canManageAccount}
                    min={0}
                    max={120}
                    placeholder="15"
                  />
                </div>
              </div>

              <div className={`ee-night-card ${formData.is_night_shift ? "is-on" : ""}`}>
                <div className="ee-night-info">
                  <div className="ee-night-icon">
                    <i className={`fas ${formData.is_night_shift ? "fa-moon" : "fa-sun"}`} aria-hidden="true"></i>
                  </div>
                  <div>
                    <div className="ee-night-title">নাইট শিফট ডিউটি (Overnight / Cross-Day)</div>
                    <div className="ee-night-sub">
                      শিফট যদি রাত থেকে শুরু হয়ে পরের দিন সকালে শেষ হয়, তবে এটি চালু রাখুন।
                    </div>
                  </div>
                </div>

                <label className="ee-switch">
                  <input
                    type="checkbox"
                    id="isNightShiftSwitch"
                    name="is_night_shift"
                    checked={Boolean(formData.is_night_shift)}
                    disabled={!canManageAccount}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, is_night_shift: e.target.checked }))
                    }
                  />
                  <span className="ee-switch-track" aria-hidden="true"></span>
                </label>
              </div>

              <div className={`ee-night-card ${formData.exclude_from_attendance ? "is-on" : ""}`}>
                <div className="ee-night-info">
                  <div className="ee-night-icon">
                    <i className={`fas ${formData.exclude_from_attendance ? "fa-calendar-xmark" : "fa-calendar-check"}`} aria-hidden="true"></i>
                  </div>
                  <div>
                    <div className="ee-night-title">হাজিরা থেকে বাদ (Exclude from Attendance)</div>
                    <div className="ee-night-sub">
                      চালু থাকলে দৈনিক হাজিরা, মাসিক হাজিরা শিট, /leave-report ও Excel রিপোর্টে এই কর্মী আসবে না।
                    </div>
                  </div>
                </div>

                <label className="ee-switch">
                  <input
                    type="checkbox"
                    id="excludeFromAttendanceSwitch"
                    name="exclude_from_attendance"
                    checked={Boolean(formData.exclude_from_attendance)}
                    disabled={!canManageAccount}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, exclude_from_attendance: e.target.checked }))
                    }
                  />
                  <span className="ee-switch-track" aria-hidden="true"></span>
                </label>
              </div>

              <div className={`ee-night-card ${formData.exclude_from_payroll ? "is-on" : ""}`}>
                <div className="ee-night-info">
                  <div className="ee-night-icon">
                    <i className={`fas ${formData.exclude_from_payroll ? "fa-ban" : "fa-money-bill-wave"}`} aria-hidden="true"></i>
                  </div>
                  <div>
                    <div className="ee-night-title">পেরোল থেকে বাদ (Exclude from Payroll)</div>
                    <div className="ee-night-sub">
                      চালু থাকলে মাসিক পেরোল ও স্যালারি শিট জেনারেশনে এই কর্মী আসবে না।
                    </div>
                  </div>
                </div>

                <label className="ee-switch">
                  <input
                    type="checkbox"
                    id="excludeFromPayrollSwitch"
                    name="exclude_from_payroll"
                    checked={Boolean(formData.exclude_from_payroll)}
                    disabled={!canManageAccount}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, exclude_from_payroll: e.target.checked }))
                    }
                  />
                  <span className="ee-switch-track" aria-hidden="true"></span>
                </label>
              </div>
            </div>
          )}

          {/* PERSONAL & NID TAB */}
          {isPowerUser && activeTab === "personal" && (
            <div className="ee-pane ee-fade">
              <div className="ee-pane-head">
                <h2 className="ee-pane-title">ব্যক্তিগত, যোগাযোগ ও এনআইডি তথ্য</h2>
                <p className="ee-pane-sub">ফোন, জরুরি নম্বর, রক্তের গ্রুপ, ঠিকানা এবং জাতীয় পরিচয়পত্র</p>
              </div>

              <div className="ee-grid">
                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-email">ইমেইল</label>
                  <input
                    id="ee-email"
                    type="email"
                    name="email"
                    className="ee-input"
                    value={formData.email || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-phone">ফোন নম্বর</label>
                  <input
                    id="ee-phone"
                    type="text"
                    name="phone"
                    className="ee-input ee-num"
                    value={formData.phone || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-emergency-phone">জরুরি যোগাযোগ নম্বর</label>
                  <input
                    id="ee-emergency-phone"
                    type="text"
                    name="emergency_phone"
                    className="ee-input ee-num"
                    value={formData.emergency_phone || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                    placeholder="পরিবারের বা জরুরি নম্বর"
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-blood-group">রক্তের গ্রুপ</label>
                  <select
                    id="ee-blood-group"
                    name="blood_group"
                    className="ee-select"
                    value={formData.blood_group || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  >
                    <option value="">নির্বাচন করুন</option>
                    {hasCustomBloodGroup && (
                      <option value={formData.blood_group}>{formData.blood_group}</option>
                    )}
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-father-name">পিতা / স্বামীর নাম</label>
                  <input
                    id="ee-father-name"
                    type="text"
                    name="father_name"
                    className="ee-input"
                    value={formData.father_name || ""}
                    onChange={handleInputChange}
                    disabled={!isPowerUser}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-nid-number">জাতীয় পরিচয়পত্র (NID) নম্বর</label>
                  <input
                    id="ee-nid-number"
                    type="text"
                    name="nid_number"
                    className="ee-input ee-mono"
                    value={formData.nid_number || ""}
                    onChange={handleInputChange}
                    disabled={!canEditRestricted}
                    placeholder={canEditRestricted ? "১০ থেকে ১৭ ডিজিট" : "শুধুমাত্র ম্যানেজার সম্পাদনা করতে পারবেন"}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-present-address">বর্তমান ঠিকানা</label>
                  <textarea
                    id="ee-present-address"
                    name="present_address"
                    className="ee-textarea"
                    rows={3}
                    value={formData.present_address || ""}
                    onChange={handleInputChange}
                    disabled={!canEditRestricted}
                  />
                </div>

                <div className="ee-field">
                  <label className="ee-label" htmlFor="ee-permanent-address">স্থায়ী ঠিকানা</label>
                  <textarea
                    id="ee-permanent-address"
                    name="permanent_address"
                    className="ee-textarea"
                    rows={3}
                    value={formData.permanent_address || ""}
                    onChange={handleInputChange}
                    disabled={!canEditRestricted}
                  />
                </div>

                {/* NID Photo Upload & Preview */}
                {canEditRestricted && (
                  <div className="ee-field ee-span-2">
                    <label className="ee-label">এনআইডি স্ক্যান / ছবি (সর্বোচ্চ ৫ এমবি · JPG/PNG/WebP)</label>
                    <div className="ee-nid-box">
                      {nidPreview ? (
                        <div className="ee-nid-thumb-wrap">
                          <img
                            src={nidPreview}
                            alt="এনআইডি প্রিভিউ"
                            className="ee-nid-thumb"
                          />
                        </div>
                      ) : (
                        <div className="ee-nid-placeholder">
                          <i className="fas fa-id-card" aria-hidden="true"></i>
                          <span>কোনো এনআইডি ছবি আপলোড করা নেই</span>
                        </div>
                      )}

                      <div className="ee-nid-controls">
                        <label className="ee-btn is-sm">
                          <i className="fas fa-upload" aria-hidden="true"></i>
                          <span>{nidPreview ? "নতুন ছবি বদলান" : "এনআইডি ছবি আপলোড করুন"}</span>
                          <input
                            type="file"
                            name="nid_pic"
                            className="ee-sr-only"
                            accept=".jpg,.jpeg,.png,.webp,.gif"
                            onChange={handleFileChange}
                          />
                        </label>

                        {nidPreview && !String(nidPreview).startsWith("blob:") && (
                          <a
                            href={nidPreview}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ee-btn is-sm"
                          >
                            <i className="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
                            <span>পূর্ণ ছবি দেখুন</span>
                          </a>
                        )}

                        {formData.nid_pic instanceof File && (
                          <span className="ee-tag is-info">
                            নির্বাচিত: {formData.nid_pic.name}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECURITY TAB */}
          {activeTab === "security" && (
            <div className="ee-pane ee-fade">
              <div className="ee-pane-head">
                <h2 className="ee-pane-title">অ্যাকাউন্ট নিরাপত্তা ও পাসওয়ার্ড</h2>
                <p className="ee-pane-sub">পাসওয়ার্ড পরিবর্তন ও অস্থায়ী পাসওয়ার্ড রিসেট</p>
              </div>

              {isOwnProfile ? (
                <>
                  <div className="ee-summary-grid">
                    <div className="ee-summary-item">
                      <span className="ee-summary-label">পদবি</span>
                      <span className="ee-summary-val">{formData.designation || "—"}</span>
                    </div>
                    <div className="ee-summary-item">
                      <span className="ee-summary-label">বিভাগ</span>
                      <span className="ee-summary-val">{formData.department || "—"}</span>
                    </div>
                    <div className="ee-summary-item">
                      <span className="ee-summary-label">ইমেইল</span>
                      <span className="ee-summary-val ee-break">{formData.email || "—"}</span>
                    </div>
                    <div className="ee-summary-item">
                      <span className="ee-summary-label">ফোন</span>
                      <span className="ee-summary-val ee-num">{formData.phone || "—"}</span>
                    </div>
                  </div>

                  <div className="ee-notice">
                    <i className="fas fa-shield-halved" aria-hidden="true"></i>
                    <div>
                      <div className="ee-notice-title">নিজের পাসওয়ার্ড এখান থেকে পরিবর্তন করা যাবে না</div>
                      <p className="ee-notice-text">
                        নিরাপত্তার জন্য বর্তমান পাসওয়ার্ড দিয়ে আপনার প্রোফাইলের <strong>নিরাপত্তা</strong> ট্যাব থেকে পাসওয়ার্ড পরিবর্তন করুন।
                      </p>
                      <Link to={`/profile/${id}#password`} className="ee-btn is-primary is-sm">
                        <i className="fas fa-key" aria-hidden="true"></i>
                        <span>পাসওয়ার্ড পরিবর্তনে যান</span>
                      </Link>
                    </div>
                  </div>
                </>
              ) : canManageAccount ? (
                <>
                  <div className="ee-notice">
                    <i className="fas fa-shield-halved" aria-hidden="true"></i>
                    <div>
                      <div className="ee-notice-title">সরাসরি নতুন পাসওয়ার্ড নির্ধারণ</div>
                      <p className="ee-notice-text">
                        কমপক্ষে ৮ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন। পাসওয়ার্ড বদলালে কর্মীর বর্তমান সেশন লগআউট হবে এবং পরের লগইনে নতুন পাসওয়ার্ড সেট করতে হবে।
                      </p>
                    </div>
                  </div>

                  <div className="ee-grid">
                    <div className="ee-field">
                      <label className="ee-label" htmlFor="ee-new-password">নতুন পাসওয়ার্ড</label>
                      <div className="ee-pw-wrap">
                        <input
                          id="ee-new-password"
                          type={pwShow.password ? "text" : "password"}
                          name="password"
                          className="ee-input ee-pw-input"
                          value={formData.password || ""}
                          onChange={handleInputChange}
                          placeholder="অপরিবর্তিত রাখতে ফাঁকা রাখুন..."
                          autoComplete="new-password"
                        />
                        <button
                          type="button"
                          className="ee-pw-toggle"
                          onClick={() => setPwShow((s) => ({ ...s, password: !s.password }))}
                          aria-label={pwShow.password ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                        >
                          <i className={`fas fa-eye${pwShow.password ? "-slash" : ""}`} aria-hidden="true"></i>
                        </button>
                      </div>
                    </div>

                    <div className="ee-field">
                      <label className="ee-label" htmlFor="ee-confirm-password">পাসওয়ার্ড নিশ্চিত করুন</label>
                      <div className="ee-pw-wrap">
                        <input
                          id="ee-confirm-password"
                          type={pwShow.confirm ? "text" : "password"}
                          name="confirm_password"
                          className="ee-input ee-pw-input"
                          value={formData.confirm_password || ""}
                          onChange={handleInputChange}
                          placeholder="পুনরায় নতুন পাসওয়ার্ড লিখুন..."
                          autoComplete="new-password"
                        />
                        <button
                          type="button"
                          className="ee-pw-toggle"
                          onClick={() => setPwShow((s) => ({ ...s, confirm: !s.confirm }))}
                          aria-label={pwShow.confirm ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                        >
                          <i className={`fas fa-eye${pwShow.confirm ? "-slash" : ""}`} aria-hidden="true"></i>
                        </button>
                      </div>
                    </div>
                  </div>

                  {formData.confirm_password && formData.password !== formData.confirm_password && (
                    <div className="ee-inline-alert is-danger" role="alert">
                      <i className="fas fa-circle-exclamation" aria-hidden="true"></i>
                      <span>দুটি পাসওয়ার্ড মিলছে না।</span>
                    </div>
                  )}

                  <div className="ee-danger-box">
                    <div>
                      <div className="ee-danger-title">এক ক্লিকে অস্থায়ী পাসওয়ার্ড রিসেট</div>
                      <p className="ee-danger-text">
                        সিস্টেম থেকে স্বয়ংক্রিয় একটি শক্তিশালী অস্থায়ী পাসওয়ার্ড তৈরি হবে। কর্মী লগইন করার পর সেটি বদলাতে বাধ্য থাকবে।
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ee-btn is-danger"
                      onClick={handleResetPassword}
                      disabled={resettingPassword || saving}
                    >
                      {resettingPassword ? (
                        <>
                          <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                          <span>রিসেট হচ্ছে...</span>
                        </>
                      ) : (
                        <>
                          <i className="fas fa-key" aria-hidden="true"></i>
                          <span>পাসওয়ার্ড রিসেট করুন</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <div className="ee-notice">
                  <i className="fas fa-lock" aria-hidden="true"></i>
                  <div>
                    <div className="ee-notice-title">অনুমতি প্রয়োজন</div>
                    <p className="ee-notice-text">
                      অন্য কর্মীর পাসওয়ার্ড পরিবর্তন বা রিসেট করতে Full User &amp; Account Admin (`users.manage`) পারমিশন প্রয়োজন।
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Action Bar */}
          {showSaveBar && (
            <div className="ee-footer">
              <div className="ee-footer-status">
                {isDirty ? (
                  <span className="ee-dirty-text">
                    <i className="fas fa-circle-info" aria-hidden="true"></i>
                    পরিবর্তনগুলো এখনও সংরক্ষিত হয়নি
                  </span>
                ) : (
                  <span className="ee-clean-text">সব তথ্য হালনাগাদ আছে</span>
                )}
              </div>

              <div className="ee-footer-actions">
                <button
                  type="button"
                  className="ee-btn"
                  onClick={handleBack}
                  disabled={saving}
                >
                  <span>বাতিল</span>
                </button>
                <button
                  type="submit"
                  className="ee-btn is-primary"
                  disabled={saving || !isDirty}
                >
                  {saving ? (
                    <>
                      <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                      <span>সংরক্ষণ হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <i className="fas fa-floppy-disk" aria-hidden="true"></i>
                      <span>পরিবর্তন সংরক্ষণ করুন</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </form>
        )}
      </div>

      {/* Temporary Password Modal (Dark-Mode Safe + 1-Click Copy) */}
      {tempPasswordModal && (
        <div
          className="ee-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ee-temp-pw-title"
          onClick={() => setTempPasswordModal(null)}
        >
          <div className="ee-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ee-modal-head">
              <h3 id="ee-temp-pw-title" className="ee-modal-title">
                <i className="fas fa-key" aria-hidden="true"></i>
                <span>অস্থায়ী পাসওয়ার্ড তৈরি হয়েছে</span>
              </h3>
              <button
                type="button"
                className="ee-modal-close"
                onClick={() => setTempPasswordModal(null)}
                aria-label="বন্ধ করুন"
              >
                <i className="fas fa-xmark" aria-hidden="true"></i>
              </button>
            </div>
            <div className="ee-modal-body">
              <p className="ee-modal-desc">
                <strong>{tempPasswordModal.employeeName}</strong>-এর পাসওয়ার্ড রিসেট করা হয়েছে। নিচের অস্থায়ী পাসওয়ার্ডটি এখনই কপি করে নিন—এটি আর দ্বিতীয়বার দেখানো হবে না।
              </p>
              <div className="ee-cred-box">
                <code className="ee-cred-code">{tempPasswordModal.password}</code>
                <button type="button" className="ee-btn is-primary is-sm" onClick={handleCopyTempPw}>
                  <i className={`fas fa-${copiedTempPw ? "check" : "copy"}`} aria-hidden="true"></i>
                  <span>{copiedTempPw ? "কপি হয়েছে" : "কপি করুন"}</span>
                </button>
              </div>
              <p className="ee-modal-note">
                কর্মী এই পাসওয়ার্ড দিয়ে লগইন করার পর নতুন পাসওয়ার্ড সেট করতে বাধ্য থাকবেন।
              </p>
            </div>
            <div className="ee-modal-foot">
              <button
                type="button"
                className="ee-btn is-primary"
                onClick={() => setTempPasswordModal(null)}
              >
                ঠিক আছে
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EditEmployee;
